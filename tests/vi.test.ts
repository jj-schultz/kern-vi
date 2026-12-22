import { expect, test } from "bun:test";
import { ViSession, type ViResult } from "../src/vi";
import { historyEdit, record } from "../src/history";
import type { Draft } from "../src/workspace";

function documentKeys(text: string) {
  const vi = new ViSession();
  let state: ViResult = {
    text,
    range: { start: 0, end: 0, direction: "none" },
    cursor: 0,
  };
  function press(...keys: string[]) {
    for (const key of keys)
      state = vi.key(
        key.replace(/^Ctrl-/, ""),
        key.startsWith("Ctrl-"),
        state.text,
        state.range,
        8,
      );
    return state;
  }
  return { vi, press };
}

test("move, yank, paste and delete whole lines", () => {
  const { press } = documentKeys("one\ntwo\nthree");
  expect(press("j", "y", "y", "p").text).toBe("one\ntwo\ntwo\nthree");
  expect(press("g", "g", "2", "d", "d").text).toBe("two\nthree");
  expect(press("G", "$").cursor).toBe(8);
});
test("visual ranges include the head in either direction", () => {
  const { press } = documentKeys("abc\ndef\nghi");
  expect(press("l", "l", "v", "h").range).toEqual({
    start: 1,
    end: 3,
    direction: "backward",
  });
  expect(press("Escape", "g", "g", "V", "j").range).toMatchObject({
    start: 0,
    end: 8,
  });
});
test("search, next match, explicit save and no forced quit", () => {
  const { press } = documentKeys("abc\ncat\ncat");
  expect(press("/", "c", "a", "t", "Enter").cursor).toBe(4);
  expect(press("n").cursor).toBe(8);
  expect(press(":", "w", "Enter").command).toBe("save");
  expect(press(":", "q", "!", "Enter").message).toContain("Unsupported");
});
test("Kern handles undo and redo. Reload clears a pending operator", () => {
  const { vi, press } = documentKeys("old text");
  expect(press("u").command).toBe("undo");
  expect(press("Ctrl-r").command).toBe("redo");
  press("d");
  vi.reset();
  const result = vi.key(
    "w",
    false,
    "new contents",
    { start: 0, end: 0, direction: "none" },
    20,
  );
  expect(result.text).toBe("new contents");
  expect(result.cursor).toBe(4);
});
test("change plus native typing is one undo step across autosaves", () => {
  const { vi, press } = documentKeys("old name");
  const draft = { text: "old name" } as Draft;
  const start = { start: 0, end: 0, direction: "none" as const };
  const change = press("c", "i", "w");
  expect(change.text).toBe(" name");
  record(draft, change.text, start, change.range, vi.group);
  draft.text = change.text;
  for (const word of ["ne", "new"]) {
    const next = word + " name";
    record(
      draft,
      next,
      start,
      { ...start, start: word.length, end: word.length },
      vi.group,
    );
    draft.text = next;
  }
  const escape = vi.key(
    "Escape",
    false,
    draft.text,
    { ...start, start: 3, end: 3 },
    20,
  );
  expect(
    vi.key(".", false, draft.text, { ...start, start: 4, end: 4 }, 20).text,
  ).toBe("new new");
  expect(escape.cursor).toBe(2);
  expect(historyEdit(draft, false)).toMatchObject({
    from: 0,
    to: 3,
    value: "old",
  });
  expect(historyEdit(draft, false)).toBeUndefined();
  expect(historyEdit(draft, true)?.value).toBe("new");
});

test("record, count, repeat and keep completed macros across tab changes", () => {
  const { vi, press } = documentKeys("one\ntwo\nthree\nfour\nfive");
  press("q", "a", "I");
  expect(vi.label).toContain("REC @a");
  expect(press("-", " ", "Escape", "j", "q").text).toBe(
    "- one\ntwo\nthree\nfour\nfive",
  );
  expect(vi.label).toBe("NORMAL");
  expect(press("2", "@", "a").text).toBe("- one\n- two\n- three\nfour\nfive");
  vi.reset();
  expect(press("@", "@").text).toBe("- one\n- two\n- three\n- four\nfive");
  expect(press("@", "b").message).toContain("No macro");
});
test("a failed search cancels the entire replay", () => {
  const { press } = documentKeys("abc xyz");
  press(...Array.from("qax/xyz"), "Enter", "q", "g", "g");
  const first = press();
  const result = press("5", "@", "a");
  expect(result.message).toContain("not found");
  expect(result.text).toBe(first.text);
  expect(result.range).toEqual(first.range);
});
test("a register prompt cancels on Escape and a reload discards unfinished recordings", () => {
  const { vi, press } = documentKeys("abc");
  press("q", "Escape", "q", "a", "x");
  vi.reset();
  expect(press("@", "a").message).toContain("No macro");
  expect(press("q", "x", "i", "q", "Escape", "q", "@", "x").text).toBe("qqbc");
});
test("playback rejects excessive counts before editing", () => {
  const { press } = documentKeys("12345678901234567890");
  const first = press("q", "a", ...Array.from("llllllllllll"), "x", "q");
  expect(press("9", "9", "9", "@", "a").message).toContain("steps");
  expect(press().text).toBe(first.text);
});

test("a counted line macro stops at the bottom of the document", () => {
  const { press } = documentKeys("abc\ndef\nghi");
  expect(
    press("q", "a", "I", "-", " ", "Escape", "j", "q", "1", "0", "@", "a").text,
  ).toBe("- abc\n- def\n- ghi");
});
