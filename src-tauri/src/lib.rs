use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::Manager;

mod appinfo;
mod igdb;
mod steam_cmd;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_text,
            read_dir,
            path_exists,
            path_kind,
            reg_query,
            host_home,
            open_url,
            open_dir,
            spawn_detached,
            spawn_game,
            running_pids,
            close_pid,
            running_installs,
            close_install,
            appinfo::steam_app_types,
            art_path,
            write_art,
            custom_games_read,
            custom_games_write,
            http_get,
            steam_cmd::steam_set_key,
            steam_cmd::steam_has_key,
            steam_cmd::steam_clear_key,
            steam_cmd::steam_active_user,
            steam_cmd::steam_web_get,
            steam_cmd::steam_data_read,
            steam_cmd::steam_data_write,
            igdb::igdb_status,
            igdb::igdb_connect,
            igdb::igdb_disconnect,
            igdb::igdb_lookup_game,
            open_https,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_dir(path: String) -> Result<Vec<String>, String> {
    let mut names = Vec::new();
    for entry in std::fs::read_dir(&path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if let Some(name) = entry.file_name().to_str() {
            names.push(name.to_string());
        }
    }
    Ok(names)
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
fn path_kind(path: String) -> String {
    let path = Path::new(path.trim());
    if path.is_file() {
        "file".into()
    } else if path.is_dir() {
        "dir".into()
    } else {
        "missing".into()
    }
}

/// Hardcoded to the Steam install path. The frontend cannot query other keys.
#[tauri::command]
fn reg_query() -> Result<String, String> {
    #[cfg(windows)]
    {
        let output = std::process::Command::new("reg")
            .args(["query", r"HKCU\Software\Valve\Steam", "/v", "SteamPath"])
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err(decode_output(&output.stderr));
        }
        return Ok(decode_output(&output.stdout));
    }
    #[cfg(not(windows))]
    {
        Err("registry is only available on Windows".into())
    }
}

#[tauri::command]
fn host_home() -> Result<String, String> {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map_err(|_| "home directory not found".into())
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if url.starts_with("steam://") || url.starts_with("com.epicgames.launcher://") {
        return open_with_shell(&url);
    }
    if url == "https://steamcommunity.com/dev/apikey"
        || url == "https://steamcommunity.com/my/edit/settings"
        || url == "https://dev.twitch.tv/console/apps"
    {
        return open_with_shell(&url);
    }
    Err("unsupported url".into())
}

/// User-opened https link. Rejects anything cmd.exe could reinterpret.
#[tauri::command]
fn open_https(url: String) -> Result<(), String> {
    if !is_public_https(&url) {
        return Err("unsupported url".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        open_with_shell(&url)
    }
}

fn is_public_https(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    if rest.is_empty()
        || url.len() > 2000
        || rest.contains('@')
        || rest.contains('\\')
        || url.chars().any(|ch| {
            ch.is_control() || matches!(ch, '"' | ' ' | '<' | '>' | '^' | '|' | '`' | '{' | '}')
        })
    {
        return false;
    }
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = host.split(':').next().unwrap_or("");
    !host.is_empty()
        && host.contains('.')
        && !host.eq_ignore_ascii_case("localhost")
        && host
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-'))
}

#[tauri::command]
fn open_dir(path: String) -> Result<(), String> {
    if path.is_empty() || path.contains('"') {
        return Err("invalid path".into());
    }
    if !Path::new(&path).is_dir() {
        return Err("not a directory".into());
    }
    open_folder(&path)
}

fn open_folder(path: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let shown = explorer_path(path);
        std::process::Command::new("explorer")
            .raw_arg(format!("\"{shown}\""))
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(not(any(windows, unix)))]
    {
        let _ = path;
        Err("opening folders is not supported on this platform".into())
    }
}

/// Explorer splits on commas and treats a trailing slash as an escaped quote.
#[cfg(windows)]
fn explorer_path(path: &str) -> &str {
    let trimmed = path.trim_end_matches(|c| c == '\\' || c == '/');
    if trimmed.len() == 2 && trimmed.as_bytes().get(1) == Some(&b':') {
        return path;
    }
    if trimmed.is_empty() {
        path
    } else {
        trimmed
    }
}

