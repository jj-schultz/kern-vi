import HighlightWorker from "./highlight.worker?worker&inline";
const loaders = {
  typescript: () => import("@shikijs/langs/typescript"),
  javascript: () => import("@shikijs/langs/javascript"),
  jsx: () => import("@shikijs/langs/jsx"),
  tsx: () => import("@shikijs/langs/tsx"),
  python: () => import("@shikijs/langs/python"),
  rust: () => import("@shikijs/langs/rust"),
  go: () => import("@shikijs/langs/go"),
  diff: () => import("@shikijs/langs/diff"),
  sql: () => import("@shikijs/langs/sql"),
  json: () => import("@shikijs/langs/json"),
  shellscript: () => import("@shikijs/langs/shellscript"),
  css: () => import("@shikijs/langs/css"),
  html: () => import("@shikijs/langs/html"),
  yaml: () => import("@shikijs/langs/yaml"),
  swift: () => import("@shikijs/langs/swift"),
  c: () => import("@shikijs/langs/c"),
  java: () => import("@shikijs/langs/java"),
};
const aliases: Record<string, string> = {
  ts: "typescript",
  js: "javascript",
  py: "python",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  rs: "rust",
  patch: "diff",
  yml: "yaml",
};

import type { Block } from "./markdown";
let worker: Worker | undefined,
  seq = 0;
const cache = new WeakMap<Block, Promise<string[] | undefined>>();
const pending = new Map<number, (lines?: string[]) => void>();
const loaded = new Set<string>();
// Release the grammar VM after leaving the preview. A short grace period avoids
// rebuilding it when switching straight from one article to another.
let users = 0,
  releaseTimer: number;
export function retainWorker() {
  users++;
  window.clearTimeout(releaseTimer);
  return () => {
    if (--users === 0)
      releaseTimer = window.setTimeout(() => {
        worker?.terminate();
        worker = undefined;
        loaded.clear();
        for (const done of pending.values()) done();
        pending.clear();
      }, 750);
  };
}
export async function highlight(b: Block) {
  let task = cache.get(b);
  if (task) return task;
  if (!worker) {
    worker = new HighlightWorker();
    worker.onmessage = ({ data }) => {
      pending.get(data.id)?.(data.lines);
      pending.delete(data.id);
    };
    worker.onerror = () => {
      for (const resolve of pending.values()) resolve();
      pending.clear();
      worker?.terminate();
      worker = undefined;
      loaded.clear();
    };
  }
  const id = ++seq;
  task = new Promise((resolve) => pending.set(id, resolve));
  cache.set(b, task);
  const language = b.lang || "text";
  const lang = (aliases[language] || language) as keyof typeof loaders;
  if (!Object.hasOwn(loaders, lang)) {
    pending.get(id)?.();
    pending.delete(id);
    return task;
  }
  const grammar = loaded.has(lang)
    ? undefined
    : (await loaders[lang]()).default;
  if (!worker || !pending.has(id)) return task;
  worker.postMessage({ id, code: b.code, lang, grammar });
  loaded.add(lang);
  return task;
}
