mod companion;
mod desktop_core;

use desktop_core::{config_root, DesktopCore};
use serde_json::{json, Value};
use tauri::{Manager, State};

#[tauri::command]
async fn desktop_request(message: Value, core: State<'_, DesktopCore>) -> Result<Value, String> {
    core.request(message).await
}

#[tauri::command]
fn desktop_status(core: State<'_, DesktopCore>) -> Value {
    json!({ "connected": core.is_connected() })
}

#[tauri::command]
fn desktop_launch_companion(agent_id: String) -> Result<Value, String> {
    let root = config_root().map_err(|error| error.to_string())?;
    companion::launch(&agent_id, &root)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let core = DesktopCore::start(app.handle().clone())?;
            app.manage(core);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop_request,
            desktop_status,
            desktop_launch_companion
        ])
        .run(tauri::generate_context!())
        .expect("AI头脑风暴桌面应用启动失败");
}