#[tauri::command]
fn spawn_detached(command: String, args: Vec<String>) -> Result<(), String> {
    let name = Path::new(&command)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !name.contains("riotclient") {
        return Err("unsupported command".into());
    }
    if args.len() != 2
        || !args.iter().any(|a| a.starts_with("--launch-product="))
        || !args.iter().any(|a| a.starts_with("--launch-patchline="))
    {
        return Err("unsupported arguments".into());
    }
    std::process::Command::new(command)
        .args(args)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

const MAX_COMMAND_LEN: usize = 2000;
const MAX_PATH_LEN: usize = 4096;
const MAX_LAUNCH_ARGS: usize = 32;
const MAX_WATCHED: usize = 64;

#[derive(serde::Deserialize)]
struct WatchedProcess {
    pid: u32,
    exe: String,
}

#[derive(serde::Serialize)]
struct SpawnedGame {
    pid: u32,
    exe: String,
}

/// Start a user-chosen program directly. The command is an executable plus
/// arguments, never a shell. `{file}` becomes `target` as one argument.
#[tauri::command]
fn spawn_game(target: String, command: String, cwd: String) -> Result<SpawnedGame, String> {
    let target = require_file(&target)?;
    let command = command.trim();
    let (exe, args) = if command.is_empty() {
        if !is_exe(&target) {
            return Err("This file needs a launch command.".into());
        }
        (target, Vec::new())
    } else {
        let parsed = split_command(command, &target)?;
        let exe = require_file(&parsed[0])?;
        (exe, parsed[1..].to_vec())
    };

    let directory = if cwd.trim().is_empty() {
        PathBuf::from(&exe)
            .parent()
            .filter(|dir| dir.is_dir())
            .ok_or_else(|| "The working directory could not be found.".to_string())?
            .to_path_buf()
    } else {
        require_dir(&cwd)?
    };

    let child = std::process::Command::new(&exe)
        .args(&args)
        .current_dir(&directory)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|_| "Could not start the game.".to_string())?;

    Ok(SpawnedGame {
        pid: child.id(),
        exe,
    })
}

#[tauri::command]
fn running_pids(watched: Vec<WatchedProcess>) -> Result<Vec<u32>, String> {
    if watched.len() > MAX_WATCHED {
        return Err("too many processes".into());
    }
    let system = processes()?;
    let mut alive = Vec::new();
    for item in watched {
        if item.pid == 0 || item.exe.trim().is_empty() {
            continue;
        }
        let Some(exe) = process_exe(&system, item.pid) else {
            continue;
        };
        if exe == normalize_path(item.exe.trim()) {
            alive.push(item.pid);
        }
    }
    Ok(alive)
}

#[tauri::command]
fn close_pid(pid: u32, exe: String) -> Result<(), String> {
    if pid == 0 || exe.trim().is_empty() {
        return Ok(());
    }
    let system = processes()?;
    let Some(process) = system.process(Pid::from_u32(pid)) else {
        return Ok(());
    };
    let Some(current) = process.exe() else {
        return Ok(());
    };
    if normalize_path(&current.to_string_lossy()) != normalize_path(exe.trim()) {
        return Ok(());
    }
    if process.kill() {
        Ok(())
    } else {
        Err("Could not close the game.".into())
    }
}

fn processes() -> Result<System, String> {
    let mut system = System::new().map_err(|e| e.to_string())?;
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_exe(UpdateKind::Always)
            .without_tasks(),
    );
    Ok(system)
}

fn process_exe(system: &System, pid: u32) -> Option<String> {
    let exe = system.process(Pid::from_u32(pid))?.exe()?;
    let text = normalize_path(&exe.to_string_lossy());
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn require_file(path: &str) -> Result<String, String> {
    let path = clean_user_path(path)?;
    if !Path::new(&path).is_file() {
        return Err("That file could not be found.".into());
    }
    Ok(path)
}

fn require_dir(path: &str) -> Result<PathBuf, String> {
    let path = clean_user_path(path)
        .map_err(|_| "The working directory could not be found.".to_string())?;
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err("The working directory could not be found.".into());
    }
    Ok(dir)
}

fn clean_user_path(path: &str) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_PATH_LEN
        || trimmed.chars().any(|ch| ch.is_control())
        || has_parent_segment(trimmed)
        || !Path::new(trimmed).is_absolute()
    {
        return Err("That file could not be found.".into());
    }
    Ok(trimmed.to_string())
}

fn is_exe(path: &str) -> bool {
    Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
}

fn split_command(command: &str, file: &str) -> Result<Vec<String>, String> {
    if command.len() > MAX_COMMAND_LEN {
        return Err("That launch command is too long.".into());
    }
    if command
        .chars()
        .any(|ch| ch == '\0' || ch == '\n' || ch == '\r')
    {
        return Err("The launch command must be a single line.".into());
    }

    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut started = false;
    let mut chars = command.chars().peekable();

    while let Some(ch) = chars.next() {
        if ch == '"' {
            in_quotes = !in_quotes;
            started = true;
            continue;
        }
        if ch == '\\' && in_quotes && chars.peek() == Some(&'"') {
            chars.next();
            current.push('"');
            started = true;
            continue;
        }
        if ch.is_whitespace() && !in_quotes {
            if started {
                push_arg(&mut args, &current, file)?;
                current.clear();
                started = false;
            }
            continue;
        }
        current.push(ch);
        started = true;
    }

    if in_quotes {
        return Err("The launch command has an unclosed quote.".into());
    }
    if started {
        push_arg(&mut args, &current, file)?;
    }
    if args.is_empty() {
        return Err("Enter a launch command.".into());
    }
    Ok(args)
}

