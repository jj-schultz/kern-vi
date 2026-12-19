import { invoke } from "@tauri-apps/api/core";
import { createSignal, createEffect, on, batch, type Accessor } from "solid-js";
import { isMarkdown, native, type Draft } from "../workspace";
import { copy } from "../clipboard";
export type Anchor = {
  section: string;
  quote: string;
  sourceText?: string;
  offset: number;
  line: number;
};
export type Note = Anchor & { id: string; text: string; resolved: boolean };
export function anchor(text: string, offset: number, quote = ""): Anchor {
  const start = text.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
  const before = text.slice(0, start);
  const line = text.slice(start).split("\n", 1)[0].trim();
  let section = "Document",
    fence = "";
  for (const value of (before + line).split("\n")) {
    const mark = value.match(/^ {0,3}(`{3,}|~{3,})/);
    if (mark) {
      if (!fence) fence = mark[1];
      else if (
        mark[1].startsWith(fence) &&
        !value.trim().slice(mark[1].length).trim()
      )
        fence = "";
      continue;
    }
    if (fence) continue;
    const heading = value.match(/^ {0,3}#{1,6}[ \t]+(.+?)\s*#*\s*$/);
    if (heading) section = heading[1];
  }
  return {
    offset,
    line: before.split("\n").length,
    section,
    quote: (quote.trim() || line).slice(0, 280),
  };
}
export function needle(note: Anchor, text: string) {
  const source = note.sourceText;
  if (source && text.includes(source)) return source;
  return note.quote && text.includes(note.quote) ? note.quote : "";
}

// Resolve the selected rendered occurrence back into Markdown. This runs only
// when attaching a note, so styled runs and repeated words don't need a DOM map.
export function sourceSlice(
  raw: string,
  rendered: string,
  offset: number,
  quote: string,
) {
  const target = quote.trim().slice(0, 280);
  const before = rendered.slice(0, offset);
  if (!target) return;
  const exact = raw.indexOf(target);
  if (exact >= 0) {
    let pos = exact;
    const count = before.split(target).length - 1;
    for (let i = 0; i < count; i++) {
      const next = raw.indexOf(target, pos + target.length);
      if (next < 0) break;
      pos = next;
    }
    return { pos, value: target };
  }
  let i = 0,
    start = -1,
    end = -1;
  for (let n = 0; n < rendered.length && i < raw.length; n++) {
    const ch = rendered[n];
    const next = raw.indexOf(ch, i);
    if (next < 0) continue;
    if (n === offset) start = next;
    i = next + 1;
    if (n === offset + target.length - 1) {
      end = i;
      break;
    }
  }
  if (start >= 0 && end > start && end - start < 2048)
    return { pos: start, value: raw.slice(start, end) };
}
export function locate(note: Anchor, text: string) {
  const quote = needle(note, text);
  if (!quote) return Math.min(note.offset, text.length);
  let best = -1;
  for (
    let pos = text.indexOf(quote);
    pos >= 0;
    pos = text.indexOf(quote, pos + quote.length)
  ) {
    if (
      best === -1 ||
      Math.abs(pos - note.offset) < Math.abs(best - note.offset)
    )
      best = pos;
  }
  return best === -1 ? Math.min(note.offset, text.length) : best;
}
export function feedback(name: string, notes: Note[]) {
  return (
    "Review comments on " +
    name +
    ":\n" +
    notes
      .filter((n) => !n.resolved)
      .sort((a, b) => a.offset - b.offset)
      .map(
        (n, i) =>
          i +
          1 +
          ". [Section: " +
          n.section +
          "] " +
          JSON.stringify(n.quote) +
          "\n   -> " +
          n.text.replaceAll("\n", "\n      "),
      )
      .join("\n")
  );
}
export function reviews(
  current: Accessor<Draft | undefined>,
  notice: (s: string) => void,
  focus: () => void,
) {
  const [notes, setNotes] = createSignal<Note[]>([]),
    [composer, setComposer] = createSignal<Anchor>(),
    [shown, setShown] = createSignal(false),
    [saving, setSaving] = createSignal(false);
  const open = () => notes().filter((n) => !n.resolved);
  const [body, setBody] = createSignal("");
  let raw: string | null = null,
    ticket = 0;
  let loading = Promise.resolve();
  const cache = new WeakMap<Draft, { notes: Note[]; raw: string | null }>();
  const unsent = new WeakMap<Draft, { anchor: Anchor; text: string }>();
  let active: Draft | undefined;
  createEffect(
    on(current, (d) => {
      if (active && composer())
        unsent.set(active, { anchor: composer()!, text: body() });
      active = d;
      const id = ++ticket;
      const draft = d && unsent.get(d);
      batch(() => {
        setNotes([]);
        setBody(draft?.text ?? "");
        setComposer(draft?.anchor);
        setShown(!!draft);
        raw = null;
      });
      if (!d || !d.root || !isMarkdown(d.name)) return;
      const existing = cache.get(d);
      if (existing) {
        raw = existing.raw;
        setNotes(existing.notes);
        if (open().length) setShown(true);
        loading = Promise.resolve();
        return;
      }
      const render = (value: string | null) => {
        if (id !== ticket) return;
        const data: Note[] = JSON.parse(value || "[]");
        if (
          !Array.isArray(data) ||
          !data.every(
            (n) =>
              typeof n?.id === "string" &&
              typeof n.text === "string" &&
              typeof n.quote === "string" &&
              (n.sourceText === undefined ||
                typeof n.sourceText === "string") &&
              typeof n.section === "string" &&
              Number.isInteger(n.offset) &&
              n.offset >= 0 &&
              typeof n.resolved === "boolean",
          )
        )
          throw Error("Invalid review notes");
        raw = value;
        cache.set(d, { notes: data, raw });
        setNotes(data);
        if (data.some((n) => !n.resolved)) setShown(true);
      };
      loading = (
        native
          ? invoke<string | null>("comments", { root: d.root, name: d.name })
          : Promise.resolve(localStorage.getItem("review:" + d.name))
      )
        .then(render)
        .catch((e) => notice(String(e)));
    }),
  );
  async function change(fn: (list: Note[]) => Note[]) {
    const d = current(),
      id = ticket;
    if (!d || saving()) return false;
    setSaving(true);
    try {
      await loading;
      if (id !== ticket) return false;
      const next = fn(notes()),
        text = JSON.stringify(next, null, 2) + "\n";
      if (native)
        await invoke("comments", {
          root: d.root,
          name: d.name,
          text,
          expected: raw,
        });
      else localStorage.setItem("review:" + d.name, text);
      if (id !== ticket) return false;
      raw = text;
      cache.set(d, { notes: next, raw });
      setNotes(next);
      if (!next.length && !composer()) setShown(false);
      return true;
    } catch (e) {
      cache.delete(d);
      notice(
        String(e) === "conflict"
          ? "Comments changed on disk. Reopen the tab to refresh."
          : String(e),
      );
      return false;
    } finally {
      setSaving(false);
    }
  }
  function cancel() {
    if (active) unsent.delete(active);
    setBody("");
    setComposer();
    if (!notes().length) setShown(false);
    queueMicrotask(focus);
  }
  function begin(a: Anchor) {
    if (composer() && body().trim()) notice("Resumed your unfinished comment");
    else setComposer(a);
    setShown(true);
    queueMicrotask(() =>
      document.querySelector<HTMLTextAreaElement>(".review textarea")?.focus(),
    );
  }
  async function save() {
    const a = composer(),
      text = body().trim();
    if (!text || !a) return;
    if (
      await change((list) => [
        ...list,
        { ...a, id: crypto.randomUUID(), text, resolved: false },
      ])
    ) {
      cancel();
      queueMicrotask(() =>
        document
          .querySelector(".review-scroll .comment:last-child")
          ?.scrollIntoView({ block: "nearest" }),
      );
    }
  }
  async function send() {
    const d = current();
    await loading;
    if (!d || d !== current() || !open().length)
      return notice("No open comments");
    try {
      await copy(feedback(d.name, open()));
      notice("Agent feedback copied");
    } catch {
      notice("Couldn’t access clipboard");
    }
  }
  return {
    hasDraft: (d: Draft) =>
      d === active
        ? !!(composer() && body().trim())
        : !!unsent.get(d)?.text.trim(),
    notes,
    composer,
    shown,
    setShown,
    open,
    saving,
    body,
    setBody,
    change,
    cancel,
    begin,
    save,
    send,
  };
}
