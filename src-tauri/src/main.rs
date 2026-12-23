#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use library::Store;
use std::sync::Mutex;
use tauri::{Emitter, Manager};
mod files;
mod library;
mod quick;
mod transfer;
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
#[cfg(not(test))]
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if let Some(job) = quick::active_job() {
                    api.prevent_close();
                    let _ = window.emit("sd-close-blocked", job);
                }
            }
        })
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Store::new(rusqlite::Connection::open(
                dir.join("library.sqlite"),
            )?));
            app.manage(transfer::Session::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library::scan,
            library::change,
            library::cover,
            library::artwork,
            library::catalog,
            transfer::drives,
            transfer::copy_sd,
            quick::quick_sd,
            transfer::send,
            transfer::stop
        ])
        .run(tauri::generate_context!())
        .expect("Could not start Pocket Shelf");
}

fn random_id() -> String {
    use base64::Engine;
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).expect("Operating system randomness unavailable");
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}
