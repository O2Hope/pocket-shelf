use super::*;
use crate::files::{copy_files, packet};
use serde::Serialize;
use std::{
    io::{self, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream, UdpSocket},
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tiny_http::{Header, Method, Response, Server};
#[derive(Clone, Default)]
struct CancellationToken(Arc<AtomicBool>);
impl CancellationToken {
    fn cancel(&self) {
        self.0.store(true, Ordering::Release)
    }
    fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
}
#[derive(Default)]
pub struct Session(Mutex<Option<CancellationToken>>);
impl Session {
    fn start(&self) -> Result<CancellationToken> {
        let t = CancellationToken::default();
        if let Some(old) = self.0.lock().map_err(err)?.replace(t.clone()) {
            old.cancel()
        }
        Ok(t)
    }
}
#[tauri::command]
pub fn stop(session: tauri::State<Session>) {
    if let Some(t) = session.0.lock().unwrap().take() {
        t.cancel()
    }
}
#[derive(Serialize)]
struct Checklist {
    launcher: bool,
    movable: bool,
    boot9: bool,
    seeddb: bool,
    archive: bool,
}

// Only check names and sizes. The installer validates a profile after the user selects it.
fn check_setup(root: &Path) -> Checklist {
    let present = |name: &str| {
        root.join(name)
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() > 0)
    };
    Checklist {
        launcher: present("boot.3dsx"),
        movable: present("gm9/out/movable.sed"),
        boot9: present("gm9/out/boot9.bin"),
        seeddb: present("gm9/out/seeddb.bin"),
        archive: present("gm9/out/essential.exefs"),
    }
}

#[test]
fn distinguishes_backups_from_individual_files() {
    let root = std::env::temp_dir().join(crate::random_id());
    let out = root.join("gm9/out");
    std::fs::create_dir_all(&out).unwrap();
    std::fs::write(out.join("essential.exefs"), b"archive").unwrap();
    std::fs::write(out.join("boot9.bin"), b"").unwrap();
    std::fs::write(out.join("boot.3dsx"), b"wrong location").unwrap();
    let first = check_setup(&root);
    assert!(first.archive && !first.movable && !first.boot9 && !first.launcher);
    for name in ["boot9.bin", "movable.sed", "seeddb.bin"] {
        std::fs::write(out.join(name), b"sample").unwrap();
    }
    std::fs::write(root.join("boot.3dsx"), b"sample").unwrap();
    let second = check_setup(&root);
    assert!(second.launcher && second.boot9 && second.movable && second.seeddb);
    std::fs::remove_dir_all(root).unwrap();
}

#[derive(Serialize)]
pub struct Drive {
    setup: Checklist,
    pub(crate) path: String,
    #[serde(skip)]
    pub(crate) serial: u32,
    name: String,
    free: u64,
    capacity: u64,
    pub(crate) format: String,
}
#[tauri::command]
pub async fn drives() -> Result<Vec<Drive>> {
    tauri::async_runtime::spawn_blocking(list_drives)
        .await
        .map_err(err)
}

