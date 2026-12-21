import { expect, test } from "bun:test";
import { shortcut, shortcuts } from "../src/actions";

test("new drafts have no predefined-template action or shortcut", () => {
  expect(Object.keys(shortcuts)).not.toContain("templates");
  expect(
    Object.values(shortcuts).some(([label]) => /template/i.test(label)),
  ).toBe(false);
  const event = {
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    code: "KeyN",
    key: "n",
  };
  expect(shortcut(event as KeyboardEvent)).toBe("new");
  expect(
    shortcut({ ...event, shiftKey: true } as KeyboardEvent),
  ).toBeUndefined();
});
