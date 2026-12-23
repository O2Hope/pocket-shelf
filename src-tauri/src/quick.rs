use super::*;
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Command, Stdio},
};

static WORKER: Mutex<()> = Mutex::new(());
static WRITING: Mutex<Option<String>> = Mutex::new(None);

pub fn active_job() -> Option<String> {
    WRITING.lock().unwrap().clone()
}

struct WriteGuard;
impl WriteGuard {
    fn new(job: &str) -> Self {
        *WRITING.lock().unwrap() = Some(job.to_owned());
        Self
    }
}
impl Drop for WriteGuard {
    fn drop(&mut self) {
        *WRITING.lock().unwrap() = None;
    }
}

#[test]
fn close_guard_releases_on_failure() {
    let failure = || -> Result<()> {
        let _guard = WriteGuard::new("test");
        assert_eq!(active_job().as_deref(), Some("test"));
        Err("interrupted".into())
    };
    assert!(failure().is_err());
    assert!(active_job().is_none());
}

fn package(game: &library::Game, seen: &mut HashSet<String>) -> Result<Value> {
    let tid = files::title_id(Path::new(&game.path))
        .ok_or("Unreadable CIA. Rescan or use Copy for FBI.")?
        .to_lowercase();
    if !tid.starts_with("00040000")
        || !tid.eq_ignore_ascii_case(&game.tid)
        || !seen.insert(tid.clone())
    {
        return Err(
            "Select one CIA per base game. Rescan changed files or use Copy for FBI.".into(),
        );
    }
    Ok(json!({"id":game.id,"tid":tid,"path":game.path}))
}

#[tauri::command]
pub async fn quick_sd(
    app: tauri::AppHandle,
    ids: Vec<String>,
    path: String,
    folder: Option<String>,
    token: Option<String>,
    reinstall: Vec<String>,
    job: String,
    action: Option<String>,
) -> Result<Value> {
    let games = app.state::<Store>().update(|l| l.selected(&ids))?;
    let data = app
        .path()
        .app_local_data_dir()
        .map_err(err)?
        .join("QuickInstall");
    if token.is_some()
        && !matches!(
            action.as_deref(),
            Some("install" | "clean" | "retry" | "finalizer")
        )
    {
        return Err("Unknown SD operation. Restart Pocket Shelf.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // A refresh can arrive while the previous read-only scan is still exiting.
        let _guard = WORKER.lock().map_err(err)?;
        let _writing = token.as_ref().map(|_| WriteGuard::new(&job));
        let drive = transfer::list_drives()
            .into_iter()
            .find(|d| {
                d.path == path
                    && d.format.eq_ignore_ascii_case("FAT32")
                    && Path::new(&path).join("Nintendo 3DS").is_dir()
            })
            .ok_or("Connect an initialized FAT32 3DS card to use quick install.")?;
        if folder.is_some() && token.is_some() {
            return Err("Finish profile setup first.".into());
        }
        let mut seen = HashSet::new();
        let games = games
            .iter()
            .map(|g| package(g, &mut seen))
            .collect::<Result<Vec<_>>>()?;
        let request = json!({
            "games":games, "data":data, "path":path, "folder":folder, "serial":drive.serial,
            "token":token, "reinstall":reinstall, "action":action
        });
        run(&request, |event| {
            let _ = app.emit(
                "quick-progress",
                json!({"job":job,"stage":event["stage"],"done":event["done"]}),
            );
        })
    })
    .await
    .map_err(err)?
}

#[cfg(all(not(test), unix))]
const BINARY: &[u8] = include_bytes!("../target/quick/worker");
#[cfg(all(not(test), windows))]
const BINARY: &[u8] = include_bytes!("../target/quick/worker.exe");
#[cfg(test)]
const BINARY: &[u8] = &[];

fn run(request: &Value, notify: impl Fn(Value)) -> Result<Value> {
    let dir = std::env::temp_dir().join(format!("pocket-{}", random_id()));
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        fs::DirBuilder::new()
            .mode(0o700)
            .create(&dir)
            .map_err(err)?;
    }
    #[cfg(windows)]
    fs::create_dir(&dir).map_err(err)?;
    let exe = dir.join(format!("PocketInstall{}", std::env::consts::EXE_SUFFIX));
    let result = (|| {
        fs::write(&exe, BINARY).map_err(err)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&exe, fs::Permissions::from_mode(0o700)).map_err(err)?;
        }
        let mut command = Command::new(&exe);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .current_dir(&dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(err)?;
        let mut input = child.stdin.take().unwrap();
        let sent = input.write_all(request.to_string().as_bytes());
        drop(input);
        let mut response =
            Err("Installer interrupted. Review the SD and backups before retrying.".into());
        for line in BufReader::new(child.stdout.take().unwrap())
            .lines()
            .map_while(std::io::Result::ok)
        {
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if let Some(e) = v["error"].as_str() {
                response = Err(e.to_string())
            } else if let Some(result) = v.get("result") {
                response = Ok(result.clone())
            } else {
                notify(v)
            }
        }
        let status = child.wait().map_err(err)?;
        sent.map_err(err)?;
        if !status.success() {
            return Err("Installer stopped unexpectedly. Check the SD and local backups.".into());
        }
        response
    })();
    let _ = fs::remove_file(exe);
    let _ = fs::remove_dir(dir);
    result
}

#[test]
fn reject_duplicate_or_changed_titles() {
    let path = std::env::temp_dir().join(random_id());
    let mut bytes = vec![0u8; 0x240];
    bytes[..4].copy_from_slice(&0x40u32.to_le_bytes());
    bytes[0x40..0x44].copy_from_slice(&0x10004u32.to_be_bytes());
    bytes[0x1cc..0x1d4].copy_from_slice(&0x0004000000030800u64.to_be_bytes());
    fs::write(&path, bytes).unwrap();
    let mut game = library::Game {
        path: path.to_string_lossy().into_owned(),
        tid: "0004000000030800".into(),
        ..Default::default()
    };
    let mut seen = HashSet::new();
    assert!(package(&game, &mut seen).is_ok());
    assert!(package(&game, &mut seen).is_err());
    game.tid = "0004000000030900".into();
    assert!(package(&game, &mut HashSet::new()).is_err());
    fs::remove_file(path).unwrap();
}