fn push_arg(args: &mut Vec<String>, current: &str, file: &str) -> Result<(), String> {
    if args.len() >= MAX_LAUNCH_ARGS {
        return Err("That launch command is too long.".into());
    }
    let arg = current.replace("{file}", file);
    if arg.len() > MAX_PATH_LEN {
        return Err("That launch command is too long.".into());
    }
    args.push(arg);
    Ok(())
}

const MAX_INSTALL_ROOTS: usize = 500;

/// Install folders that currently contain a running executable.
/// Roots are matched in-process; they are never passed to a shell.
#[tauri::command]
fn running_installs(roots: Vec<String>) -> Result<Vec<String>, String> {
    if roots.len() > MAX_INSTALL_ROOTS {
        return Err("too many roots".into());
    }

    let mut keyed: Vec<(String, String)> = Vec::new();
    for root in roots {
        if let Some(key) = install_key(&root) {
            keyed.push((root, key));
        }
    }
    if keyed.is_empty() {
        return Ok(Vec::new());
    }

    let mut system = System::new().map_err(|e| e.to_string())?;
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_exe(UpdateKind::Always)
            .without_tasks(),
    );

    let executables: Vec<String> = system
        .processes()
        .values()
        .filter_map(|process| process.exe())
        .map(|exe| normalize_path(&exe.to_string_lossy()))
        .filter(|exe| !exe.is_empty())
        .collect();

    let mut matched = Vec::new();
    for (root, key) in keyed {
        let inside = executables.iter().any(|exe| exe_in_root(exe, &key));
        if inside {
            matched.push(root);
        }
    }
    Ok(matched)
}

/// Stop processes whose executable lives in this install folder.
#[tauri::command]
fn close_install(root: String) -> Result<(), String> {
    let Some(key) = install_key(&root) else {
        return Err("invalid install".into());
    };

    let mut system = System::new().map_err(|e| e.to_string())?;
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_exe(UpdateKind::Always)
            .without_tasks(),
    );

    let mut found = 0;
    let mut killed = 0;
    for process in system.processes().values() {
        let Some(exe) = process.exe() else {
            continue;
        };
        let exe = normalize_path(&exe.to_string_lossy());
        if !exe_in_root(&exe, &key) {
            continue;
        }
        found += 1;
        if process.kill() {
            killed += 1;
        }
    }
    if found > 0 && killed == 0 {
        return Err("could not close the game".into());
    }
    Ok(())
}

fn install_key(root: &str) -> Option<String> {
    let trimmed = root.trim();
    if trimmed.is_empty() || trimmed.contains('\0') || has_parent_segment(trimmed) {
        return None;
    }
    if !Path::new(trimmed).is_absolute() {
        return None;
    }
    let key = normalize_path(trimmed);
    if is_too_broad(&key) {
        return None;
    }
    Some(key)
}

fn has_parent_segment(path: &str) -> bool {
    path.split(['\\', '/']).any(|segment| segment == "..")
}

fn is_too_broad(path: &str) -> bool {
    if path.is_empty() || path == "/" || path == "\\" {
        return true;
    }
    #[cfg(windows)]
    {
        let bytes = path.as_bytes();
        if bytes.len() == 2 && bytes[1] == b':' {
            return true;
        }
    }
    path.len() < 4
}

fn normalize_path(path: &str) -> String {
    let trimmed = path.trim().trim_end_matches(['\\', '/']);
    let without_verbatim = if let Some(rest) = trimmed.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = trimmed.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        trimmed.to_string()
    };
    #[cfg(windows)]
    {
        without_verbatim.replace('/', "\\").to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        without_verbatim
    }
}

fn exe_in_root(exe: &str, root: &str) -> bool {
    if exe == root {
        return true;
    }
    let sep = if cfg!(windows) { '\\' } else { '/' };
    exe.starts_with(root) && exe.as_bytes().get(root.len()) == Some(&(sep as u8))
}

#[cfg(all(test, windows))]
mod tests {
    use super::{exe_in_root, install_key, normalize_path};

