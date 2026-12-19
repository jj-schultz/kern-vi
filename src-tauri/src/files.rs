use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::{
    fs,
    io::Write,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, State};

pub type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
#[derive(Default)]
pub struct Workspace(Mutex<Option<(PathBuf, RecommendedWatcher)>>);

#[derive(Serialize)]
pub struct Folder {
    root: String,
    files: Vec<String>,
    selected: Option<String>,
}

fn markdown(p: &Path) -> bool {
    p.extension().is_some_and(|s| s.eq_ignore_ascii_case("md"))
}
fn resolve(root: &Path, name: &str) -> Result<PathBuf> {
    if !markdown(Path::new(name)) {
        return Err("Choose a Markdown file".into());
    }
    local_path(root, name)
}
fn local_path(root: &Path, name: &str) -> Result<PathBuf> {
    let mut p = root.to_owned();
    for c in Path::new(name).components() {
        match c {
            Component::Normal(n) if !n.to_string_lossy().starts_with('.') => p.push(n),
            _ => return Err("Invalid path".into()),
        }
        if p.is_symlink() {
            return Err("Symbolic links are skipped".into());
        }
    }
    Ok(p)
}
fn collect(root: &Path, dir: &Path, files: &mut Vec<String>) -> Result<()> {
    for item in fs::read_dir(dir).map_err(err)?.flatten() {
        let Ok(kind) = item.file_type() else { continue };
        let name = item.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let path = item.path();
        if kind.is_dir()
            && !matches!(
                name.to_str(),
                Some("node_modules" | "target" | "vendor" | "dist")
            )
        {
            let _ = collect(root, &path, files);
        } else if kind.is_file() && markdown(&path) {
            files.push(
                path.strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace(std::path::MAIN_SEPARATOR, "/"),
            );
        }
    }
    Ok(())
}
fn list(dir: &Path) -> Result<Vec<String>> {
    let mut files = vec![];
    collect(dir, dir, &mut files)?;
    files.sort();
    Ok(files)
}

fn atomic(path: &Path, expected: Option<&str>, text: &str) -> Result<()> {
    let dir = path.parent().ok_or("Missing parent folder")?;
    let mut f = tempfile::Builder::new()
        .prefix(".kern-")
        .tempfile_in(dir)
        .map_err(err)?;
    f.write_all(text.as_bytes()).map_err(err)?;
    if let Ok(m) = fs::metadata(path) {
        f.as_file().set_permissions(m.permissions()).map_err(err)?;
    }
    f.as_file().sync_all().map_err(err)?;
    if let Some(base) = expected {
        if fs::read(path).map_err(|_| "conflict")? != base.as_bytes() {
            return Err("conflict".into());
        }
        f.persist(path).map_err(err)?;
    } else {
        f.persist_noclobber(path).map_err(|e| {
            if e.error.kind() == std::io::ErrorKind::AlreadyExists {
                "conflict".into()
            } else {
                err(e)
            }
        })?;
    }
    #[cfg(unix)]
    fs::File::open(dir)
        .and_then(|d| d.sync_all())
        .map_err(err)?;
    Ok(())
}

fn starter(app: &AppHandle) -> Result<PathBuf> {
    let dir = app.path().app_data_dir().map_err(err)?.join("Notebook");
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(err)?;
        macro_rules! seed { ($($p:literal),*) => { $( {
 let path=dir.join($p);
 fs::create_dir_all(path.parent().unwrap()).map_err(err)?;
 atomic(&path,None,include_str!(concat!("../../notebook/",$p)))?;
 } )* } }
        seed!(
            "Articles/Retry strategies.md",
            "Articles/Inside SQLite.md",
            "Articles/Making time visible.md",
            "Plans/Editor performance.md",
            "Plans/Cache migration.md",
            "Notes/Reading list.md",
            "Notes/Useful commands.md"
        );
        atomic(
            &dir.join("Articles/kern-ridges.svg"),
            None,
            include_str!("../../public/kern-ridges.svg"),
        )?;
    }
    Ok(dir)
}

