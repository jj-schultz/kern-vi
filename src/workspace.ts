import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";

export const native = isTauri();
type Folder = { root: string; files: string[]; selected?: string };
export interface Draft {
  name: string;
  text: string;
  base: string | null;
  scroll: number;
  readScroll: number;
  caret: number;
  conflict: boolean;
  error?: string;
  saving?: Promise<void>;
  timer?: number;
  revision: number;
  pending?: boolean;
}
const demo = import.meta.glob("../notebook/**/*.md", {
  query: "?raw",
  eager: true,
  import: "default",
}) as Record<string, string>;
const names = Object.keys(demo).map((k) => k.slice("../notebook/".length));
function previewFolder(): Folder {
  return {
    root: "Notebook",
    files: [
      ...new Set([
        ...names.filter((n) => !localStorage.getItem("hidden:" + n)),
        ...Object.keys(localStorage)
          .filter((k) => k.startsWith("md:"))
          .map((k) => k.slice(3)),
      ]),
    ],
  };
}
function read(root: string, name: string) {
  return native
    ? invoke<string>("read", { root, name })
    : Promise.resolve(
        localStorage.getItem("md:" + name) ?? demo["../notebook/" + name],
      );
}
async function write(
  root: string,
  name: string,
  text: string,
  expected: string | null,
) {
  if (native) return invoke<void>("save", { root, name, text, expected });
  if (((await read(root, name)) ?? null) !== expected) throw "conflict";
  localStorage.setItem("md:" + name, text);
}

