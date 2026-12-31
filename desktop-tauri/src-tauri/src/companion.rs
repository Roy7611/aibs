use serde_json::{json, Value};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const DEFAULT_EXTENSION_ID: &str = "ebabghjlcaeojkpljdcpnkjkegifgjhe";

fn agent_url(agent_id: &str) -> Option<&'static str> {
    match agent_id {
        "deepseek" => Some("https://chat.deepseek.com/"),
        "kimi" => Some("https://www.kimi.com/"),
        "doubao" => Some("https://www.doubao.com/chat/"),
        "qwen" => Some("https://www.qianwen.com/chat"),
        "yuanbao" => Some("https://yuanbao.tencent.com/"),
        "chatgpt" => Some("https://chatgpt.com/"),
        "claude" => Some("https://claude.ai/new"),
        "google" => Some("https://www.google.com/search?udm=50"),
        "gemini" => Some("https://gemini.google.com/app"),
        _ => None,
    }
}

fn is_repo_root(path: &Path) -> bool {
    path.join("browser-extension/dist-extension/manifest.json").is_file()
}

fn find_repo_root() -> Result<PathBuf, String> {
    if let Some(root) = env::var_os("AIBS_REPO_ROOT") {
        let root = PathBuf::from(root);
        if is_repo_root(&root) {
            return Ok(root);
        }
        return Err("AIBS_REPO_ROOT 中没有已构建的浏览器扩展。".to_owned());
    }

    let mut starts = Vec::new();
    if let Ok(directory) = env::current_dir() {
        starts.push(directory);
    }
    if let Ok(executable) = env::current_exe() {
        if let Some(directory) = executable.parent() {
            starts.push(directory.to_path_buf());
        }
    }
    for start in starts {
        for ancestor in start.ancestors().take(9) {
            if is_repo_root(ancestor) {
                return Ok(ancestor.to_path_buf());
            }
        }
    }
    Err("未找到浏览器扩展，请先构建 browser-extension/dist-extension。".to_owned())
}

fn edge_path() -> Result<PathBuf, String> {
    if let Some(path) = env::var_os("AIBS_EDGE_PATH") {
        let path = PathBuf::from(path);
        if path.is_file() {
            return Ok(path);
        }
        return Err("AIBS_EDGE_PATH 指向的浏览器不存在。".to_owned());
    }
    let mut candidates = vec![
        PathBuf::from(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        PathBuf::from(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
    ];
    for variable in ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"] {
        if let Some(root) = env::var_os(variable) {
            candidates.push(PathBuf::from(root).join("Microsoft/Edge/Application/msedge.exe"));
        }
    }
    candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| "未找到 Microsoft Edge，请先安装 Edge。".to_owned())
}

fn native_host_path(repo: &Path) -> Result<PathBuf, String> {
    if let Some(path) = env::var_os("AIBS_NATIVE_HOST") {
        let path = PathBuf::from(path);
        if path.is_file() {
            return Ok(path);
        }
        return Err("AIBS_NATIVE_HOST 指向的原生宿主不存在。".to_owned());
    }
    let root = repo.join("desktop-tauri").join("native-host").join("target");
    for profile in ["release", "debug"] {
        let candidate = root.join(profile).join("aibs-native-host.exe");
        if candidate.is_file() {
            return Ok(candidate);
        }
    }
    Err("未找到浏览器原生宿主，请先构建 aibs-native-host。".to_owned())
}

#[cfg(windows)]
fn register_native_host(repo: &Path, config_root: &Path, extension_id: &str) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let source_host = native_host_path(repo)?;
    let local = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(dirs::data_local_dir)
        .ok_or_else(|| "无法定位浏览器原生宿主配置目录。".to_owned())?;
    let directory = local.join("AIBS").join("native-messaging");
    fs::create_dir_all(&directory).map_err(|error| format!("无法创建原生宿主配置目录：{error}"))?;
    let host = directory.join("aibs-native-host.exe");
    fs::copy(&source_host, &host).map_err(|error| format!("无法安装浏览器原生宿主：{error}"))?;
    let manifest_path = directory.join("com.aibs.desktop.json");
    let manifest = json!({
        "name": "com.aibs.desktop",
        "description": "AI头脑风暴桌面宿主连接",
        "path": host.to_string_lossy().replace('/', "\\"),
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{extension_id}/")],
    });
    let manifest_json = serde_json::to_vec_pretty(&manifest)
        .map_err(|error| format!("无法生成原生宿主配置：{error}"))?;
    fs::write(&manifest_path, manifest_json)
        .map_err(|error| format!("无法写入原生宿主配置：{error}"))?;
    let host_config = json!({ "configDir": config_root.to_string_lossy() });
    let host_config_json = serde_json::to_vec_pretty(&host_config)
        .map_err(|error| format!("无法生成桌面连接配置：{error}"))?;
    fs::write(directory.join("desktop-config.json"), host_config_json)
        .map_err(|error| format!("无法写入桌面连接配置：{error}"))?;

    let current_user = RegKey::predef(HKEY_CURRENT_USER);
    let manifest_value = manifest_path.to_string_lossy().to_string();
    for path in [
        r"Software\Google\Chrome\NativeMessagingHosts\com.aibs.desktop",
        r"Software\Microsoft\Edge\NativeMessagingHosts\com.aibs.desktop",
    ] {
        let (key, _) = current_user
            .create_subkey(path)
            .map_err(|error| format!("无法创建浏览器原生宿主注册项：{error}"))?;
        key.set_value("", &manifest_value)
            .map_err(|error| format!("无法注册浏览器原生宿主：{error}"))?;
    }
    Ok(())
}

