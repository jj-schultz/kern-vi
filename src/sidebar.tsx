import { For, Show, createMemo, createSignal } from "solid-js";
import {
  Folder,
  FolderOpen,
  ChevronDown,
  FileText,
  ListChecks,
  Search,
  SquarePen,
  Settings2,
  PanelLeft,
  Command,
} from "lucide-solid";
import css from "./styles/Sidebar.module.css";
export function base(name: string) {
  return name.split("/").at(-1) ?? "";
}
type Tree = { folders: Map<string, Tree>; files: string[] };
function tree(names: string[]) {
  const root: Tree = { folders: new Map(), files: [] };
  for (const name of names) {
    let node = root;
    for (const dir of name.split("/").slice(0, -1)) {
      if (!node.folders.has(dir))
        node.folders.set(dir, { folders: new Map(), files: [] });
      node = node.folders.get(dir)!;
    }
    node.files.push(name);
  }
  return root;
}
export function Sidebar(p: {
  files: string[];
  active: string;
  root: string;
  open: (n: string) => void;
  run: (action: string) => void;
  status: (n: string) => string;
}) {
  const structure = createMemo(() => tree(p.files));
  const [hidden, setHidden] = createSignal(new Set<string>());
  function toggle(dir: string) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  }
  function Branch(props: { node: Tree; path: string; level: number }) {
    return (
      <>
        <For each={[...props.node.folders]}>
          {([label, node]) => {
            const path = props.path + label + "/";
            return (
              <div class={css.folder}>
                <button
                  aria-expanded={!hidden().has(path)}
                  onClick={() => toggle(path)}
                >
                  <ChevronDown class={css.chevron} size={13} />
                  <Folder size={16} />
                  {label}
                </button>
                <Show when={!hidden().has(path)}>
                  <div class={css.children}>
                    <Branch node={node} path={path} level={props.level + 1} />
                  </div>
                </Show>
              </div>
            );
          }}
        </For>
        <For each={props.node.files}>
          {(name) => (
            <button
              class={css.file}
              title={name}
              aria-current={p.active === name ? "page" : undefined}
              onClick={() => p.open(name)}
            >
              {name.startsWith("Plans/") ? (
                <ListChecks size={16} />
              ) : (
                <FileText size={15} />
              )}
              <span>
                {base(name).slice(0, -3)}
                <span class={css.ext}>.md</span>
              </span>
              {p.status(name)}
            </button>
          )}
        </For>
      </>
    );
  }
  return (
    <aside class={css.sidebar}>
      <div class={css.brand}>
        <img src="/kern.svg" alt="" />
        Kern
        <button
          title="Toggle sidebar  ⌘\"
          aria-label="Toggle sidebar"
          onClick={() => p.run("sidebar")}
        >
          <PanelLeft size={17} />
        </button>
      </div>
      <div class={css.actions}>
        <button onClick={() => p.run("files")}>
          <Search />
          Quick open<kbd>⌘ P</kbd>
        </button>
        <button onClick={() => p.run("new")}>
          <SquarePen />
          New draft<kbd>⌘ N</kbd>
        </button>
      </div>
      <div class={css.label}>
        <span title={p.root}>{base(p.root) || "Notebook"}</span>
        <button
          title="Open folder  ⌥⌘O"
          aria-label="Open folder"
          onClick={() => p.run("pick")}
        >
          <FolderOpen size={16} />
        </button>
      </div>
      <nav aria-label="Files" class={css.tree}>
        <Show
          when={p.files.length}
          fallback={
            <div class={css.empty}>
              No Markdown files yet.
              <button onClick={() => p.run("new")}>Create a draft</button>
            </div>
          }
        >
          <Show when={structure()} keyed>
            {(node) => <Branch node={node} path="" level={0} />}
          </Show>
        </Show>
      </nav>
      <div class={css.foot}>
        <button onClick={() => p.run("commands")}>
          <Command size={16} />
          Commands<kbd>⌘ K</kbd>
        </button>
        <button onClick={() => p.run("settings")}>
          <Settings2 size={16} />
          Preferences<kbd>⌘ ,</kbd>
        </button>
      </div>
    </aside>
  );
}
