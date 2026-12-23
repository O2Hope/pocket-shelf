use super::*;
use crate::files::title_id;
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, fs, path::Path};

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Game {
    pub id: String,
    pub path: String,
    pub size: u64,
    pub missing: bool,
    pub tid: String,
    pub name: String,
    pub region: String,
    pub publisher: String,
    pub code: String,
    pub edited: bool,
}
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Library {
    pub games: Vec<Game>,
    // Keep the original ID for artwork and manual edits on explicit reimport.
    #[serde(default)]
    removed: Vec<Game>,
    pub folders: Vec<String>,
    pub ip: String,
}
pub struct Store(pub Mutex<Connection>);
impl Store {
    pub fn new(c: Connection) -> Self {
        c.execute_batch(
            "CREATE TABLE IF NOT EXISTS shelf(key TEXT PRIMARY KEY,value TEXT NOT NULL);",
        )
        .unwrap();
        Self(Mutex::new(c))
    }
    pub fn update<T>(&self, f: impl FnOnce(&mut Library) -> Result<T>) -> Result<T> {
        let c = self.0.lock().map_err(err)?;
        let previous = match c.query_row("SELECT value FROM shelf WHERE key='library'", [], |r| {
            r.get::<_, String>(0)
        }) {
            Ok(s) => Some(s),
            Err(rusqlite::Error::QueryReturnedNoRows) => None,
            Err(e) => return Err(err(e)),
        };
        let mut lib: Library = previous
            .as_deref()
            .map(serde_json::from_str)
            .transpose()
            .map_err(err)?
            .unwrap_or_default();
        let out = f(&mut lib)?;
        let updated = serde_json::to_string(&lib).map_err(err)?;
        if previous.as_ref() == Some(&updated) {
            return Ok(out);
        }
        c.execute("REPLACE INTO shelf VALUES ('library',?1)", [updated])
            .map_err(err)?;
        Ok(out)
    }
}
fn cia(p: &Path) -> bool {
    p.extension().is_some_and(|x| x.eq_ignore_ascii_case("cia"))
}
fn key(s: &str) -> String {
    if cfg!(windows) {
        s.to_lowercase()
    } else {
        s.into()
    }
}
impl Library {
    fn remove(&mut self, ids: &HashSet<String>) {
        self.games.retain(|game| {
            if ids.contains(&game.id) {
                self.removed.push(game.clone());
                false
            } else {
                true
            }
        });
    }