#[tauri::command]
pub async fn folder(
    app: AppHandle,
    state: State<'_, Workspace>,
    action: String,
) -> Result<Option<Folder>> {
    let config = app.path().app_config_dir().map_err(err)?.join("folder.txt");
    let mut selected = None;
    let dir = match action.as_str() {
        "pick" | "file" => {
            let dialog = rfd::AsyncFileDialog::new().add_filter("Markdown", &["md", "MD"]);
            let file = action == "file";
            let Some(handle) = (if file {
                dialog.pick_file().await
            } else {
                dialog.pick_folder().await
            }) else {
                return Ok(None);
            };
            let path = handle.path();
            if file {
                selected = path.file_name().map(|s| s.to_string_lossy().into_owned());
                path.parent().ok_or("No folder")?.to_owned()
            } else {
                path.to_owned()
            }
        }
        _ => {
            #[cfg(feature = "bench")]
            if let Ok(path) = std::env::var("KERN_FIXTURE") {
                return activate(app, &state, PathBuf::from(path), None).map(Some);
            }
            if let Some(p) = fs::read_to_string(&config)
                .ok()
                .map(PathBuf::from)
                .filter(|p| p.is_dir())
            {
                p
            } else {
                starter(&app)?
            }
        }
    };
    let folder = activate(app, &state, dir, selected)?;
    if action != "restore" {
        let _ = fs::create_dir_all(config.parent().unwrap());
        let _ = fs::write(config, &folder.root);
    }
    Ok(Some(folder))
}
fn activate(
    app: AppHandle,
    state: &Workspace,
    dir: PathBuf,
    selected: Option<String>,
) -> Result<Folder> {
    let dir = dir.canonicalize().map_err(err)?;
    let base = dir.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            if ev.kind.is_access() {
                return;
            }
            let paths: Vec<_> = ev
                .paths
                .iter()
                .filter(|p| markdown(p) || p.is_dir())
                .filter_map(|p| p.strip_prefix(&base).ok())
                .map(|s| s.to_string_lossy().replace(std::path::MAIN_SEPARATOR, "/"))
                .collect();
            if !paths.is_empty() {
                let _ = app.emit("disk-change", paths);
            }
        } else {
            let _ = app.emit("watch-error", ());
        }
    })
    .map_err(err)?;
    watcher.watch(&dir, RecursiveMode::Recursive).map_err(err)?;
    let files = list(&dir)?;
    let root = dir.to_string_lossy().into_owned();
    *state.0.lock().map_err(err)? = Some((dir, watcher));
    Ok(Folder {
        root,
        files,
        selected,
    })
}
impl Workspace {
    fn path(&self, root: &str) -> Result<PathBuf> {
        let guard = self.0.lock().map_err(err)?;
        let (p, _) = guard.as_ref().ok_or("No folder open")?;
        if p != Path::new(root) {
            return Err("Folder changed".into());
        }
        Ok(p.clone())
    }
}
#[tauri::command]
pub async fn refresh(state: State<'_, Workspace>, root: String) -> Result<Vec<String>> {
    list(&state.path(&root)?)
}
#[tauri::command]
pub async fn read(state: State<'_, Workspace>, root: String, name: String) -> Result<String> {
    fs::read_to_string(resolve(&state.path(&root)?, &name)?).map_err(err)
}
#[tauri::command]
pub async fn image(
    state: State<'_, Workspace>,
    root: String,
    name: String,
) -> Result<tauri::ipc::Response> {
    let p = local_path(&state.path(&root)?, &name)?;
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_lowercase();
    if !matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg"
    ) || !p.is_file()
    {
        return Err("Choose a local image".into());
    }
    Ok(tauri::ipc::Response::new(fs::read(p).map_err(err)?))
}
#[tauri::command]
pub async fn save(
    state: State<'_, Workspace>,
    root: String,
    name: String,
    expected: Option<String>,
    text: String,
) -> Result<()> {
    let _lock = WRITE.lock().map_err(err)?;
    atomic(
        &resolve(&state.path(&root)?, &name)?,
        expected.as_deref(),
        &text,
    )
}
#[tauri::command]
pub async fn rename_file(
    state: State<'_, Workspace>,
    root: String,
    old: String,
    name: String,
) -> Result<()> {
    let _lock = WRITE.lock().map_err(err)?;
    let dir = state.path(&root)?;
    let src = resolve(&dir, &old)?;
    let dest = resolve(&dir, &name)?;
    if src.parent() != dest.parent() {
        return Err("Rename within the same directory".into());
    }
    // Linking first gives us no-clobber semantics even if another writer creates dest.
    fs::hard_link(&src, &dest).map_err(err)?;
    fs::remove_file(src).map_err(err)
}
static WRITE: Mutex<()> = Mutex::new(());
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn safe_writes() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("a.md");
        atomic(&p, None, "old").unwrap();
        assert!(atomic(&p, None, "lost").is_err());
        fs::write(&p, "agent").unwrap();
        assert_eq!(atomic(&p, Some("old"), "lost").unwrap_err(), "conflict");
        assert_eq!(fs::read_to_string(&p).unwrap(), "agent");
        atomic(&p, Some("agent"), "done").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "done");
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
        assert!(resolve(tmp.path(), "../a.md").is_err());
        assert!(resolve(tmp.path(), "a.rs").is_err());
    }
}
