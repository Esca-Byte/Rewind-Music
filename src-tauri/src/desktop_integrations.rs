use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use lofty::picture::MimeType;
use lofty::prelude::{Accessor, AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};

pub static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(true);
pub static APP_QUITTING: AtomicBool = AtomicBool::new(false);

const TRAY_ID: &str = "rewind-tray";

#[derive(serde::Serialize, Clone)]
pub struct DiscordPresenceStatus {
    pub status: String,
    pub detail: String,
}

#[derive(serde::Serialize, Clone)]
pub struct LocalScannedTrack {
    pub id: String,
    #[serde(rename = "videoId")]
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub year: Option<u32>,
    pub genre: String,
    pub duration: u64,
    #[serde(rename = "coverPath")]
    pub cover_path: String,
    #[serde(rename = "filePath")]
    pub file_path: String,
    #[serde(rename = "fileSize")]
    pub file_size: u64,
    #[serde(rename = "modifiedAt")]
    pub modified_at: u64,
}

#[derive(serde::Serialize, Clone)]
pub struct LyricsSearchHit {
    pub id: u64,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: u64,
    pub snippet: String,
    #[serde(rename = "hasSynced")]
    pub has_synced: bool,
}

fn restore_main_window(app: &tauri::AppHandle) {
    if let Some(mini) = app.get_webview_window("mini") {
        let _ = mini.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

pub fn setup_system_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray_show", "Show Rewind", true, None::<&str>)?;
    let play_item = MenuItem::with_id(app, "tray_toggle", "Play / Pause", true, None::<&str>)?;
    let next_item = MenuItem::with_id(app, "tray_next", "Next Track", true, None::<&str>)?;
    let prev_item = MenuItem::with_id(app, "tray_prev", "Previous Track", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit Rewind", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&show_item, &sep, &play_item, &next_item, &prev_item, &sep, &quit_item],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("Rewind Music Player")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_show" => restore_main_window(app),
            "tray_toggle" => {
                let _ = app.emit("tray-media-action", "toggle");
            }
            "tray_next" => {
                let _ = app.emit("tray-media-action", "next");
            }
            "tray_prev" => {
                let _ = app.emit("tray-media-action", "previous");
            }
            "tray_quit" => {
                APP_QUITTING.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                restore_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

#[tauri::command]
pub fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::SeqCst);
}

#[tauri::command]
pub fn quit_app(app: tauri::AppHandle) {
    APP_QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
pub fn update_tray_tooltip(app: tauri::AppHandle, text: String) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let trimmed = text.trim();
        let tip = if trimmed.is_empty() {
            "Rewind Music Player".to_string()
        } else {
            format!("Rewind — {trimmed}")
        };
        let _ = tray.set_tooltip(Some(&tip));
    }
}

// ============================================================================
// Discord Rich Presence Native Local IPC
// ============================================================================

struct DiscordIpcClient {
    client_id: String,
    stream: fs::File,
}

static DISCORD_IPC: Mutex<Option<DiscordIpcClient>> = Mutex::new(None);

fn open_discord_pipe() -> Option<fs::File> {
    #[cfg(windows)]
    {
        for idx in 0..10 {
            let pipe = format!(r"\\.\pipe\discord-ipc-{idx}");
            if let Ok(file) = fs::OpenOptions::new().read(true).write(true).open(&pipe) {
                return Some(file);
            }
        }
        None
    }
    #[cfg(not(windows))]
    {
        None
    }
}

fn write_discord_frame(stream: &mut fs::File, opcode: u32, json: &str) -> Result<(), String> {
    let bytes = json.as_bytes();
    let len = bytes.len() as u32;
    let mut packet = Vec::with_capacity(8 + bytes.len());
    packet.extend_from_slice(&opcode.to_le_bytes());
    packet.extend_from_slice(&len.to_le_bytes());
    packet.extend_from_slice(bytes);
    stream
        .write_all(&packet)
        .map_err(|e| format!("Discord IPC write failed: {e}"))?;
    stream
        .flush()
        .map_err(|e| format!("Discord IPC flush failed: {e}"))
}

fn read_discord_frame(stream: &mut fs::File) -> Result<(u32, String), String> {
    let mut header = [0u8; 8];
    stream
        .read_exact(&mut header)
        .map_err(|e| format!("Discord IPC read failed: {e}"))?;
    let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 256 * 1024 {
        return Err("Discord IPC frame too large".to_string());
    }
    let mut payload = vec![0u8; len];
    stream
        .read_exact(&mut payload)
        .map_err(|e| format!("Discord IPC payload read failed: {e}"))?;
    let text = String::from_utf8_lossy(&payload).to_string();
    Ok((opcode, text))
}

fn send_discord_activity_sync(
    client_id: &str,
    title: &str,
    artist: &str,
    album: &str,
    artwork_url: &str,
    is_playing: bool,
    position_seconds: f64,
    duration_seconds: f64,
) -> DiscordPresenceStatus {
    let clean_id = client_id.trim();
    if clean_id.is_empty() || !clean_id.chars().all(|c| c.is_ascii_digit()) {
        return DiscordPresenceStatus {
            status: "invalid_client_id".to_string(),
            detail: "Enter a numeric Discord Application Client ID in Settings.".to_string(),
        };
    }

    let Ok(mut guard) = DISCORD_IPC.lock() else {
        return DiscordPresenceStatus {
            status: "not_running".to_string(),
            detail: "Discord IPC busy.".to_string(),
        };
    };

    let needs_reconnect = match guard.as_ref() {
        Some(existing) => existing.client_id != clean_id,
        None => true,
    };

    if needs_reconnect {
        *guard = None;
        let Some(mut pipe) = open_discord_pipe() else {
            return DiscordPresenceStatus {
                status: "not_running".to_string(),
                detail: "Discord desktop client is not running.".to_string(),
            };
        };
        let handshake = serde_json::json!({ "v": 1, "client_id": clean_id }).to_string();
        if write_discord_frame(&mut pipe, 0, &handshake).is_err() {
            return DiscordPresenceStatus {
                status: "not_running".to_string(),
                detail: "Could not handshake with Discord.".to_string(),
            };
        }
        match read_discord_frame(&mut pipe) {
            Ok((op, resp)) => {
                if op == 2 || resp.contains("Invalid Client ID") {
                    return DiscordPresenceStatus {
                        status: "invalid_client_id".to_string(),
                        detail: "Discord rejected the Application Client ID.".to_string(),
                    };
                }
            }
            Err(_) => {
                return DiscordPresenceStatus {
                    status: "not_running".to_string(),
                    detail: "Discord closed IPC handshake.".to_string(),
                };
            }
        }
        *guard = Some(DiscordIpcClient {
            client_id: clean_id.to_string(),
            stream: pipe,
        });
    }

    let Some(conn) = guard.as_mut() else {
        return DiscordPresenceStatus {
            status: "not_running".to_string(),
            detail: "Discord not connected.".to_string(),
        };
    };

    let now_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let start_ts = (now_secs as f64 - position_seconds.max(0.0)).round() as i64;
    let end_ts = if duration_seconds > 1.0 {
        Some(start_ts + duration_seconds.round() as i64)
    } else {
        None
    };

    let state_line = if artist.trim().is_empty() {
        "Rewind Music Player".to_string()
    } else if is_playing {
        format!("by {}", artist.trim())
    } else {
        format!("Paused · {}", artist.trim())
    };

    let mut activity = serde_json::Map::new();
    activity.insert(
        "details".to_string(),
        serde_json::Value::String(title.chars().take(120).collect()),
    );
    activity.insert(
        "state".to_string(),
        serde_json::Value::String(state_line.chars().take(120).collect()),
    );
    activity.insert("type".to_string(), serde_json::json!(2));

    if is_playing {
        let mut timestamps = serde_json::Map::new();
        timestamps.insert("start".to_string(), serde_json::json!(start_ts));
        if let Some(end) = end_ts {
            timestamps.insert("end".to_string(), serde_json::json!(end));
        }
        activity.insert("timestamps".to_string(), serde_json::Value::Object(timestamps));
    }

    let clean_art = artwork_url.trim();
    if clean_art.starts_with("http://") || clean_art.starts_with("https://") {
        let mut assets = serde_json::Map::new();
        assets.insert("large_image".to_string(), serde_json::json!(clean_art));
        if !album.trim().is_empty() {
            assets.insert(
                "large_text".to_string(),
                serde_json::Value::String(album.chars().take(120).collect()),
            );
        }
        activity.insert("assets".to_string(), serde_json::Value::Object(assets));
    }

    let nonce = format!("rw-{now_secs}-{}", std::process::id());
    let payload = serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": serde_json::Value::Object(activity)
        },
        "nonce": nonce
    })
    .to_string();

    if write_discord_frame(&mut conn.stream, 1, &payload).is_err()
        || read_discord_frame(&mut conn.stream).is_err()
    {
        *guard = None;
        return DiscordPresenceStatus {
            status: "not_running".to_string(),
            detail: "Discord connection lost.".to_string(),
        };
    }

    DiscordPresenceStatus {
        status: "connected".to_string(),
        detail: format!("Live on Discord · {}", title),
    }
}

