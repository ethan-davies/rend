use std::collections::{HashMap, HashSet};
use std::path::Path;

const MAGIC_V41: u32 = 0x07564429;
const HEADER_LEN: usize = 16;
const RECORD_META: usize = 60;
const MAX_APPS: usize = 20_000;
const MAX_BYTES: u64 = 128 * 1024 * 1024;

#[tauri::command]
pub fn steam_app_types(
    path: String,
    app_ids: Vec<u32>,
) -> Result<HashMap<u32, String>, String> {
    if app_ids.len() > MAX_APPS {
        return Err("too many apps".into());
    }
    if app_ids.is_empty() {
        return Ok(HashMap::new());
    }
    if !is_appinfo_file(&path) {
        return Err("unsupported path".into());
    }
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_BYTES {
        return Err("appinfo too large".into());
    }
    let data = std::fs::read(&path).map_err(|e| e.to_string())?;
    read_types(&data, &app_ids)
}

fn is_appinfo_file(path: &str) -> bool {
    if path.contains('\0') {
        return false;
    }
    let path = Path::new(path);
    if !path.is_absolute() {
        return false;
    }
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    let parent = path
        .parent()
        .and_then(|dir| dir.file_name())
        .and_then(|name| name.to_str())
        .unwrap_or("");
    name.eq_ignore_ascii_case("appinfo.vdf") && parent.eq_ignore_ascii_case("appcache")
}

/// Kinds for the requested app ids from a v41 `appinfo.vdf`.
/// Apps missing from the cache are omitted so the caller can keep them.
pub fn read_types(data: &[u8], app_ids: &[u32]) -> Result<HashMap<u32, String>, String> {
    let magic = read_u32(data, 0).ok_or("truncated appinfo")?;
    if magic != MAGIC_V41 {
        return Err("unsupported appinfo".into());
    }
    let table_off = read_u64(data, 8).ok_or("truncated appinfo")? as usize;
    if table_off < HEADER_LEN || table_off >= data.len() {
        return Err("bad string table".into());
    }

    let keys = read_keys(data, table_off)?;
    let common_keys = key_set(&keys, "common");
    let type_keys = key_set(&keys, "type");
    let wanted: HashSet<u32> = app_ids.iter().copied().collect();
    let mut types = HashMap::new();
    let mut cursor = HEADER_LEN;

    while cursor + 8 <= table_off {
        let app_id = read_u32(data, cursor).ok_or("truncated record")?;
        let size = read_u32(data, cursor + 4).ok_or("truncated record")? as usize;
        if app_id == 0 {
            break;
        }
        let next = cursor.checked_add(8 + size).ok_or("bad record size")?;
        if size < RECORD_META || next > table_off {
            return Err("bad record size".into());
        }
        if wanted.contains(&app_id) && !types.contains_key(&app_id) {
            let vdf = &data[cursor + 8 + RECORD_META..next];
            if let Some(kind) = app_kind(vdf, &keys, &common_keys, &type_keys) {
                types.insert(app_id, kind);
            }
        }
        cursor = next;
    }

    Ok(types)
}

fn key_set(keys: &[String], name: &str) -> HashSet<u32> {
    keys.iter()
        .enumerate()
        .filter(|(_, key)| key.eq_ignore_ascii_case(name))
        .map(|(index, _)| index as u32)
        .collect()
}

fn read_keys(data: &[u8], table_off: usize) -> Result<Vec<String>, String> {
    let count = read_u32(data, table_off).ok_or("truncated string table")?;
    if count > 1_000_000 {
        return Err("string table too large".into());
    }
    let mut cursor = table_off + 4;
    let mut keys = Vec::with_capacity(count as usize);
    for _ in 0..count {
        let start = cursor;
        while cursor < data.len() && data[cursor] != 0 {
            cursor += 1;
        }
        if cursor >= data.len() {
            return Err("truncated string table".into());
        }
        keys.push(String::from_utf8_lossy(&data[start..cursor]).into_owned());
        cursor += 1;
    }
    Ok(keys)
}

fn app_kind(
    vdf: &[u8],
    keys: &[String],
    common_keys: &HashSet<u32>,
    type_keys: &HashSet<u32>,
) -> Option<String> {
    let mut cursor = 0;
    match walk(
        vdf,
        &mut cursor,
        false,
        keys,
        common_keys,
        type_keys,
    ) {
        Walk::Found(kind) if !kind.is_empty() => Some(kind),
        _ => None,
    }
}

enum Walk {
    Found(String),
    Done,
    Bad,
}

