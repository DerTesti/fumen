//! osu!stable's skins, for the playfield: the folders in its Skins folder, read where they are.
//!
//! They're legacy skins, which the playfield draws already, so all it needs is their names and
//! files. Nothing is imported or copied: a skin added or edited there is there the next time the
//! skin list is read. Its files are served as `fumen://localhost/stable-skin/<key>/<hex name>/<version>`,
//! where the version changes with the file, so the webview can keep what it has.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::paths::{self, StableInstall};
use crate::stable::file_key;
use crate::storyboard::{hex, inside, unhex};

/// What a skin id starts with; lazer's are GUIDs.
const PREFIX: &str = "stable-";

/// What the playfield can use of a skin.
const EXTENSIONS: [&str; 7] = ["png", "jpg", "jpeg", "wav", "mp3", "ogg", "ini"];

/// Folders in a skin's folder are read this deep.
const DEPTH: usize = 8;

/// Skin key → its folder, as of the last list.
static FOLDERS: Mutex<Option<HashMap<String, PathBuf>>> = Mutex::new(None);

pub struct StableSkin {
    pub id: String,
    /// the folder's name, which is what stable's own list shows
    pub name: String,
}

fn key_of(folder: &str) -> String {
    file_key(folder, 0, 0)[..32].to_string()
}

fn skins_dir(install: &StableInstall) -> PathBuf {
    Path::new(&install.path).join("Skins")
}

/// Every skin folder, by name, and the id of the one stable has selected.
pub fn list(install: Option<&StableInstall>) -> (Vec<StableSkin>, Option<String>) {
    let mut folders = HashMap::new();
    let mut skins = Vec::new();
    if let Some(install) = install {
        for e in std::fs::read_dir(skins_dir(install)).into_iter().flatten().flatten() {
            let path = e.path();
            // (is_dir follows links: a skin folder can be one)
            if !path.is_dir() {
                continue;
            }
            let Ok(name) = e.file_name().into_string() else { continue };
            let key = key_of(&name);
            skins.push(StableSkin { id: format!("{PREFIX}{key}"), name });
            folders.insert(key, path);
        }
        skins.sort_by_key(|s| s.name.to_lowercase());
    }
    let selected = install
        .and_then(|i| paths::stable_config(Path::new(&i.path), "Skin"))
        .map(|name| key_of(&name))
        .filter(|key| folders.contains_key(key))
        .map(|key| format!("{PREFIX}{key}"));
    *FOLDERS.lock().unwrap_or_else(|e| e.into_inner()) = Some(folders);
    (skins, selected)
}

pub fn is_stable(id: &str) -> bool {
    id.starts_with(PREFIX)
}

fn folder(key: &str) -> Option<PathBuf> {
    FOLDERS.lock().unwrap_or_else(|e| e.into_inner()).as_ref()?.get(key).cloned()
}

/// A skin's files: name (with "/") and address under `fumen://localhost/`. `None` if the skin isn't
/// there (anymore).
pub fn files(id: &str) -> Option<Vec<(String, String)>> {
    let key = id.strip_prefix(PREFIX)?;
    let dir = folder(key)?;
    if !dir.is_dir() {
        return None;
    }
    let mut out = Vec::new();
    collect(&dir, "", key, 0, &mut out);
    Some(out)
}

fn collect(dir: &Path, prefix: &str, key: &str, depth: usize, out: &mut Vec<(String, String)>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let (Ok(kind), Ok(name)) = (e.file_type(), e.file_name().into_string()) else { continue };
        let rel = format!("{prefix}{name}");
        if kind.is_dir() {
            if depth < DEPTH {
                collect(&e.path(), &format!("{rel}/"), key, depth + 1, out);
            }
            continue;
        }
        let ext = name.rsplit_once('.').map(|(_, x)| x.to_ascii_lowercase()).unwrap_or_default();
        if !kind.is_file() || !EXTENSIONS.contains(&ext.as_str()) {
            continue;
        }
        let Ok(meta) = e.metadata() else { continue };
        let version = format!("{:x}-{:x}", paths::modified_ms(&meta), meta.len());
        out.push((rel.clone(), format!("stable-skin/{key}/{}/{version}", hex(&rel))));
    }
}

/// The file behind `stable-skin/<key>/<hex name>/…`: inside the skin's own folder, never outside it.
pub fn served(key: &str, hex_name: &str) -> Option<PathBuf> {
    inside(folder(key)?, &unhex(hex_name)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_skins_folder() {
        let dir = std::env::temp_dir().join(format!("fumen-stable-skins-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let skin = dir.join("Skins").join("- My skin [4K] ä");
        std::fs::create_dir_all(skin.join("Mania")).unwrap();
        std::fs::create_dir_all(dir.join("Skins").join("another")).unwrap();
        std::fs::create_dir_all(dir.join("Songs")).unwrap();
        std::fs::write(dir.join("osu!.db"), b"x").unwrap();
        std::fs::write(dir.join("osu!.Player.cfg"), "Volume = 1\r\nSkin = - my skin [4K] ä\r\n").unwrap();
        std::fs::write(dir.join("Skins").join("loose.osk"), b"x").unwrap();
        std::fs::write(skin.join("skin.ini"), b"[General]").unwrap();
        std::fs::write(skin.join("source.psd"), b"x").unwrap();
        std::fs::write(skin.join("Mania").join("Key1@2x.PNG"), b"png").unwrap();

        let install = paths::inspect_stable(&dir).unwrap();
        let (skins, selected) = list(Some(&install));
        assert_eq!(skins.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["- My skin [4K] ä", "another"]);
        assert_eq!(selected.as_deref(), Some(skins[0].id.as_str()));
        assert!(is_stable(&skins[0].id));

        let mut got = files(&skins[0].id).unwrap();
        got.sort();
        assert_eq!(got.iter().map(|f| f.0.as_str()).collect::<Vec<_>>(), ["Mania/Key1@2x.PNG", "skin.ini"]);
        let parts: Vec<&str> = got[0].1.split('/').collect();
        assert_eq!((parts.len(), parts[0]), (4, "stable-skin"));
        assert_eq!(std::fs::read(served(parts[1], parts[2]).unwrap()).unwrap(), b"png");
        assert_eq!(served(parts[1], &hex("../another/x.png")), None);
        assert_eq!(served(parts[1], &hex("C:/x.png")), None);
        assert_eq!(served("nope", &hex("skin.ini")), None);
        assert!(files("stable-nope").is_none());

        // without stable (not found, or switched off) there are none
        assert!(list(None).0.is_empty());
        assert!(files(&skins[0].id).is_none());
        let _ = std::fs::remove_dir_all(dir);
    }
}