#[tauri::command]
pub async fn update_discord_presence(
    client_id: String,
    title: String,
    artist: String,
    album: String,
    artwork_url: String,
    is_playing: bool,
    position_seconds: f64,
    duration_seconds: f64,
) -> Result<DiscordPresenceStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        send_discord_activity_sync(
            &client_id,
            &title,
            &artist,
            &album,
            &artwork_url,
            is_playing,
            position_seconds,
            duration_seconds,
        )
    })
    .await
    .map_err(|e| format!("Discord IPC task error: {e}"))
}

#[tauri::command]
pub async fn clear_discord_presence() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(mut guard) = DISCORD_IPC.lock() {
            if let Some(conn) = guard.as_mut() {
                let payload = serde_json::json!({
                    "cmd": "SET_ACTIVITY",
                    "args": { "pid": std::process::id() },
                    "nonce": "rw-clear"
                })
                .to_string();
                let _ = write_discord_frame(&mut conn.stream, 1, &payload);
                let _ = read_discord_frame(&mut conn.stream);
            }
            *guard = None;
        }
    })
    .await
    .map_err(|e| format!("Discord clear error: {e}"))
}

// ============================================================================
// Local Music Folder Scanner (ID3 / FLAC / M4A / OGG / WAV via Lofty)
// ============================================================================

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in bytes {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn cache_embedded_cover(cache_dir: &Path, key_hint: &str, mime: Option<&MimeType>, data: &[u8]) -> String {
    if data.is_empty() || data.len() > 8 * 1024 * 1024 {
        return String::new();
    }
    let ext = match mime {
        Some(MimeType::Png) => "png",
        Some(MimeType::Gif) => "gif",
        Some(MimeType::Bmp) => "bmp",
        Some(MimeType::Tiff) => "tiff",
        _ => "jpg",
    };
    let hash = fnv1a_64(key_hint.as_bytes()) ^ fnv1a_64(&data[..data.len().min(2048)]);
    let cover_dir = cache_dir.join("local_covers");
    if fs::create_dir_all(&cover_dir).is_err() {
        return String::new();
    }
    let target = cover_dir.join(format!("{hash:016x}.{ext}"));
    if !target.exists() {
        if fs::write(&target, data).is_err() {
            return String::new();
        }
    }
    target.to_string_lossy().to_string()
}

fn collect_audio_files_recursive(
    dir: &Path,
    depth: usize,
    out: &mut Vec<PathBuf>,
    seen_paths: &mut HashSet<String>,
) {
    if depth > 6 || out.len() >= 2500 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= 2500 {
            break;
        }
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
            if name.starts_with('.') {
                continue;
            }
        }
        if path.is_dir() {
            collect_audio_files_recursive(&path, depth + 1, out, seen_paths);
        } else if path.is_file() && crate::is_audio_file(&path) {
            let norm = path.to_string_lossy().to_string();
            if seen_paths.insert(norm.to_lowercase()) {
                out.push(path);
            }
        }
    }
}

