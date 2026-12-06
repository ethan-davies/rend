use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use tauri::Manager;

const SERVICE: &str = "rend";
const ACCOUNT: &str = "steam-api-key";
const MAX_CONFIG_BYTES: usize = 16 * 1024;
const MAX_OWNED_BYTES: usize = 8 * 1024 * 1024;

const OWNED_GAMES: &str = "IPlayerService/GetOwnedGames/v1";
const RESOLVE_VANITY: &str = "ISteamUser/ResolveVanityURL/v1";

#[derive(serde::Serialize)]
pub(crate) struct SteamWebBody {
    status: u16,
    body: String,
}

fn is_steam_key(key: &str) -> bool {
    key.len() == 32 && key.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, ACCOUNT).map_err(|_| "keyring".to_string())
}

// The keychain read that succeeds inside a sync command can miss from the async
// command thread. Remember the key in-process after a confirmed write, and
// read the keychain on the blocking pool that the sync commands use.
fn key_cache() -> &'static Mutex<Option<String>> {
    static CACHE: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn remember_key(key: &str) {
    if let Ok(mut guard) = key_cache().lock() {
        *guard = Some(key.to_string());
    }
}

fn forget_key() {
    if let Ok(mut guard) = key_cache().lock() {
        *guard = None;
    }
}

fn load_key() -> Result<String, String> {
    if let Ok(guard) = key_cache().lock() {
        if let Some(key) = guard.clone() {
            if is_steam_key(&key) {
                return Ok(key);
            }
        }
    }
    match entry()?.get_password() {
        Ok(password) if is_steam_key(&password) => {
            remember_key(&password);
            Ok(password)
        }
        Ok(_) | Err(keyring::Error::NoEntry) => Err("no-key".into()),
        Err(_) => Err("keyring".into()),
    }
}

#[tauri::command]
pub fn steam_set_key(key: String) -> Result<(), String> {
    if !is_steam_key(&key) {
        return Err("invalid key".into());
    }
    let stored = entry()?;
    stored
        .set_password(&key)
        .map_err(|_| "keyring".to_string())?;
    match stored.get_password() {
        Ok(password) if password == key => {
            remember_key(&key);
            Ok(())
        }
        _ => {
            forget_key();
            let _ = stored.delete_credential();
            Err("keyring".into())
        }
    }
}

#[tauri::command]
pub fn steam_has_key() -> Result<bool, String> {
    match load_key() {
        Ok(_) => Ok(true),
        Err(reason) if reason == "no-key" => Ok(false),
        Err(reason) => Err(reason),
    }
}

#[tauri::command]
pub fn steam_clear_key() -> Result<(), String> {
    forget_key();
    match entry()?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("keyring".into()),
    }
}

#[tauri::command]
pub fn steam_active_user() -> Result<Option<u32>, String> {
    #[cfg(windows)]
    {
        let output = std::process::Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Valve\Steam\ActiveProcess",
                "/v",
                "ActiveUser",
            ])
            .output()
            .map_err(|_| "registry".to_string())?;
        if !output.status.success() {
            return Ok(None);
        }
        return Ok(parse_active_user(&decode_output(&output.stdout)));
    }
    #[cfg(not(windows))]
    {
        Ok(None)
    }
}

#[tauri::command]
pub async fn steam_web_get(
    endpoint: String,
    query: HashMap<String, String>,
) -> Result<SteamWebBody, String> {
    let pairs = allowed_query(&endpoint, &query)?;
    let key = tauri::async_runtime::spawn_blocking(load_key)
        .await
        .map_err(|_| "keyring".to_string())??;

    let mut url = reqwest::Url::parse(&format!("https://api.steampowered.com/{endpoint}/"))
        .map_err(|_| "network".to_string())?;
    {
        let mut serializer = url.query_pairs_mut();
        serializer.append_pair("key", &key);
        serializer.append_pair("format", "json");
        for (name, value) in &pairs {
            serializer.append_pair(name, value);
        }
    }

    // Reqwest's error text includes the request URL, which contains the key.
    let response = match steam_client().get(url).send().await {
        Ok(response) => response,
        Err(_) => return Err("network".into()),
    };
    let status = response.status().as_u16();
    if status == 401 || status == 403 {
        return Ok(SteamWebBody {
            status,
            body: String::new(),
        });
    }
    if !(200..300).contains(&status) {
        return Ok(SteamWebBody {
            status,
            body: String::new(),
        });
    }

    let bytes = match response.bytes().await {
        Ok(bytes) => bytes,
        Err(_) => return Err("network".into()),
    };
    if bytes.len() > MAX_OWNED_BYTES {
        return Err("response too large".into());
    }
    let mut body = String::from_utf8(bytes.to_vec()).map_err(|_| "network".to_string())?;
    if body.contains(&key) {
        body = body.replace(&key, "redacted");
    }
    Ok(SteamWebBody { status, body })
}

