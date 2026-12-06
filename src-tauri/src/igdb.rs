use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::Value;

const SERVICE: &str = "rend";
const CLIENT_ID_ACCOUNT: &str = "igdb-client-id";
const CLIENT_SECRET_ACCOUNT: &str = "igdb-client-secret";
const TOKEN_URL: &str = "https://id.twitch.tv/oauth2/token";
const GAMES_URL: &str = "https://api.igdb.com/v4/games";
// Async commands can miss a keychain read that works on the sync command
// thread. Remember credentials after a confirmed write, and read the keychain
// on the blocking pool.
fn creds_cache() -> &'static Mutex<Option<Credentials>> {
    static CACHE: OnceLock<Mutex<Option<Credentials>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn token_cache() -> &'static Mutex<Option<CachedToken>> {
    static CACHE: OnceLock<Mutex<Option<CachedToken>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

#[derive(Clone)]
struct Credentials {
    client_id: String,
    client_secret: String,
}

struct CachedToken {
    access_token: String,
    client_id: String,
    refresh_at: Instant,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct IgdbStatus {
    state: IgdbState,
    saved: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum IgdbState {
    Disconnected,
    Connected,
    Error,
}

impl IgdbStatus {
    fn disconnected() -> Self {
        Self {
            state: IgdbState::Disconnected,
            saved: false,
            message: None,
        }
    }

    fn connected() -> Self {
        Self {
            state: IgdbState::Connected,
            saved: true,
            message: None,
        }
    }

    fn error(saved: bool, message: impl Into<String>) -> Self {
        Self {
            state: IgdbState::Error,
            saved,
            message: Some(message.into()),
        }
    }

    fn with_message(mut self, message: String) -> Self {
        self.message = Some(message);
        self
    }
}

#[derive(serde::Deserialize)]
struct TwitchToken {
    access_token: String,
    expires_in: u64,
}

fn valid_credential(value: &str) -> bool {
    (1..=256).contains(&value.len()) && value.bytes().all(|byte| byte.is_ascii_graphic())
}

fn id_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, CLIENT_ID_ACCOUNT).map_err(|_| "keyring".to_string())
}

fn secret_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, CLIENT_SECRET_ACCOUNT).map_err(|_| "keyring".to_string())
}

fn remember_credentials(creds: &Credentials) {
    if let Ok(mut guard) = creds_cache().lock() {
        *guard = Some(creds.clone());
    }
}

fn forget_credentials() {
    if let Ok(mut guard) = creds_cache().lock() {
        *guard = None;
    }
}

fn remember_token(token: CachedToken) {
    if let Ok(mut guard) = token_cache().lock() {
        *guard = Some(token);
    }
}

fn forget_token() {
    if let Ok(mut guard) = token_cache().lock() {
        *guard = None;
    }
}

fn cached_token(client_id: &str) -> Option<String> {
    let guard = token_cache().lock().ok()?;
    let token = guard.as_ref()?;
    if token.client_id != client_id || Instant::now() >= token.refresh_at {
        return None;
    }
    Some(token.access_token.clone())
}

fn read_secret(entry: &keyring::Entry) -> Result<Option<String>, String> {
    match entry.get_password() {
        Ok(value) if valid_credential(&value) => Ok(Some(value)),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("keyring".into()),
    }
}

fn load_credentials() -> Result<Option<Credentials>, String> {
    if let Ok(guard) = creds_cache().lock() {
        if let Some(creds) = guard.clone() {
            if valid_credential(&creds.client_id) && valid_credential(&creds.client_secret) {
                return Ok(Some(creds));
            }
        }
    }
    let client_id = match read_secret(&id_entry()?)? {
        Some(value) => value,
        None => return Ok(None),
    };
    let client_secret = match read_secret(&secret_entry()?)? {
        Some(value) => value,
        None => return Ok(None),
    };
    let creds = Credentials {
        client_id,
        client_secret,
    };
    remember_credentials(&creds);
    Ok(Some(creds))
}

fn store_credentials(creds: &Credentials) -> Result<(), String> {
    let id_stored = id_entry()?;
    let secret_stored = secret_entry()?;
    id_stored
        .set_password(&creds.client_id)
        .map_err(|_| "keyring".to_string())?;
    if secret_stored.set_password(&creds.client_secret).is_err() {
        forget_credentials();
        let _ = id_stored.delete_credential();
        return Err("keyring".into());
    }
    match (id_stored.get_password(), secret_stored.get_password()) {
        (Ok(id), Ok(secret)) if id == creds.client_id && secret == creds.client_secret => {
            remember_credentials(creds);
            Ok(())
        }
        _ => {
            forget_credentials();
            let _ = id_stored.delete_credential();
            let _ = secret_stored.delete_credential();
            Err("keyring".into())
        }
    }
}

