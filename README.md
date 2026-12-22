# Kern Vi

Kern Vi is a macOS prototype based on [Kern](https://github.com/reybahl/kern). It adds [Vimee](https://github.com/vimeejs/vimee) commands to the Markdown editor in Write and Split views. Read view and review comments keep Kern’s shortcuts.

## Vi mode

The desktop app starts with Vi mode on. Toggle **Vi mode** in **Preferences** (⌘,) or click the mode indicator in the bottom bar. The app remembers your choice.

| Action                     | Keys                  |
| -------------------------- | --------------------- |
| Move                       | h j k l, w b e, gg, G |
| Insert or append           | i, a, A, o            |
| Return to Normal           | Escape or Control+[   |
| Change a word              | ciw                   |
| Select characters or lines | v, V                  |
| Delete, copy or paste      | dw, dd, yy, p         |
| Find, next, previous       | /, n, N               |
| Undo or redo               | u, Control+R          |
| Save                       | :w followed by Return |

Kern Vi autosaves named files. A reload from disk clears the current command and undo history. Both apps can open the same file and use its review comments, so edit a given file in one app at a time.

### Macros

In Normal mode, qa starts recording in register a. The status bar shows **REC @a**. Press q in Normal mode to stop. Use @a to replay, @@ to repeat, or 10@a to replay ten times. One undo reverses a counted replay.

For example, qa followed by I, a hyphen, a space, Escape, j and q adds a bullet and moves down one line. Each @a applies the same edit to the next line.

Registers a through z last until you quit the app. Changing tabs or reloading cancels an unfinished recording. Macros support editing commands and contiguous insertions. Nested macros, saving and undo inside a recording are unsupported. Playback has time, size and step limits.

### Local .vimrc

**Preferences > Use ~/.vimrc** is on by default when Vi mode is active. **Reload ~/.vimrc** reads changes and reports skipped lines. If the file is missing, Kern Vi uses its defaults. Kern Vi reads up to 128 KB of UTF-8 text. It never writes this file or runs Vimscript, plugins or shell commands.

```vim
set ignorecase smartcase
set tabstop=4 shiftwidth=2 expandtab
nnoremap Y y$
inoremap jk <Esc>
```

- Search with / or ? supports ignorecase and smartcase. The n and N commands use the same settings.
- Indentation supports tabstop, shiftwidth and expandtab. The short forms are ts, sw and et. The search options also accept ic and scs. Boolean options accept the no prefix.
- Nonrecursive mappings support nnoremap, inoremap, vnoremap and xnoremap. Use printable shortcuts of up to 12 characters. Multi-key shortcuts time out after 700 ms. The target can include &lt;Esc&gt;, &lt;CR&gt;, &lt;Space&gt;, &lt;Tab&gt; and &lt;BS&gt;. The default leader is backslash. Command mappings with a colon are unsupported.

## Install

On an Apple silicon Mac with Bun, stable Rust and Xcode Command Line Tools, build from this fork.

```sh
bun install --frozen-lockfile
bun run tauri build --bundles app
```

The build produces **Kern Vi.app** in target/release/bundle/macos. Copy the app into your Applications folder. Kern Vi uses its own settings and launcher.

## Open your files

Use ⌘O for files or ⌥⌘O for a folder. Add `~/.local/bin` to your PATH to use the terminal launcher. For a manually built app, move Kern Vi.app to its permanent location, open ⌘K and choose **Install kern-vi CLI**.

```sh
kern-vi                         # focus Kern Vi or restore the last session
kern-vi .                       # browse the current folder
kern-vi ./plans/migration.md    # open or focus a file
kern-vi ./reports/results.csv
```

Paths resolve from the calling shell. A supplied path that does not yet exist becomes a new file on edit or explicit save, provided its parent exists.

| Action                     | Behavior                                             |
| -------------------------- | ---------------------------------------------------- |
| Launch with files          | Open those files without restoring a previous folder |
| Open files while running   | Keep the current folder and reuse existing tabs      |
| Open or replace a folder   | Browse that tree and keep open buffers               |
| Close Folder               | Keep the tabs and show Open Editors                  |
| Launch without a path      | Restore the last named tabs and explicit folder      |
| New draft without a folder | Start blank and choose a destination when saving     |

## Write and review

Markdown supports Write, Split and Read views, task checkboxes, collapsible sections, an outline and syntax-highlighted code blocks. Kern also previews HTML, SVG, CSV, JSON, unified diffs and patches. Mermaid fences render supported diagrams locally.

⌘N creates a blank draft. In a folder, editing or saving creates the file; without a folder, ⌘S asks for a destination. Closing an unsaved loose draft offers Save, Don’t Save and Cancel. Renames preserve the extension, and ⇧⌘T reopens named tabs closed during the session.

Drop images into Write or Split to copy them into an `assets/` folder beside the document and insert relative Markdown links. Save a loose draft first. Undo removes the links but leaves the copied images.

Select text and press ⇧⌘M to add a review comment; ⌘Return saves it. Resolve, reopen or delete comments in the margin. **Copy Comments as Agent Feedback** in ⌘K copies unresolved notes with their file paths, sections and quotations. Comments never modify the reviewed file.

Clean buffers follow external edits. Conflicting changes pause saving; choose **Save a copy** to preserve your draft or **Use disk version** to discard local changes.

Copy exports styled HTML and plain text, with options for HTML source or Markdown. Code cards copy their code. Local images are omitted from rich exports. HTML and SVG previews are isolated and sanitized; artifact scripts, external resources and application commands are blocked.

## Recovery and local data

Delete through the sidebar, palette or ⇧⌘⌫. Kern confirms first and saves pending edits before moving the file. Undo restores it; **Restore deleted file…** finds older deletions without overwriting existing files.

Recovery files remain in the workspace’s `.kern/trash/` until restored. Reviews live in `.kern/comments/`. Ignore `.kern/` in version control if deleted content and feedback should stay local. Deletions made outside Kern do not use its Trash.

The desktop app stores session paths in its application configuration directory. Browser data stays in local browser storage.

## Appearance and shortcuts

Choose a theme at the bottom of the sidebar or through **Switch Theme** in ⌘K. Arrow keys preview, Return commits and Escape cancels. Drag sidebar, outline, review and split dividers to resize; double-click a divider to reset it.

| Shortcut      | Action                                |
| ------------- | ------------------------------------- |
| ⌘K / ⌘P       | Command palette / quick open          |
| ⌘O / ⌥⌘O      | Open files / folder                   |
| ⌘N / ⌘S       | Blank draft / save                    |
| ⌘W / ⇧⌘T      | Close tab / reopen closed tab         |
| ⇧⌘R / ⇧⌘⌫     | Rename / delete                       |
| ⇧⌘[ / ⇧⌘]     | Previous / next tab                   |
| ⌘E            | Cycle Write, Split and Read           |
| ⌘\\ / ⇧⌘O     | Toggle sidebar / outline              |
| ⇧⌘F / ⇧⌘D     | Focus mode / light-dark theme         |
| ⇧⌘M / ⌘Return | Add / save a review comment           |
| ⇧⌘C           | Copy as Rich Text, HTML or Markdown   |
| ⌘B / ⌘I / ⇧⌘X | Bold / italic / strikethrough         |
| ⌘, / ⌘/       | Preferences / full shortcut reference |

## Development

Kern uses SolidJS and TypeScript for the interface and Tauri/Rust for file I/O, native watching and single-instance launch routing. Markdown highlighting runs in a worker; artifact viewers load on demand.

To work on Kern, install Bun, stable Rust and the Xcode Command Line Tools, then run from a checkout:

```sh
bun install --frozen-lockfile
bun run desktop
```

Build with `bun tauri build`. The ad-hoc signed app is at `target/release/bundle/macos/Kern Vi.app`.

`bun run dev` starts an empty browser preview that stores your work locally and imports copies of selected files. Use the desktop app for live disk access and the CLI.

```sh
bun run format       # format source and regenerate CSS types / preview CSP hashes
bun run checks      # formatting, lint, types, unit tests, build and Rust checks
```

CI runs `bun run checks` on macOS. For standalone Rust checks, build frontend assets first with `bun run build`.

Browser integration suites run against the production build with disposable Chrome profiles. These include `bun run check:vi`, `check:keys`, `check:v2`, `check:ux`, `check:craft` and `check:shortcuts`.

On macOS, `bun run check:native` tests opening, scrolling and recovery in an isolated app. `bun run bench` measures native performance with temporary fixtures; keep its window visible. Generated results under `bench/results/` are ignored.

## Contributing

Bug fixes, documentation improvements and focused pull requests are welcome. For larger changes, [open an issue](https://github.com/jj-schultz/kern-vi/issues) first to discuss the approach.

Follow the [development setup](#development), run `bun run format` and `bun run checks`, and add regression coverage when changing behavior. Keep pull requests focused and describe what changed and how you verified it.

## Issues and feature requests

[Report a bug or suggest a feature](https://github.com/jj-schultz/kern-vi/issues/new). For bugs, include your Kern version, macOS or browser version, reproduction steps, and expected versus actual behavior. A minimal example file or screenshot helps; remove private content first.

For feature requests, describe the workflow or problem you want to improve rather than only the proposed solution.