#[tauri::command]
pub async fn scan_local_music_folders(
    app: tauri::AppHandle,
    folders: Vec<String>,
) -> Result<Vec<LocalScannedTrack>, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("rewind-cache"));

    tauri::async_runtime::spawn_blocking(move || {
        let mut files = Vec::new();
        let mut seen_paths = HashSet::new();
        for folder in folders {
            let trimmed = folder.trim();
            if trimmed.is_empty() {
                continue;
            }
            let p = PathBuf::from(trimmed);
            if p.exists() && p.is_dir() {
                collect_audio_files_recursive(&p, 0, &mut files, &mut seen_paths);
            }
        }

        let mut tracks = Vec::with_capacity(files.len());
        for path in files {
            let file_path = path.to_string_lossy().to_string();
            let meta = fs::metadata(&path);
            let file_size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            if file_size <= 8_192 {
                continue;
            }
            let modified_at = meta
                .as_ref()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Unknown Track");
            let (fallback_artist, fallback_title) = crate::parse_filename_metadata(stem);
            let parent_album = path
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|s| s.to_str())
                .unwrap_or("Local Music")
                .to_string();

            let mut title = fallback_title;
            let mut artist = fallback_artist;
            let mut album = parent_album;
            let mut genre = "Local Audio".to_string();
            let mut year: Option<u32> = None;
            let mut duration: u64 = 180;
            let mut cover_path = String::new();

            if let Ok(probe) = Probe::open(&path) {
                if let Ok(tagged) = probe.read() {
                    let secs = tagged.properties().duration().as_secs();
                    if secs > 0 {
                        duration = secs;
                    }
                    if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
                        if let Some(t) = tag.title().filter(|v| !v.trim().is_empty()) {
                            title = t.trim().to_string();
                        }
                        if let Some(a) = tag.artist().filter(|v| !v.trim().is_empty()) {
                            artist = a.trim().to_string();
                        }
                        if let Some(al) = tag.album().filter(|v| !v.trim().is_empty()) {
                            album = al.trim().to_string();
                        }
                        if let Some(g) = tag.genre().filter(|v| !v.trim().is_empty()) {
                            genre = g.trim().to_string();
                        }
                        if let Some(y) = tag.year().filter(|y| (1900..=2100).contains(y)) {
                            year = Some(y);
                        }
                        if let Some(pic) = tag.pictures().first() {
                            cover_path = cache_embedded_cover(
                                &cache_dir,
                                &format!("{artist}::{album}"),
                                pic.mime_type(),
                                pic.data(),
                            );
                        }
                    }
                }
            }

            let id_hash = fnv1a_64(file_path.as_bytes());
            let clean_id = format!("local-file-{id_hash:016x}");
            tracks.push(LocalScannedTrack {
                id: clean_id.clone(),
                video_id: clean_id,
                title,
                artist,
                album,
                year,
                genre,
                duration,
                cover_path,
                file_path,
                file_size,
                modified_at,
            });
        }

        tracks.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
        Ok(tracks)
    })
    .await
    .map_err(|e| format!("Local scan task error: {e}"))?
}