fn delete_entry(entry: &keyring::Entry) -> Result<(), String> {
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("keyring".into()),
    }
}

fn clear_credentials() -> Result<(), String> {
    forget_credentials();
    forget_token();
    delete_entry(&id_entry()?)?;
    delete_entry(&secret_entry()?)?;
    Ok(())
}

fn restore(previous: Option<Credentials>) -> Result<(), String> {
    match previous {
        Some(creds) => store_credentials(&creds),
        None => clear_credentials(),
    }
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    match tauri::async_runtime::spawn_blocking(job).await {
        Ok(result) => result,
        Err(_) => Err("keyring".into()),
    }
}

fn igdb_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(30))
            .user_agent("rend-client")
            .build()
            .expect("igdb http client")
    })
}

async fn request_token(creds: &Credentials) -> Result<CachedToken, String> {
    // The secret stays in the POST body. Reqwest error text includes the URL,
    // so a query-string token request would leak it.
    let response = igdb_client()
        .post(TOKEN_URL)
        .form(&[
            ("client_id", creds.client_id.as_str()),
            ("client_secret", creds.client_secret.as_str()),
            ("grant_type", "client_credentials"),
        ])
        .send()
        .await
        .map_err(|_| "Twitch could not be reached.".to_string())?;
    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED
        || status == reqwest::StatusCode::BAD_REQUEST
        || status == reqwest::StatusCode::FORBIDDEN
    {
        return Err("Twitch rejected those credentials.".into());
    }
    if !status.is_success() {
        return Err("Twitch could not be reached.".into());
    }
    let body = response
        .text()
        .await
        .map_err(|_| "Twitch returned an unexpected response.".to_string())?;
    let token: TwitchToken = serde_json::from_str(&body)
        .map_err(|_| "Twitch returned an unexpected response.".to_string())?;
    if token.access_token.is_empty() {
        return Err("Twitch returned an unexpected response.".into());
    }
    let refresh_in = token.expires_in.saturating_sub(60).min(60 * 60 * 24 * 60);
    let refresh_at = Instant::now()
        .checked_add(Duration::from_secs(refresh_in))
        .unwrap_or_else(|| Instant::now() + Duration::from_secs(60));
    Ok(CachedToken {
        access_token: token.access_token,
        client_id: creds.client_id.clone(),
        refresh_at,
    })
}

async fn ensure_token(creds: &Credentials) -> Result<String, String> {
    if let Some(token) = cached_token(&creds.client_id) {
        return Ok(token);
    }
    let token = request_token(creds).await?;
    let access_token = token.access_token.clone();
    remember_token(token);
    Ok(access_token)
}

fn auth_header(token: &str) -> Result<reqwest::header::HeaderValue, String> {
    let mut value = reqwest::header::HeaderValue::from_str(&format!("Bearer {token}"))
        .map_err(|_| "Twitch returned an unexpected response.".to_string())?;
    value.set_sensitive(true);
    Ok(value)
}

async fn igdb_query(creds: &Credentials, endpoint: &str, body: &str) -> Result<String, String> {
    let url = match endpoint {
        "games" => GAMES_URL,
        "external_games" => "https://api.igdb.com/v4/external_games",
        _ => return Err("unsupported endpoint".into()),
    };
    let mut refreshed = false;
    loop {
        let token = ensure_token(creds).await?;
        let response = igdb_client()
            .post(url)
            .header("Client-ID", &creds.client_id)
            .header("Authorization", auth_header(&token)?)
            .header("Accept", "application/json")
            .header("Content-Type", "text/plain")
            .body(body.to_string())
            .send()
            .await
            .map_err(|_| "IGDB could not be reached.".to_string())?;
        let status = response.status();
        if status == reqwest::StatusCode::UNAUTHORIZED && !refreshed {
            forget_token();
            refreshed = true;
            continue;
        }
        let text = response
            .text()
            .await
            .map_err(|_| "IGDB could not be reached.".to_string())?;
        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            return Err("IGDB rate limit reached. Try again in a moment.".into());
        }
        if !status.is_success() {
            return Err(igdb_error(status.as_u16(), &text));
        }
        return Ok(text);
    }
}

fn igdb_error(status: u16, body: &str) -> String {
    let detail: String = body
        .chars()
        .filter(|ch| *ch != '\n' && *ch != '\r')
        .take(240)
        .collect();
    if detail.is_empty() {
        format!("IGDB returned {status}.")
    } else {
        format!("IGDB returned {status}: {detail}")
    }
}

fn saved_flag(creds: &Option<Credentials>) -> bool {
    creds.is_some()
}

