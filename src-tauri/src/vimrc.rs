use std::{fs, io::Read, path::Path};

#[tauri::command]
pub fn vimrc() -> Result<Option<String>, String> {
    let home = std::env::home_dir().ok_or("Cannot find your home folder.")?;
    read(&home.join(".vimrc"))
}

fn read(path: &Path) -> Result<Option<String>, String> {
    const LIMIT: u64 = 128 * 1024;
    let info = match fs::metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        other => other.map_err(|_| "Cannot open ~/.vimrc.")?,
    };
    if !info.is_file() || info.len() > LIMIT {
        return Err("Use a .vimrc file of 128 KB or less.".into());
    }
    let mut text = String::new();
    fs::File::open(path)
        .and_then(|file| file.take(LIMIT + 1).read_to_string(&mut text))
        .map_err(|_| "Cannot read ~/.vimrc as UTF-8.")?;
    if text.len() as u64 > LIMIT {
        return Err("The .vimrc file exceeds 128 KB.".into());
    }
    Ok(Some(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_small_utf8_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(".vimrc");
        assert!(read(dir.path()).is_err());
        assert_eq!(read(&path).unwrap(), None);
        fs::write(&path, "set ic").unwrap();
        assert_eq!(read(&path).unwrap().as_deref(), Some("set ic"));
        fs::write(&path, [255]).unwrap();
        assert!(read(&path).is_err());
        fs::write(&path, vec![0; 131_073]).unwrap();
        assert!(read(&path).is_err());
    }
}
