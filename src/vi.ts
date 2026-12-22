import {
  createInitialContext,
  processKeystroke,
  TextBuffer,
  type CursorPosition,
  type VimContext,
} from "@vimee/core";
import { parseVimrc, type ViConfig } from "./vimrc";
type Stroke = { key: string; ctrl: boolean } | { insert: string };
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
    const state = this.modeLabel();
    return this.recording ? state + " REC @" + this.recording.name : state;
  }
  private modeLabel() {
    const c = this.ctx;
    if (c.mode === "insert") return "INSERT";
    if (c.mode === "command-line")
      return (c.commandType ?? "") + c.commandBuffer;
    return [
      c.mode.replace("-", " ").toUpperCase(),
      (c.count || "") + c.pendingChange.join("") + this.awaiting + this.prefix,
    ]
      .filter(Boolean)
      .join(" ");
  }
  get inserting() {
    return this.ctx.mode === "insert";
  }
  reset() {
    this.ctx = createInitialContext(
      { line: 0, col: 0 },
      {
        indentWidth: this.options.shiftwidth || this.options.tabstop,
        indentStyle: this.options.expandtab ? "space" : "tab",
      },
    );
    this.awaiting = "";
    this.cancelPrefix();
    delete this.recording;
    delete this.insertion;
  }

  handles(e: KeyboardEvent, editor: HTMLTextAreaElement) {
    if (
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.key === "Dead" ||
      (e.key === "Tab" &&
        (!this.inserting ||
          e.shiftKey ||
          e.ctrlKey ||
          editor.selectionStart !== editor.selectionEnd)) ||
      ["Shift", "Control", "Meta", "Alt", "CapsLock"].includes(e.key)
    )
      return false;
    if (e.key === "Escape" || (e.ctrlKey && e.key === "[")) return true;
    if (this.inserting) {
      if (e.ctrlKey) return e.key === "w";
      if (e.key === "Tab") return true;
      return (
        this.options.maps.insert.size > 0 &&
        !!this.insertMap(e.key, editor.value, editor.selectionStart)
      );
    }
    return !e.ctrlKey || ["r", "d", "u", "b", "f"].includes(e.key);
  }

  private options = parseVimrc();
  private macros = new Map<string, Stroke[]>();
  private recording?: { name: string; steps: Stroke[] };
  private awaiting = "";
  private last = "";
  private prefix = "";
  private typed = "";
  private typedAt = 0;
  private typedTime = 0;

  configure(config: ViConfig) {
    this.options = config;
    this.reset();
  }

  get pending() {
    return this.prefix;
  }
  cancelPrefix() {
    this.prefix = "";
    this.typed = "";
  }

  // Insert prefixes stay in the native textarea, even on blur or timeout.
  noteInput(e: InputEvent, at: number) {
    const char =
      !e.isComposing && e.inputType === "insertText" && e.data?.length === 1
        ? e.data
        : "";
    const now = performance.now();
    this.typed =
      char && this.typedAt === at - 1 && now - this.typedTime < 700
        ? (this.typed + char).slice(-12)
        : char;
    this.typedAt = at;
    this.typedTime = now;
  }
  private insertMap(key: string, text: string, at: number) {
    const prefix =
      this.typedAt === at && performance.now() - this.typedTime < 700
        ? this.typed
        : "";
    const table = this.options.maps.insert;
    for (let i = 0; i <= prefix.length; i++) {
      const part = prefix.slice(i);
      const keys = table.get(part + key);
      if (keys && text.slice(at - part.length, at) === part)
        return { keys, remove: part.length };
    }
    return;
  }

  key(
    key: string,
    ctrl: boolean,
    text: string,
    range: Range,
    rows: number,
  ): ViResult {
    const start = { text, range, cursor: range.start };
    if (ctrl && key === "[") {
      key = "Escape";
      ctrl = false;
    }
    if (this.inserting && !ctrl && this.options.maps.insert.size) {
      const match = this.insertMap(key, text, range.start);
      if (match) {
        this.typed = "";
        const at = range.start - match.remove;
        const next = text.slice(0, at) + text.slice(range.end);
        return this.sequence(
          match.keys,
          {
            text: next,
            range: { start: at, end: at, direction: "none" },
            cursor: at,
          },
          rows,
        );
      }
    }
    const c = this.ctx;
    if (key === "Escape") this.cancelPrefix();
    if (
      !this.awaiting &&
      c.phase === "idle" &&
      (c.mode === "normal" || c.mode.startsWith("visual"))
    ) {
      const table =
        c.mode === "normal"
          ? this.options.maps.normal
          : this.options.maps.visual;
      if (table.size && !ctrl && key.length === 1) {
        const candidate = this.prefix + key;
        const match = table.get(candidate);
        if (match) {
          this.prefix = "";
          return this.sequence(match, start, rows);
        }
        for (const lhs of table.keys()) {
          if (lhs.startsWith(candidate)) {
            this.prefix = candidate;
            return start;
          }
        }
      }
    }
    if (this.prefix) {
      const first = this.flushPrefix(text, range, rows);
      if (first.command || first.message) return first;
      return this.stroke(key, ctrl, first, rows);
    }
    return this.stroke(key, ctrl, start, rows);
  }

  flushPrefix(text: string, range: Range, rows: number) {
    const keys = Array.from(this.prefix);
    this.prefix = "";
    return this.sequence(keys, { text, range, cursor: range.start }, rows);
  }
  private sequence(keys: string[], result: ViResult, rows: number) {
    for (const key of keys) {
      result = this.stroke(key, false, result, rows);
      if (result.command || result.message) break;
    }
    return result;
  }
  private stroke(
    key: string,
    ctrl: boolean,
    start: ViResult,
    rows: number,
  ): ViResult {
    const c = this.ctx;
    const normal = c.mode === "normal" && c.phase === "idle";
    if (this.awaiting) {
      const action = this.awaiting;
      this.awaiting = "";
      const times = c.count || 1;
      this.ctx = { ...c, count: 0 };
      if (key === "Escape") return start;
      const name = action === "@" && key === "@" ? this.last : key;
      if (ctrl || !/^[a-z]$/.test(name))
        return { ...start, message: "Choose a macro register from a to z." };
      if (action === "q") {
        this.recording = { name, steps: [] };
        return start;
      }
      return this.play(name, times, start, rows);
    }
    if (normal && !ctrl && (key === "q" || key === "@")) {
      if (this.recording) {
        if (key === "@")
          return {
            ...start,
            message: "Finish recording before running a macro.",
          };
        this.macros.set(this.recording.name, this.recording.steps);
        delete this.recording;
      } else this.awaiting = key;
      return start;
    }
    const capture = this.recording;
    const insert = this.insertion;
    const out = this.step(key, ctrl, start.text, start.range, rows);
    if (!capture) return out;
    if (out.command || out.message || capture.steps.length >= 1024) {
      delete this.recording;
      return {
        ...out,
        message:
          capture.steps.length >= 1024
            ? "Recording canceled at 1,024 commands."
            : "Recording canceled. Use editing commands only.",
      };
    }
    if (c.mode === "insert") {
      if (key !== "Escape" || !insert) return out;
      const { at, text: base } = insert;
      const added = start.text.slice(at, start.range.start);
      if (
        start.range.start < at ||
        added.length > 16384 ||
        base.slice(0, at) + added + base.slice(at) !== start.text
      ) {
        delete this.recording;
        return {
          ...out,
          message: "Recording canceled. Keep each insertion together.",
        };
      }
      if (added) capture.steps.push({ insert: added });
    }
    capture.steps.push({ key, ctrl });
    return out;
  }

  // Replay in memory. Commit a single edit only after the full sequence succeeds.
  private play(
    name: string,
    times: number,
    start: ViResult,
    rows: number,
  ): ViResult {
    const steps = this.macros.get(name);
    if (!steps?.length)
      return { ...start, message: "No macro in register " + name + "." };
    if (times * steps.length > 10000)
      return { ...start, message: "Macro exceeds 10,000 steps." };
    const before = this.ctx;
    let out = start;
    const deadline = performance.now() + 500;
    const abort = (message: string) => {
      this.ctx = before;
      delete this.insertion;
      return { ...start, message };
    };
    for (let i = 0; i < times; i++) {
      for (const step of steps) {
        if (
          performance.now() > deadline ||
          out.text.length > start.text.length + 1_000_000
        )
          return abort("Macro stopped at the time or size limit.");
        if ("insert" in step) {
          if (!this.inserting) return abort("Macro could not insert text.");
          const at = out.range.start;
          const cursor = at + step.insert.length;
          out = {
            text: out.text.slice(0, at) + step.insert + out.text.slice(at),
            cursor,
            range: { start: cursor, end: cursor, direction: "none" },
          };
        } else {
          const moving =
            !step.ctrl &&
            this.ctx.mode === "normal" &&
            this.ctx.phase === "idle" &&
            (step.key === "j" || step.key === "k");
          const previous = out.cursor;
          out = this.step(step.key, step.ctrl, out.text, out.range, rows);
          // Stop a counted line transformation at the document boundary.
          if (moving && out.cursor === previous) {
            this.last = name;
            return out;
          }
          if (out.command || out.message)
            return abort(out.message || "Macro stopped.");
        }
      }
      if (this.ctx.mode !== "normal" || this.ctx.phase !== "idle")
        return abort("Macro ended with an incomplete command.");
    }
    this.last = name;
    return out;
  }
  private step(
    key: string,
    ctrl: boolean,
    text: string,
    range: Range,
    rows: number,
  ): ViResult {
    let c = this.ctx;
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
      const keys = simple
        ? Array.from(added).map((ch) => (ch === "\n" ? "Enter" : ch))
        : [];
      c = { ...c, pendingChange: simple ? [...c.pendingChange, ...keys] : [] };
      this.typed = "";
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
    if (key === "Escape" && c.mode === "normal") {
      this.ctx = {
        ...createInitialContext(c.cursor, {
          indentStyle: c.indentStyle,
          indentWidth: c.indentWidth,
        }),
        register: c.register,
        registers: c.registers,
        lastChange: c.lastChange,
        lastSearch: c.lastSearch,
        searchDirection: c.searchDirection,
      };
      result.range = selection(text, this.ctx);
      return result;
    }
    const search =
      c.mode === "command-line" &&
      (c.commandType === "/" || c.commandType === "?") &&
      key === "Enter";
    const repeat =
      c.mode === "normal" &&
      c.phase === "idle" &&
      !ctrl &&
      (key === "n" || key === "N");
    const pattern = search ? c.commandBuffer : c.lastSearch;
    if (
      (search || repeat) &&
      pattern &&
      (!this.options.ignorecase ||
        (this.options.smartcase && /[A-Z]/.test(pattern)))
    ) {
      // Vimee 0.3 always searches without regard to case.
      const forward =
        (c.searchDirection === "forward") !== (repeat && key === "N");
      let found: number | undefined;
      let wrap: number | undefined;
      try {
        for (const m of text.matchAll(new RegExp(pattern, "gm"))) {
          if (forward) {
            wrap ??= m.index;
            if (m.index > range.start) {
              found = m.index;
              break;
            }
          } else {
            wrap = m.index;
            if (m.index < range.start) found = m.index;
          }
        }
      } catch {
        result.message = "Invalid search pattern.";
      }
      found ??= wrap;
      if (found === undefined) result.message ??= "Pattern not found.";
      else {
        result.range = { start: found, end: found, direction: "none" };
        result.cursor = found;
      }
      this.ctx = {
        ...c,
        mode: "normal",
        commandType: null,
        commandBuffer: "",
        lastSearch: pattern,
        count: 0,
        cursor: position(text, result.cursor),
      };
      return result;
    }
    if (c.mode === "insert" && key === "Tab" && this.options.expandtab) {
      const width = this.options.tabstop;
      const line = text.slice(0, range.start).split("\n").at(-1) ?? "";
      const col = line.length - 1 - line.lastIndexOf("\t");
      const spaces = " ".repeat(width - (col % width));
      const cursor = range.start + spaces.length;
      return {
        text: text.slice(0, range.start) + spaces + text.slice(range.end),
        cursor,
        range: { start: cursor, end: cursor, direction: "none" },
      };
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