#[cfg(not(windows))]
fn register_native_host(
    _repo: &Path,
    _config_root: &Path,
    _extension_id: &str,
) -> Result<(), String> {
    Err("当前伴侣浏览器自动恢复仅支持 Windows。".to_owned())
}

fn ensure_developer_mode(profile: &Path) -> Result<(), String> {
    // Chromium disables command-line developer extensions after a restart unless
    // developer mode was enabled in this dedicated profile. Never touch the
    // user's everyday browser profile: this file belongs only to AIBS.
    let default_profile = profile.join("Default");
    fs::create_dir_all(&default_profile)
        .map_err(|error| format!("无法创建伴侣浏览器配置：{error}"))?;
    let preferences_path = default_profile.join("Preferences");
    let mut preferences = if preferences_path.is_file() {
        serde_json::from_slice::<Value>(
            &fs::read(&preferences_path)
                .map_err(|error| format!("无法读取伴侣浏览器配置：{error}"))?,
        )
        .map_err(|error| format!("伴侣浏览器配置格式无效：{error}"))?
    } else {
        json!({})
    };
    let root = preferences
        .as_object_mut()
        .ok_or_else(|| "伴侣浏览器配置根节点无效。".to_owned())?;
    let extensions = root
        .entry("extensions")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(|| "伴侣浏览器扩展配置无效。".to_owned())?;
    let ui = extensions
        .entry("ui")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(|| "伴侣浏览器界面配置无效。".to_owned())?;
    if ui.get("developer_mode").and_then(Value::as_bool) == Some(true) {
        return Ok(());
    }
    ui.insert("developer_mode".to_owned(), json!(true));
    let contents = serde_json::to_vec_pretty(&preferences)
        .map_err(|error| format!("无法生成伴侣浏览器配置：{error}"))?;
    fs::write(&preferences_path, contents)
        .map_err(|error| format!("无法启用伴侣浏览器开发者模式：{error}"))
}

#[cfg(windows)]
fn ensure_windows_process_environment(command: &mut Command) {
    // Chromium's Windows native-messaging launcher requires ComSpec even when
    // the host is an executable. Some desktop launchers do not inherit it.
    if env::var_os("ComSpec").is_none() {
        let com_spec = env::var_os("SystemRoot")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
            .join("System32")
            .join("cmd.exe");
        command.env("ComSpec", com_spec);
    }
}

pub fn launch(agent_id: &str, config_root: &Path) -> Result<Value, String> {
    let url = agent_url(agent_id).ok_or_else(|| "不支持打开该 AI 席位。".to_owned())?;
    let repo = find_repo_root()?;
    let edge = edge_path()?;
    let extension = repo.join("browser-extension/dist-extension");
    let profile = env::var_os("AIBS_COMPANION_PROFILE")
        .map(PathBuf::from)
        .unwrap_or_else(|| config_root.join("companion-edge-profile"));
    let extension_id =
        env::var("AIBS_EXTENSION_ID").unwrap_or_else(|_| DEFAULT_EXTENSION_ID.to_owned());
    fs::create_dir_all(&profile).map_err(|error| format!("无法创建伴侣浏览器配置目录：{error}"))?;
    ensure_developer_mode(&profile)?;
    register_native_host(&repo, config_root, &extension_id)?;

    let mut command = Command::new(edge);
    command
        .current_dir(&repo)
        .arg(format!("--user-data-dir={}", profile.display()))
        .arg(format!(
            "--disable-extensions-except={}",
            extension.display()
        ))
        .arg(format!("--load-extension={}", extension.display()))
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg(format!(
            "chrome-extension://{extension_id}/workspace/index.html"
        ))
        .arg(url);
    #[cfg(windows)]
    ensure_windows_process_environment(&mut command);
    command
        .spawn()
        .map_err(|error| format!("无法启动伴侣 Edge：{error}"))?;

    Ok(json!({ "ok": true, "url": url }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn companion_urls_are_fixed_https_pages() {
        for agent in [
            "deepseek", "kimi", "doubao", "qwen", "yuanbao", "chatgpt", "claude", "google",
            "gemini",
        ] {
            assert!(agent_url(agent).unwrap().starts_with("https://"));
        }
        assert!(agent_url("unknown").is_none());
        assert!(agent_url("javascript:alert(1)").is_none());
    }

    #[test]
    fn developer_mode_preserves_dedicated_profile_preferences() {
        let profile = env::temp_dir().join(format!("aibs-companion-test-{}", std::process::id()));
        let default_profile = profile.join("Default");
        fs::create_dir_all(&default_profile).unwrap();
        fs::write(
            default_profile.join("Preferences"),
            r#"{"homepage":"https://example.com","extensions":{"ui":{"allow_chrome_webstore":true}}}"#,
        )
        .unwrap();

        ensure_developer_mode(&profile).unwrap();
        ensure_developer_mode(&profile).unwrap();

        let preferences: Value =
            serde_json::from_slice(&fs::read(default_profile.join("Preferences")).unwrap())
                .unwrap();
        assert_eq!(preferences["homepage"], "https://example.com");
        assert_eq!(
            preferences["extensions"]["ui"]["allow_chrome_webstore"],
            true
        );
        assert_eq!(preferences["extensions"]["ui"]["developer_mode"], true);
        let _ = fs::remove_dir_all(profile);
    }
}
