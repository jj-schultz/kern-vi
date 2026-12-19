# Kern

Kern is a local Markdown editor and live plan reader for macOS. Open a folder, write in plain text, and review the rendered article alongside the source. The desktop app uses the files you give it directly. It has no account, sync service, telemetry, external fonts or document database.

## Run locally

Use Bun, stable Rust and the Xcode Command Line Tools on macOS. Run these commands in the repository root.

```sh
bun install --frozen-lockfile
bun run desktop
```

For a release build, run `bun run build` followed by `cargo build --release`. Run `bun tauri bundle --bundles app` to package that binary, or `bun tauri build` to build and package in one step. The local, ad-hoc signed app is at `target/release/bundle/macos/Kern.app`.

`bun run dev` starts a browser preview. It stores edits in browser storage and imports copies of files. Use the desktop build for disk editing and filesystem events.

## First session

Kern starts in Read with an editable example article. The starter notebook is created once in `~/Library/Application Support/app.kern.writer/Notebook`. Open your own Markdown file with ⌘O or select a folder with ⌥⌘O. Kern remembers the folder, file, view and appearance. New drafts are saved at the folder root. Rename one with ⇧⌘R.

- **Write** uses a standard text area and Markdown source. Text autosaves after a short pause. ⌘S flushes changes immediately.
- **Split** places the article beside the editor. Drag the divider or use the arrow keys when it has focus.
- **Read** follows file changes. Check a task to write it back to disk. Collapse a second-level heading with its disclosure arrow. Use Tab, Space and Return for the same controls by keyboard.
- **Copy** writes Rich Text with a plain text fallback. The adjacent menu offers HTML source and the original Markdown. A code card’s copy action includes just its source. Add a caption after the language in a fence, for example `typescript retry.ts`. A `diff` fence or raw patch beginning with `diff --git` gets a unified diff card.

Remote images are reduced to alt text. Supported local images resolve inside the selected folder. Rich Text and HTML omit local image files. Clicking an external link copies its address so reading never triggers a network request.

## Keyboard

| Key | Action |
| --- | --- |
| ⌘K / ⌘P | Search commands and files / quick open |
| ⌘O / ⌥⌘O | Open a Markdown file / folder |
| ⌘N / ⇧⌘N | New draft / choose War Story Post, RFC / Plan or Technical Note |
| ⌘S / ⇧⌘R | Save / rename |
| ⌘\\ | Toggle sidebar |
| ⌘E | Cycle Write, Split and Read |
| ⇧⌘O | Toggle the outline. Use ↑, ↓ and Return to jump |
| ⇧⌘F / ⇧⌘D | Toggle paragraph focus / light and dark themes |
| ⇧⌘C | Choose Rich Text, HTML or Markdown |
| ⌘, / ⌘/ | Preferences / shortcut reference |
| Tab / ⇧Tab | Indent / outdent selected lines |
| ⌥↑ / ⌥↓ | Move a line or selected paragraph |
| Return | Continue a list, reset a task or exit an empty item |

## How it works

- `src-tauri/src/files.rs` restricts file operations to the selected folder, skips symlinks, and watches recursively with `notify` and FSEvents. The file browser skips hidden entries, dependency folders and common build directories. Writes use a same-directory temporary file, file sync, a byte comparison with the saved version, atomic replacement and directory sync. Creating a new draft never overwrites an existing file.
- `src/workspace.ts` keeps source, saved text, scroll offsets and selection for visited files. Clean buffers follow external edits. With unsaved changes, Kern pauses saving and offers **Save a copy** or **Use disk version**. Choose the latter only to discard the local changes. The pre-rename comparison cannot exclude another process writing in the short interval between comparison and rename.
- `src/markdown.ts` scans block boundaries after input and sends only changed blocks through Marked and DOMPurify. Unchanged SolidJS nodes retain identity. Write mode uses a lighter heading pass. Block-local parsing limits cross-block features such as reference links.
- `src/Card.tsx` requests highlighting near the viewport. A Shiki worker generates both color schemes. Weakly keyed results follow active blocks, and the worker is released after the last visible card unmounts. Raw HTML in Markdown is escaped.
- `src/styles/tokens.css` defines Warm Paper and Deep Ink. Inter, Source Serif 4 and JetBrains Mono ship locally.

## Verification

```sh
bun run test
cargo test --release
bun run build
bun run check:keys
bun run bench
```

The keyboard test runs against the built web UI with local Chrome. It covers the palette, file switching, focus and theme, outline, collapse, task persistence, view switching, drafts, rename, editing and the three clipboard formats. Native file pickers and pastes into third-party editors require separate manual checks.

The benchmark creates 20 temporary files, each with 10,000 whitespace-delimited words, 25 TypeScript fences and 10 diffs. It builds an instrumented release and restores the production build. Keep the benchmark window visible so macOS continues to schedule animation frames. Results go to `bench/results/{raw,table}.json`. Budget misses or failed native checks produce a nonzero exit. `bun run bench --reuse` repeats the last compiled benchmark.

### Measured on Apple M3 Pro

macOS 26.6.2, arm64 release build, 60 Hz frame cadence. The run below used a freshly built executable. The suite returned a failure because several budgets remain unmet.

| Measurement | Observed | Budget |
| --- | ---: | ---: |
| Process launch to focused editor | 702.27 ms | <250 ms |
| Keydown to next frame callback, p50 / p99 | 6 / 13 ms | <8 / <16 ms |
| Cached Write restore, mean / p99 | 0.24 / 3 ms | <2 ms |
| Scroll | 60.0 fps, 0 drops | 0 drops |
| Split resize | 59.0 fps, 1 drop | 0 drops |
| Idle CPU, process group | 11.59% | <0.5% |
| Total RSS, 1 / 20 files | 295.48 / 307.06 MiB | <100 MiB |
| Peak sampled WebContent RSS | 334.67 MiB | <80 MiB |
| Peak sampled total RSS | 518.34 MiB | <100 MiB |
| Release executable | 5.67 MB | <15 MB |

The native file test passed with zero anchor shift, a persisted checkbox and both versions preserved on conflict. A Chrome keyboard check overlapped part of this run. A separate repeat timed out after the idle phase, before reporting the 20-file sample. Treat the frame timings as provisional.

The launch timer starts at process spawn and ends at the focused editor’s IPC report in Write mode with the outline hidden. It includes file loading. It does not flush OS caches or measure Dock animation. Input uses 100 synthetic keydowns with real text insertion and ends at the next animation-frame callback, before display presentation. Actual key-to-visible-glyph latency and the half-bounce target remain unverified.

Restore measures 100 in-memory Write switches across 20 visited files, excluding repaint and the switcher UI. WebKit rounds short timings to milliseconds. Scroll and divider tests each drive 120 frames in Split. Drops are inferred from gaps relative to the observed refresh interval. Native window-edge dragging and 120 Hz require separate display tests.

Memory is sampled with macOS `ps` at phase boundaries. Total RSS sums the app and newly observed WebContent, GPU and Networking processes and can count shared pages more than once. This is a sampled maximum. CPU uses the change in cumulative process time over five seconds starting three seconds after editing. The native integration check replaces a plan on disk, measures anchor drift, checks the saved Markdown task and verifies that competing edits preserve both versions.