#[tauri::command]
pub async fn igdb_status() -> Result<IgdbStatus, String> {
    let creds = match blocking(load_credentials).await {
        Ok(creds) => creds,
        Err(_) => {
            return Ok(IgdbStatus::error(
                false,
                "Couldn't read the saved IGDB settings.",
            ))
        }
    };
    let Some(creds) = creds else {
        return Ok(IgdbStatus::disconnected());
    };
    match ensure_token(&creds).await {
        Ok(_) => Ok(IgdbStatus::connected()),
        Err(message) => Ok(IgdbStatus::error(true, message)),
    }
}

#[tauri::command]
pub async fn igdb_connect(client_id: String, client_secret: String) -> Result<IgdbStatus, String> {
    let previous = match blocking(load_credentials).await {
        Ok(creds) => creds,
        Err(_) => {
            return Ok(IgdbStatus::error(
                false,
                "Couldn't read the saved IGDB settings.",
            ))
        }
    };
    let client_id = client_id.trim().to_string();
    let client_secret = client_secret.trim().to_string();
    if client_id.is_empty() || client_secret.is_empty() {
        return Ok(IgdbStatus::error(
            saved_flag(&previous),
            "Enter the Twitch client ID and client secret.",
        ));
    }
    if !valid_credential(&client_id) || !valid_credential(&client_secret) {
        return Ok(IgdbStatus::error(
            saved_flag(&previous),
            "That client ID or client secret is not valid.",
        ));
    }
    let creds = Credentials {
        client_id,
        client_secret,
    };
    if blocking({
        let creds = creds.clone();
        move || store_credentials(&creds)
    })
    .await
    .is_err()
    {
        return Ok(IgdbStatus::error(
            saved_flag(&previous),
            "Couldn't save the IGDB credentials.",
        ));
    }
    forget_token();
    match request_token(&creds).await {
        Ok(token) => {
            remember_token(token);
            Ok(IgdbStatus::connected())
        }
        Err(message) => rollback(previous, message).await,
    }
}

async fn rollback(previous: Option<Credentials>, message: String) -> Result<IgdbStatus, String> {
    let restored = previous.clone();
    if blocking(move || restore(previous)).await.is_err() {
        return Ok(IgdbStatus::error(
            true,
            "Couldn't save the IGDB credentials.",
        ));
    }
    let Some(creds) = restored else {
        return Ok(IgdbStatus::error(false, message));
    };
    match request_token(&creds).await {
        Ok(token) => {
            remember_token(token);
            Ok(IgdbStatus::connected().with_message(message))
        }
        Err(_) => Ok(IgdbStatus::error(true, message)),
    }
}

#[tauri::command]
pub async fn igdb_disconnect() -> Result<IgdbStatus, String> {
    match blocking(clear_credentials).await {
        Ok(()) => Ok(IgdbStatus::disconnected()),
        Err(_) => Ok(IgdbStatus::error(
            true,
            "Couldn't remove the IGDB credentials.",
        )),
    }
}

const GAME_FIELDS: &str = "\
id,slug,url,name,summary,storyline,first_release_date,created_at,updated_at,\
category,status,game_type.type,game_status.status,version_title,\
rating,rating_count,aggregated_rating,aggregated_rating_count,total_rating,total_rating_count,hypes,follows,\
cover.url,artworks.url,screenshots.url,videos.name,videos.video_id,\
genres.name,themes.name,keywords.name,game_modes.name,player_perspectives.name,game_engines.name,\
collections.name,franchise.name,franchises.name,\
platforms.name,platforms.abbreviation,\
release_dates.human,release_dates.date,release_dates.region,release_dates.release_region.region,release_dates.platform.name,\
involved_companies.company.name,involved_companies.developer,involved_companies.publisher,involved_companies.porting,involved_companies.supporting,\
websites.url,websites.category,websites.type.type,\
alternative_names.name,alternative_names.comment,\
age_ratings.category,age_ratings.rating,age_ratings.synopsis,age_ratings.organization.name,age_ratings.rating_category.rating,age_ratings.rating_cover_url,\
multiplayer_modes.campaigncoop,multiplayer_modes.dropin,multiplayer_modes.lancoop,multiplayer_modes.offlinecoop,multiplayer_modes.offlinecoopmax,multiplayer_modes.offlinemax,multiplayer_modes.onlinecoop,multiplayer_modes.onlinecoopmax,multiplayer_modes.onlinemax,multiplayer_modes.splitscreen,multiplayer_modes.splitscreenonline,multiplayer_modes.platform.name,\
language_supports.language.name,language_supports.language_support_type.name,\
external_games.category,external_games.uid,external_games.url,external_games.name,external_games.external_game_source.name,\
similar_games.name,dlcs.name,expansions.name,standalone_expansions.name,bundles.name,remakes.name,remasters.name,ports.name,expanded_games.name,forks.name,parent_game.name,version_parent.name";