    #[test]
    fn matches_a_process_inside_the_install_folder() {
        let root = install_key(r"C:\Games\Foo").expect("root");
        assert!(exe_in_root(
            &normalize_path(r"C:\Games\Foo\game.exe"),
            &root
        ));
        assert!(exe_in_root(
            &normalize_path(r"\\?\C:\games\foo\bin\game.exe"),
            &root
        ));
        assert!(!exe_in_root(
            &normalize_path(r"C:\Games\FooBar\game.exe"),
            &root
        ));
        assert!(install_key(r"C:\").is_none());
        assert!(install_key(r"relative\game").is_none());
        assert!(install_key(r"C:\Games\Foo\..\Bar").is_none());
    }
}

#[cfg(test)]
mod command_tests {
    use super::split_command;

    #[test]
    fn substitutes_file_as_one_argument() {
        let args = split_command(
            r#""C:\Emulators\retroarch.exe" -L "C:\cores\snes9x.dll" "{file}""#,
            r"D:\ROMs\Super Metroid.sfc",
        )
        .expect("command");
        assert_eq!(
            args,
            vec![
                r"C:\Emulators\retroarch.exe",
                "-L",
                r"C:\cores\snes9x.dll",
                r"D:\ROMs\Super Metroid.sfc",
            ]
        );
    }

    #[test]
    fn unquoted_token_keeps_spaces_in_the_path() {
        let args = split_command("{file}", r"D:\ROMs\Super Metroid.sfc").expect("command");
        assert_eq!(args, vec![r"D:\ROMs\Super Metroid.sfc"]);
    }

    #[test]
    fn rejects_an_unclosed_quote() {
        assert!(split_command(r#""C:\Games\game.exe"#, r"C:\Games\game.exe").is_err());
    }
}

const MAX_CUSTOM_GAMES_BYTES: usize = 1024 * 1024;

fn custom_games_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("custom-games.json"))
}

#[tauri::command]
fn custom_games_read(app: tauri::AppHandle) -> Result<String, String> {
    match std::fs::read_to_string(custom_games_file(&app)?) {
        Ok(text) => Ok(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(_) => Err("unreadable".into()),
    }
}

#[tauri::command]
fn custom_games_write(app: tauri::AppHandle, body: String) -> Result<(), String> {
    if body.len() > MAX_CUSTOM_GAMES_BYTES {
        return Err("too large".into());
    }
    let path = custom_games_file(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "unwritable".to_string())?;
    }
    if body.is_empty() {
        return match std::fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err("unwritable".into()),
        };
    }
    std::fs::write(&path, body).map_err(|_| "unwritable".to_string())
}

#[tauri::command]
fn art_path(app: tauri::AppHandle, filename: String) -> Result<String, String> {
    let path = art_file(&app, &filename)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn write_art(app: tauri::AppHandle, filename: String, bytes: Vec<u8>) -> Result<String, String> {
    let path = art_file(&app, &filename)?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

fn art_file(app: &tauri::AppHandle, filename: &str) -> Result<PathBuf, String> {
    if filename.is_empty()
        || filename.contains("..")
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains(':')
    {
        return Err("invalid art filename".into());
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("art");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(filename);
    if !path.starts_with(&dir) {
        return Err("invalid art filename".into());
    }
    Ok(path)
}

fn open_with_shell(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("cmd")
            .args(["/c", "start", "", url])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(not(any(windows, unix)))]
    {
        let _ = url;
        Err("opening urls is not supported on this platform".into())
    }
}

const HTTP_HOSTS: &[&str] = &[
    "store-content.ak.epicgames.com",
    "cdn1.unrealengine.com",
    "cdn2.unrealengine.com",
    "cmsassets.rgpub.io",
    "playvalorant.com",
    "www.leagueoflegends.com",
    "playruneterra.com",
];

fn allowed_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    if rest.contains('@') {
        return false;
    }
    let host = rest
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("");
    HTTP_HOSTS
        .iter()
        .any(|allowed| host.eq_ignore_ascii_case(allowed))
}

fn http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 3 || !allowed_url(attempt.url().as_str()) {
                    return attempt.stop();
                }
                attempt.follow()
            }))
            .user_agent("rend-client")
            .build()
            .expect("http client")
    })
}

/// GET an allowlisted HTTPS URL. Used for store art the webview cannot fetch.
#[tauri::command]
async fn http_get(url: String) -> Result<Vec<u8>, String> {
    if !allowed_url(&url) {
        return Err("unsupported url".into());
    }
    let response = http_client()
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("http {}", response.status()));
    }
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > 6_000_000 {
        return Err("response too large".into());
    }
    Ok(bytes.to_vec())
}

#[cfg(windows)]
fn decode_output(bytes: &[u8]) -> String {
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes).into_owned()
}