export function workspace(
  notice: (msg: string) => void,
  display: (d: Draft, live: boolean) => void,
  leaving: (d: Draft) => void,
) {
  const [files, setFiles] = createSignal<string[]>([]);
  const [root, setRoot] = createSignal("");
  const [current, setCurrent] = createSignal<Draft | undefined>(undefined, {
    equals: false,
  });
  const [version, bump] = createSignal(0);
  const changed = () => bump((n) => n + 1);
  const drafts = new Map<string, Draft>();
  const dirty = (d: Draft) => d.text !== d.base;
  let ticket = 0;
  function activate(d: Draft) {
    const old = current();
    if (old) leaving(old);
    drafts.set(d.name, d);
    setCurrent(d);
    localStorage.setItem("last:" + root(), d.name);
    display(d, false);
    changed();
  }
  function draft(
    name: string,
    text: string,
    base: string | null = text,
  ): Draft {
    return {
      name,
      text,
      base,
      scroll: 0,
      readScroll: 0,
      caret: 0,
      conflict: false,
      revision: 0,
    };
  }
  async function check(d: Draft) {
    const rev = ++d.revision;
    while (d.saving) await d.saving;
    if (rev !== d.revision || drafts.get(d.name) !== d) return;
    try {
      const text = await read(root(), d.name);
      if (rev !== d.revision || drafts.get(d.name) !== d) return;
      if (text === d.base) {
        if (d.conflict) {
          d.conflict = false;
          changed();
        }
        return;
      }
      if (text === d.text) {
        d.base = text;
        d.conflict = false;
      } else if (d.pending || dirty(d)) {
        d.conflict = true;
      } else {
        d.base = d.text = text;
        d.error = undefined;
        d.conflict = false;
        if (current() === d) display(d, true);
      }
    } catch {
      if (rev === d.revision) d.conflict = true;
    }
    changed();
  }
  async function open(name: string) {
    const id = ++ticket;
    const cached = drafts.get(name);
    if (cached) {
      activate(cached);
      return;
    }
    try {
      const text = await read(root(), name);
      if (id === ticket && typeof text === "string")
        activate(draft(name, text));
    } catch (e) {
      notice(String(e));
    }
  }
  function edit(d: Draft, text: string, immediate = false) {
    if (text === d.text) return;
    d.text = text;
    d.error = undefined;
    changed();
    window.clearTimeout(d.timer);
    if (immediate) void save(d);
    else d.timer = window.setTimeout(() => void save(d), 550);
  }
  async function save(d: Draft): Promise<boolean> {
    window.clearTimeout(d.timer);
    while (d.saving) await d.saving;
    if (d.conflict) return false;
    if (!dirty(d)) return true;
    const { text, base, name } = d;
    d.error = undefined;
    d.saving = write(root(), name, text, base)
      .then(() => {
        d.base = text;
        d.error = undefined;
      })
      .catch((e) => {
        if (String(e) === "conflict") d.conflict = true;
        else d.error = String(e);
      })
      .finally(() => {
        d.saving = undefined;
        changed();
      });
    changed();
    await d.saving;
    return !dirty(d) && !d.conflict;
  }
  async function flush() {
    for (const d of drafts.values()) {
      if (!(await save(d))) {
        if (current() !== d) activate(d);
        notice("Resolve this draft before leaving the folder");
        return false;
      }
    }
    return true;
  }
  function create(body = "", title = "Untitled") {
    ++ticket;
    let name = title + ".md",
      i = 2;
    while (files().includes(name) || drafts.has(name))
      name = title + " " + i++ + ".md";
    const d = draft(name, body, null);
    setFiles((f) => [name, ...f]);
    activate(d);
    void save(d);
    return d;
  }
  async function recover(keep: boolean) {
    const d = current();
    if (!d) return;
    const mine = d.text;
    try {
      const disk = await read(root(), d.name);
      if (current() !== d || d.text !== mine) return;
      d.text = d.base = disk;
      d.conflict = false;
      d.error = undefined;
      if (keep)
        create(mine, d.name.split("/").pop()!.slice(0, -3) + " (local)");
      else display(d, true);
      changed();
    } catch (e) {
      if (current() !== d || d.text !== mine) return;
      if (!keep) {
        notice("File unavailable. Save a local copy to continue.");
        return;
      }
      drafts.delete(d.name);
      setFiles((f) => f.filter((n) => n !== d.name));
      create(mine, "Recovered draft");
    }
  }
  let busy = false;
  const [picking, setPicking] = createSignal(false);
  async function folder(action = "restore") {
    if (busy) return;
    busy = true;
    setPicking(true);
    try {
      if (!(await flush())) return;
      let dir: Folder | null;
      if (native) dir = await invoke<Folder | null>("folder", { action });
      else if (action === "restore") dir = previewFolder();
      else {
        const input = document.createElement("input");
        input.type = "file";
        input.multiple = true;
        input.accept = ".md";
        if (action === "pick") input.webkitdirectory = true;
        input.onchange = async () => {
          const docs = [...(input.files ?? [])].filter((f) =>
            /\.md$/i.test(f.name),
          );
          if (!docs.length) return notice("Choose Markdown files");
          for (const f of docs) {
            let name = f.webkitRelativePath || f.name;
            if (files().includes(name)) name = Date.now() + "-" + name;
            localStorage.setItem("md:" + name, await f.text());
            setFiles((all) => [...all, name]);
          }
          await open(files().at(-1)!);
          notice("Imported into browser preview");
        };
        input.click();
        return;
      }
      if (!dir) return;
      ++ticket;
      drafts.clear();
      setCurrent(undefined);
      setRoot(dir.root);
      setFiles(dir.files);
      const last = localStorage.getItem("last:" + dir.root);
      const selected =
        dir.selected ||
        (last && dir.files.includes(last)
          ? last
          : dir.files.includes("Articles/Retry strategies.md")
            ? "Articles/Retry strategies.md"
            : dir.files[0]);
      if (selected) await open(selected);
    } catch (e) {
      notice(String(e));
    } finally {
      busy = false;
      setPicking(false);
    }
  }
  let timer: number;
  const pending = new Set<string>();
  async function rename(title: string) {
    const d = current();
    if (!d) return;
    title = title.trim().replace(/\.md$/i, "");
    if (!title || title.startsWith(".") || /[\/\\:\0]/.test(title))
      return notice("Enter a file name without slashes or a leading dot");
    const name = d.name.slice(0, d.name.lastIndexOf("/") + 1) + title + ".md";
    if (name === d.name) return;
    if (files().some((f) => f.toLowerCase() === name.toLowerCase()))
      return notice("That file already exists");
    if (!(await save(d))) return notice("Resolve changes before renaming");
    const old = d.name;
    try {
      if (native) await invoke("rename_file", { root: root(), old, name });
      else {
        localStorage.setItem("md:" + name, d.text);
        localStorage.removeItem("md:" + old);
        if (names.includes(old)) localStorage.setItem("hidden:" + old, "1");
      }
      drafts.delete(old);
      d.name = name;
      drafts.set(name, d);
      setFiles((f) => f.map((n) => (n === old ? name : n)));
      if (current() === d) {
        setCurrent(d);
        localStorage.setItem("last:" + root(), name);
      }
      changed();
    } catch (e) {
      notice(String(e));
    }
  }
  async function watch() {
    if (!native) return;
    await listen("watch-error", () =>
      notice("File watcher interrupted. Reopen the folder to resume."),
    );
    await listen<string[]>("disk-change", (event) => {
      event.payload.forEach((n) => pending.add(n));
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const paths = [...pending];
        pending.clear();
        const id = root();
        for (const name of paths) {
          const d = drafts.get(name);
          if (d) void check(d);
        }
        try {
          const list = await invoke<string[]>("refresh", { root: id });
          if (root() === id) {
            const names = [...new Set([...list, ...drafts.keys()])];
            if (
              files().length !== names.length ||
              names.some((name, i) => name !== files()[i])
            )
              setFiles(names);
          }
        } catch (e) {
          notice(String(e));
        }
      }, 45);
    });
  }
  return {
    files,
    root,
    open,
    edit,
    rename,
    current,
    folder,
    watch,
    create,
    save,
    flush,
    dirty,
    recover,
    version,
    picking,
    drafts,
  };
}