fn walk(
    data: &[u8],
    cursor: &mut usize,
    in_common: bool,
    keys: &[String],
    common_keys: &HashSet<u32>,
    type_keys: &HashSet<u32>,
) -> Walk {
    while *cursor < data.len() {
        let kind = data[*cursor];
        *cursor += 1;
        if kind == 0x08 {
            return Walk::Done;
        }
        let Some(key) = read_u32(data, *cursor) else {
            return Walk::Bad;
        };
        *cursor += 4;
        if key as usize >= keys.len() {
            return Walk::Bad;
        }
        match kind {
            0x00 => match walk(
                data,
                cursor,
                common_keys.contains(&key),
                keys,
                common_keys,
                type_keys,
            ) {
                Walk::Found(kind) => return Walk::Found(kind),
                Walk::Bad => return Walk::Bad,
                Walk::Done => {}
            },
            0x01 => {
                let Some(value) = read_cstring(data, cursor) else {
                    return Walk::Bad;
                };
                if in_common && type_keys.contains(&key) {
                    return Walk::Found(value);
                }
            }
            0x02 | 0x03 | 0x04 | 0x06 => {
                if *cursor + 4 > data.len() {
                    return Walk::Bad;
                }
                *cursor += 4;
            }
            0x05 => {
                if !skip_wide(data, cursor) {
                    return Walk::Bad;
                }
            }
            0x07 | 0x0A => {
                if *cursor + 8 > data.len() {
                    return Walk::Bad;
                }
                *cursor += 8;
            }
            _ => return Walk::Bad,
        }
    }
    Walk::Done
}

fn read_cstring(data: &[u8], cursor: &mut usize) -> Option<String> {
    let start = *cursor;
    while *cursor < data.len() && data[*cursor] != 0 {
        *cursor += 1;
    }
    if *cursor >= data.len() {
        return None;
    }
    let value = String::from_utf8_lossy(&data[start..*cursor]).into_owned();
    *cursor += 1;
    Some(value)
}

fn skip_wide(data: &[u8], cursor: &mut usize) -> bool {
    while *cursor + 1 < data.len() {
        if data[*cursor] == 0 && data[*cursor + 1] == 0 {
            *cursor += 2;
            return true;
        }
        *cursor += 2;
    }
    false
}

fn read_u32(data: &[u8], at: usize) -> Option<u32> {
    let bytes = data.get(at..at + 4)?;
    Some(u32::from_le_bytes(bytes.try_into().ok()?))
}

fn read_u64(data: &[u8], at: usize) -> Option<u64> {
    let bytes = data.get(at..at + 8)?;
    Some(u64::from_le_bytes(bytes.try_into().ok()?))
}

#[cfg(test)]
mod tests {
    use super::read_types;

    fn le32(value: u32) -> [u8; 4] {
        value.to_le_bytes()
    }

    fn record(app_id: u32, vdf: &[u8]) -> Vec<u8> {
        let mut rec = Vec::new();
        rec.extend(le32(app_id));
        rec.extend(le32(60 + vdf.len() as u32));
        rec.extend(std::iter::repeat(0).take(60));
        rec.extend(vdf);
        rec
    }

    fn typed(kind: &str) -> Vec<u8> {
        let mut vdf = vec![0x00];
        vdf.extend(le32(0));
        vdf.push(0x01);
        vdf.extend(le32(1));
        vdf.extend(kind.as_bytes());
        vdf.push(0);
        vdf.push(0x08);
        vdf.push(0x08);
        vdf
    }

    #[test]
    fn reads_direct_common_type() {
        let mut nested = vec![0x00];
        nested.extend(le32(0));
        nested.push(0x00);
        nested.extend(le32(2));
        nested.push(0x01);
        nested.extend(le32(1));
        nested.extend(b"nope\0");
        nested.push(0x08);
        nested.push(0x01);
        nested.extend(le32(1));
        nested.extend(b"Tool\0");
        nested.push(0x08);
        nested.push(0x08);

        let mut body = Vec::new();
        body.extend(record(10, &typed("Game")));
        body.extend(record(20, &typed("Application")));
        body.extend(record(30, &nested));

        let table_off = 16 + body.len();
        let mut file = Vec::new();
        file.extend(le32(0x07564429));
        file.extend(le32(1));
        file.extend((table_off as u64).to_le_bytes());
        file.extend(body);
        file.extend(le32(3));
        file.extend(b"common\0type\0other\0");

        let types = read_types(&file, &[10, 20, 30, 99]).unwrap();
        assert_eq!(types.get(&10).map(String::as_str), Some("Game"));
        assert_eq!(types.get(&20).map(String::as_str), Some("Application"));
        assert_eq!(types.get(&30).map(String::as_str), Some("Tool"));
        assert!(!types.contains_key(&99));
    }
}
