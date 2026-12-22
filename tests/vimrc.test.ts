import { expect, test } from "bun:test";
import { parseVimrc } from "../src/vimrc";
import { ViSession, type ViResult } from "../src/vi";

function configured(text: string, settings: string) {
  const vi = new ViSession();
  vi.configure(parseVimrc(settings));
  let state: ViResult = {
    text,
    range: { start: 0, end: 0, direction: "none" },
    cursor: 0,
  };
  return (...keys: string[]) => {
    for (const k of keys) state = vi.key(k, false, state.text, state.range, 10);
    return state;
  };
}
test("accept only simple settings and nonrecursive key mappings", () => {
  const cfg = parseVimrc(
    [
      '" skip comments',
      'set ic scs ts=4 sw=3 noet " test',
      "set ts=999",
      "nnoremap Y y$",
      "inoremap jk <Esc>",
      "nnoremap <expr> d Delete()",
      "source x",
      "call plug#begin()",
      "Plug abc",
      "if cond",
      "set noic",
      "endif",
      "set noic | !touch bad",
      "nnoremap K :!ls<CR>",
      "set et nonumber",
    ].join("\n"),
  );
  expect(cfg).toMatchObject({
    ignorecase: true,
    smartcase: true,
    expandtab: true,
    tabstop: 4,
    shiftwidth: 3,
  });
  expect(cfg.skipped).toEqual([3, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  expect(cfg.maps.normal.get("Y")).toEqual(["y", "$"]);
  expect(cfg.maps.insert.get("jk")).toEqual(["Escape"]);
});
test("smartcase works for initial and repeated searches", () => {
  const run = configured("x cat Cat cat Cat", "set ignorecase smartcase");
  expect(run(...Array.from("/Cat"), "Enter").cursor).toBe(6);
  expect(run("n").cursor).toBe(14);
  expect(run("N").cursor).toBe(6);
  expect(run(...Array.from("?cat"), "Enter").cursor).toBe(2);
  expect(
    configured("x CAT cat", "set noic")(...Array.from("/cat"), "Enter").cursor,
  ).toBe(6);
});
test("normal, visual and nonrecursive mappings and indent options", () => {
  const run = configured(
    "one\ntwo",
    "set ts=4 sw=3 et\nnnoremap H gg\nnnoremap gg G\nxnoremap X d",
  );
  expect(run("G", "H").cursor).toBe(0);
  expect(run("g", "g").cursor).toBe(4);
  expect(run(">", ">").text).toBe("one\n   two");
  expect(run("0", "v", "l", "X").text).toBe("one\n two");
  expect(configured("sample", "set noexpandtab")(">", ">").text).toBe(
    "\tsample",
  );
});
test("Y y$ yanks to the end of the line", () => {
  const run = configured("abc\nxyz", "nnoremap Y y$");
  expect(run("l", "Y", "j", "p").text).toBe("abc\nxybcz");
});

test("Tab in Insert uses tab stops and leaves the text before the cursor alone", () => {
  expect(configured("abc", "set ts=4 sw=2 et")("l", "i", "Tab").text).toBe(
    "a   bc",
  );
  expect(configured("abc", "set ts=4 noet")("l", "i", "Tab").text).toBe(
    "a\tbc",
  );
});