// ============================================================================
// Lyrics-First Search via LRCLIB
// ============================================================================

fn extract_matching_lyric_snippet(query_words: &[String], text: &str) -> String {
    let lines: Vec<String> = text
        .lines()
        .map(|l| {
            // Strip leading [mm:ss.xx] timestamps if present
            let trimmed = l.trim();
            if trimmed.starts_with('[') {
                if let Some(idx) = trimmed.find(']') {
                    return trimmed[idx + 1..].trim().to_string();
                }
            }
            trimmed.to_string()
        })
        .filter(|l| !l.is_empty())
        .collect();

    if lines.is_empty() {
        return String::new();
    }

    let mut best_line = String::new();
    let mut best_score = 0usize;
    for line in &lines {
        let lower = line.to_lowercase();
        let score = query_words.iter().filter(|w| lower.contains(w.as_str())).count();
        if score > best_score {
            best_score = score;
            best_line = line.clone();
        }
    }

    if !best_line.is_empty() {
        best_line
    } else {
        lines.into_iter().take(2).collect::<Vec<_>>().join(" / ")
    }
}

#[tauri::command]
pub async fn search_tracks_by_lyrics(query: String) -> Result<Vec<LyricsSearchHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = query.trim();
        if trimmed.len() < 3 {
            return Ok(Vec::new());
        }
        let encoded = crate::url_encode(trimmed);
        let url = format!("https://lrclib.net/api/search?q={encoded}");
        let resp = ureq::get(&url)
            .set("User-Agent", "RewindMusicPlayer/1.3 (https://github.com/Esca-Byte/Rewind-Music)")
            .timeout(std::time::Duration::from_secs(7))
            .call()
            .map_err(|e| format!("LRCLIB search failed: {e}"))?;

        let body = resp
            .into_string()
            .map_err(|e| format!("LRCLIB response read failed: {e}"))?;
        let items: Vec<serde_json::Value> =
            serde_json::from_str(&body).map_err(|e| format!("LRCLIB JSON error: {e}"))?;

        let query_words: Vec<String> = trimmed
            .to_lowercase()
            .split_whitespace()
            .filter(|w| w.len() >= 2)
            .map(ToString::to_string)
            .collect();

        let mut seen = HashSet::new();
        let mut hits = Vec::new();
        for item in items {
            let Some(title) = item.get("trackName").and_then(|v| v.as_str()).map(str::trim) else {
                continue;
            };
            let Some(artist) = item.get("artistName").and_then(|v| v.as_str()).map(str::trim) else {
                continue;
            };
            if title.is_empty() || artist.is_empty() {
                continue;
            }
            let dedupe = format!("{}::{}", title.to_lowercase(), artist.to_lowercase());
            if !seen.insert(dedupe) {
                continue;
            }
            let album = item
                .get("albumName")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("Single")
                .to_string();
            let duration = item
                .get("duration")
                .and_then(|v| v.as_f64())
                .map(|d| d.max(0.0).round() as u64)
                .unwrap_or(180);
            let synced = item.get("syncedLyrics").and_then(|v| v.as_str()).unwrap_or("");
            let plain = item.get("plainLyrics").and_then(|v| v.as_str()).unwrap_or("");
            let source_text = if !plain.is_empty() { plain } else { synced };
            let snippet = extract_matching_lyric_snippet(&query_words, source_text);
            if snippet.is_empty() {
                continue;
            }
            hits.push(LyricsSearchHit {
                id: item.get("id").and_then(|v| v.as_u64()).unwrap_or(hits.len() as u64 + 1),
                title: title.to_string(),
                artist: artist.to_string(),
                album: if album.is_empty() { "Single".to_string() } else { album },
                duration,
                snippet,
                has_synced: !synced.is_empty(),
            });
            if hits.len() >= 16 {
                break;
            }
        }
        Ok(hits)
    })
    .await
    .map_err(|e| format!("Lyrics search task error: {e}"))?
}

#[cfg(test)]
mod desktop_integration_tests {
    use super::*;

    #[test]
    fn lyric_snippet_extractor_prefers_matching_line_and_strips_lrc_timestamps() {
        let query_words = vec!["diamond".to_string(), "sky".to_string()];
        let sample = "[00:12.40] Ordinary intro line\n[00:18.90] Shine bright like a diamond in the sky\n[00:25.00] Another chorus line";
        let hit = extract_matching_lyric_snippet(&query_words, sample);
        assert_eq!(hit, "Shine bright like a diamond in the sky");
    }

    #[test]
    fn fnv1a_hash_is_deterministic_and_distinct() {
        let a = fnv1a_64(b"C:\\Music\\track1.flac");
        let b = fnv1a_64(b"C:\\Music\\track2.flac");
        assert_ne!(a, b);
        assert_eq!(a, fnv1a_64(b"C:\\Music\\track1.flac"));
    }
}
