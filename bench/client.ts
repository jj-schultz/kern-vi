import { invoke } from "@tauri-apps/api/core";
import type { workspace } from "../src/workspace";
import type { Mode } from "../src/actions";
const wait = (n: number) => new Promise((r) => setTimeout(r, n));
const frame = () =>
  new Promise<number>((r) => requestAnimationFrame(() => r(performance.now())));
const report = (stage: string, data: Record<string, unknown> = {}) =>
  invoke("report", { data: { stage, ...data } });
export async function start(
  ws: ReturnType<typeof workspace>,
  run: (a: string) => void,
  change: (m: Mode) => void,
  verifyOnly: boolean,
) {
  const editor = document.querySelector("textarea")!;
  const reader = document.querySelector<HTMLElement>(".reader")!;
  const pane = document.querySelector<HTMLElement>(".editor")!;
  if(!ws.root()&&ws.current()?.name==="plan-02.md")await ws.folder("fixture-folder");
  const files = ws.files();
  if (
    !/\/kern-bench-[^/]+$/.test(ws.root()) ||
    ws.current()?.name !== "plan-02.md" ||
    files.length !== 20 ||
    editor.value.trim().split(/\s+/).length !== 10000
  )
    throw Error("fixture not loaded");
  if (verifyOnly) {
    for (const name of files) await ws.open(name);
    change("Read");
    const test = await import("./native");
    await test.verify(ws, run, report);
    await invoke("finish");
    return;
  }
  await document.fonts.ready;
  await frame();
  change("Read");
  document.querySelector("figure")!.scrollIntoView();
  await wait(1200);
  await report("one", {
    cards: document.querySelectorAll("figure").length,
    highlighted: !!document.querySelector("code span[style]"),
  });
  change("Write");
  await frame();
  const keys: number[] = [];
  for (let i = 0; i < 100; i++) {
    await wait(17 + (i % 17));
    const t = performance.now();
    editor.dispatchEvent(
      new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true }),
    );
    if (!document.execCommand("insertText", false, "a"))
      throw Error("edit rejected");
    keys.push((await frame()) - t);
  }
  await wait(150);
  run("save");
  await wait(250);
  await report("keys", { keys });
  for (const name of files) await ws.open(name);
  const restore: number[] = [];
  const positions = ws
    .tabs()
    .map((d) => [d.name, d.caret, d.scroll, d.readScroll]);
  let totalTime = 0;
  for (let i = 0; i < 100; i++) {
    const t = performance.now();
    await ws.open(files[i % 20]);
    const duration = performance.now() - t;
    restore.push(duration);
    totalTime += duration;
    if (i % 5 === 0) await frame();
  }
  await report("twenty", {
    restore,
    mean: totalTime / restore.length,
    positions,
  });
  change("Split");
  await wait(400);
  const frameTimes: number[] = [];
  for (let i = 0; i < 32; i++) frameTimes.push(await frame());
  const stress = async (resize: boolean) => {
    const times = [await frame()];
    const height = reader.scrollHeight - reader.clientHeight;
    for (let i = 0; i < 120; i++) {
      if (resize)
        pane.style.setProperty("width", 50 + Math.sin(i / 17) * 16 + "%");
      else reader.scrollTop = (height * i) / 119;
      times.push(await frame());
    }
    return times;
  };
  const scroll = await stress(false);
  document.querySelector<HTMLElement>(".divider")!.focus();
  await frame();
  await frame();
  const resize = await stress(true);
  await report("stress", { frameTimes, scroll, resize });
  await wait(250);
  // The runner replaces a file via rename, in the same way as an agent.
  change("Read");
  await ws.open(files[1]);
  await frame();
  reader.scrollTop = 2100;
  await frame();
  const anchor = document.querySelectorAll("article h2")[2];
  const top = anchor.getBoundingClientRect().top;
  await report("replace");
  await wait(1500);
  const live = document.querySelector<HTMLInputElement>("article input");
  const shift = Math.abs(anchor.getBoundingClientRect().top - top);
  const stable = anchor.isConnected && shift < 2;
  live?.click();
  await wait(400);
  await report("checkbox", { reloaded: !!live, stable, shift });
  const doc = ws.current()!;
  const mine = doc.text + "\nLocal edit";
  ws.edit(doc, mine);
  await report("external");
  await wait(1500);
  await report("done", { conflict: doc.conflict && doc.text === mine });
  // Keep all animation-frame measurements together. A covered WebView may
  // suspend rAF when it has been idle, so sample quiescence last.
  await ws.open(files[4]);
  change("Write");
  editor.dispatchEvent(
    new KeyboardEvent("keydown", { key: "b", code: "KeyB", bubbles: true }),
  );
  if (!document.execCommand("insertText", false, "b"))
    throw Error("idle edit rejected");
  await wait(3050);
  await report("idle");
  await wait(5000);
  await report("end");
  change("Read");
  const test = await import("./native");
  await test.verify(ws, run, report);
  await invoke("finish");
}
