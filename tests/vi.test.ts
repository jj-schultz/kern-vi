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
