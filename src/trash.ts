import { invoke, isTauri } from "@tauri-apps/api/core";
export type Deleted = { root?: string; id: string; name: string; time: number };
type Stored = Deleted & { text: string; comments: string | null };
const prefix = "trash:";
export async function archive(
  root: string,
  name: string,
  expected: string,
  actual?: string,
): Promise<Deleted> {
  if (isTauri()) return invoke("trash_file", { root, name, expected });
  if (actual !== expected) throw "conflict";
  const item: Stored = {
    id: crypto.randomUUID(),
    name,
    time: Date.now(),
    text: expected,
    comments: localStorage.getItem("review:" + name),
  };
  // Reserve the recovery copy before removing anything from browser storage.
  localStorage.setItem(prefix + item.id, JSON.stringify(item));
  localStorage.setItem("hidden:" + name, "1");
  localStorage.removeItem("md:" + name);
  localStorage.removeItem("review:" + name);
  return item;
}
export async function deleted(root: string): Promise<Deleted[]> {
  if (isTauri()) return invoke("trash_entries", { root });
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .map((key) => JSON.parse(localStorage.getItem(key)!))
    .sort((a, b) => b.time - a.time);
}
export async function restore(root: string, id: string): Promise<string> {
  if (isTauri()) return invoke("restore_file", { root, id });
  const raw = localStorage.getItem(prefix + id);
  if (!raw) throw Error("This file is no longer in Trash.");
  const { name, text, comments }: Stored = JSON.parse(raw);
  if (
    localStorage.getItem("md:" + name) !== null ||
    localStorage.getItem("review:" + name) !== null
  )
    throw Error("The original name is in use. Rename that file first.");
  localStorage.setItem("md:" + name, text);
  if (comments !== null) localStorage.setItem("review:" + name, comments);
  localStorage.removeItem("hidden:" + name);
  localStorage.removeItem(prefix + id);
  return name;
}
