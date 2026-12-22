import {
  createInitialContext,
  processKeystroke,
  TextBuffer,
  type CursorPosition,
  type VimContext,
} from "@vimee/core";
import type { Range } from "./format";

function position(text: string, at: number): CursorPosition {
  const prefix = text.slice(0, at);
  return {
    line: prefix.split("\n").length - 1,
    col: prefix.length - prefix.lastIndexOf("\n") - 1,
  };
}

function offset(text: string, pos: CursorPosition) {
  let start = 0;
  for (let line = 0; line < pos.line; line++) {
    const end = text.indexOf("\n", start);
    if (end < 0) return text.length;
    start = end + 1;
  }
  const end = text.indexOf("\n", start);
  return Math.min(start + pos.col, end < 0 ? text.length : end);
}

function selection(text: string, ctx: VimContext): Range {
  const head = offset(text, ctx.cursor);
  if (!ctx.visualAnchor) return { start: head, end: head, direction: "none" };
  const anchor = offset(text, ctx.visualAnchor);
  let start = Math.min(head, anchor);
  let end = Math.max(head, anchor);
  if (ctx.mode === "visual-line") {
    start = text.slice(0, start).lastIndexOf("\n") + 1;
    const newline = text.indexOf("\n", end);
    end = newline < 0 ? text.length : newline;
  }
  return {
    start,
    end: Math.min(text.length, end + 1),
    direction: head < anchor ? "backward" : "forward",
  };
}

export interface ViResult {
  text: string;
  range: Range;
  cursor: number;
  command?: "undo" | "redo" | "save";
  message?: string;
}

// The textarea owns the text. Only command state survives between keystrokes.
export class ViSession {
  private ctx = createInitialContext({ line: 0, col: 0 });
  private insertion?: { text: string; at: number };
  private serial = 0;
  get group() {
    return this.ctx.mode === "insert" ? "vi:" + this.serial : "command";
  }
  get label() {
    const c = this.ctx;
    if (c.mode === "insert") return "INSERT";
    if (c.mode === "command-line")
      return (c.commandType ?? "") + c.commandBuffer;
    return [
      c.mode.replace("-", " ").toUpperCase(),
      (c.count || "") + c.pendingChange.join(""),
    ]
      .filter(Boolean)
      .join(" ");
  }
  get inserting() {
    return this.ctx.mode === "insert";
  }
  reset() {
    this.ctx = createInitialContext({ line: 0, col: 0 });
    delete this.insertion;
  }

  handles(e: KeyboardEvent) {
    if (
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.key === "Dead" ||
      ["Shift", "Control", "Meta", "Alt", "CapsLock", "Tab"].includes(e.key)
    )
      return false;
    if (e.key === "Escape" || (e.ctrlKey && e.key === "[")) return true;
    if (this.inserting) return e.ctrlKey && e.key === "w";
    return !e.ctrlKey || ["r", "d", "u", "b", "f"].includes(e.key);
  }

  key(
    key: string,
    ctrl: boolean,
    text: string,
    range: Range,
    rows: number,
  ): ViResult {
    let c = this.ctx;
    if (ctrl && key === "[") {
      key = "Escape";
      ctrl = false;
    }
    // Native insert mode keeps Kern's Markdown helpers, paste and composition.
    // Capture a contiguous insert for dot repeat without replaying edits on disk.
    if (c.mode === "insert" && key === "Escape" && this.insertion) {
      const { at, text: base } = this.insertion;
      const added = text.slice(at, range.start);
      const simple =
        range.start >= at &&
        added.length < 4096 &&
        !/[\uD800-\uDFFF]/.test(added) &&
        text === base.slice(0, at) + added + base.slice(at);
      const keys = Array.from(added).map((ch) => (ch === "\n" ? "Enter" : ch));
      c = { ...c, pendingChange: simple ? [...c.pendingChange, ...keys] : [] };
      delete this.insertion;
    }
    if (!c.visualAnchor) c = { ...c, cursor: position(text, range.start) };
    const result: ViResult = { text, range, cursor: range.start };
    if (
      c.mode === "normal" &&
      c.phase === "idle" &&
      ((!ctrl && key === "u") || (ctrl && key === "r"))
    ) {
      this.ctx = { ...c, count: 0 };
      result.command = ctrl ? "redo" : "undo";
      return result;
    }
    if (
      c.mode === "command-line" &&
      c.commandType === ":" &&
      key === "Enter" &&
      !/^(w|[1-9]\d*|noh|nohlsearch)$/.test(c.commandBuffer.trim())
    ) {
      result.message = "Unsupported command. Use :w to save or ⌘W to close.";
      key = "Escape";
    }
    // Don't let a stale prefix act on another document, or start macro recording.
    if (
      (key === "Escape" && c.mode === "normal") ||
      (c.mode === "normal" &&
        c.phase === "idle" &&
        (key === "q" || key === "@"))
    ) {
      this.ctx = {
        ...createInitialContext(c.cursor),
        register: c.register,
        registers: c.registers,
        lastChange: c.lastChange,
        lastSearch: c.lastSearch,
        searchDirection: c.searchDirection,
      };
      if (key !== "Escape")
        result.message = "Macros are unavailable in this prototype.";
      result.range = selection(text, this.ctx);
      return result;
    }
    const buffer = new TextBuffer(text);
    const { newCtx, actions } = processKeystroke(
      key,
      { ...c, viewportHeight: rows },
      buffer,
      ctrl,
    );
    if (newCtx.count > 999) {
      this.reset();
      result.message = "Count limited to 999.";
      return result;
    }
    for (const action of actions) {
      if (action.type === "content-change") result.text = action.content;
      if (action.type === "save") result.command = "save";
      if (action.type === "status-message" && action.message)
        result.message = action.message;
      if (action.type === "scroll") {
        const delta = Math.max(1, Math.floor(rows * action.amount));
        const line = Math.max(
          0,
          Math.min(
            buffer.getLineCount() - 1,
            c.cursor.line + (action.direction === "up" ? -delta : delta),
          ),
        );
        newCtx.cursor = {
          line,
          col: Math.min(
            c.cursor.col,
            Math.max(0, buffer.getLineLength(line) - 1),
          ),
        };
      }
    }
    if (result.text !== text && /[\uD800-\uDFFF]/u.test(result.text)) {
      this.reset();
      return {
        text,
        range,
        cursor: range.start,
        message: "Use Insert mode to edit this character.",
      };
    }
    this.ctx = newCtx;
    result.cursor = offset(result.text, newCtx.cursor);
    result.range = selection(result.text, newCtx);
    if (newCtx.mode === "insert" && c.mode !== "insert") {
      this.serial++;
      this.insertion = { text: result.text, at: result.cursor };
    }
    return result;
  }
}
