import { required } from "./lib/assert";
export const modes = ["Write", "Split", "Read"] as const;
export type Mode = (typeof modes)[number];
export const shortcuts: Record<string, [string, string]> = {
  delete: ["Delete file…", "⇧⌘⌫"],
  reopen: ["Reopen closed tab", "⇧⌘T"],
  close: ["Close tab", "⌘W"],
  prev: ["Previous tab", "⇧⌘["],
  next: ["Next tab", "⇧⌘]"],
  comment: ["Add review comment", "⇧⌘M"],
  commands: ["Command palette", "⌘K"],
  files: ["Quick open", "⌘P"],
  new: ["New draft", "⌘N"],
  file: ["Open file", "⌘O"],
  pick: ["Open folder", "⌥⌘O"],
  save: ["Save draft", "⌘S"],
  rename: ["Rename file", "⇧⌘R"],
  sidebar: ["Toggle sidebar", "⌘\\"],
  mode: ["Cycle view", "⌘E"],
  outline: ["Toggle outline", "⇧⌘O"],
  focus: ["Toggle focus mode", "⇧⌘F"],
  theme: ["Toggle light / dark", "⇧⌘D"],
  copy: ["Copy as…", "⇧⌘C"],
  settings: ["Preferences", "⌘,"],
  keys: ["Keyboard shortcuts", "⌘/"],
};
export function shortcut(e: KeyboardEvent) {
  if (!(e.metaKey || e.ctrlKey) || e.isComposing) return;
  if (e.ctrlKey && e.key === "Tab") return e.shiftKey ? "prev" : "next";
  if (e.shiftKey && e.code.startsWith("Bracket"))
    return e.code === "BracketLeft" ? "prev" : "next";
  if (e.shiftKey && e.key === "Backspace") return "delete";
  const key = e.code.startsWith("Key") ? e.code.slice(3) : e.key.toUpperCase();
  const combo = (e.altKey ? "⌥" : "") + (e.shiftKey ? "⇧" : "") + "⌘" + key;
  return Object.keys(shortcuts).find(
    (k) => required(shortcuts[k], "shortcuts[k]")[1] === combo,
  );
}
export function score(item: string, search: string) {
  const haystack = item.toLowerCase();
  let pos = -1,
    total = 0;
  for (const c of search.trim().toLowerCase()) {
    const next = haystack.indexOf(c, pos + 1);
    if (next < 0) return -1;
    total += next - pos === 1 ? 10 : 1;
    pos = next;
  }
  return total;
}
