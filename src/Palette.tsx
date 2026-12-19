import { createMemo, createSignal, For, Show, onMount } from "solid-js";
import {
  Search,
  FileText,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
  Check,
  Command,
  X,
} from "lucide-solid";
import { shortcuts, score, templates, modes } from "./actions";
import css from "./styles/Palette.module.css";
export function Palette(p: {
  type: string;
  files: string[];
  run: (action: string) => void;
  close: () => void;
  selected: string[];
}) {
  const [query, setQuery] = createSignal(""),
    [index, setIndex] = createSignal(0);
  let dialog!: HTMLDialogElement,
    field!: HTMLInputElement,
    results!: HTMLDivElement;
  const title: Record<string, string> = {
    files: "Quick open",
    commands: "Search commands and files",
    copy: "Copy as",
    templates: "New from template",
    keys: "Keyboard shortcuts",
    settings: "Preferences",
  };
  const search = () => ["commands", "files"].includes(p.type);
  const items = createMemo(() => {
    const list: Record<string, string> = {};
    const prefs = {
      system: "Use system theme",
      theme: "Toggle light / dark",
      serif: "Serif prose",
      sans: "Sans-serif prose",
      focus: "Focus mode",
      outline: "Show outline",
      sidebar: "Show sidebar",
    };
    if (p.type === "templates")
      for (const key of Object.keys(templates)) list["template:" + key] = key;
    if (p.type === "commands" || p.type === "copy")
      for (const key of ["Rich Text", "HTML", "Markdown"])
        list["export:" + key] = p.type === "copy" ? key : "Copy as " + key;
    if (p.type === "commands" || p.type === "settings")
      Object.assign(list, prefs);
    if (p.type === "commands" || p.type === "keys")
      for (const [key, [label]] of Object.entries(shortcuts)) list[key] = label;
    if (p.type === "commands")
      for (const key of modes)
        list["mode:" + key] =
          key === "Read"
            ? "Read · Live agent plan"
            : key === "Split"
              ? "Split preview"
              : "Write · Editor";
    if (search()) for (const name of p.files) list["open:" + name] = name;
    if (p.type === "keys")
      return [
        ...Object.entries(shortcuts).map(([key, [label, hint]]) => ({
          key,
          label,
          hint,
        })),
        { key: "indent", label: "Indent / outdent", hint: "Tab / ⇧Tab" },
        { key: "move", label: "Move lines", hint: "⌥↑ / ⌥↓" },
      ];
    return Object.entries(list)
      .map(([key, label]) => ({
        key,
        label,
        hint: shortcuts[key]?.[1],
        score: score(label, query()),
      }))
      .filter((i) => i.score >= 0)
      .sort((a, b) => b.score - a.score);
  });
  function move(next: number) {
    const count = items().length;
    if (!count) return;
    setIndex((next + count) % count);
    results.children[index()]?.scrollIntoView({ block: "nearest" });
  }
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      p.close();
      return;
    }
    if (p.type === "keys") return;
    if (e.key === "Enter") {
      e.preventDefault();
      const item = items()[index()];
      if (item) p.run(item.key);
    }
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      move(index() + (e.key === "ArrowDown" ? 1 : -1));
    }
  }
  onMount(() => {
    dialog.showModal();
    (field || results).focus();
  });
  return (
    <dialog
      ref={dialog}
      class={css.palette}
      aria-label={title[p.type]}
      onKeyDown={keys}
      onClick={(e) => {
        if (e.target === dialog) p.close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        p.close();
      }}
    >
      <div>
        <header>
          {search() ? (
            <>
              <Search size={18} />
              <input
                aria-label={title[p.type]}
                ref={field}
                placeholder={title[p.type] + "…"}
                value={query()}
                onInput={(e) => {
                  setQuery(e.currentTarget.value);
                  setIndex(0);
                  results.scrollTop = 0;
                }}
              />
            </>
          ) : (
            <strong>{title[p.type]}</strong>
          )}
          <button title="Close" aria-label="Close" onClick={p.close}>
            <X size={16} />
          </button>
        </header>
        <div
          ref={results}
          class={css.list}
          tabIndex={-1}
          role="listbox"
          aria-label={title[p.type]}
        >
          <For each={items()} fallback={<p>No results for “{query()}”</p>}>
            {(item, i) => (
              <button
                role="option"
                tabIndex={-1}
                disabled={p.type === "keys"}
                aria-selected={index() === i() && p.type !== "keys"}
                onMouseMove={() => setIndex(i())}
                onClick={() => p.run(item.key)}
              >
                <Show when={search()}>
                  {item.key.startsWith("open:") ? (
                    <FileText size={16} />
                  ) : (
                    <Command size={15} />
                  )}
                </Show>
                <span>{item.label}</span>
                <Show when={p.selected.includes(item.key)}>
                  <Check size={16} />
                </Show>
                <kbd>{item.hint}</kbd>
              </button>
            )}
          </For>
        </div>
        <Show when={p.type !== "keys"}>
          <footer>
            <ArrowUp />
            <ArrowDown /> Navigate <CornerDownLeft /> Select <kbd>esc</kbd>{" "}
            Close
          </footer>
        </Show>
      </div>
    </dialog>
  );
}