    fn scan(&mut self, paths: Vec<String>) {
        let mut seen: HashSet<_> = self.games.iter().map(|g| key(&g.path)).collect();
        for path in paths {
            let p = Path::new(&path);
            if p.is_dir() {
                if !self.folders.iter().any(|s| key(s) == key(&path)) {
                    self.folders.push(path)
                }
            } else if p.is_file() && cia(p) {
                let k = key(&path);
                if let Some(i) = self.removed.iter().position(|game| key(&game.path) == k) {
                    let mut old = self.removed.swap_remove(i);
                    if old.tid.is_empty() || title_id(p).as_ref() == Some(&old.tid) {
                        old.path = path.clone();
                        self.games.push(old);
                        seen.insert(k);
                        continue;
                    }
                }
                self.add(p, &mut seen)
            }
        }
        seen.extend(self.removed.iter().map(|game| key(&game.path)));
        for root in self.folders.clone() {
            for e in walkdir::WalkDir::new(root).into_iter().flatten() {
                if e.file_type().is_file() && cia(e.path()) {
                    self.add(e.path(), &mut seen)
                }
            }
        }
        for g in &mut self.games {
            let p = Path::new(&g.path);
            g.missing = true;
            if let Ok(m) = p.metadata() {
                if m.is_file() {
                    g.missing = false;
                    if m.len() != g.size || g.tid.is_empty() {
                        g.tid = title_id(p).unwrap_or_default()
                    }
                    g.size = m.len()
                }
            }
        }
    }
    fn add(&mut self, p: &Path, seen: &mut HashSet<String>) {
        let path = p.to_string_lossy().to_string();
        if seen.insert(key(&path)) {
            self.games.push(Game {
                id: random_id(),
                path,
                name: p
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string(),
                ..Default::default()
            })
        }
    }
    pub fn selected(&self, ids: &[String]) -> Result<Vec<Game>> {
        if ids.is_empty() {
            return Err("Select games first.".into());
        }
        ids.iter()
            .map(|id| {
                let g = self
                    .games
                    .iter()
                    .find(|g| &g.id == id)
                    .ok_or("File no longer in library")?;
                if g.size == 0 || fs::metadata(&g.path).map(|m| m.len()).ok() != Some(g.size) {
                    return Err(format!("Check the source file for {} and rescan.", g.name));
                }
                Ok(g.clone())
            })
            .collect()
    }
}
#[tauri::command]
pub async fn scan(app: tauri::AppHandle, paths: Vec<String>) -> Result<Library> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Store>().update(|l| {
            l.scan(paths);
            Ok(l.clone())
        })
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub fn change(
    store: tauri::State<Store>,
    action: String,
    id: String,
    value: String,
) -> Result<Library> {
    store.update(|l| {
        match action.as_str() {
            "remove" => l.remove(&serde_json::from_str(&value).map_err(err)?),
            "unwatch" => l.folders.retain(|s| s != &value),
            "ip" => l.ip = value,
            "relink" => {
                let p = Path::new(&value);
                if !p.is_file() || !cia(p) {
                    return Err("Choose a .cia file.".into());
                }
                let tid = title_id(p).unwrap_or_default();
                let old = l.games.iter().find(|g| g.id == id).ok_or("Unknown game")?;
                if !old.tid.is_empty() && old.tid != tid {
                    return Err("This title ID does not match the missing file.".into());
                }
                l.games
                    .retain(|g| g.id == id || key(&g.path) != key(&value));
                l.removed.retain(|game| key(&game.path) != key(&value));
                let g = l.games.iter_mut().find(|g| g.id == id).unwrap();
                g.path = value;
                g.size = fs::metadata(&g.path).map_err(err)?.len();
                g.tid = tid;
                g.missing = false;
            }
            "edit" | "auto" => {
                let data: Game = serde_json::from_str(&value).map_err(err)?;
                if let Some(g) = l.games.iter_mut().find(|g| g.id == id) {
                    if action == "auto" {
                        g.code = data.code
                    }
                    if action == "edit" || !g.edited {
                        g.name = data.name;
                        g.region = data.region;
                        g.publisher = data.publisher;
                        g.edited = action == "edit"
                    }
                }
            }
            _ => return Err("Unknown action".into()),
        }
        Ok(l.clone())
    })
}
fn image(data: &[u8]) -> Result<String> {
    if data.len() > 5_000_000 {
        return Err("Choose an image smaller than 5 MB.".into());
    }
    let mime = if data.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else if data.starts_with(b"\x89PNG") {
        "png"
    } else if data.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return Err("Use a PNG, JPEG or WebP cover.".into());
    };
    Ok(format!(
        "data:image/{mime};base64,{}",
        STANDARD.encode(data)
    ))
}
#[tauri::command]
pub fn cover(
    store: tauri::State<Store>,
    id: String,
    data: Option<String>,
    auto: bool,
) -> Result<String> {
    let c = store.0.lock().map_err(err)?;
    let k = format!("cover:{id}");
    if let Some(s) = data {
        if !s.starts_with("data:image/") || s.len() > 7_000_000 {
            return Err("Invalid cover".into());
        }
        c.execute(
            if auto {
                "INSERT OR IGNORE INTO shelf VALUES (?1,?2)"
            } else {
                "REPLACE INTO shelf VALUES (?1,?2)"
            },
            params![k, s],
        )
        .map_err(err)?;
    }
    c.query_row("SELECT value FROM shelf WHERE key=?1", [k], |r| r.get(0))
        .or_else(|e| {
            if e == rusqlite::Error::QueryReturnedNoRows {
                Ok(String::new())
            } else {
                Err(err(e))
            }
        })
}
#[tauri::command]
pub async fn artwork(code: String, region: String) -> Result<String> {
    if code.len() != 4
        || !code.bytes().all(|c| c.is_ascii_alphanumeric())
        || !["US", "EN", "JA", "KO", "ZHTW"].contains(&region.as_str())
    {
        return Err("Invalid artwork ID".into());
    }
    let url = format!("https://art.gametdb.com/3ds/cover/{region}/{code}.jpg");
    image(&download(url).await?)
}
#[tauri::command]
pub async fn catalog(app: tauri::AppHandle) -> Result<serde_json::Value> {
    let path = app.path().app_data_dir().map_err(err)?.join("catalog.json");
    let cached: Option<serde_json::Value> = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok());
    if path
        .metadata()
        .and_then(|m| m.modified())
        .ok()
        .and_then(|m| m.elapsed().ok())
        .is_some_and(|t| t.as_secs() < 604800)
    {
        if let Some(c) = cached {
            return Ok(c);
        }
    }
    let mut entries = serde_json::Map::new();
    let mut complete = true;
    for (r, region) in [
        ("US", "US"),
        ("GB", "EN"),
        ("JP", "JA"),
        ("KR", "KO"),
        ("TW", "ZHTW"),
    ] {
        let url = format!(
            "https://raw.githubusercontent.com/hax0kartik/3dsdb/master/jsons/list_{r}.json"
        );
        let Ok(res) = download(url).await else {
            complete = false;
            continue;
        };
        let Ok(rows) = serde_json::from_slice::<Vec<serde_json::Value>>(&res) else {
            complete = false;
            continue;
        };
        for row in rows {
            let Some(id) = row["TitleID"].as_str() else {
                continue;
            };
            let code = row["Product Code"]
                .as_str()
                .unwrap_or("")
                .split('-')
                .next_back()
                .unwrap_or("");
            entries.entry(id.to_ascii_uppercase()).or_insert_with(||serde_json::json!({"name":row["Name"],"publisher":row["Publisher"],"region":region,"code":code}));
        }
    }
    if entries.is_empty() {
        return cached
            .ok_or_else(|| "Catalog unavailable. Local games are still accessible.".into());
    }
    if complete {
        let _ = fs::write(path, serde_json::to_vec(&entries).map_err(err)?);
    }
    Ok(entries.into())
}