#[tauri::command]
pub fn steam_data_read(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let path = steam_file(&app, &name)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(_) => Err("unreadable".into()),
    }
}

#[tauri::command]
pub fn steam_data_write(app: tauri::AppHandle, name: String, body: String) -> Result<(), String> {
    let limit = match name.as_str() {
        "config" => MAX_CONFIG_BYTES,
        "owned" => MAX_OWNED_BYTES,
        _ => return Err("invalid name".into()),
    };
    if body.len() > limit {
        return Err("too large".into());
    }
    if body_contains_key(&body) {
        return Err("rejected".into());
    }
    let path = steam_file(&app, &name)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "unwritable".to_string())?;
    }
    if body.is_empty() {
        match std::fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err("unwritable".into()),
        }
    } else {
        std::fs::write(&path, body).map_err(|_| "unwritable".to_string())
    }
}

fn allowed_query<'a>(
    endpoint: &str,
    query: &'a HashMap<String, String>,
) -> Result<Vec<(&'a str, &'a str)>, String> {
    match endpoint {
        OWNED_GAMES => {
            if query.len() != 6 {
                return Err("invalid query".into());
            }
            let steamid = required(query, "steamid")?;
            let appinfo = required(query, "include_appinfo")?;
            let played = required(query, "include_played_free_games")?;
            let all_free = required(query, "include_all_free_games")?;
            let free_sub = required(query, "include_free_sub")?;
            let unvetted = required(query, "skip_unvetted_apps")?;
            if !is_steam_id(steamid)
                || !is_flag(appinfo)
                || !is_flag(played)
                || !is_flag(all_free)
                || !is_flag(free_sub)
                || !is_flag(unvetted)
            {
                return Err("invalid query".into());
            }
            Ok(vec![
                ("steamid", steamid),
                ("include_appinfo", appinfo),
                ("include_played_free_games", played),
                ("include_all_free_games", all_free),
                ("include_free_sub", free_sub),
                ("skip_unvetted_apps", unvetted),
            ])
        }
        RESOLVE_VANITY => {
            if query.len() != 1 {
                return Err("invalid query".into());
            }
            let vanity = required(query, "vanityurl")?;
            if !is_vanity(vanity) {
                return Err("invalid query".into());
            }
            Ok(vec![("vanityurl", vanity)])
        }
        _ => Err("unsupported endpoint".into()),
    }
}

fn required<'a>(query: &'a HashMap<String, String>, name: &str) -> Result<&'a str, String> {
    query
        .get(name)
        .map(String::as_str)
        .ok_or_else(|| "invalid query".to_string())
}

fn is_flag(value: &str) -> bool {
    value == "0" || value == "1"
}

fn is_steam_id(value: &str) -> bool {
    if value.len() != 17 || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return false;
    }
    let Ok(id) = value.parse::<u128>() else {
        return false;
    };
    id >= 76_561_197_960_265_728
}

fn is_vanity(value: &str) -> bool {
    let len = value.len();
    (2..=64).contains(&len)
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}

fn body_contains_key(body: &str) -> bool {
    let Ok(stored) = entry() else {
        return false;
    };
    let Ok(key) = stored.get_password() else {
        return false;
    };
    is_steam_key(&key) && body.contains(&key)
}

fn steam_file(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    let file = match name {
        "config" => "config.json",
        "owned" => "owned.json",
        _ => return Err("invalid name".into()),
    };
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "app data".to_string())?
        .join("steam");
    let path = dir.join(file);
    if !path.starts_with(&dir) {
        return Err("invalid name".into());
    }
    Ok(path)
}

fn steam_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 2 {
                    return attempt.stop();
                }
                match attempt.url().host_str() {
                    Some(host) if host.eq_ignore_ascii_case("api.steampowered.com") => {
                        attempt.follow()
                    }
                    _ => attempt.stop(),
                }
            }))
            .user_agent("rend-client")
            .build()
            .expect("steam http client")
    })
}

#[cfg(windows)]
fn parse_active_user(text: &str) -> Option<u32> {
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        let Some(name) = parts.next() else {
            continue;
        };
        if !name.eq_ignore_ascii_case("ActiveUser") {
            continue;
        }
        let Some(token) = parts.last() else {
            continue;
        };
        if let Some(hex) = token
            .strip_prefix("0x")
            .or_else(|| token.strip_prefix("0X"))
        {
            return u32::from_str_radix(hex, 16).ok();
        }
        return token.parse().ok();
    }
    None
}

#[cfg(windows)]
fn decode_output(bytes: &[u8]) -> String {
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|chunk| u16::from_le_bytes([chunk[0], chunk[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes).into_owned()
}

