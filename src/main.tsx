import { render } from "solid-js/web";
import {
  createSignal,
  createMemo,
  For,
  Show,
  onMount,
  onCleanup,
} from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  PanelLeft,
  ChevronRight,
  ChevronDown,
  Copy,
  Columns2,
  BookOpen,
  PenLine,
  List,
  Sun,
  Moon,
  Scan,
  Check,
  FolderOpen,
  Ellipsis,
  Radio,
  Type,
  X,
} from "lucide-solid";
import { loadImages } from "./images";
import { workspace, native, type Draft } from "./workspace";
import { parseDocument, toggleTask, blank, type Block } from "./markdown";
import { exportDoc, type Format } from "./clipboard";
import { shortcut, modes, templates, type Mode } from "./actions";
import { Sidebar, base } from "./sidebar";
import { Palette } from "./Palette";
import Card from "./Card";
import { editKey } from "./edit";
import "./styles/app.css";
import "./styles/article.css";

function App() {
  const benchmarking = import.meta.env.VITE_BENCH === "1";
  const [mode, setMode] = createSignal<Mode>(
    benchmarking ? "Write" : (localStorage.getItem("mode") as Mode) || "Read",
  );
  const [view, setView] = createSignal(blank());
  const [sidebar, setSidebar] = createSignal(
    localStorage.getItem("sidebar") !== "false",
  );
  const [outlineSetting, setOutline] = createSignal(
    !benchmarking && localStorage.getItem("outline") !== "false",
  );
  const [width, setWidth] = createSignal(window.innerWidth);
  const wide = () =>
    width() - (sidebar() ? (width() <= 1100 ? 220 : 246) : 0) >= 950;
  const [floating, setFloating] = createSignal(false);
  const outline = () =>
    floating() || (wide() && outlineSetting() && mode() !== "Split");
  const [focus, setFocus] = createSignal(false);
  const [face, setFace] = createSignal(localStorage.getItem("face") || "serif");
  const [modal, setModal] = createSignal("");
  const [menu, setMenu] = createSignal("");
  const [toast, setToast] = createSignal("");
  const [words, setWords] = createSignal(0);
  const [chars, setChars] = createSignal(0);
  const [folded, setFolded] = createSignal(new Set<Block>());
  const [activeHeading, setActiveHeading] = createSignal<Block>();
  const [paragraph, setParagraph] = createSignal<Block>();
  const [dark, setDark] = createSignal(false);
  const [empty, setEmpty] = createSignal(false);
  let renameDialog!: HTMLDialogElement, filename!: HTMLInputElement;
  let editor!: HTMLTextAreaElement,
    reader!: HTMLDivElement,
    article!: HTMLElement,
    mirror!: HTMLDivElement,
    stage!: HTMLDivElement;
  let toastTimer: number,
    defer: number,
    selectionFrame = 0,
    scrollFrame = 0,
    inputPending = false;
  const notice = (s: string) => {
    setToast(s);
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => setToast(""), 2700);
  };
  const ws = workspace(notice, display, leaving);
  const current = ws.current;
  const name = () => current()?.name ?? "";
  const headings = createMemo(() => view().blocks.filter((b) => b.heading));
  const visible = createMemo(() => {
    const hidden = folded();
    let hide = false;
    return view().blocks.filter((b) => {
      if (b.depth && b.depth <= 2) {
        hide = b.depth === 2 && hidden.has(b);
        return true;
      }
      return !hide;
    });
  });
  const nodes = new Map<Block, HTMLElement>();
  const saveState = createMemo(() => {
    ws.version();
    const d = current();
    return !d
      ? ""
      : d.conflict
        ? "Disk changed"
        : d.error
          ? "Save failed"
          : d.saving
            ? "Saving…"
            : ws.dirty(d)
              ? "Unsaved"
              : native
                ? "Saved"
                : "In browser";
  });
  function leaving(d: Draft) {
    flushInput();
    d.caret = editor.selectionStart;
  }
  function display(d: Draft, live: boolean) {
    const pos = live ? editor.selectionStart : d.caret,
      y = live ? editor.scrollTop : d.scroll;
    if (!live) {
      nodes.clear();
      setView(blank());
      setFolded(new Set<Block>());
      setActiveHeading(undefined);
      setParagraph(undefined);
    }
    editor.value = d.text;
    editor.setSelectionRange(pos, pos);
    if (y) editor.scrollTop = y;
    if (!live && mode() !== "Write") reader.scrollTop = 0;
    update(d, live);
    if (!live) {
      if (d.readScroll) reader.scrollTop = d.readScroll;
      focusPane();
    }
  }
  function anchor() {
    const top = reader.getBoundingClientRect().top;
    const els = article.children;
    let lo = 0,
      hi = els.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (els[mid].getBoundingClientRect().bottom <= top) lo = mid + 1;
      else hi = mid;
    }
    const el = els[lo];
    if (!el) return;
    return {
      el,
      prev: els[lo - 1],
      top: el.getBoundingClientRect().top,

      y: reader.scrollTop,
    };
  }
  const counts = new WeakMap<Draft, { source: string; count: number }>();
  function update(d: Draft, live = false) {
    const text = d.text;
    if (mode() === "Write" && outline()) {
      if (view().source !== text) {
        // In the editor, only the outline consumes parsed data. Don't build
        // HTML, checklist metadata or code bodies for an invisible preview.
        setView(
          parseDocument(text, view(), (raw) => {
            const h = raw.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
            return {
              raw,
              html: "",
              depth: h?.[1].length,
              heading: h?.[2].replace(/[*_`]/g, ""),
            };
          }),
        );
      }
    } else if (mode() === "Write" && !outline()) {
      if (view().blocks.length) setView(blank());
    } else if (view().source !== text) {
      const previous = view();
      const point = live && reader.scrollTop ? anchor() : undefined;
      const next = parseDocument(text, previous);
      if (folded().size)
        setFolded(new Set([...folded()].filter((b) => next.offsets.has(b))));
      setView(next);
      if (point) {
        if (point.el.isConnected)
          reader.scrollTop += point.el.getBoundingClientRect().top - point.top;
        else if (point.prev?.isConnected && point.prev.nextElementSibling)
          reader.scrollTop +=
            point.prev.nextElementSibling.getBoundingClientRect().top -
            point.top;
        else reader.scrollTop = point.y;
      }
      if (live && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        for (const b of next.blocks)
          if (!previous.offsets.has(b))
            nodes.get(b)?.animate(
              [
                {
                  background:
                    "color-mix(in srgb, var(--accent) 15%, transparent)",
                },
                { background: "transparent" },
              ],
              { duration: 950 },
            );
      }
    }
    let stats = counts.get(d);
    if (stats?.source !== text) {
      stats = {
        source: text,
        count: text.trim() ? text.trim().split(/\s+/).length : 0,
      };
      counts.set(d, stats);
    }
    setChars(text.length);
    setWords(stats.count);
    setEmpty(!text.trim());
    trackSelection();
    trackHeading();
  }
  function flushInput() {
    clearTimeout(defer);
    if (!inputPending) return;
    inputPending = false;
    const d = current();
    if (!d) return;
    d.pending = false;
    ws.edit(
      d,
      d.base?.includes("\r\n")
        ? editor.value.replaceAll("\n", "\r\n")
        : editor.value,
    );
    update(d);
  }
  function input() {
    const d = current();
    if (d) {
      d.revision++;
      d.pending = true;
    }
    inputPending = true;
    clearTimeout(defer);
    defer = window.setTimeout(flushInput, 36);
  }
  function focusPane() {
    if (modal() || menu()) return;
    if (mode() !== "Read") {
      if (document.activeElement !== editor)
        editor.focus({ preventScroll: true });
    } else reader.focus({ preventScroll: true });
  }
  function trackHeading() {
    if (scrollFrame || mode() === "Write") return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      const edge = reader.getBoundingClientRect().top + 110;
      if (focus() && mode() === "Read") {
        const box = reader.getBoundingClientRect();
        const element = document
          .elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height * 0.38,
          )
          ?.closest(".block");
        if (element) {
          for (const [b, el] of nodes)
            if (el === element) {
              setParagraph(b);
              break;
            }
        }
      }
      let active: Block | undefined =
        headings().find((b) => b.depth === 2) ?? headings()[0];
      for (const b of headings()) {
        if (b.depth === 1) continue;
        const el = nodes.get(b);
        if (el && el.getBoundingClientRect().top <= edge) active = b;
      }
      if (
        reader.scrollTop > 0 &&
        reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 2
      )
        active = headings()
          .filter((b) => nodes.has(b))
          .at(-1);
      setActiveHeading(active);
    });
  }
  function trackSelection() {
    if (selectionFrame || mode() === "Read") return;
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = 0;
      const start = editor.selectionStart;
      let active: Block | undefined;
      for (const b of view().blocks) {
        if (view().offsets.get(b)! > start) break;
        active = b;
        if (b.heading) setActiveHeading(b);
      }
      if (!focus()) return;
      setParagraph(active);
      const text = editor.value;
      const a = text.lastIndexOf("\n\n", Math.max(0, start - 2)) + 2;
      const end = text.indexOf("\n\n", start);
      mirror.textContent = text.slice(0, a === 1 ? 0 : a);
      const span = document.createElement("span");
      span.textContent =
        text.slice(a === 1 ? 0 : a, end === -1 ? text.length : end) || "\u200b";
      mirror.append(span);
      const y = span.offsetTop - editor.scrollTop;
      editor.style.setProperty("--start", y + "px");
      editor.style.setProperty("--end", y + span.offsetHeight + "px");
    });
  }
  function jump(b: Block) {
    if (mode() === "Write") {
      const at = view().offsets.get(b)!;
      editor.setSelectionRange(at, at);
      mirror.textContent = editor.value.slice(0, at);
      const marker = document.createElement("span");
      marker.textContent = "\u200b";
      mirror.append(marker);
      editor.scrollTop = marker.offsetTop - 48;
      setFloating(false);
      focusPane();
      return;
    }
    if (!nodes.has(b)) setFolded(new Set<Block>());
    nodes.get(b)?.scrollIntoView({ block: "start", behavior: "instant" });
    setActiveHeading(b);
    setParagraph(b);
    setFloating(false);
    focusPane();
  }
  function changeMode(m: Mode) {
    flushInput();
    const old = mode();
    const d = current();
    const ratio =
      editor.scrollTop / Math.max(1, editor.scrollHeight - editor.clientHeight);
    setFloating(false);
    if (old !== m && (m === "Write" || old === "Write")) {
      setView(blank());
      setFolded(new Set<Block>());
      setParagraph(undefined);
      setActiveHeading(undefined);
    }
    setMode(m);
    if (!benchmarking) localStorage.setItem("mode", m);
    if (d) update(d);
    if (old === "Write" && m !== "Write")
      reader.scrollTop = ratio * (reader.scrollHeight - reader.clientHeight);
    if (m === "Read" && focus()) setParagraph(visible()[0]);
    focusPane();
  }
  function applyTheme(theme: string) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
    setDark(
      theme === "dark" ||
        (theme === "system" &&
          matchMedia("(prefers-color-scheme:dark)").matches),
    );
    if (native)
      void getCurrentWindow().setTheme(
        theme === "system" ? null : dark() ? "dark" : "light",
      );
  }
  function close() {
    setModal("");
    setMenu("");
    focusPane();
  }
  function run(action: string) {
    flushInput();
    close();
    const d = current();
    if (action.startsWith("open:")) return void ws.open(action.slice(5));
    if (action.startsWith("mode:")) return changeMode(action.slice(5) as Mode);
    if (action.startsWith("export:")) {
      if (!d) return;
      const format = action.slice(7) as Format;
      const doc =
        mode() !== "Write" && view().source === d.text
          ? view()
          : parseDocument(d.text);
      void exportDoc(doc, format)
        .then(() => notice(format + " copied"))
        .catch(() => notice("Couldn’t access the clipboard"));
      return;
    }
    if (action === "new" || action.startsWith("template:")) {
      changeMode("Write");
      const title = action.slice(9);
      ws.create(
        templates[title] || "",
        title.replace(" / ", " ") || "Untitled",
      );
      focusPane();
      return;
    }
    switch (action) {
      case "pick":
      case "file":
        void ws.folder(action);
        break;
      case "rename":
        if (d) {
          filename.value = base(d.name).slice(0, -3);
          renameDialog.showModal();
          filename.select();
        }
        break;
      case "save":
        if (d)
          void ws.save(d).then((ok) => {
            if (ok) notice(native ? "Saved to disk" : "Saved in browser");
          });
        break;
      case "mode":
        changeMode(modes[(modes.indexOf(mode()) + 1) % 3]);
        break;
      case "sidebar":
        localStorage.setItem("sidebar", String(setSidebar(!sidebar())));
        break;
      case "outline":
        if (!wide() || mode() === "Split") setFloating(!floating());
        else {
          setFloating(false);
          localStorage.setItem(
            "outline",
            String(setOutline(!outlineSetting())),
          );
        }
        if (d) update(d);
        if (outline())
          document.querySelector<HTMLButtonElement>(".outline>button")?.focus();
        break;
      case "theme":
        applyTheme(dark() ? "light" : "dark");
        break;
      case "system":
        applyTheme("system");
        break;
      case "serif":
      case "sans":
        setFace(action);
        localStorage.setItem("face", action);
        break;
      case "focus":
        setFocus(!focus());
        setParagraph(
          visible().find(
            (b) => (nodes.get(b)?.getBoundingClientRect().top ?? 0) > 95,
          ) ?? visible()[0],
        );
        trackSelection();
        break;
      case "settings":
      case "templates":
      case "commands":
      case "files":
      case "copy":
      case "keys":
        setModal(action);
        break;
    }
  }
  function keydown(e: KeyboardEvent) {
    if (
      !modal() &&
      !renameDialog.open &&
      current()?.conflict &&
      e.key === "Tab" &&
      e.target === editor
    ) {
      e.preventDefault();
      document.querySelector<HTMLButtonElement>(".warning button")?.focus();
      return;
    }
    const action = shortcut(e);
    if (renameDialog.open) return;
    if (action) {
      e.preventDefault();
      e.stopPropagation();
      run(action);
      return;
    }
    if (e.key === "Escape" && (menu() || modal())) {
      e.preventDefault();
      close();
      return;
    }
    if (modal()) return;
    const inOutline =
      e.target instanceof Element && e.target.closest(".outline");
    if (inOutline && e.key === "Escape") {
      setFloating(false);
      focusPane();
      return;
    }
    if ((menu() || inOutline) && ["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      const buttons = [
        ...document.querySelectorAll<HTMLButtonElement>(
          inOutline ? ".outline>button" : ".popover button",
        ),
      ];
      buttons[
        (buttons.indexOf(document.activeElement as HTMLButtonElement) +
          (e.key === "ArrowDown" ? 1 : -1) +
          buttons.length) %
          buttons.length
      ]?.focus();
      return;
    }
    if (e.target === editor && !editor.readOnly) editKey(e, editor);
  }
  async function quit() {
    flushInput();
    if (await ws.flush()) await invoke("finish");
  }
  onMount(async () => {
    applyTheme(document.documentElement.dataset.theme || "system");
    matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => {
      if (localStorage.getItem("theme") === "system") applyTheme("system");
    });
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("resize", () => {
      setWidth(window.innerWidth);
      trackSelection();
    });
    document.addEventListener("selectionchange", trackSelection);
    document.addEventListener("pointerdown", (e) => {
      if (!(e.target as Element).closest(".pop-anchor")) setMenu("");
    });
    window.addEventListener("blur", () => {
      flushInput();
      if (current()) void ws.save(current()!);
    });
    await Promise.all([
      ws.folder(),
      ...(native
        ? [
            ws.watch(),
            listen<string>("menu-action", (e) => run(e.payload)),
            listen("request-quit", quit),
          ]
        : []),
    ]);
    if (benchmarking) {
      await invoke("report", {
        data: { stage: "ready", focus: document.activeElement === editor },
      });
      void import("../bench/client")
        .then((m) => m.start(ws, run, changeMode))
        .catch((err) => invoke("report", { data: { error: String(err) } }));
    }
  });
  function blockClick(e: MouseEvent, b: Block) {
    setParagraph(b);
    const target = e.target as Element;
    const link = target.closest("a");
    if (link) {
      e.preventDefault();
      const href = link.getAttribute("href") || "";
      if (href.startsWith("#")) {
        const b = headings().find(
          (h) =>
            "#" +
              h.heading
                ?.toLowerCase()
                .replace(/[^\p{L}\p{N}\s-]/gu, "")
                .replace(/\s+/g, "-") ===
            href,
        );
        if (b) jump(b);
      } else if (href)
        void import("./clipboard")
          .then((m) => m.copy(href))
          .then(() => notice("Link copied"))
          .catch(() => notice("Couldn’t copy link"));
    }
    if (target instanceof HTMLInputElement) {
      const d = current();
      if (!d || view().source !== d.text) {
        e.preventDefault();
        return;
      }
      const i = [...nodes.get(b)!.querySelectorAll("input")].indexOf(target);
      const text = toggleTask(view(), b, i),
        at = view().offsets.get(b);
      const y = reader.scrollTop;
      ws.edit(d, text, true);
      editor.value = text;
      update(d, true);
      reader.scrollTop = y;
      const next = view().blocks.find((n) => view().offsets.get(n) === at);
      if (next)
        nodes
          .get(next)
          ?.querySelectorAll("input")
          [i]?.focus({ preventScroll: true });
    }
  }
  function BlockNode(p: { block: Block }) {
    const b = p.block;
    const closed = () => folded().has(b);
    if (b.html.includes("<img "))
      onMount(() => onCleanup(loadImages(nodes.get(b)!, ws.root(), name())));
    onCleanup(() => nodes.delete(b));
    return (
      <div
        class="block"
        classList={{ dim: focus() && paragraph() !== b, heading: !!b.heading }}
        ref={(el) => nodes.set(b, el)}
        onClick={(e) => blockClick(e, b)}
      >
        <Show when={b.depth === 2}>
          <button
            class="collapse"
            title={closed() ? "Expand section" : "Collapse section"}
            aria-label={(closed() ? "Expand " : "Collapse ") + b.heading}
            aria-expanded={!closed()}
            onClick={() => {
              const next = new Set(folded());
              if (closed()) next.delete(b);
              else next.add(b);
              setFolded(next);
            }}
          >
            <ChevronDown size={16} />
          </button>
        </Show>
        {b.code !== undefined ? (
          <Card block={b} notice={notice} />
        ) : (
          <div class="markup" innerHTML={b.html} />
        )}
      </div>
    );
  }
  function split(e: PointerEvent) {
    const target = e.currentTarget as HTMLElement;
    target.focus({ preventScroll: true });
    target.setPointerCapture(e.pointerId);
    const bounds = stage.getBoundingClientRect();
    let frame = 0,
      x = e.clientX;
    target.onpointermove = (evt) => {
      x = evt.clientX;
      if (!frame)
        frame = requestAnimationFrame(() => {
          stage.style.setProperty(
            "--split",
            Math.min(
              72,
              Math.max(28, ((x - bounds.left) / bounds.width) * 100),
            ) + "%",
          );
          frame = 0;
        });
    };
    target.onlostpointercapture = () => (target.onpointermove = null);
  }
  const outlineItems = createMemo(() =>
    headings().filter(
      (b) => b.depth !== 1 || !headings().some((h) => h.depth === 2),
    ),
  );
  function pop(type: string) {
    setMenu(menu() === type ? "" : type);
    if (menu())
      document.querySelector<HTMLButtonElement>(".popover button")?.focus();
  }
  return (
    <div class="shell" data-face={face()} data-mode={mode()}>
      <Show when={sidebar()}>
        <Sidebar
          root={ws.root()}
          files={ws.files()}
          active={name()}
          open={(n) => {
            flushInput();
            void ws.open(n);
          }}
          run={run}
          status={(n) => {
            ws.version();
            const d = ws.drafts.get(n);
            return d?.conflict ? "!" : d && ws.dirty(d) ? "•" : "";
          }}
        />
      </Show>
      <main>
        <header class="bar">
          <Show when={!sidebar()}>
            <button title="Show sidebar  ⌘\\" onClick={() => run("sidebar")}>
              <PanelLeft size={17} />
            </button>
          </Show>
          <div class="path">
            <button title="Open folder" onClick={() => run("pick")}>
              <FolderOpen size={16} />
              <span>{name().split("/").at(-2) || base(ws.root())}</span>
            </button>
            <ChevronRight size={13} />
            <button title="Quick open  ⌘P" onClick={() => run("files")}>
              {base(name()) || "Kern"}
            </button>
          </div>
          <div class="modes">
            <For each={modes}>
              {(m) => (
                <button
                  title={m + "  ⌘E"}
                  aria-label={m}
                  aria-pressed={mode() === m}
                  onClick={() => changeMode(m)}
                >
                  {m === "Write" ? (
                    <PenLine />
                  ) : m === "Split" ? (
                    <Columns2 />
                  ) : (
                    <BookOpen />
                  )}
                  <span>{m}</span>
                </button>
              )}
            </For>
          </div>
          <div class="pop-anchor copy">
            <button
              title="Copy as Rich Text"
              onClick={() => run("export:Rich Text")}
            >
              <Copy size={15} /> Copy
            </button>
            <button
              aria-label="Copy options"
              title="Copy as…  ⇧⌘C"
              onClick={() => pop("copy")}
            >
              <ChevronDown size={13} />
            </button>
            <Show when={menu() === "copy"}>
              <div class="popover">
                <For each={["Rich Text", "HTML", "Markdown"]}>
                  {(format) => (
                    <button onClick={() => run("export:" + format)}>
                      Copy as {format}
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>
          <div class="pop-anchor">
            <button aria-label="More options" onClick={() => pop("more")}>
              <Ellipsis size={19} />
            </button>
            <Show when={menu() === "more"}>
              <div class="popover">
                <button onClick={() => run("rename")}>Rename file…</button>
                <button onClick={() => run("outline")}>
                  <List />
                  Outline
                </button>
                <button onClick={() => run("focus")}>
                  <Scan />
                  Focus mode
                </button>
                <button onClick={() => run("theme")}>
                  {dark() ? <Sun /> : <Moon />}Switch theme
                </button>
                <button onClick={() => run("keys")}>Keyboard shortcuts</button>
                <button onClick={() => run("settings")}>Preferences</button>
              </div>
            </Show>
          </div>
        </header>
        <Show
          when={saveState() === "Disk changed" || saveState() === "Save failed"}
        >
          <div class="warning">
            {current()?.error || "File changed on disk. Your draft is intact."}
            <button onClick={() => void ws.recover(true)}>Save a copy</button>
            <Show when={current()?.conflict}>
              <button onClick={() => void ws.recover(false)}>
                Use disk version
              </button>
            </Show>
          </div>
        </Show>
        <section
          class="stage"
          ref={stage}
          classList={{ outlined: outline() && !!outlineItems().length }}
        >
          <div class="editor">
            <textarea
              ref={editor}
              aria-label="Markdown editor"
              classList={{ focused: focus() }}
              placeholder="Start writing…"
              spellcheck={false}
              autocapitalize="off"
              autocomplete="off"
              autocorrect="off"
              readOnly={!current() || ws.picking()}
              onInput={input}
              onBlur={flushInput}
              onScroll={() => {
                if (current() && mode() !== "Read")
                  current()!.scroll = editor.scrollTop;
                trackSelection();
              }}
            />
            <div aria-hidden="true" ref={mirror} class="mirror" />
          </div>
          <Show when={mode() === "Split"}>
            <div
              class="divider"
              role="separator"
              aria-label="Resize split"
              tabIndex={0}
              onPointerDown={split}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  const left =
                    parseFloat(stage.style.getPropertyValue("--split")) || 50;
                  stage.style.setProperty(
                    "--split",
                    Math.max(
                      28,
                      Math.min(72, left + (e.key === "ArrowLeft" ? -3 : 3)),
                    ) + "%",
                  );
                }
              }}
            />
          </Show>
          <div
            ref={reader}
            class="reader"
            tabIndex={0}
            onScroll={() => {
              if (current() && mode() !== "Write")
                current()!.readScroll = reader.scrollTop;
              trackHeading();
            }}
          >
            <article ref={article}>
              <Show when={mode() !== "Write"}>
                <For each={visible()}>{(b) => <BlockNode block={b} />}</For>
              </Show>
              <Show when={empty() && current()}>
                <button class="blank" onClick={() => changeMode("Write")}>
                  Start writing…
                </button>
              </Show>
            </article>
          </div>
          <Show when={!current() && !ws.picking()}>
            <div class="welcome">
              <h2>Your notebook is open</h2>
              <button onClick={() => run("new")}>
                New draft <kbd>⌘ N</kbd>
              </button>
              <button onClick={() => run("pick")}>Open folder…</button>
            </div>
          </Show>
          <Show when={outline() && outlineItems().length > 0}>
            <nav class="outline" aria-label="Outline">
              <div>
                On this page
                <button title="Hide outline" onClick={() => run("outline")}>
                  <X size={13} />
                </button>
              </div>
              <For each={outlineItems()}>
                {(b) => (
                  <button
                    style={{
                      "padding-left":
                        13 + Math.max(0, b.depth! - 2) * 11 + "px",
                    }}
                    aria-current={
                      activeHeading() === b ? "location" : undefined
                    }
                    onClick={() => jump(b)}
                  >
                    {b.heading}
                  </button>
                )}
              </For>
            </nav>
          </Show>
        </section>
        <footer class="status">
          <span
            class="saved"
            title={native ? ws.root() + "/" + name() : "Browser preview"}
          >
            {saveState() === "Saved" && <Check size={14} />}
            {saveState()}
          </span>
          <span>{words().toLocaleString()} words</span>
          <span class="chars">{chars().toLocaleString()} chars</span>
          <span>{Math.ceil(words() / 225)} min read</span>
          <div class="space" />
          <Show when={mode() !== "Write"}>
            <span
              class="watch"
              title={native ? "Watching for file changes" : "Browser preview"}
            >
              <Radio size={14} />
              {native ? "Live · " : ""}
              {mode()}
            </span>
          </Show>
          <button
            title="Toggle typography"
            onClick={() => run(face() === "serif" ? "sans" : "serif")}
          >
            <Type size={15} />
            {face() === "serif" ? "Serif" : "Sans"}
          </button>
          <button
            title="Focus mode  ⇧⌘F"
            aria-pressed={focus()}
            onClick={() => run("focus")}
          >
            <Scan size={14} />
            Focus
          </button>
          <button
            title="Outline  ⇧⌘O"
            aria-pressed={outline()}
            onClick={() => run("outline")}
          >
            <List size={16} />
            Outline
          </button>
        </footer>
      </main>
      <Show when={modal()} keyed>
        {(type) => (
          <Palette
            type={type}
            files={ws.files()}
            selected={[
              face(),
              focus() ? "focus" : "",
              outline() ? "outline" : "",
              sidebar() ? "sidebar" : "",
            ]}
            run={run}
            close={close}
          />
        )}
      </Show>
      <dialog ref={renameDialog} class="rename" onClose={focusPane}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ws.rename(filename.value);
            renameDialog.close();
          }}
        >
          <label>
            Rename Markdown file
            <input ref={filename} required aria-label="File name" />
          </label>
          <button type="button" onClick={() => renameDialog.close()}>
            Cancel
          </button>
          <button type="submit">Rename</button>
        </form>
      </dialog>
      <Show when={toast()}>
        <div class="toast" role="status">
          {toast()}
        </div>
      </Show>
    </div>
  );
}
render(() => <App />, document.getElementById("root")!);