// Use the OS curl client only for the fixed HTTPS catalog and cover endpoints above.
async fn download(url: String) -> Result<Vec<u8>> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        let mut cmd = {
            use std::os::windows::process::CommandExt;
            let root = std::env::var_os("SystemRoot").ok_or("Windows folder unavailable")?;
            let mut cmd = std::process::Command::new(Path::new(&root).join("System32/curl.exe"));
            cmd.creation_flags(0x08000000);
            cmd
        };
        #[cfg(not(windows))]
        let mut cmd = std::process::Command::new("curl");
        let output = cmd
            .args([
                "--disable",
                "--fail",
                "--silent",
                "--show-error",
                "--proto",
                "=https",
                "--max-time",
                "15",
                "--max-filesize",
                "16777216",
                "--url",
                &url,
            ])
            .output()
            .map_err(err)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).into_owned());
        }
        Ok(output.stdout)
    })
    .await
    .map_err(err)?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn removal_survives_scans_and_reimport_preserves_edits() {
        let root = std::env::temp_dir().join(random_id());
        fs::create_dir(&root).unwrap();
        let path = root.join("Game.cia");
        let moved = root.join("Moved.cia");
        fs::write(&path, b"original").unwrap();
        fs::write(&moved, b"second").unwrap();
        let mut lib: Library =
            serde_json::from_str(r#"{"games":[],"folders":[],"ip":""}"#).unwrap();
        lib.scan(vec![root.display().to_string()]);
        assert_eq!(lib.games.len(), 2);
        let game = lib
            .games
            .iter_mut()
            .find(|g| Path::new(&g.path) == path)
            .unwrap();
        game.name = "Custom title".into();
        game.edited = true;
        let id = game.id.clone();
        let relocated = root.join("New location.cia");
        fs::rename(&moved, &relocated).unwrap();
        lib.scan(vec![]);
        assert_eq!(lib.games.len(), 3);
        let ids = lib
            .games
            .iter()
            .filter(|g| g.missing || g.id == id)
            .map(|g| g.id.clone())
            .collect();
        lib.remove(&ids);
        let mut reloaded: Library =
            serde_json::from_str(&serde_json::to_string(&lib).unwrap()).unwrap();
        reloaded.scan(vec![]);
        assert_eq!(reloaded.games.len(), 1);
        assert_eq!(Path::new(&reloaded.games[0].path), relocated);
        assert_eq!(fs::read(&path).unwrap(), b"original");
        reloaded.scan(vec![path.display().to_string()]);
        reloaded.scan(vec![]);
        assert_eq!(reloaded.games.len(), 2);
        assert!(reloaded
            .games
            .iter()
            .any(|g| g.id == id && g.name == "Custom title"));
        fs::remove_file(path).unwrap();
        fs::remove_file(relocated).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