#[tauri::command]
pub async fn igdb_lookup_game(
    title: String,
    steam_app_id: Option<u32>,
) -> Result<Option<Value>, String> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 180 {
        return Err("That game title cannot be looked up.".into());
    }
    let creds = match blocking(load_credentials).await {
        Ok(Some(creds)) => creds,
        Ok(None) => return Err("Connect IGDB in Settings to view game metadata.".into()),
        Err(_) => return Err("Couldn't read the saved IGDB settings.".into()),
    };
    if let Some(app_id) = steam_app_id {
        if let Some(id) = steam_game_id(&creds, app_id).await? {
            if let Some(game) = game_by_id(&creds, id).await? {
                return Ok(Some(game));
            }
        }
    }
    Ok(search_game(&creds, title).await?)
}

async fn steam_game_id(creds: &Credentials, app_id: u32) -> Result<Option<u64>, String> {
    let query =
        format!("fields game,uid,external_game_source.name;\nwhere uid = \"{app_id}\";\nlimit 20;");
    let body = match igdb_query(creds, "external_games", &query).await {
        Ok(body) => body,
        Err(message) if message.starts_with("IGDB returned 400") => return Ok(None),
        Err(message) => return Err(message),
    };
    let rows = parse_list(&body)?;
    Ok(rows.iter().find_map(|row| {
        let uid = match row.get("uid") {
            Some(value) => value
                .as_str()
                .map(str::to_string)
                .or_else(|| value.as_i64().map(|id| id.to_string()))
                .unwrap_or_default(),
            None => String::new(),
        };
        if uid != app_id.to_string() {
            return None;
        }
        let source = row
            .get("external_game_source")
            .and_then(|value| value.get("name"))
            .and_then(|value| value.as_str())
            .unwrap_or("");
        if !source.to_ascii_lowercase().contains("steam") {
            return None;
        }
        row.get("game")
            .and_then(|value| value.as_u64())
            .or_else(|| {
                row.get("game")
                    .and_then(|value| value.get("id"))
                    .and_then(|value| value.as_u64())
            })
    }))
}

async fn game_by_id(creds: &Credentials, id: u64) -> Result<Option<Value>, String> {
    let body = igdb_query(
        creds,
        "games",
        &format!("fields {GAME_FIELDS};\nwhere id = {id};\nlimit 1;"),
    )
    .await?;
    Ok(parse_list(&body)?.into_iter().next())
}

async fn search_game(creds: &Credentials, title: &str) -> Result<Option<Value>, String> {
    let body = igdb_query(
        creds,
        "games",
        &format!(
            "search \"{}\";\nfields {GAME_FIELDS};\nlimit 5;",
            apicalypse_string(title)
        ),
    )
    .await?;
    Ok(pick_search(parse_list(&body)?, title))
}

fn parse_list(body: &str) -> Result<Vec<Value>, String> {
    let parsed: Value = serde_json::from_str(body)
        .map_err(|_| "IGDB returned an unexpected response.".to_string())?;
    parsed
        .as_array()
        .cloned()
        .ok_or_else(|| "IGDB returned an unexpected response.".to_string())
}

fn apicalypse_string(value: &str) -> String {
    let mut out = String::new();
    for ch in value.chars().take(180) {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' | '\r' | '\t' => out.push(' '),
            ch if ch.is_control() => {}
            ch => out.push(ch),
        }
    }
    out
}

fn normalize_title(value: &str) -> String {
    value
        .chars()
        .filter(|ch| ch.is_alphanumeric())
        .flat_map(|ch| ch.to_lowercase())
        .collect()
}

fn pick_search(games: Vec<Value>, title: &str) -> Option<Value> {
    let needle = normalize_title(title);
    if needle.is_empty() {
        return None;
    }
    if let Some(exact) = games.iter().find(|game| {
        game.get("name")
            .and_then(|value| value.as_str())
            .is_some_and(|name| normalize_title(name) == needle)
    }) {
        return Some(exact.clone());
    }
    games.into_iter().find(|game| {
        let name = game
            .get("name")
            .and_then(|value| value.as_str())
            .unwrap_or("");
        let normalized = normalize_title(name);
        !normalized.is_empty() && (normalized.contains(&needle) || needle.contains(&normalized))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn escapes_search_text() {
        assert_eq!(apicalypse_string("Tom \"One\""), "Tom \\\"One\\\"");
    }

    #[test]
    fn picks_the_title_that_matches() {
        let games = vec![
            json!({ "id": 1, "name": "Rage" }),
            json!({ "id": 2, "name": "Example Game" }),
        ];
        let picked = pick_search(games, "Example Game™").unwrap();
        assert_eq!(picked["id"], 2);
    }

    #[test]
    fn skips_an_unrelated_search_hit() {
        let games = vec![json!({ "id": 1, "name": "Rage" })];
        assert!(pick_search(games, "Example Game").is_none());
    }
}
