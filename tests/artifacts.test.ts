import { test, expect } from "bun:test";
import { parseCsv, patches } from "../src/viewers/data";
import { createHash } from "node:crypto";

test("CSV reads BOM, embedded CRLF, escaped quotes, trailing empty cells", () => {
  expect(parseCsv('\uFEFFa,b,c\r\n"one, two","line\r\n""two""",\r\n')).toEqual([
    ["a", "b", "c"],
    ["one, two", 'line\r\n"two"', ""],
  ]);
});
test("patch navigation handles git, plain headers and deleted files", () => {
  expect(
    patches("--- a/a\n+++ b/a\n-old\n+new\n--- a/b\n+++ /dev/null\n-b").map(
      (s) => s.file,
    ),
  ).toEqual(["a", "b"]);
  expect(
    patches("diff --git a/a b/a\n-old\n+new\ndiff --git a/b b/b\n-x\n+y").map(
      (s) => s.file,
    ),
  ).toEqual(["a", "b"]);
});
test("preview bridge digest is in both content security policies", async () => {
  const digest =
    "sha256-" +
    createHash("sha256")
      .update(await Bun.file("src/viewers/bridge.js").text())
      .digest("base64");
  for (const file of ["src/viewers/Frame.tsx", "src-tauri/tauri.conf.json"])
    expect(await Bun.file(file).text()).toContain(digest);
});
