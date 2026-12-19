#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod files;
use tauri::{
    menu::{Menu, SubmenuBuilder},
    Emitter, Manager,
};

#[tauri::command]
fn clipboard(text: String, html: Option<String>) -> Result<(), String> {
    let mut board = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    if let Some(html) = html {
        board.set_html(html, Some(text))
    } else {
        board.set_text(text)
    }
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn finish(app: tauri::AppHandle) {
    app.exit(0)
}

fn main() {
    let builder = tauri::Builder::default()
        .manage(files::Workspace::default())
        .menu(|app| {
            let menu = Menu::default(app)?;
            let actions = SubmenuBuilder::new(app, "Markdown")
                .text("new", "New Draft")
                .text("templates", "New from Template…")
                .separator()
                .text("file", "Open Markdown…")
                .text("pick", "Open Folder…")
                .text("save", "Save")
                .separator()
                .text("mode", "Cycle View")
                .text("commands", "Command Palette…")
                .text("copy", "Copy As…")
                .text("keys", "Keyboard Shortcuts")
                .build()?;
            menu.insert(&actions, 2)?;
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            let _ = app.emit("menu-action", event.id().0.clone());
        });
    #[cfg(not(feature = "bench"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        files::folder,
        files::read,
        files::image,
        files::save,
        files::rename_file,
        files::refresh,
        clipboard,
        finish
    ]);
    #[cfg(feature = "bench")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        files::folder,
        files::read,
        files::image,
        files::save,
        files::rename_file,
        files::refresh,
        clipboard,
        finish,
        report
    ]);
    builder
        .build(tauri::generate_context!())
        .expect("Kern failed to start")
        .run(|app, event| match event {
            tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } => {
                api.prevent_exit();
                let _ = app.emit("request-quit", ());
            }
            tauri::RunEvent::WindowEvent {
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } => {
                api.prevent_close();
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.emit("request-quit", ());
                }
            }
            _ => {}
        });
}
#[cfg(feature = "bench")]
#[tauri::command]
fn report(data: serde_json::Value) {
    println!("KERN_BENCH {data}");
}
