import { strict as assert } from "node:assert";
import { chromium } from "playwright-core";
import { preview } from "vite";

const server = await preview({
  preview: { host: "127.0.0.1", port: 4178, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const keys = page.keyboard;
  const field = page.getByRole("textbox", { name: "Markdown editor" });
  const mode = page.locator(".vi-mode");
  const source = "Old title\nSecond line\nThird";
  await page.addInitScript((content) => {
    localStorage.setItem("md:Sample.md", content);
    localStorage.setItem("md:Other.md", "Other file");
    localStorage.setItem("last:Notebook", "Sample.md");
    localStorage.setItem("mode", "Write");
    localStorage.setItem("vi", "true");
  }, source);
  await page.goto("http://127.0.0.1:4178/");
  await field.focus();
  assert.equal(await mode.innerText(), "NORMAL");
  await keys.type("ggciw");
  assert.equal(await mode.innerText(), "INSERT");
  await keys.type("New");
  await keys.press("Escape");
  assert.equal(await field.inputValue(), "New title\nSecond line\nThird");
  await keys.press("u");
  assert.equal(await field.inputValue(), source);
  await keys.press("Control+r");
  assert.match(await field.inputValue(), /^New title/);
  await keys.type("/Second");
  assert.equal(await mode.innerText(), "/Second");
  await keys.press("Enter");
  await keys.type("dd");
  assert.equal(await field.inputValue(), "New title\nThird");
  await keys.type(":w");
  await keys.press("Enter");
  await page.waitForFunction(
    () => localStorage.getItem("md:Sample.md") === "New title\nThird",
  );
  await keys.press("Meta+e");
  await page.locator('[data-mode="Split"]').waitFor();
  await field.focus();
  await keys.type("ggvll");
  assert.equal(
    await field.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
    "New",
  );
  await keys.press("Meta+Shift+m");
  const comment = page.locator(".review textarea");
  await comment.waitFor();
  await keys.type("dd is just text");
  assert.equal(await comment.inputValue(), "dd is just text");
  await keys.press("Escape");
  await field.focus();
  await keys.press("Escape");
  await keys.type("d");
  await keys.press("Meta+p");
  await keys.insertText("Other.md");
  await keys.press("Enter");
  await page.waitForFunction(
    () => document.querySelector("textarea")?.value === "Other file",
  );
  await field.focus();
  await keys.press("w");
  assert.equal(await field.inputValue(), "Other file");
  await mode.click();
  assert.equal(await mode.innerText(), "Vi off");
  await keys.type("jj");
  assert.match(await field.inputValue(), /jj/);
  assert.deepEqual(errors, []);
  console.log(
    "Vi editing, undo, redo, search, save, Split, review comments, tab change and toggle passed",
  );
} finally {
  await browser.close();
  server.httpServer?.close();
}