pub(crate) fn list_drives() -> Vec<Drive> {
    #[cfg(windows)]
    {
        windows_drives()
    }
    #[cfg(target_os = "linux")]
    {
        unix_drives::linux()
    }
    #[cfg(target_os = "macos")]
    {
        unix_drives::macos()
    }
}
#[cfg(any(test, unix))]
mod unix_drives;
#[cfg(windows)]
fn windows_drives() -> Vec<Drive> {
    use std::ptr::null_mut;
    use windows_sys::Win32::Storage::FileSystem::*;
    let mut drives = vec![];
    // SAFETY: each root is nul terminated, buffers are writable for the stated lengths.
    let mask = unsafe { GetLogicalDrives() };
    for i in 0u8..26 {
        if mask & (1u32 << i) == 0 {
            continue;
        }
        let path = format!("{}:\\", (b'A' + i) as char);
        let root: Vec<_> = path.encode_utf16().chain(Some(0)).collect();
        let kind = unsafe { GetDriveTypeW(root.as_ptr()) };
        if kind != 2 && !(kind == 3 && Path::new(&path).join("Nintendo 3DS").is_dir()) {
            continue;
        }
        let mut free = 0u64;
        let mut capacity = 0u64;
        let mut name = [0u16; 261];
        let mut serial = 0;
        let mut format = [0u16; 64];
        unsafe {
            if GetDiskFreeSpaceExW(root.as_ptr(), &mut free, &mut capacity, null_mut()) == 0 {
                continue;
            }
            if GetVolumeInformationW(
                root.as_ptr(),
                name.as_mut_ptr(),
                name.len() as u32,
                &mut serial,
                null_mut(),
                null_mut(),
                format.as_mut_ptr(),
                format.len() as u32,
            ) == 0
            {
                continue;
            }
        }
        let text =
            |s: &[u16]| String::from_utf16_lossy(s.split(|c| *c == 0).next().unwrap_or_default());
        drives.push(Drive {
            setup: check_setup(Path::new(&path)),
            path,
            serial,
            name: text(&name),
            free,
            capacity,
            format: text(&format),
        });
    }
    drives
}
fn progress(app: &tauri::AppHandle, job: &str, done: u64) {
    let _ = app.emit("progress", serde_json::json!({"job":job,"done":done}));
}
#[tauri::command]
pub async fn copy_sd(
    app: tauri::AppHandle,
    ids: Vec<String>,
    path: String,
    job: String,
) -> Result<String> {
    let games = app.state::<Store>().update(|l| l.selected(&ids))?;
    let cancel = app.state::<Session>().start()?;
    tauri::async_runtime::spawn_blocking(move || {
        let drive = list_drives()
            .into_iter()
            .find(|d| d.path == path)
            .ok_or("Reconnect the SD card.")?;
        if drive.free < games.iter().map(|g| g.size).sum::<u64>() {
            return Err("Not enough space.".into());
        }
        if games.iter().any(|g| g.size > u32::MAX as u64) {
            return Err("A file exceeds the FAT32 size limit.".into());
        }
        let files: Vec<_> = games.iter().map(|g| (g.path.as_str(), g.size)).collect();
        copy_files(
            Path::new(&path),
            &files,
            || cancel.is_cancelled(),
            |n| progress(&app, &job, n),
        )
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub async fn send(
    app: tauri::AppHandle,
    ids: Vec<String>,
    ip: String,
    job: String,
) -> Result<Vec<String>> {
    let games = app.state::<Store>().update(|l| l.selected(&ids))?;
    let target = if ip.is_empty() {
        None
    } else {
        let addr = ip
            .parse::<Ipv4Addr>()
            .map_err(|_| "Enter the IPv4 address shown in FBI.")?;
        if !addr.is_private() && !addr.is_link_local() {
            return Err("Use the console’s private LAN address.".into());
        }
        Some(addr)
    };

    let token = app.state::<Session>().start()?;
    tauri::async_runtime::spawn_blocking(move || {
        let socket = UdpSocket::bind("0.0.0.0:0").map_err(err)?;
        socket
            .connect((target.unwrap_or(Ipv4Addr::new(192, 168, 1, 1)), 5000))
            .map_err(err)?;
        let local = socket.local_addr().map_err(err)?.ip();
        let listener = TcpListener::bind((local, 0)).map_err(err)?;
        let addr = listener.local_addr().map_err(err)?;
        let server = Server::from_listener(listener, None).map_err(err)?;
        let secret = random_id();
        let routes: Vec<_> = (0..games.len())
            .map(|i| format!("/{secret}/{i}.cia"))
            .collect();
        let urls: Vec<_> = routes
            .iter()
            .map(|route| format!("http://{addr}{route}"))
            .collect();
        let mut peer = None;
        if let Some(host) = target {
            let mut conn = TcpStream::connect_timeout(&(host, 5000).into(), Duration::from_secs(6))
                .map_err(err)?;
            conn.set_write_timeout(Some(Duration::from_secs(6)))
                .map_err(err)?;
            if token.is_cancelled() {
                return Err("Canceled.".to_string());
            }
            conn.write_all(&packet(&urls)).map_err(err)?;
            conn.set_nonblocking(true).map_err(err)?;
            peer = Some(conn);
        }
        std::thread::spawn(move || {
            let mut counts = vec![0; games.len()];
            let deadline = Instant::now() + Duration::from_secs(7200);
            while !token.is_cancelled() && Instant::now() < deadline {
                if let Some(c) = &peer {
                    if !matches!(c.peek(&mut [0]),Err(e) if e.kind()==io::ErrorKind::WouldBlock) {
                        break;
                    }
                }
                let req = match server.recv_timeout(Duration::from_millis(250)) {
                    Ok(Some(r)) => r,
                    Ok(None) => continue,
                    Err(_) => break,
                };
                let Some(i) = routes.iter().position(|r| {
                    r == req.url() && matches!(req.method(), Method::Get | Method::Head)
                }) else {
                    let _ = req.respond(Response::empty(404));
                    continue;
                };
                let game = &games[i];
                let Ok(file) = std::fs::File::open(&game.path) else {
                    let _ = req.respond(Response::empty(404));
                    continue;
                };
                if file.metadata().map(|m| m.len()).ok() != Some(game.size) {
                    let _ = req.respond(Response::empty(409));
                    continue;
                }
                let base = counts.iter().sum::<u64>() - counts[i];
                let reader = Tracked {
                    file: file.take(game.size),
                    cancel: &token,
                    deadline,
                    loaded: 0,
                    report: |n| progress(&app, &job, base + n),
                };
                let get = req.method() == &Method::Get;
                let headers = vec![
                    Header::from_bytes("Content-Type", "application/octet-stream").unwrap(),
                    Header::from_bytes("Cache-Control", "no-store").unwrap(),
                ];
                let response = Response::new(
                    tiny_http::StatusCode(200),
                    headers,
                    reader,
                    Some(game.size as usize),
                    None,
                )
                .with_chunked_threshold(usize::MAX);
                if req.respond(response).is_ok() && get {
                    counts[i] = game.size;
                    progress(&app, &job, counts.iter().sum());
                    if counts.iter().all(|n| *n > 0) {
                        break;
                    }
                }
            }
            drop(server);
            let _ = app.emit("ended", job);
        });
        Ok(urls)
    })
    .await
    .map_err(err)?
}
struct Tracked<'a, F> {
    file: io::Take<std::fs::File>,
    cancel: &'a CancellationToken,
    deadline: Instant,
    loaded: u64,
    report: F,
}
impl<F: Fn(u64)> Read for Tracked<'_, F> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.cancel.is_cancelled() || Instant::now() >= self.deadline {
            return Err(io::Error::other("Canceled"));
        }
        let n = self.file.read(buf)?;
        if n == 0 && self.file.limit() != 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        let prev = self.loaded;
        self.loaded += n as u64;
        if self.loaded / 262144 > prev / 262144 && self.file.limit() > 0 {
            (self.report)(self.loaded)
        }
        Ok(n)
    }
}
