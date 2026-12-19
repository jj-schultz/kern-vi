import type { workspace } from "../src/workspace";
const wait = (n: number) => new Promise((r) => setTimeout(r, n));
function assert(ok: unknown, msg: string) {
  if (!ok) throw Error(msg);
}
// Sequential handshakes with the external Bun process. No access to user files.
export async function verify(
  ws: ReturnType<typeof workspace>,
  run: (action: string) => void,
  report: (stage: string, data?: Record<string, unknown>) => Promise<unknown>,
) {
  assert(
    /\/kern-bench-[^/]+$/.test(ws.root()),
    "Disposable test folder required",
  );
  const before = ws.tabs().length;
  await report("route-existing", { name: "plan-03.md" });
  await wait(750);
  assert(
    ws.tabs().length === before && ws.current()?.name === "plan-03.md",
    "duplicate CLI tab",
  );
  run("comment");
  await wait(60);
  const area = document.querySelector<HTMLTextAreaElement>(".review textarea")!;
  area.value = "Confirm this change.";
  area.dispatchEvent(new Event("input", { bubbles: true }));
  document
    .querySelector<HTMLButtonElement>(".composing footer button:last-child")!
    .click();
  await wait(250);
  for (const action of ["Resolve", "Reopen", "Delete comment"]) {
    const item = [
      ...document.querySelectorAll<HTMLButtonElement>(".comment footer button"),
    ].find((el) => el.textContent === action || el.title === action);
    assert(item, "Missing review action " + action);
    item!.click();
    await wait(160);
    if (action === "Resolve")
      document.querySelector<HTMLButtonElement>(".comment-title")?.click();
  }
  await report("route-new", { name: "Fresh note.md" });
  await wait(700);
  assert(
    ws.current()?.fresh && ws.current()?.name === "Fresh note.md",
    "fresh CLI buffer",
  );
  const tests: Record<string, (marker: string) => string> = {
    html: (s) => "<h1>" + s + '</h1><div style="height:4000px"></div>',
    svg: (s) =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="3000"><text y="20">' +
      s +
      "</text></svg>",
    csv: (s) => "name,score\n" + (s + ",42\n").repeat(250),
    json: (s) => JSON.stringify(Array(180).fill(s)),
    diff: (s) =>
      "diff --git a/log b/log\n@@ -1 +1 @@\n-old\n" +
      ("+" + s + "\n").repeat(150),
    patch: (s) =>
      "--- a/test\n+++ b/test\n@@ -1 +1 @@\n-old\n" +
      ("+" + s + "\n").repeat(150),
  };
  for (const [ext, make] of Object.entries(tests)) {
    const name = "live." + ext;
    await report("route-" + ext, { name, content: make("before") });
    await wait(850);
    const d = ws.current()!;
    assert(d.name === name, "CLI " + name);
    const viewer = document.querySelector(".artifact")!;
    const frame = viewer.querySelector("iframe");
    const scroller = [
      ...viewer.querySelectorAll<HTMLElement>("div[tabindex]"),
    ].find((el) => el.scrollHeight > el.clientHeight);
    if (frame) {
      assert(frame.sandbox.value === "allow-scripts", "frame sandbox");
      frame.contentWindow?.postMessage({ type: "restore", y: 260 }, "*");
    } else if (scroller) scroller.scrollTop = 260;
    await wait(180);
    const y = d.readScroll;
    assert(y > 240, "Scroll not observed " + ext + " y=" + y);
    await report("reload-" + ext, { name, content: make("after") });
    await wait(850);
    const live = viewer.querySelector("iframe");
    assert(
      d.text.includes("after") &&
        (live?.srcdoc || viewer.textContent)?.includes("after"),
      "Live " + ext,
    );
    assert(Math.abs(y - d.readScroll) < 2, "Scroll shift " + name);
    if (scroller)
      assert(
        Math.abs(scroller.scrollTop - 260) < 2,
        "Viewport shifted " + name,
      );
    if (frame)
      assert(
        frame !== live && live?.style.visibility === "visible",
        "Frame swap failed",
      );
  }
  await report("route-dir", { name: "." });
  await wait(500);
  assert(ws.files().includes("live.html"), "directory activation");
  // Exercise real dialogs with a fresh draft bound exclusively to this fixture.
  assert(/\/kern-bench-[^/]+$/.test(ws.root()), "Unexpected workspace change");
  run("new");
  await wait(80);
  const fresh = ws.current()!;
  assert(fresh.fresh && fresh.name === "Untitled.md", "new blank draft");
  await report("blank");
  await wait(60);
  run("rename");
  const dialog = document.querySelector<HTMLDialogElement>(
    "dialog.rename:not(.deletion)",
  )!;
  dialog.querySelector("input")!.value = "Accidental draft";
  dialog.querySelector<HTMLButtonElement>('[type="submit"]')!.click();
  await wait(250);
  assert(
    ws.current()?.name === "Accidental draft.md" && !dialog.open,
    "native rename",
  );
  const editor =
    document.querySelector<HTMLTextAreaElement>(".editor textarea")!;
  const type = (text: string) => {
    editor.value = text;
    editor.dispatchEvent(new Event("input", { bubbles: true }));
  };
  type("# Draft\n\nBefore");
  run("save");
  await wait(250);
  run("comment");
  await wait(60);
  const field = document.querySelector<HTMLTextAreaElement>(
    ".composing textarea",
  )!;
  field.value = "Keep me";
  field.dispatchEvent(new Event("input", { bubbles: true }));
  document
    .querySelector<HTMLButtonElement>(".composing footer button:last-child")!
    .click();
  await wait(250);
  run("delete");
  await wait(80);
  const trash = document.querySelector<HTMLDialogElement>("dialog.deletion")!;
  assert(
    trash.open && trash.querySelector("button") === document.activeElement,
    "confirmation defaults to Cancel",
  );
  trash.querySelector("button")!.click();
  await wait(100);
  assert(
    !trash.open && ws.current() === fresh,
    "cancel did not change active document",
  );
  await report("cancelled");
  await wait(100);
  type("# Draft\n\nAfter");
  run("delete");
  await wait(60);
  trash.querySelector<HTMLButtonElement>(".confirm")!.click();
  await wait(300);
  assert(
    !ws.files().includes("Accidental draft.md") && !ws.tabs().includes(fresh),
    "trash left a phantom document",
  );
  await report("trashed");
  await wait(60);
  document.querySelector<HTMLButtonElement>(".toast button")!.click();
  await wait(420);
  assert(
    ws.current()?.name === "Accidental draft.md" &&
      document.querySelector(".comment")?.textContent?.includes("Keep me"),
    "Undo restored notes",
  );
  await report("restored");
  await report("artifacts", { pass: true });
  await wait(150);
}
