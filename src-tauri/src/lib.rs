mod jiosaavn_crypto;
mod desktop_integrations;

use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;

use tauri::{Manager, PhysicalPosition, PhysicalSize, Position};

const MINI_PLAYER_POSITION_FILE: &str = "mini-player-position.json";
const MINI_PLAYER_DEFAULT_WIDTH: u32 = 340;
const MINI_PLAYER_DEFAULT_HEIGHT: u32 = 400;
const MINI_PLAYER_MARGIN: i64 = 24;
static MINI_PLAYER_POSITION_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(serde::Deserialize, serde::Serialize, Clone, Copy)]
struct MiniPlayerPosition {
    x: i32,
    y: i32,
}

fn mini_player_position_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(MINI_PLAYER_POSITION_FILE))
}

fn load_mini_player_position(app: &tauri::AppHandle) -> Option<MiniPlayerPosition> {
    let _guard = MINI_PLAYER_POSITION_LOCK.lock().ok()?;
    let path = mini_player_position_path(app)?;
    let data = fs::read_to_string(path).ok()?;
    serde_json::from_str::<MiniPlayerPosition>(&data).ok()
}

fn save_mini_player_position(app: &tauri::AppHandle, position: MiniPlayerPosition) {
    let Ok(_guard) = MINI_PLAYER_POSITION_LOCK.lock() else {
        return;
    };
    let Some(path) = mini_player_position_path(app) else {
        return;
    };

    let Some(parent) = path.parent() else {
        return;
    };
    if fs::create_dir_all(parent).is_err() {
        return;
    }

    let Ok(data) = serde_json::to_string(&position) else {
        return;
    };
    let temp_path = path.with_extension("json.tmp");
    if fs::write(&temp_path, data).is_ok() {
        if fs::rename(&temp_path, &path).is_err() {
            let _ = fs::remove_file(&path);
            if let Err(error) = fs::rename(&temp_path, &path) {
                log::warn!("Could not persist mini-player position: {error}");
                let _ = fs::remove_file(temp_path);
            }
        }
    }
}

fn mini_player_size(window: &tauri::WebviewWindow) -> PhysicalSize<u32> {
    window.outer_size().unwrap_or_else(|_| {
        PhysicalSize::new(MINI_PLAYER_DEFAULT_WIDTH, MINI_PLAYER_DEFAULT_HEIGHT)
    })
}

fn position_fits_work_area(
    position: MiniPlayerPosition,
    size: PhysicalSize<u32>,
    work_area_position: PhysicalPosition<i32>,
    work_area_size: PhysicalSize<u32>,
) -> bool {
    let x = i64::from(position.x);
    let y = i64::from(position.y);
    let width = i64::from(size.width);
    let height = i64::from(size.height);
    let area_x = i64::from(work_area_position.x);
    let area_y = i64::from(work_area_position.y);
    let area_right = area_x + i64::from(work_area_size.width);
    let area_bottom = area_y + i64::from(work_area_size.height);

    x >= area_x && y >= area_y && x + width <= area_right && y + height <= area_bottom
}

fn saved_position_is_visible(
    window: &tauri::WebviewWindow,
    position: MiniPlayerPosition,
    size: PhysicalSize<u32>,
) -> bool {
    window
        .available_monitors()
        .ok()
        .map(|monitors| {
            monitors.iter().any(|monitor| {
                let work_area = monitor.work_area();
                position_fits_work_area(position, size, work_area.position, work_area.size)
            })
        })
        .unwrap_or(false)
}

fn default_mini_player_position(
    window: &tauri::WebviewWindow,
    size: PhysicalSize<u32>,
) -> MiniPlayerPosition {
    let monitor = window
        .app_handle()
        .get_webview_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());

    let Some(monitor) = monitor else {
        return MiniPlayerPosition { x: 24, y: 24 };
    };

    let work_area = monitor.work_area();
    bottom_right_position(size, work_area.position, work_area.size)
}

fn bottom_right_position(
    size: PhysicalSize<u32>,
    work_area_position: PhysicalPosition<i32>,
    work_area_size: PhysicalSize<u32>,
) -> MiniPlayerPosition {
    let area_x = i64::from(work_area_position.x);
    let area_y = i64::from(work_area_position.y);
    let area_right = area_x + i64::from(work_area_size.width);
    let area_bottom = area_y + i64::from(work_area_size.height);
    let max_x = area_right - i64::from(size.width) - MINI_PLAYER_MARGIN;
    let max_y = area_bottom - i64::from(size.height) - MINI_PLAYER_MARGIN;

    MiniPlayerPosition {
        x: max_x.max(area_x).min(i64::from(i32::MAX)) as i32,
        y: max_y.max(area_y).min(i64::from(i32::MAX)) as i32,
    }
}

fn apply_mini_player_position(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    let size = mini_player_size(window);
    let position = load_mini_player_position(app)
        .filter(|position| saved_position_is_visible(window, *position, size))
        .unwrap_or_else(|| default_mini_player_position(window, size));

    if window
        .set_position(Position::Physical(PhysicalPosition::new(
            position.x, position.y,
        )))
        .is_ok()
    {
        save_mini_player_position(app, position);
    }
}

// ============================================================================
// ECHOIC-POWERED ZERO-YTDLP MULTI-PROVIDER AUDIO & DISCOVERY ENGINE
// ============================================================================

pub(crate) fn url_encode(raw: &str) -> String {
    let mut encoded = String::with_capacity(raw.len() + 12);
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.' || b == b'~' {
            encoded.push(b as char);
        } else if b == b' ' {
            encoded.push_str("%20");
        } else {
            encoded.push_str(&format!("%{:02X}", b));
        }
    }
    encoded
}

fn decode_html_entities(input: &str) -> String {
    input
        .replace("&quot;", "\"")
        .replace("&#039;", "'")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

fn normalize_token(text: &str) -> String {
    let decoded = decode_html_entities(text).to_lowercase();
    let mut out = String::with_capacity(decoded.len());
    let mut prev_space = true;
    for ch in decoded.chars() {
        if ch.is_alphanumeric() {
            out.push(ch);
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

fn strip_brackets_and_parens(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut depth_paren = 0i32;
    let mut depth_bracket = 0i32;
    for ch in input.chars() {
        match ch {
            '(' => depth_paren += 1,
            ')' => {
                if depth_paren > 0 {
                    depth_paren -= 1;
                }
            }
            '[' => depth_bracket += 1,
            ']' => {
                if depth_bracket > 0 {
                    depth_bracket -= 1;
                }
            }
            _ if depth_paren == 0 && depth_bracket == 0 => out.push(ch),
            _ => {
                if !out.ends_with(' ') {
                    out.push(' ');
                }
            }
        }
    }
    out
}

fn canonical_song_title(raw_title: &str) -> String {
    let decoded = decode_html_entities(raw_title).to_lowercase();
    let no_brackets = strip_brackets_and_parens(&decoded);
    let head = no_brackets
        .split(" - ")
        .next()
        .unwrap_or(&no_brackets)
        .split(" | ")
        .next()
        .unwrap_or(&no_brackets);

    // Strip trailing "feat." / "ft." / "featuring" clauses
    let mut before_feat = head;
    for marker in [" feat.", " feat ", " ft.", " ft ", " featuring "] {
        if let Some(idx) = before_feat.find(marker) {
            before_feat = &before_feat[..idx];
        }
    }

    let cleaned = normalize_token(before_feat);
    if cleaned.is_empty() {
        normalize_token(raw_title)
    } else {
        cleaned
    }
}

fn artist_word_set(raw_artist: &str) -> std::collections::HashSet<String> {
    let stop_words = [
        "unknown", "artist", "various", "artists", "official", "music", "the", "and", "topic",
        "youtube",
    ];
    normalize_token(raw_artist)
        .split_whitespace()
        .filter(|w| w.len() >= 3 && !stop_words.contains(w))
        .map(str::to_string)
        .collect()
}

fn primary_artist_clean(raw_artist: &str) -> String {
    let decoded = decode_html_entities(raw_artist);
    let without_topic = decoded
        .trim_end_matches(" - Topic")
        .trim_end_matches("- Topic")
        .trim();
    for sep in [",", "&", "/", " feat.", " feat ", " ft.", " ft ", " with "] {
        if let Some(idx) = without_topic.to_lowercase().find(sep) {
            let candidate = without_topic[..idx].trim();
            if !candidate.is_empty() {
                return candidate.to_string();
            }
        }
    }
    without_topic.to_string()
}

/// Rejects 30-second preview clips from Apple iTunes or Deezer (Echoic `isPreviewClipUrl`).
fn is_preview_clip_url(url: &str) -> bool {
    let lower = url.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    lower.contains("dzcdn.net")
        || lower.contains("cdns-preview")
        || lower.contains("cdnt-preview")
        || lower.contains("itunes.apple.com")
        || lower.contains("mzstatic.com")
}

fn is_full_length_stream_url(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.starts_with("http") && !is_preview_clip_url(trimmed)
}

/// Echoic relevance scorer for matching songs across YouTube Music & JioSaavn without false title collisions.
fn score_song_relevance(title: &str, artist: &str, query_title: &str, query_artist: &str) -> i32 {
    let cand_canon = canonical_song_title(title);
    let target_canon = canonical_song_title(query_title);
    if cand_canon.is_empty() || target_canon.is_empty() {
        return 0;
    }

    let mut score = 0i32;
    if cand_canon == target_canon {
        score += 65;
    } else if cand_canon.starts_with(&target_canon) || target_canon.starts_with(&cand_canon) {
        score += 38;
    } else if cand_canon.contains(&target_canon) || target_canon.contains(&cand_canon) {
        score += 22;
    } else {
        let target_words: Vec<&str> = target_canon.split_whitespace().collect();
        let matched = target_words
            .iter()
            .filter(|w| w.len() >= 3 && cand_canon.contains(*w))
            .count();
        if matched == 0 {
            return -20;
        }
        score += (matched as i32) * 10;
    }

    let target_artists = artist_word_set(query_artist);
    let cand_artists = artist_word_set(artist);
    if !target_artists.is_empty() {
        let overlap = target_artists.intersection(&cand_artists).count();
        if overlap > 0 {
            score += 40 + (overlap as i32 * 8);
        } else if !cand_artists.is_empty() {
            score -= 25;
        }
    }

    // Penalize unwanted remix/karaoke/lofi variants when the target query did not ask for them
    let lower_cand = title.to_lowercase();
    let lower_target = query_title.to_lowercase();
    for variant in ["karaoke", "instrumental", "8d", "nightcore", "slowed", "reverb", "cover"] {
        if lower_cand.contains(variant) && !lower_target.contains(variant) {
            score -= 35;
        }
    }

    score
}

struct InnerTubeClientSpec {
    client_name: &'static str,
    client_version: &'static str,
    client_id_header: &'static str,
    user_agent: &'static str,
    device_make: &'static str,
    device_model: &'static str,
    os_name: &'static str,
    os_version: &'static str,
    android_sdk_version: Option<u32>,
}

const FAST_INNERTUBE_CLIENTS: &[InnerTubeClientSpec] = &[
    InnerTubeClientSpec {
        client_name: "ANDROID_VR",
        client_version: "1.60.19",
        client_id_header: "28",
        user_agent: "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
        device_make: "Oculus",
        device_model: "Quest 3",
        os_name: "Android",
        os_version: "12L",
        android_sdk_version: Some(32),
    },
    InnerTubeClientSpec {
        client_name: "ANDROID_TESTSUITE",
        client_version: "1.9",
        client_id_header: "30",
        user_agent: "com.google.android.youtube/1.9 (Linux; U; Android 14; Pixel 8 Pro) gzip",
        device_make: "Google",
        device_model: "Pixel 8 Pro",
        os_name: "Android",
        os_version: "14",
        android_sdk_version: Some(34),
    },
    InnerTubeClientSpec {
        client_name: "IOS",
        client_version: "19.45.4",
        client_id_header: "5",
        user_agent: "com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)",
        device_make: "Apple",
        device_model: "iPhone16,2",
        os_name: "iPhone",
        os_version: "18.1.0.22B83",
        android_sdk_version: None,
    },
    InnerTubeClientSpec {
        client_name: "ANDROID",
        client_version: "19.44.38",
        client_id_header: "3",
        user_agent: "com.google.android.youtube/19.44.38 (Linux; U; Android 14; Pixel 8) gzip",
        device_make: "Google",
        device_model: "Pixel 8",
        os_name: "Android",
        os_version: "14",
        android_sdk_version: Some(34),
    },
];

#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct ResolvedAudioStream {
    url: String,
    mime_ext: &'static str,
    provider: &'static str,
    codec: &'static str,
    bitrate_kbps: u32,
}

fn try_innertube_direct_stream(video_id: &str, exclude_url: Option<&str>) -> Option<ResolvedAudioStream> {
    let clean_id = video_id.trim();
    if clean_id.len() != 11 || clean_id.starts_with("local-") || clean_id.starts_with("saavn_") {
        return None;
    }

    for spec in FAST_INNERTUBE_CLIENTS {
        let mut client_obj = serde_json::json!({
            "clientName": spec.client_name,
            "clientVersion": spec.client_version,
            "deviceMake": spec.device_make,
            "deviceModel": spec.device_model,
            "osName": spec.os_name,
            "osVersion": spec.os_version,
            "hl": "en",
            "gl": "US"
        });
        if let Some(sdk) = spec.android_sdk_version {
            client_obj["androidSdkVersion"] = serde_json::json!(sdk);
        }

        let payload = serde_json::json!({
            "videoId": clean_id,
            "racyCheckOk": true,
            "contentCheckOk": true,
            "context": {
                "client": client_obj
            }
        });

        let resp = match ureq::post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .set("User-Agent", spec.user_agent)
            .set("X-YouTube-Client-Name", spec.client_id_header)
            .set("X-YouTube-Client-Version", spec.client_version)
            .set("Content-Type", "application/json")
            .timeout(std::time::Duration::from_secs(4))
            .send_string(&payload.to_string())
        {
            Ok(r) => r,
            Err(_) => continue,
        };

        let Ok(body) = resp.into_string() else {
            continue;
        };
        let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) else {
            continue;
        };

        let Some(formats) = root
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
        else {
            continue;
        };

        let mut best: Option<(u8, u64, String, &'static str)> = None;
        for fmt in formats {
            let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
            if !mime.starts_with("audio/") {
                continue;
            }
            let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
                continue;
            };
            if !is_full_length_stream_url(url) {
                continue;
            }
            if let Some(blocked) = exclude_url {
                if !blocked.is_empty() && url == blocked {
                    continue;
                }
            }
            let approx_ms: u64 = fmt
                .get("approxDurationMs")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse().ok())
                .unwrap_or(180_000);
            if approx_ms <= 45_000 {
                continue;
            }
            let itag = fmt.get("itag").and_then(|v| v.as_u64()).unwrap_or(0);
            let is_mp4 = mime.contains("mp4") || itag == 140 || itag == 141 || itag == 139;
            let ext = if is_mp4 { "m4a" } else { "webm" };
            let priority: u8 = match itag {
                141 | 140 => 4, // M4A AAC (universal hardware decoder + clean .m4a offline save)
                251 => 3,       // High-bitrate WebM Opus
                250 | 249 => 2,
                _ if is_mp4 => 2,
                _ => 1,
            };
            let bitrate = fmt.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);

            let is_better = match &best {
                None => true,
                Some((best_p, best_b, _, _)) => (priority, bitrate) > (*best_p, *best_b),
            };
            if is_better {
                best = Some((priority, bitrate, url.to_string(), ext));
            }
        }

        if let Some((_, bitrate, url, mime_ext)) = best {
            let codec = if mime_ext == "m4a" { "AAC" } else { "Opus" };
            let bitrate_kbps = ((bitrate / 1000) as u32).max(128);
            return Some(ResolvedAudioStream {
                url,
                mime_ext,
                provider: "YouTube",
                codec,
                bitrate_kbps,
            });
        }
    }

    None
}

/// Resilient Piped Audio Streams mirror fallback (ported from Echoic `tryPipedStreamInstances`).
fn try_piped_stream_instances(video_id: &str, exclude_url: Option<&str>) -> Option<ResolvedAudioStream> {
    let clean_id = video_id.trim();
    if clean_id.len() != 11 || clean_id.starts_with("local-") {
        return None;
    }

    let instances = [
        "https://pipedapi.kavin.rocks",
        "https://api.piped.private.coffee",
        "https://pipedapi.adminforge.de",
    ];

    for base in instances {
        let url = format!("{base}/streams/{clean_id}");
        let Ok(resp) = ureq::get(&url)
            .set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")
            .timeout(std::time::Duration::from_secs(4))
            .call()
        else {
            continue;
        };
        let Ok(body) = resp.into_string() else {
            continue;
        };
        let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) else {
            continue;
        };
        let Some(streams) = root.get("audioStreams").and_then(|v| v.as_array()) else {
            continue;
        };

        let mut best: Option<(u8, u64, String, &'static str)> = None;
        for item in streams {
            let Some(stream_url) = item.get("url").and_then(|v| v.as_str()) else {
                continue;
            };
            if !is_full_length_stream_url(stream_url) {
                continue;
            }
            if let Some(blocked) = exclude_url {
                if !blocked.is_empty() && stream_url == blocked {
                    continue;
                }
            }
            let mime = item.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
            let is_m4a = mime.contains("mp4") || mime.contains("m4a");
            let ext = if is_m4a { "m4a" } else { "webm" };
            let prio = if is_m4a { 2 } else { 1 };
            let bitrate = item.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);
            if best
                .as_ref()
                .map_or(true, |(bp, bb, _, _)| (prio, bitrate) > (*bp, *bb))
            {
                best = Some((prio, bitrate, stream_url.to_string(), ext));
            }
        }

        if let Some((_, bitrate, found_url, mime_ext)) = best {
            let codec = if mime_ext == "m4a" { "AAC" } else { "Opus" };
            let bitrate_kbps = ((bitrate / 1000) as u32).max(128);
            return Some(ResolvedAudioStream {
                url: found_url,
                mime_ext,
                provider: "Piped",
                codec,
                bitrate_kbps,
            });
        }
    }

    None
}

#[derive(Clone, Debug)]
struct JioSaavnSongCandidate {
    pid: String,
    title: String,
    artist: String,
    album: String,
    language: String,
    duration: u64,
    cover: String,
    stream_url: String,
}

/// Parses both Official JioSaavn API (`www.jiosaavn.com/api.php` with `encrypted_media_url`)
/// and community JioSaavn wrappers (`saavn.sumit.co` / `saavn.dev` with `downloadUrl`)
/// into a verified full-length 320kbps MP4/AAC candidate (Echoic `parseJioSaavnSongObject`).
fn parse_jiosaavn_song_object(obj: &serde_json::Value) -> Option<JioSaavnSongCandidate> {
    let pid = obj.get("id").and_then(|v| v.as_str())?.trim().to_string();
    if pid.is_empty() {
        return None;
    }

    let raw_title = obj
        .get("title")
        .or_else(|| obj.get("name"))
        .or_else(|| obj.get("song"))
        .and_then(|v| v.as_str())?;
    let title = decode_html_entities(raw_title).trim().to_string();
    if title.is_empty() {
        return None;
    }

    let more_info = obj.get("more_info");

    let artists_from_map = more_info
        .and_then(|m| m.pointer("/artistMap/primary_artists"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.trim().is_empty());

    let artists_from_obj = obj
        .pointer("/artists/primary")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.trim().is_empty());

    let raw_artist = artists_from_map
        .or(artists_from_obj)
        .or_else(|| {
            more_info
                .and_then(|m| m.get("music"))
                .and_then(|v| v.as_str())
                .map(str::to_string)
        })
        .or_else(|| {
            obj.get("primary_artists")
                .or_else(|| obj.get("primaryArtists"))
                .or_else(|| obj.get("subtitle"))
                .and_then(|v| v.as_str())
                .map(str::to_string)
        })
        .unwrap_or_else(|| "Unknown Artist".to_string());
    let artist = decode_html_entities(&raw_artist).trim().to_string();

    let raw_album = more_info
        .and_then(|m| m.get("album"))
        .and_then(|v| v.as_str())
        .or_else(|| obj.pointer("/album/name").and_then(|v| v.as_str()))
        .or_else(|| obj.get("album").and_then(|v| v.as_str()))
        .unwrap_or("Single");
    let album = decode_html_entities(raw_album).trim().to_string();

    let language = obj
        .get("language")
        .and_then(|v| v.as_str())
        .or_else(|| more_info.and_then(|m| m.get("language")).and_then(|v| v.as_str()))
        .unwrap_or("english")
        .to_lowercase();

    let duration = more_info
        .and_then(|m| m.get("duration"))
        .and_then(|v| v.as_str().and_then(|s| s.parse::<u64>().ok()).or_else(|| v.as_u64()))
        .or_else(|| {
            obj.get("duration")
                .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok())))
        })
        .unwrap_or(200)
        .max(60);

    let cover = obj
        .get("image")
        .and_then(|v| v.as_str())
        .map(|s| s.replace("150x150", "500x500").replace("50x50", "500x500"))
        .or_else(|| {
            obj.get("image")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.last())
                .and_then(|last| {
                    last.get("url")
                        .or_else(|| last.get("link"))
                        .and_then(|u| u.as_str())
                        .map(str::to_string)
                })
        })
        .unwrap_or_default()
        .replace("http://", "https://");

    // 1. Direct wrapper downloadUrl array
    let wrapper_url = obj
        .get("downloadUrl")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.last())
        .and_then(|dl| dl.get("url").or_else(|| dl.get("link")).and_then(|u| u.as_str()))
        .map(|s| s.replace("http://", "https://"))
        .filter(|s| is_full_length_stream_url(s));

    // 2. Official DES-ECB decryption of `encrypted_media_url` -> 320kbps MP4/AAC
    let encrypted = more_info
        .and_then(|m| m.get("encrypted_media_url"))
        .or_else(|| obj.get("encrypted_media_url"))
        .and_then(|v| v.as_str());
    let has_320 = more_info
        .and_then(|m| m.get("320kbps"))
        .or_else(|| obj.get("320kbps"))
        .and_then(|v| v.as_str().map(|s| !s.eq_ignore_ascii_case("false")).or_else(|| v.as_bool()))
        .unwrap_or(true);

    let stream_url = wrapper_url
        .or_else(|| encrypted.and_then(|enc| jiosaavn_crypto::decrypt_jiosaavn_media_url(enc, has_320)))
        .filter(|s| is_full_length_stream_url(s))?;

    Some(JioSaavnSongCandidate {
        pid,
        title,
        artist,
        album,
        language,
        duration,
        cover,
        stream_url,
    })
}

fn search_jiosaavn_catalog_sync(query: &str, limit: usize) -> Vec<JioSaavnSongCandidate> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let encoded = url_encode(trimmed);
    let safe_limit = limit.clamp(5, 30);
    let endpoints = [
        format!(
            "https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&n={safe_limit}&p=1&q={encoded}"
        ),
        format!("https://saavn.sumit.co/api/search/songs?query={encoded}&page=1&limit={safe_limit}"),
        format!("https://saavn.dev/api/search/songs?query={encoded}&page=1&limit={safe_limit}"),
    ];

    for endpoint in endpoints {
        let Ok(resp) = ureq::get(&endpoint)
            .set(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
            )
            .set("Accept", "application/json, text/plain, */*")
            .timeout(std::time::Duration::from_secs(5))
            .call()
        else {
            continue;
        };
        let Ok(body) = resp.into_string() else {
            continue;
        };
        let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) else {
            continue;
        };
        let items = root
            .get("results")
            .and_then(|v| v.as_array())
            .or_else(|| root.pointer("/data/results").and_then(|v| v.as_array()));

        if let Some(arr) = items {
            let parsed: Vec<JioSaavnSongCandidate> =
                arr.iter().filter_map(parse_jiosaavn_song_object).collect();
            if !parsed.is_empty() {
                return parsed;
            }
        }
    }

    Vec::new()
}

fn fetch_jiosaavn_song_by_pid_sync(saavn_id: &str) -> Option<JioSaavnSongCandidate> {
    let clean = saavn_id.trim().trim_start_matches("saavn_");
    if clean.is_empty() {
        return None;
    }
    let url = format!(
        "https://www.jiosaavn.com/api.php?__call=song.getDetails&_format=json&_marker=0&api_version=4&pids={}",
        url_encode(clean)
    );
    let resp = ureq::get(&url)
        .set("User-Agent", "Mozilla/5.0")
        .timeout(std::time::Duration::from_secs(5))
        .call()
        .ok()?;
    let body = resp.into_string().ok()?;
    let root: serde_json::Value = serde_json::from_str(&body).ok()?;
    let song_obj = root
        .get("songs")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .or_else(|| root.get(clean))?;
    parse_jiosaavn_song_object(song_obj)
}

fn fetch_youtube_oembed_title(video_id: &str) -> Option<(String, String)> {
    let clean = video_id.trim();
    if clean.len() != 11 {
        return None;
    }
    let watch = url_encode(&format!("https://www.youtube.com/watch?v={clean}"));
    let url = format!("https://www.youtube.com/oembed?url={watch}&format=json");
    let resp = ureq::get(&url)
        .set("User-Agent", "Mozilla/5.0")
        .timeout(std::time::Duration::from_secs(4))
        .call()
        .ok()?;
    let body = resp.into_string().ok()?;
    let root: serde_json::Value = serde_json::from_str(&body).ok()?;
    let title = root.get("title").and_then(|v| v.as_str())?.trim().to_string();
    let author = root
        .get("author_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .replace("- Topic", "")
        .trim()
        .to_string();
    if title.is_empty() {
        None
    } else {
        Some((title, author))
    }
}

fn try_jiosaavn_matched_stream(
    title: &str,
    artist: &str,
    exclude_url: Option<&str>,
) -> Option<ResolvedAudioStream> {
    let clean_title = title.trim();
    if clean_title.is_empty() {
        return None;
    }
    let primary = primary_artist_clean(artist);
    let query = if !primary.is_empty() && !primary.eq_ignore_ascii_case("unknown artist") {
        format!("{clean_title} {primary}")
    } else {
        clean_title.to_string()
    };

    let candidates = search_jiosaavn_catalog_sync(&query, 12);
    let best = candidates
        .into_iter()
        .filter(|cand| {
            exclude_url.map_or(true, |blocked| blocked.is_empty() || cand.stream_url != blocked)
        })
        .map(|cand| {
            let score = score_song_relevance(&cand.title, &cand.artist, clean_title, &primary);
            (score, cand)
        })
        .filter(|(score, _)| *score >= 55)
        .max_by_key(|(score, _)| *score);

    best.map(|(_, cand)| ResolvedAudioStream {
        url: cand.stream_url,
        mime_ext: "m4a",
        provider: "JioSaavn",
        codec: "AAC",
        bitrate_kbps: 320,
    })
}

/// Core Echoic Multi-Provider Stream Resolution Pipeline (100% Zero-yt-dlp):
/// 1. Direct JioSaavn PID lookup (for `saavn_*` tracks -> 320kbps MP4/AAC)
/// 2. Fast YouTube InnerTube Direct Clients (`ANDROID_VR` -> `ANDROID_TESTSUITE` -> `IOS` -> `ANDROID`)
/// 3. Verified Official JioSaavn 320kbps MP4/AAC Catalog Match (strictly scored by canonical title + artist)
/// 4. Resilient Piped Audio Streams Mirrors
/// 5. Self-healing Alternate YouTube Music Upload Resolution (if original videoId is region/age-locked)
fn resolve_multi_provider_stream_sync(
    video_id: &str,
    title: Option<&str>,
    artist: Option<&str>,
    exclude_url: Option<&str>,
    prefer_m4a_for_download: bool,
) -> Result<ResolvedAudioStream, String> {
    let clean_id = video_id.trim();
    if clean_id.is_empty() {
        return Err("Track ID cannot be empty".to_string());
    }

    // 1. Direct JioSaavn ID
    if clean_id.starts_with("saavn_") {
        if let Some(saavn) = fetch_jiosaavn_song_by_pid_sync(clean_id) {
            if exclude_url.map_or(true, |b| b != saavn.stream_url) {
                return Ok(ResolvedAudioStream {
                    url: saavn.stream_url,
                    mime_ext: "m4a",
                    provider: "JioSaavn",
                    codec: "AAC",
                    bitrate_kbps: 320,
                });
            }
        }
    }

    // Determine effective title + artist (hydrate via YouTube oEmbed if missing)
    let mut eff_title = title.unwrap_or("").trim().to_string();
    let mut eff_artist = artist.unwrap_or("").trim().to_string();

    // 2. When downloading offline, check if InnerTube gives M4A (`itag 140`) or JioSaavn gives 320kbps M4A
    if !prefer_m4a_for_download {
        if let Some(fast_yt) = try_innertube_direct_stream(clean_id, exclude_url) {
            return Ok(fast_yt);
        }
    } else {
        if let Some(fast_yt) = try_innertube_direct_stream(clean_id, exclude_url) {
            if fast_yt.mime_ext == "m4a" {
                return Ok(fast_yt);
            }
            // If InnerTube only returned WebM Opus, check if JioSaavn has a clean 320kbps .m4a; otherwise use Opus
            if !eff_title.is_empty() {
                if let Some(saavn_m4a) = try_jiosaavn_matched_stream(&eff_title, &eff_artist, exclude_url) {
                    return Ok(saavn_m4a);
                }
            }
            return Ok(fast_yt);
        }
    }

    if eff_title.is_empty() && clean_id.len() == 11 {
        if let Some((o_title, o_author)) = fetch_youtube_oembed_title(clean_id) {
            eff_title = o_title;
            if eff_artist.is_empty() {
                eff_artist = o_author;
            }
        }
    }

    // 3. Verified JioSaavn 320kbps MP4/AAC match
    if !eff_title.is_empty() {
        if let Some(saavn_stream) = try_jiosaavn_matched_stream(&eff_title, &eff_artist, exclude_url) {
            return Ok(saavn_stream);
        }
    }

    // 4. Piped Audio Streams mirror
    if let Some(piped_stream) = try_piped_stream_instances(clean_id, exclude_url) {
        return Ok(piped_stream);
    }

    // 5. Alternate YouTube Music official audio upload self-healing
    if !eff_title.is_empty() {
        let lookup = format!("{} {}", eff_title, primary_artist_clean(&eff_artist));
        if let Ok(alt_tracks) = search_innertube_songs_sync(lookup.trim(), "YouTube Music", 5) {
            for cand in alt_tracks {
                if cand.video_id == clean_id {
                    continue;
                }
                if score_song_relevance(&cand.title, &cand.artist, &eff_title, &eff_artist) < 35 {
                    continue;
                }
                if let Some(alt_stream) = try_innertube_direct_stream(&cand.video_id, exclude_url)
                    .or_else(|| try_piped_stream_instances(&cand.video_id, exclude_url))
                {
                    return Ok(alt_stream);
                }
            }
        }
    }

    Err(format!(
        "Full-length audio stream unavailable for {}",
        if eff_title.is_empty() { clean_id } else { &eff_title }
    ))
}

#[tauri::command]
async fn resolve_stream_url(
    video_id: String,
    title: Option<String>,
    artist: Option<String>,
    exclude_url: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        resolve_multi_provider_stream_sync(
            &video_id,
            title.as_deref(),
            artist.as_deref(),
            exclude_url.as_deref(),
            false,
        )
        .map(|res| res.url)
    })
    .await
    .map_err(|e| format!("Stream resolve task error: {e}"))?
}

#[tauri::command]
async fn resolve_stream_with_meta(
    video_id: String,
    title: Option<String>,
    artist: Option<String>,
    exclude_url: Option<String>,
) -> Result<ResolvedAudioStream, String> {
    tauri::async_runtime::spawn_blocking(move || {
        resolve_multi_provider_stream_sync(
            &video_id,
            title.as_deref(),
            artist.as_deref(),
            exclude_url.as_deref(),
            false,
        )
    })
    .await
    .map_err(|e| format!("Stream resolve task error: {e}"))?
}

#[tauri::command]
async fn fetch_alternate_streams(
    video_id: String,
    title: Option<String>,
    artist: Option<String>,
) -> Result<Vec<ResolvedAudioStream>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = video_id.trim();
        let eff_title = title.as_deref().unwrap_or("").trim().to_string();
        let eff_artist = artist.as_deref().unwrap_or("").trim().to_string();
        let mut streams: Vec<ResolvedAudioStream> = Vec::new();
        let mut seen_urls = std::collections::HashSet::new();

        if let Some(yt) = try_innertube_direct_stream(clean_id, None) {
            if seen_urls.insert(yt.url.clone()) {
                streams.push(yt);
            }
        }
        if !eff_title.is_empty() {
            if let Some(saavn) = try_jiosaavn_matched_stream(&eff_title, &eff_artist, None) {
                if seen_urls.insert(saavn.url.clone()) {
                    streams.push(saavn);
                }
            }
        }
        if let Some(piped) = try_piped_stream_instances(clean_id, None) {
            if seen_urls.insert(piped.url.clone()) {
                streams.push(piped);
            }
        }
        Ok(streams)
    })
    .await
    .map_err(|e| format!("Alternate streams task error: {e}"))?
}

#[derive(serde::Serialize, Clone)]
struct ArtistPortraitResult {
    name: String,
    #[serde(rename = "artworkUrl")]
    artwork_url: String,
    subtitle: String,
}

#[tauri::command]
async fn search_onboarding_artists(query: String) -> Result<Vec<ArtistPortraitResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = query.trim();
        if trimmed.len() < 2 {
            return Ok(Vec::new());
        }
        let encoded = url_encode(trimmed);
        let url = format!("https://api.deezer.com/search/artist?q={encoded}&limit=8");
        let resp = ureq::get(&url)
            .set("User-Agent", "Mozilla/5.0")
            .timeout(std::time::Duration::from_secs(5))
            .call()
            .map_err(|e| format!("Deezer artist search failed: {e}"))?;

        let body = resp
            .into_string()
            .map_err(|e| format!("Deezer read failed: {e}"))?;
        let root: serde_json::Value =
            serde_json::from_str(&body).map_err(|e| format!("Deezer JSON error: {e}"))?;

        let mut results = Vec::new();
        let mut seen = std::collections::HashSet::new();
        if let Some(items) = root.get("data").and_then(|d| d.as_array()) {
            for item in items {
                let Some(name) = item.get("name").and_then(|v| v.as_str()).map(str::trim) else {
                    continue;
                };
                if name.is_empty() || !seen.insert(name.to_lowercase()) {
                    continue;
                }
                let artwork_url = item
                    .get("picture_xl")
                    .or_else(|| item.get("picture_big"))
                    .or_else(|| item.get("picture_medium"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .replace("http://", "https://");
                let fans = item.get("nb_fan").and_then(|v| v.as_u64()).unwrap_or(0);
                let subtitle = if fans >= 1_000_000 {
                    format!("{:.1}M fans", fans as f64 / 1_000_000.0)
                } else if fans >= 1_000 {
                    format!("{}K fans", fans / 1_000)
                } else {
                    "Artist".to_string()
                };
                results.push(ArtistPortraitResult {
                    name: name.to_string(),
                    artwork_url,
                    subtitle,
                });
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| format!("Onboarding artist search error: {e}"))?
}

#[derive(serde::Serialize, Clone)]
struct ArtistAlbumRelease {
    id: String,
    title: String,
    year: String,
    #[serde(rename = "artworkUrl")]
    artwork_url: String,
    #[serde(rename = "releaseType")]
    release_type: String,
}

#[derive(serde::Serialize)]
struct ArtistProfilePayload {
    name: String,
    #[serde(rename = "artworkUrl")]
    artwork_url: String,
    #[serde(rename = "fansSubtitle")]
    fans_subtitle: String,
    #[serde(rename = "topTracks")]
    top_tracks: Vec<SearchTrackResult>,
    #[serde(rename = "relatedArtists")]
    related_artists: Vec<ArtistPortraitResult>,
    albums: Vec<ArtistAlbumRelease>,
}

fn filter_verified_artist_tracks(
    tracks: Vec<SearchTrackResult>,
    target_artist: &str,
) -> Vec<SearchTrackResult> {
    let target_words = artist_word_set(target_artist);
    let target_norm = normalize_token(target_artist);
    if target_norm.is_empty() {
        return tracks;
    }

    let verified: Vec<SearchTrackResult> = tracks
        .iter()
        .filter(|t| {
            let cand_norm = normalize_token(&t.artist);
            if cand_norm.contains(&target_norm) || target_norm.contains(&cand_norm) {
                return true;
            }
            let cand_words = artist_word_set(&t.artist);
            !target_words.is_empty() && target_words.intersection(&cand_words).next().is_some()
        })
        .cloned()
        .collect();

    if verified.len() >= 3 {
        verified
    } else {
        tracks
    }
}

fn fetch_deezer_artist_graph_sync(
    clean_artist: &str,
) -> (String, String, Vec<ArtistPortraitResult>, Vec<ArtistAlbumRelease>) {
    let target_norm = normalize_token(clean_artist);
    let search_url = format!(
        "https://api.deezer.com/search/artist?q={}&limit=4",
        url_encode(clean_artist)
    );
    let Ok(resp) = ureq::get(&search_url)
        .set("User-Agent", "Mozilla/5.0")
        .timeout(std::time::Duration::from_secs(5))
        .call()
    else {
        return (String::new(), String::new(), Vec::new(), Vec::new());
    };
    let Ok(body) = resp.into_string() else {
        return (String::new(), String::new(), Vec::new(), Vec::new());
    };
    let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) else {
        return (String::new(), String::new(), Vec::new(), Vec::new());
    };

    let Some(arr) = root.get("data").and_then(|v| v.as_array()) else {
        return (String::new(), String::new(), Vec::new(), Vec::new());
    };

    let matched = arr
        .iter()
        .find(|obj| {
            let name = obj.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let norm = normalize_token(name);
            !norm.is_empty() && (norm == target_norm || norm.contains(&target_norm) || target_norm.contains(&norm))
        })
        .or_else(|| arr.first());

    let Some(matched) = matched else {
        return (String::new(), String::new(), Vec::new(), Vec::new());
    };

    let portrait = matched
        .get("picture_xl")
        .or_else(|| matched.get("picture_big"))
        .or_else(|| matched.get("picture_medium"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .replace("http://", "https://");

    let fans = matched.get("nb_fan").and_then(|v| v.as_u64()).unwrap_or(0);
    let fans_subtitle = if fans >= 1_000_000 {
        format!("{:.1}M listeners", fans as f64 / 1_000_000.0)
    } else if fans >= 1_000 {
        format!("{}K listeners", fans / 1_000)
    } else {
        "Verified Artist".to_string()
    };

    let artist_id = matched
        .get("id")
        .and_then(|v| v.as_u64().map(|n| n.to_string()).or_else(|| v.as_str().map(str::to_string)))
        .unwrap_or_default();

    if artist_id.is_empty() {
        return (portrait, fans_subtitle, Vec::new(), Vec::new());
    }

    let (related, albums) = std::thread::scope(|scope| {
        let id_rel = artist_id.clone();
        let norm_rel = target_norm.clone();
        let rel_handle = scope.spawn(move || -> Vec<ArtistPortraitResult> {
            let rel_url = format!("https://api.deezer.com/artist/{id_rel}/related?limit=10");
            let Ok(r_resp) = ureq::get(&rel_url)
                .set("User-Agent", "Mozilla/5.0")
                .timeout(std::time::Duration::from_secs(4))
                .call()
            else {
                return Vec::new();
            };
            let Ok(r_body) = r_resp.into_string() else {
                return Vec::new();
            };
            let Ok(r_root) = serde_json::from_str::<serde_json::Value>(&r_body) else {
                return Vec::new();
            };
            let Some(r_arr) = r_root.get("data").and_then(|v| v.as_array()) else {
                return Vec::new();
            };
            r_arr
                .iter()
                .filter_map(|item| {
                    let r_name = item.get("name").and_then(|v| v.as_str())?.trim();
                    let r_norm = normalize_token(r_name);
                    if r_norm.is_empty() || r_norm == norm_rel {
                        return None;
                    }
                    let r_pic = item
                        .get("picture_big")
                        .or_else(|| item.get("picture_medium"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .replace("http://", "https://");
                    let r_fans = item.get("nb_fan").and_then(|v| v.as_u64()).unwrap_or(0);
                    let sub = if r_fans >= 1_000_000 {
                        format!("{:.1}M fans", r_fans as f64 / 1_000_000.0)
                    } else if r_fans >= 1_000 {
                        format!("{}K fans", r_fans / 1_000)
                    } else {
                        "Similar Artist".to_string()
                    };
                    Some(ArtistPortraitResult {
                        name: r_name.to_string(),
                        artwork_url: r_pic,
                        subtitle: sub,
                    })
                })
                .collect()
        });

        let id_alb = artist_id.clone();
        let alb_handle = scope.spawn(move || -> Vec<ArtistAlbumRelease> {
            let alb_url = format!("https://api.deezer.com/artist/{id_alb}/albums?limit=12");
            let Ok(a_resp) = ureq::get(&alb_url)
                .set("User-Agent", "Mozilla/5.0")
                .timeout(std::time::Duration::from_secs(4))
                .call()
            else {
                return Vec::new();
            };
            let Ok(a_body) = a_resp.into_string() else {
                return Vec::new();
            };
            let Ok(a_root) = serde_json::from_str::<serde_json::Value>(&a_body) else {
                return Vec::new();
            };
            let Some(a_arr) = a_root.get("data").and_then(|v| v.as_array()) else {
                return Vec::new();
            };
            let mut seen_titles = std::collections::HashSet::new();
            a_arr
                .iter()
                .filter_map(|item| {
                    let a_id = item
                        .get("id")
                        .and_then(|v| v.as_u64().map(|n| n.to_string()).or_else(|| v.as_str().map(str::to_string)))?;
                    let a_title = decode_html_entities(item.get("title").and_then(|v| v.as_str())?.trim());
                    if a_title.is_empty() || !seen_titles.insert(canonical_song_title(&a_title)) {
                        return None;
                    }
                    let a_cover = item
                        .get("cover_xl")
                        .or_else(|| item.get("cover_big"))
                        .or_else(|| item.get("cover_medium"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .replace("http://", "https://");
                    let year = item
                        .get("release_date")
                        .and_then(|v| v.as_str())
                        .and_then(|d| d.get(..4))
                        .unwrap_or("")
                        .to_string();
                    let raw_type = item
                        .get("record_type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("album");
                    let release_type = match raw_type.to_lowercase().as_str() {
                        "single" => "Single".to_string(),
                        "ep" => "EP".to_string(),
                        _ => "Album".to_string(),
                    };
                    Some(ArtistAlbumRelease {
                        id: format!("deezer_album_{a_id}"),
                        title: a_title,
                        year,
                        artwork_url: a_cover,
                        release_type,
                    })
                })
                .take(8)
                .collect()
        });

        (
            rel_handle.join().unwrap_or_default(),
            alb_handle.join().unwrap_or_default(),
        )
    });

    (portrait, fans_subtitle, related, albums)
}

#[tauri::command]
async fn fetch_deezer_related_artists(artist_name: String) -> Result<Vec<ArtistPortraitResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean = primary_artist_clean(&artist_name);
        if clean.len() < 2 {
            return Ok(Vec::new());
        }
        let (_, _, related, _) = fetch_deezer_artist_graph_sync(&clean);
        Ok(related)
    })
    .await
    .map_err(|e| format!("Related artists task error: {e}"))?
}

#[tauri::command]
async fn fetch_artist_profile_native(artist_name: String) -> Result<ArtistProfilePayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean = primary_artist_clean(&artist_name);
        let effective = if clean.is_empty() {
            artist_name.trim().to_string()
        } else {
            clean
        };

        let (yt_tracks, (portrait, fans_subtitle, related_artists, albums)) =
            std::thread::scope(|scope| {
                let name_for_songs = effective.clone();
                let songs_handle = scope.spawn(move || {
                    let mut tracks = search_innertube_songs_sync(
                        &format!("{name_for_songs} top songs"),
                        &name_for_songs,
                        20,
                    )
                    .unwrap_or_default();

                    if tracks.len() < 6 {
                        for cand in search_jiosaavn_catalog_sync(&name_for_songs, 14) {
                            tracks.push(SearchTrackResult {
                                id: format!("saavn_{}", cand.pid),
                                video_id: format!("saavn_{}", cand.pid),
                                title: cand.title,
                                artist: cand.artist,
                                album: cand.album,
                                genre: name_for_songs.clone(),
                                year: None,
                                duration: cand.duration,
                                cover: cand.cover,
                                source: "youtube".to_string(),
                            });
                        }
                    }
                    filter_verified_artist_tracks(tracks, &name_for_songs)
                });

                let name_for_graph = effective.clone();
                let graph_handle = scope.spawn(move || fetch_deezer_artist_graph_sync(&name_for_graph));

                (
                    songs_handle.join().unwrap_or_default(),
                    graph_handle
                        .join()
                        .unwrap_or_else(|_| (String::new(), String::new(), Vec::new(), Vec::new())),
                )
            });

        // Deduplicate verified top tracks by canonical title
        let mut seen_canons = std::collections::HashSet::new();
        let mut deduped_tracks = Vec::new();
        for t in yt_tracks {
            let canon = canonical_song_title(&t.title);
            if !canon.is_empty() && seen_canons.insert(canon) {
                deduped_tracks.push(t);
            }
            if deduped_tracks.len() >= 18 {
                break;
            }
        }

        let final_portrait = if !portrait.is_empty() {
            portrait
        } else {
            deduped_tracks
                .first()
                .map(|t| t.cover.clone())
                .unwrap_or_default()
        };

        Ok(ArtistProfilePayload {
            name: effective,
            artwork_url: final_portrait,
            fans_subtitle,
            top_tracks: deduped_tracks,
            related_artists,
            albums,
        })
    })
    .await
    .map_err(|e| format!("Artist profile task error: {e}"))?
}

/// Echoic live search autocomplete suggestions (`suggestqueries.google.com` with YouTube Music filter).
#[tauri::command]
async fn fetch_search_suggestions(prefix: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = prefix.trim();
        if trimmed.len() < 2 {
            return Ok(Vec::new());
        }
        let url = format!(
            "https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q={}",
            url_encode(trimmed)
        );
        let Ok(resp) = ureq::get(&url)
            .set("User-Agent", "Mozilla/5.0")
            .timeout(std::time::Duration::from_secs(3))
            .call()
        else {
            return Ok(Vec::new());
        };
        let Ok(body) = resp.into_string() else {
            return Ok(Vec::new());
        };
        let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) else {
            return Ok(Vec::new());
        };
        let Some(items) = root.get(1).and_then(|v| v.as_array()) else {
            return Ok(Vec::new());
        };

        let noise_tokens = [
            " official video",
            " video song",
            " full video",
            " lyric video",
            " lyrics",
            " mp3 download",
            " download",
            " whatsapp status",
            " status",
        ];

        let mut suggestions = Vec::new();
        let mut seen = std::collections::HashSet::new();
        seen.insert(trimmed.to_lowercase());

        for elem in items {
            let Some(raw) = elem.as_str() else {
                continue;
            };
            let mut cleaned = raw.trim().to_string();
            let lower = cleaned.to_lowercase();
            for token in noise_tokens {
                if let Some(idx) = lower.find(token) {
                    if idx > 2 {
                        cleaned = format!("{}{}", &cleaned[..idx], &cleaned[idx + token.len()..]);
                        break;
                    }
                }
            }
            let normalized = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
            if (2..=46).contains(&normalized.len()) && seen.insert(normalized.to_lowercase()) {
                suggestions.push(normalized);
            }
            if suggestions.len() >= 7 {
                break;
            }
        }

        Ok(suggestions)
    })
    .await
    .map_err(|e| format!("Search suggestions error: {e}"))?
}

/// Echoic JioSaavn Collaborative Song-to-Song Radio Recommendations (`reco.getreco`).
#[tauri::command]
async fn fetch_jiosaavn_recommendations(
    title: String,
    artist: String,
    limit: Option<usize>,
) -> Result<Vec<SearchTrackResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_title = title.trim();
        if clean_title.is_empty() {
            return Ok(Vec::new());
        }
        let max_items = limit.unwrap_or(12).clamp(4, 20);
        let primary = primary_artist_clean(&artist);
        let query = if !primary.is_empty() {
            format!("{clean_title} {primary}")
        } else {
            clean_title.to_string()
        };

        let seed_matches = search_jiosaavn_catalog_sync(&query, 6);
        let Some(seed_saavn) = seed_matches
            .into_iter()
            .max_by_key(|c| score_song_relevance(&c.title, &c.artist, clean_title, &primary))
        else {
            return Ok(Vec::new());
        };

        let reco_urls = [
            format!(
                "https://www.jiosaavn.com/api.php?__call=reco.getreco&api_version=4&_format=json&_marker=0&ctx=web6dot0&pid={}&language={}",
                url_encode(&seed_saavn.pid),
                url_encode(&seed_saavn.language)
            ),
            format!(
                "https://www.jiosaavn.com/api.php?__call=reco.getreco&api_version=4&_format=json&_marker=0&ctx=web6dot0&pid={}",
                url_encode(&seed_saavn.pid)
            ),
        ];

        for url in reco_urls {
            let Ok(resp) = ureq::get(&url)
                .set("User-Agent", "Mozilla/5.0")
                .timeout(std::time::Duration::from_secs(5))
                .call()
            else {
                continue;
            };
            let Ok(body) = resp.into_string() else {
                continue;
            };
            let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&body) else {
                continue;
            };
            let arr = parsed
                .as_array()
                .or_else(|| parsed.get("data").and_then(|d| d.as_array()));

            if let Some(items) = arr {
                let tracks: Vec<SearchTrackResult> = items
                    .iter()
                    .filter_map(parse_jiosaavn_song_object)
                    .take(max_items)
                    .map(|c| SearchTrackResult {
                        id: format!("saavn_{}", c.pid),
                        video_id: format!("saavn_{}", c.pid),
                        title: c.title,
                        artist: c.artist,
                        album: c.album,
                        genre: "Smart Radio".to_string(),
                        year: None,
                        duration: c.duration,
                        cover: c.cover,
                        source: "youtube".to_string(),
                    })
                    .collect();

                if !tracks.is_empty() {
                    return Ok(tracks);
                }
            }
        }

        Ok(Vec::new())
    })
    .await
    .map_err(|e| format!("JioSaavn recommendations task error: {e}"))?
}

#[derive(serde::Serialize, Clone)]
struct SearchTrackResult {
    id: String,
    #[serde(rename = "videoId")]
    video_id: String,
    title: String,
    artist: String,
    album: String,
    genre: String,
    year: Option<u32>,
    duration: u64,
    cover: String,
    source: String,
}

fn search_innertube_songs_sync(
    query: &str,
    genre_label: &str,
    max_items: usize,
) -> Result<Vec<SearchTrackResult>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let payload = serde_json::json!({
        "query": trimmed,
        "params": "EgWKAQIIAWoMEAMQBBAJEAoQBRAV",
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20241118.01.00",
                "hl": "en",
                "gl": "US"
            }
        }
    });

    let response = ureq::post("https://music.youtube.com/youtubei/v1/search?prettyPrint=false")
        .set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .set("Origin", "https://music.youtube.com")
        .set("Referer", "https://music.youtube.com/")
        .set("X-YouTube-Client-Name", "67")
        .set("X-YouTube-Client-Version", "1.20241118.01.00")
        .set("Content-Type", "application/json")
        .timeout(std::time::Duration::from_secs(6))
        .send_string(&payload.to_string())
        .map_err(|e| format!("InnerTube search request failed: {e}"))?;

    let body = response
        .into_string()
        .map_err(|e| format!("InnerTube search read failed: {e}"))?;

    let root: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| format!("InnerTube search JSON parse failed: {e}"))?;

    Ok(parse_innertube_search_songs(&root, genre_label, max_items))
}

/// Unfiltered InnerTube `WEB_REMIX` search fallback (catches rare remixes, live sessions, or covers)
fn search_innertube_general_sync(
    query: &str,
    genre_label: &str,
    max_items: usize,
) -> Result<Vec<SearchTrackResult>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let payload = serde_json::json!({
        "query": trimmed,
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20241118.01.00",
                "hl": "en",
                "gl": "US"
            }
        }
    });

    let response = ureq::post("https://music.youtube.com/youtubei/v1/search?prettyPrint=false")
        .set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36")
        .set("Origin", "https://music.youtube.com")
        .set("Referer", "https://music.youtube.com/")
        .set("X-YouTube-Client-Name", "67")
        .set("X-YouTube-Client-Version", "1.20241118.01.00")
        .set("Content-Type", "application/json")
        .timeout(std::time::Duration::from_secs(6))
        .send_string(&payload.to_string())
        .map_err(|e| format!("InnerTube general search failed: {e}"))?;

    let body = response
        .into_string()
        .map_err(|e| format!("InnerTube general read failed: {e}"))?;

    let root: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| format!("InnerTube general JSON parse failed: {e}"))?;

    Ok(parse_innertube_search_songs(&root, genre_label, max_items))
}

#[tauri::command]
async fn search_tracks_native(query: String) -> Result<Vec<SearchTrackResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // 1. Primary fast path: YouTube Music InnerTube Songs search (~250-350ms, clean square covers & metadata)
        if let Ok(fast_results) = search_innertube_songs_sync(&query, "YouTube Music", 18) {
            if !fast_results.is_empty() {
                return Ok(fast_results);
            }
        }

        // 2. Unfiltered YouTube Music InnerTube search (catches live versions, rare mixes, and indie uploads)
        if let Ok(general_results) = search_innertube_general_sync(&query, "YouTube Music", 16) {
            if !general_results.is_empty() {
                return Ok(general_results);
            }
        }

        // 3. Official JioSaavn 320kbps catalog fallback (100% yt-dlp free!)
        let saavn_results: Vec<SearchTrackResult> = search_jiosaavn_catalog_sync(&query, 16)
            .into_iter()
            .map(|c| SearchTrackResult {
                id: format!("saavn_{}", c.pid),
                video_id: format!("saavn_{}", c.pid),
                title: c.title,
                artist: c.artist,
                album: c.album,
                genre: "Music Catalog".to_string(),
                year: None,
                duration: c.duration,
                cover: c.cover,
                source: "youtube".to_string(),
            })
            .collect();

        if !saavn_results.is_empty() {
            return Ok(saavn_results);
        }

        Ok(Vec::new())
    })
    .await
    .map_err(|e| format!("Search task error: {e}"))?
}

fn collect_objects_by_key<'a>(
    value: &'a serde_json::Value,
    target_key: &str,
    out: &mut Vec<&'a serde_json::Value>,
) {
    match value {
        serde_json::Value::Object(map) => {
            if let Some(found) = map.get(target_key) {
                if found.is_object() {
                    out.push(found);
                }
            }
            for child in map.values() {
                collect_objects_by_key(child, target_key, out);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                collect_objects_by_key(item, target_key, out);
            }
        }
        _ => {}
    }
}

fn upgrade_yt_thumbnail(url: &str) -> String {
    if let Some(eq_idx) = url.find("=w") {
        if let Some(rest) = url.get(eq_idx..) {
            if rest.contains("-h") {
                return format!("{}=w600-h600-l90-rj", &url[..eq_idx]);
            }
        }
    }
    url.to_string()
}

fn looks_like_duration(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.len() > 8 {
        return false;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() != 2 && parts.len() != 3 {
        return false;
    }
    parts
        .iter()
        .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
}

fn parse_innertube_automix_response(
    root: &serde_json::Value,
    seed_video_id: &str,
) -> Vec<SearchTrackResult> {
    let mut renderers = Vec::new();
    collect_objects_by_key(root, "playlistPanelVideoRenderer", &mut renderers);

    let mut seen = std::collections::HashSet::new();
    seen.insert(seed_video_id.to_string());
    let mut tracks = Vec::new();

    for renderer in renderers {
        let Some(video_id) = renderer.get("videoId").and_then(|v| v.as_str()) else {
            continue;
        };
        if video_id.is_empty() || !seen.insert(video_id.to_string()) {
            continue;
        }

        let title = renderer
            .get("title")
            .and_then(|t| t.get("runs"))
            .and_then(|r| r.as_array())
            .and_then(|arr| arr.first())
            .and_then(|item| item.get("text"))
            .and_then(|t| t.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let Some(title) = title else {
            continue;
        };

        let byline_runs = renderer
            .get("longBylineText")
            .and_then(|v| v.get("runs"))
            .and_then(|r| r.as_array())
            .or_else(|| {
                renderer
                    .get("shortBylineText")
                    .and_then(|v| v.get("runs"))
                    .and_then(|r| r.as_array())
            });

        let mut segments: Vec<String> = Vec::new();
        if let Some(runs) = byline_runs {
            let mut cur = String::new();
            for r in runs {
                if let Some(txt) = r.get("text").and_then(|t| t.as_str()) {
                    let trimmed = txt.trim();
                    if trimmed == "•" || trimmed == "·" {
                        let fin = cur.trim().to_string();
                        if !fin.is_empty() {
                            segments.push(fin);
                        }
                        cur.clear();
                    } else {
                        cur.push_str(txt);
                    }
                }
            }
            let fin = cur.trim().to_string();
            if !fin.is_empty() {
                segments.push(fin);
            }
        }

        let artist = segments
            .first()
            .map(|s| s.as_str())
            .unwrap_or("YouTube Artist")
            .to_string();

        let album = segments
            .get(1)
            .map(|s| s.as_str())
            .filter(|candidate| {
                candidate.len() >= 2
                    && !candidate.chars().all(|c| c.is_ascii_digit())
                    && !looks_like_duration(candidate)
            })
            .unwrap_or("Smart Radio")
            .to_string();

        let length_text = renderer
            .get("lengthText")
            .and_then(|v| v.get("runs"))
            .and_then(|r| r.as_array())
            .and_then(|arr| arr.first())
            .and_then(|item| item.get("text"))
            .and_then(|t| t.as_str())
            .unwrap_or("3:30");

        let cover = renderer
            .get("thumbnail")
            .and_then(|t| t.get("thumbnails"))
            .and_then(|arr| arr.as_array())
            .and_then(|arr| arr.last())
            .and_then(|item| item.get("url"))
            .and_then(|u| u.as_str())
            .map(upgrade_yt_thumbnail)
            .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"));

        tracks.push(SearchTrackResult {
            id: format!("yt-{video_id}"),
            video_id: video_id.to_string(),
            title: title.to_string(),
            artist,
            album,
            genre: "Smart Radio".to_string(),
            year: None,
            duration: parse_duration_string(length_text),
            cover,
            source: "youtube".to_string(),
        });

        if tracks.len() >= 18 {
            break;
        }
    }

    tracks
}

fn parse_innertube_search_songs(
    root: &serde_json::Value,
    genre_label: &str,
    max_items: usize,
) -> Vec<SearchTrackResult> {
    let mut renderers = Vec::new();
    collect_objects_by_key(root, "musicResponsiveListItemRenderer", &mut renderers);

    let mut seen = std::collections::HashSet::new();
    let mut tracks = Vec::new();

    for renderer in renderers {
        let video_id = renderer
            .get("playlistItemData")
            .and_then(|p| p.get("videoId"))
            .and_then(|v| v.as_str())
            .or_else(|| {
                renderer
                    .get("overlay")
                    .and_then(|o| o.pointer("/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId"))
                    .and_then(|v| v.as_str())
            });

        let Some(video_id) = video_id else {
            continue;
        };
        if video_id.len() != 11 || !seen.insert(video_id.to_string()) {
            continue;
        }

        let columns = renderer.get("flexColumns").and_then(|c| c.as_array());

        let title = columns
            .and_then(|cols| cols.first())
            .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs/0/text"))
            .and_then(|t| t.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let Some(title) = title else {
            continue;
        };

        let mut raw_runs: Vec<&str> = Vec::new();
        if let Some(cols) = columns {
            for col in cols.iter().skip(1) {
                if let Some(runs) = col
                    .pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs")
                    .and_then(|r| r.as_array())
                {
                    if !raw_runs.is_empty() {
                        raw_runs.push("•");
                    }
                    for r in runs {
                        if let Some(t) = r.get("text").and_then(|v| v.as_str()) {
                            raw_runs.push(t);
                        }
                    }
                }
            }
        }

        let mut segments: Vec<String> = Vec::new();
        let mut current_seg = String::new();
        for run in &raw_runs {
            let trimmed = run.trim();
            if trimmed == "•" || trimmed == "·" {
                let finalized = current_seg.trim().to_string();
                if !finalized.is_empty() {
                    segments.push(finalized);
                }
                current_seg.clear();
            } else {
                current_seg.push_str(run);
            }
        }
        let tail_seg = current_seg.trim().to_string();
        if !tail_seg.is_empty() {
            segments.push(tail_seg);
        }

        // Also check fixedColumns for duration (used in YouTube Music playlist browse responses)
        let fixed_duration = renderer
            .get("fixedColumns")
            .and_then(|fc| fc.as_array())
            .and_then(|arr| arr.first())
            .and_then(|c| {
                c.pointer("/musicResponsiveListItemFixedColumnRenderer/text/runs/0/text")
                    .or_else(|| c.pointer("/musicResponsiveListItemFixedColumnRenderer/text/simpleText"))
            })
            .and_then(|v| v.as_str())
            .filter(|s| looks_like_duration(s));

        let duration_text = fixed_duration
            .or_else(|| {
                segments
                    .iter()
                    .rev()
                    .find(|s| looks_like_duration(s))
                    .map(String::as_str)
            })
            .unwrap_or("3:30");

        let clean_segments: Vec<&str> = segments
            .iter()
            .map(String::as_str)
            .filter(|s| {
                let lower = s.to_lowercase();
                !s.is_empty()
                    && !looks_like_duration(s)
                    && lower != "song"
                    && lower != "video"
                    && !lower.contains("plays")
                    && !lower.contains("views")
                    && s.chars().any(|c| c.is_alphanumeric())
            })
            .collect();

        let artist = clean_segments
            .first()
            .copied()
            .unwrap_or("YouTube Artist")
            .to_string();

        let album = clean_segments
            .get(1)
            .copied()
            .filter(|s| s.len() >= 2 && s.chars().any(|c| c.is_alphanumeric()))
            .unwrap_or("Single")
            .to_string();

        let cover = renderer
            .get("thumbnail")
            .and_then(|t| t.pointer("/musicThumbnailRenderer/thumbnail/thumbnails"))
            .and_then(|arr| arr.as_array())
            .and_then(|arr| arr.last())
            .and_then(|item| item.get("url"))
            .and_then(|u| u.as_str())
            .map(upgrade_yt_thumbnail)
            .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"));

        tracks.push(SearchTrackResult {
            id: format!("yt-{video_id}"),
            video_id: video_id.to_string(),
            title: title.to_string(),
            artist,
            album,
            genre: genre_label.to_string(),
            year: None,
            duration: parse_duration_string(duration_text),
            cover,
            source: "youtube".to_string(),
        });

        if tracks.len() >= max_items {
            break;
        }
    }

    tracks
}

#[tauri::command]
async fn fetch_youtube_automix(video_id: String) -> Result<Vec<SearchTrackResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_id = video_id.trim();
        if clean_id.len() != 11 || clean_id.starts_with("saavn_") || clean_id.starts_with("local-") {
            return Ok(Vec::new());
        }

        let payload = serde_json::json!({
            "videoId": clean_id,
            "playlistId": format!("RDAMVM{clean_id}"),
            "isAudioOnly": true,
            "enablePersistentPlaylistPanel": true,
            "context": {
                "client": {
                    "clientName": "WEB_REMIX",
                    "clientVersion": "1.20241118.01.00",
                    "hl": "en",
                    "gl": "US"
                }
            }
        });

        let response = ureq::post("https://music.youtube.com/youtubei/v1/next?prettyPrint=false")
            .set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
            .set("Origin", "https://music.youtube.com")
            .set("Referer", "https://music.youtube.com/")
            .set("X-YouTube-Client-Name", "67")
            .set("X-YouTube-Client-Version", "1.20241118.01.00")
            .set("Content-Type", "application/json")
            .timeout(std::time::Duration::from_secs(7))
            .send_string(&payload.to_string())
            .map_err(|e| format!("InnerTube automix request failed: {e}"))?;

        let body = response
            .into_string()
            .map_err(|e| format!("InnerTube automix read failed: {e}"))?;

        let root: serde_json::Value = serde_json::from_str(&body)
            .map_err(|e| format!("InnerTube automix JSON parse failed: {e}"))?;

        Ok(parse_innertube_automix_response(&root, clean_id))
    })
    .await
    .map_err(|e| format!("Automix task error: {e}"))?
}

#[tauri::command]
async fn fetch_genre_radio_tracks(
    query: String,
    genre_label: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<SearchTrackResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let max_items = limit.unwrap_or(16).clamp(4, 24);
        let label = genre_label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Smart Mix");
        if let Ok(yt) = search_innertube_songs_sync(&query, label, max_items) {
            if !yt.is_empty() {
                return Ok(yt);
            }
        }
        Ok(search_jiosaavn_catalog_sync(&query, max_items)
            .into_iter()
            .map(|c| SearchTrackResult {
                id: format!("saavn_{}", c.pid),
                video_id: format!("saavn_{}", c.pid),
                title: c.title,
                artist: c.artist,
                album: c.album,
                genre: label.to_string(),
                year: None,
                duration: c.duration,
                cover: c.cover,
                source: "youtube".to_string(),
            })
            .collect())
    })
    .await
    .map_err(|e| format!("Genre radio task error: {e}"))?
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct YouTubePlaylistTrack {
    pub id: String,
    #[serde(rename = "videoId")]
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub genre: String,
    pub year: Option<u32>,
    pub duration: u64,
    pub cover: String,
    pub source: String,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct YouTubePlaylistResult {
    pub id: String,
    #[serde(rename = "youtubeId")]
    pub youtube_id: String,
    pub title: String,
    pub description: String,
    pub cover: String,
    #[serde(rename = "trackCount")]
    pub track_count: usize,
    #[serde(rename = "totalDuration")]
    pub total_duration: u64,
    pub tracks: Vec<YouTubePlaylistTrack>,
}

fn extract_youtube_playlist_id(raw_input: &str) -> Option<String> {
    let raw = raw_input.trim();
    if raw.is_empty() {
        return None;
    }
    if let Some(idx) = raw.find("list=") {
        let after = &raw[idx + 5..];
        let list_id = after
            .split(['&', '#', '/', ' ', '?'])
            .next()
            .unwrap_or("")
            .trim();
        if !list_id.is_empty() {
            return Some(list_id.trim_start_matches("VL").to_string());
        }
    }
    if !raw.contains("://") && !raw.contains(' ') && raw.len() >= 10 {
        let clean = raw
            .split(['?', '&', '/'])
            .next()
            .unwrap_or("")
            .trim()
            .trim_start_matches("VL");
        if clean
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        {
            return Some(clean.to_string());
        }
    }
    None
}

fn clean_mv_noise(raw_title: &str) -> String {
    let mut title = raw_title.to_string();
    for pattern in [
        " [Official MV]",
        " (Official MV)",
        " [Official Video]",
        " (Official Video)",
        " [Official Music Video]",
        " (Official Music Video)",
        " [Official Audio]",
        " (Official Audio)",
        " [Audio]",
        " (Audio)",
        " [Lyric Video]",
        " (Lyric Video)",
    ] {
        title = title.replace(pattern, "");
    }
    title.trim().to_string()
}

/// Pure InnerTube YouTube & YouTube Music Playlist Importer (100% Zero-yt-dlp!).
/// Queries `WEB_REMIX` (`music.youtube.com/youtubei/v1/browse`) and `WEB` (`www.youtube.com/youtubei/v1/browse`)
/// with `browseId: "VL{playlist_id}"`, parsing `musicResponsiveListItemRenderer` and `playlistVideoRenderer`.
#[tauri::command]
async fn import_youtube_playlist(url_or_id: String) -> Result<YouTubePlaylistResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let list_id = extract_youtube_playlist_id(&url_or_id).ok_or_else(|| {
            "Invalid YouTube playlist URL or ID. Paste a link containing list=... or a playlist ID (PL...).".to_string()
        })?;

        let browse_id = format!("VL{list_id}");
        let mut pl_title = String::new();
        let mut pl_desc = String::new();
        let mut pl_cover = String::new();
        let mut tracks: Vec<YouTubePlaylistTrack> = Vec::new();

        // 1. Query YouTube oEmbed for fast playlist title + thumbnail metadata
        let oembed_target = url_encode(&format!("https://www.youtube.com/playlist?list={list_id}"));
        if let Ok(resp) = ureq::get(&format!(
            "https://www.youtube.com/oembed?url={oembed_target}&format=json"
        ))
        .set("User-Agent", "Mozilla/5.0")
        .timeout(std::time::Duration::from_secs(5))
        .call()
        {
            if let Ok(body) = resp.into_string() {
                if let Ok(oe) = serde_json::from_str::<serde_json::Value>(&body) {
                    if let Some(t) = oe.get("title").and_then(|v| v.as_str()) {
                        pl_title = decode_html_entities(t).trim().to_string();
                    }
                    if let Some(th) = oe.get("thumbnail_url").and_then(|v| v.as_str()) {
                        pl_cover = upgrade_yt_thumbnail(th);
                    }
                }
            }
        }

        // 2. Query YouTube Music InnerTube `WEB_REMIX` browse (`VL{list_id}`)
        let remix_payload = serde_json::json!({
            "browseId": browse_id,
            "context": {
                "client": {
                    "clientName": "WEB_REMIX",
                    "clientVersion": "1.20241118.01.00",
                    "hl": "en",
                    "gl": "US"
                }
            }
        });

        if let Ok(resp) = ureq::post("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false")
            .set(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
            )
            .set("Origin", "https://music.youtube.com")
            .set("Referer", "https://music.youtube.com/")
            .set("X-YouTube-Client-Name", "67")
            .set("X-YouTube-Client-Version", "1.20241118.01.00")
            .set("Content-Type", "application/json")
            .timeout(std::time::Duration::from_secs(8))
            .send_string(&remix_payload.to_string())
        {
            if let Ok(body) = resp.into_string() {
                if let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) {
                    if pl_title.is_empty() {
                        let mut headers = Vec::new();
                        collect_objects_by_key(&root, "musicResponsiveHeaderRenderer", &mut headers);
                        collect_objects_by_key(&root, "musicDetailHeaderRenderer", &mut headers);
                        for h in headers {
                            if let Some(t) = h
                                .pointer("/title/runs/0/text")
                                .and_then(|v| v.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                            {
                                pl_title = t.to_string();
                            }
                            if pl_desc.is_empty() {
                                if let Some(d) = h
                                    .pointer("/description/musicDescriptionShelfRenderer/description/runs/0/text")
                                    .or_else(|| h.pointer("/subtitle/runs/0/text"))
                                    .and_then(|v| v.as_str())
                                {
                                    pl_desc = d.trim().to_string();
                                }
                            }
                            if pl_cover.is_empty() {
                                if let Some(u) = h
                                    .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                                    .and_then(|v| v.as_array())
                                    .and_then(|arr| arr.last())
                                    .and_then(|i| i.get("url"))
                                    .and_then(|v| v.as_str())
                                {
                                    pl_cover = upgrade_yt_thumbnail(u);
                                }
                            }
                        }
                    }

                    let parsed = parse_innertube_search_songs(&root, "YouTube Playlist", 250);
                    for item in parsed {
                        tracks.push(YouTubePlaylistTrack {
                            id: format!("pl-{}", item.video_id),
                            video_id: item.video_id,
                            title: clean_mv_noise(&item.title),
                            artist: item.artist,
                            album: if item.album == "Single" && !pl_title.is_empty() {
                                pl_title.clone()
                            } else {
                                item.album
                            },
                            genre: "YouTube Playlist".to_string(),
                            year: None,
                            duration: item.duration,
                            cover: item.cover,
                            source: "youtube".to_string(),
                        });
                    }
                }
            }
        }

        // 3. Fallback to standard YouTube `WEB` browse (`playlistVideoRenderer`) for non-music or video playlists
        if tracks.is_empty() {
            let web_payload = serde_json::json!({
                "browseId": browse_id,
                "context": {
                    "client": {
                        "clientName": "WEB",
                        "clientVersion": "2.20241118.01.00",
                        "hl": "en",
                        "gl": "US"
                    }
                }
            });

            if let Ok(resp) = ureq::post("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false")
                .set(
                    "User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
                )
                .set("X-YouTube-Client-Name", "1")
                .set("X-YouTube-Client-Version", "2.20241118.01.00")
                .set("Content-Type", "application/json")
                .timeout(std::time::Duration::from_secs(8))
                .send_string(&web_payload.to_string())
            {
                if let Ok(body) = resp.into_string() {
                    if let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) {
                        if pl_title.is_empty() {
                            if let Some(t) = root
                                .pointer("/metadata/playlistMetadataRenderer/title")
                                .and_then(|v| v.as_str())
                            {
                                pl_title = t.trim().to_string();
                            }
                        }
                        if pl_desc.is_empty() {
                            if let Some(d) = root
                                .pointer("/metadata/playlistMetadataRenderer/description")
                                .and_then(|v| v.as_str())
                            {
                                pl_desc = d.trim().to_string();
                            }
                        }

                        let mut video_renderers = Vec::new();
                        collect_objects_by_key(&root, "playlistVideoRenderer", &mut video_renderers);
                        let mut seen = std::collections::HashSet::new();

                        for vr in video_renderers {
                            let Some(vid) = vr.get("videoId").and_then(|v| v.as_str()) else {
                                continue;
                            };
                            if vid.len() != 11 || !seen.insert(vid.to_string()) {
                                continue;
                            }
                            let raw_title = vr
                                .pointer("/title/runs/0/text")
                                .or_else(|| vr.pointer("/title/simpleText"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("Untitled Track");
                            let mut title = clean_mv_noise(raw_title);
                            let mut artist = vr
                                .pointer("/shortBylineText/runs/0/text")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Various Artists")
                                .replace("- Topic", "")
                                .trim()
                                .to_string();

                            if let Some((lhs, rhs)) = title.split_once(" - ") {
                                if !lhs.trim().is_empty() && !rhs.trim().is_empty() {
                                    artist = lhs.trim().to_string();
                                    title = rhs.trim().to_string();
                                }
                            }

                            let dur = vr
                                .get("lengthSeconds")
                                .and_then(|v| v.as_str())
                                .and_then(|s| s.parse::<u64>().ok())
                                .or_else(|| {
                                    vr.pointer("/lengthText/simpleText")
                                        .and_then(|v| v.as_str())
                                        .map(parse_duration_string)
                                })
                                .unwrap_or(180);

                            let cover = vr
                                .pointer("/thumbnail/thumbnails")
                                .and_then(|v| v.as_array())
                                .and_then(|arr| arr.last())
                                .and_then(|i| i.get("url"))
                                .and_then(|v| v.as_str())
                                .map(upgrade_yt_thumbnail)
                                .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{vid}/hqdefault.jpg"));

                            tracks.push(YouTubePlaylistTrack {
                                id: format!("pl-{vid}"),
                                video_id: vid.to_string(),
                                title,
                                artist,
                                album: if pl_title.is_empty() {
                                    "YouTube Playlist".to_string()
                                } else {
                                    pl_title.clone()
                                },
                                genre: "YouTube Playlist".to_string(),
                                year: None,
                                duration: dur,
                                cover,
                                source: "youtube".to_string(),
                            });
                        }
                    }
                }
            }
        }

        if tracks.is_empty() {
            return Err(
                "Could not load tracks from this YouTube playlist. Ensure the playlist is public or unlisted."
                    .to_string(),
            );
        }

        if pl_title.is_empty() {
            pl_title = "YouTube Playlist".to_string();
        }
        if pl_cover.is_empty() {
            pl_cover = tracks
                .first()
                .map(|t| t.cover.clone())
                .unwrap_or_else(|| {
                    "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&q=80".to_string()
                });
        }

        let total_duration = tracks.iter().map(|t| t.duration).sum();
        let track_count = tracks.len();

        Ok(YouTubePlaylistResult {
            id: format!("yt-pl-{list_id}"),
            youtube_id: list_id,
            title: pl_title,
            description: pl_desc,
            cover: pl_cover,
            track_count,
            total_duration,
            tracks,
        })
    })
    .await
    .map_err(|e| format!("Playlist import task error: {e}"))?
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct SpotifyTrackItem {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration: u64,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct SpotifyPlaylistResult {
    pub id: String,
    #[serde(rename = "spotifyId")]
    pub spotify_id: String,
    pub title: String,
    pub description: String,
    pub cover: String,
    #[serde(rename = "trackCount")]
    pub track_count: usize,
    #[serde(rename = "totalDuration")]
    pub total_duration: u64,
    pub tracks: Vec<SpotifyTrackItem>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct MatchedYouTubeTrack {
    #[serde(rename = "videoId")]
    pub video_id: String,
    pub title: String,
    pub duration: u64,
    pub cover: String,
}

fn extract_spotify_playlist_id(input: &str) -> Option<String> {
    let raw = input.trim();
    if raw.is_empty() {
        return None;
    }

    if let Some(rest) = raw.strip_prefix("spotify:playlist:") {
        let id = rest.split(['?', '&', ':']).next().unwrap_or("").trim();
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }

    if raw.contains("spotify.com") {
        if let Some(idx) = raw.find("/playlist/") {
            let after = &raw[idx + "/playlist/".len()..];
            let id = after.split(['?', '&', '/', '#']).next().unwrap_or("").trim();
            if !id.is_empty() {
                return Some(id.to_string());
            }
        }
    }

    let clean = raw.split(['?', '&', '/', ':']).next().unwrap_or("").trim();
    if clean.len() >= 15 && clean.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Some(clean.to_string());
    }

    None
}

fn fetch_spotify_playlist_sync(url_or_id: String) -> Result<SpotifyPlaylistResult, String> {
    let playlist_id = extract_spotify_playlist_id(&url_or_id).ok_or_else(|| {
        "Invalid Spotify playlist URL or ID. Please paste a link like https://open.spotify.com/playlist/...".to_string()
    })?;

    let embed_url = format!("https://open.spotify.com/embed/playlist/{playlist_id}");
    let response = ureq::get(&embed_url)
        .set(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        )
        .set("Accept-Language", "en-US,en;q=0.9")
        .timeout(std::time::Duration::from_secs(12))
        .call()
        .map_err(|e| format!("Failed to reach Spotify: {e}"))?;

    let html = response
        .into_string()
        .map_err(|e| format!("Failed to read Spotify response: {e}"))?;

    let marker_start = "<script id=\"__NEXT_DATA__\" type=\"application/json\">";
    let start_idx = html.find(marker_start).ok_or_else(|| {
        "Could not find Spotify playlist data. Ensure the playlist is public.".to_string()
    })?;
    let json_start = start_idx + marker_start.len();
    let json_end = html[json_start..]
        .find("</script>")
        .ok_or_else(|| "Malformed Spotify playlist page data.".to_string())?;
    let json_str = &html[json_start..json_start + json_end];

    let v: serde_json::Value =
        serde_json::from_str(json_str).map_err(|e| format!("Failed to parse Spotify JSON: {e}"))?;

    let entity = v
        .pointer("/props/pageProps/state/data/entity")
        .ok_or_else(|| "Spotify playlist entity not found. Ensure the playlist is public.".to_string())?;

    let title = entity["name"]
        .as_str()
        .or_else(|| entity["title"].as_str())
        .unwrap_or("Spotify Playlist")
        .to_string();

    let subtitle = entity["subtitle"].as_str().unwrap_or("Spotify").to_string();
    let mut description = format!("Imported from Spotify by {subtitle}");
    if let Some(attrs) = entity["attributes"].as_array() {
        for attr in attrs {
            if attr["key"].as_str() == Some("episode_description") {
                if let Some(desc) = attr["value"].as_str() {
                    if !desc.trim().is_empty() {
                        description = desc.trim().to_string();
                        break;
                    }
                }
            }
        }
    }

    let mut cover = String::new();
    if let Some(sources) = entity.pointer("/coverArt/sources").and_then(|s| s.as_array()) {
        if let Some(first) = sources.first() {
            if let Some(u) = first["url"].as_str() {
                cover = u.to_string();
            }
        }
    }
    if cover.is_empty() {
        cover = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&q=80".to_string();
    }

    let mut tracks = Vec::new();
    let mut total_duration = 0u64;

    if let Some(raw_tracks) = entity["trackList"].as_array() {
        for (i, t) in raw_tracks.iter().enumerate() {
            let t_title = t["title"].as_str().unwrap_or("Untitled").trim().to_string();
            let t_artist = t["subtitle"].as_str().unwrap_or("Various Artists").trim().to_string();
            let dur_ms = t["duration"].as_u64().unwrap_or(180_000);
            let dur_secs = (dur_ms / 1000).max(1);
            total_duration += dur_secs;

            let track_id = t["uri"]
                .as_str()
                .map(|u| u.replace("spotify:track:", ""))
                .filter(|id| !id.is_empty())
                .unwrap_or_else(|| format!("sp-{playlist_id}-{i}"));

            tracks.push(SpotifyTrackItem {
                id: track_id,
                title: t_title,
                artist: t_artist,
                duration: dur_secs,
            });
        }
    }

    let track_count = tracks.len();

    Ok(SpotifyPlaylistResult {
        id: format!("sp-pl-{playlist_id}"),
        spotify_id: playlist_id,
        title,
        description,
        cover,
        track_count,
        total_duration,
        tracks,
    })
}

#[tauri::command]
async fn fetch_spotify_playlist(url_or_id: String) -> Result<SpotifyPlaylistResult, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_spotify_playlist_sync(url_or_id))
        .await
        .map_err(|e| format!("Spotify fetch task error: {e}"))?
}

fn parse_duration_string(s: &str) -> u64 {
    let parts: Vec<&str> = s.split(':').collect();
    match parts.len() {
        2 => {
            let m: u64 = parts[0].trim().parse().unwrap_or(3);
            let sec: u64 = parts[1].trim().parse().unwrap_or(0);
            m * 60 + sec
        }
        3 => {
            let h: u64 = parts[0].trim().parse().unwrap_or(0);
            let m: u64 = parts[1].trim().parse().unwrap_or(0);
            let sec: u64 = parts[2].trim().parse().unwrap_or(0);
            h * 3600 + m * 60 + sec
        }
        _ => 180,
    }
}

fn search_youtube_html_extract(query: &str) -> Option<(String, String, u64)> {
    let encoded = url_encode(query);
    let search_url = format!("https://www.youtube.com/results?search_query={encoded}");

    let resp = ureq::get(&search_url)
        .set(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        )
        .set("Accept-Language", "en-US,en;q=0.9")
        .timeout(std::time::Duration::from_secs(5))
        .call()
        .ok()?;

    let html = resp.into_string().ok()?;

    if let Some(data_idx) = html.find("ytInitialData = ") {
        let slice = &html[data_idx + "ytInitialData = ".len()..];
        if let Some(end_idx) = slice.find(";</script>") {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&slice[..end_idx]) {
                if let Some(sections) = v
                    .pointer("/contents/twoColumnSearchResultsRenderer/primaryContents/sectionListRenderer/contents")
                    .and_then(|c| c.as_array())
                {
                    for section in sections {
                        if let Some(items) = section
                            .pointer("/itemSectionRenderer/contents")
                            .and_then(|i| i.as_array())
                        {
                            for item in items {
                                if let Some(video) = item.get("videoRenderer") {
                                    if let Some(vid) = video["videoId"].as_str() {
                                        if !vid.is_empty() {
                                            let title = video
                                                .pointer("/title/runs/0/text")
                                                .and_then(|t| t.as_str())
                                                .unwrap_or(query)
                                                .to_string();
                                            let dur_sec = parse_duration_string(
                                                video
                                                    .pointer("/lengthText/simpleText")
                                                    .and_then(|s| s.as_str())
                                                    .unwrap_or("3:00"),
                                            );
                                            return Some((vid.to_string(), title, dur_sec));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if let Some(idx) = html.find("\"videoId\":\"") {
        let after = &html[idx + "\"videoId\":\"".len()..];
        if after.len() >= 11 {
            let vid = &after[..11];
            if vid
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
            {
                return Some((vid.to_string(), query.to_string(), 180));
            }
        }
    }

    None
}

/// Fast InnerTube + JioSaavn track matcher for Spotify imports (100% Zero-yt-dlp, ~250ms per match!).
fn match_track_to_youtube_sync(artist: String, title: String) -> Result<MatchedYouTubeTrack, String> {
    let clean_title = strip_brackets_and_parens(&title).trim().to_string();
    let effective_title = if clean_title.is_empty() { &title } else { &clean_title };
    let primary = primary_artist_clean(&artist);
    let query = format!("{primary} {effective_title}").trim().to_string();

    // 1. Primary fast path: YouTube Music InnerTube `WEB_REMIX` songs search scored by Echoic relevance
    if let Ok(yt_songs) = search_innertube_songs_sync(&query, "Spotify Match", 6) {
        let best = yt_songs
            .into_iter()
            .map(|song| {
                let score = score_song_relevance(&song.title, &song.artist, effective_title, &primary);
                (score, song)
            })
            .max_by_key(|(score, _)| *score);

        if let Some((score, song)) = best {
            if score >= 15 {
                return Ok(MatchedYouTubeTrack {
                    video_id: song.video_id,
                    title: song.title,
                    duration: song.duration,
                    cover: song.cover,
                });
            }
        }
    }

    // 2. Fallback: YouTube `ytInitialData` direct JSON extraction
    if let Some((vid, yt_title, dur)) = search_youtube_html_extract(&format!("{artist} - {effective_title} audio")) {
        return Ok(MatchedYouTubeTrack {
            video_id: vid.clone(),
            title: yt_title,
            duration: dur,
            cover: format!("https://i.ytimg.com/vi/{vid}/hqdefault.jpg"),
        });
    }

    // 3. Fallback: Official JioSaavn 320kbps match (`saavn_*` ID resolves directly in `resolve_stream_url`)
    let saavn_matches = search_jiosaavn_catalog_sync(&query, 6);
    if let Some(saavn) = saavn_matches
        .into_iter()
        .max_by_key(|c| score_song_relevance(&c.title, &c.artist, effective_title, &primary))
    {
        return Ok(MatchedYouTubeTrack {
            video_id: format!("saavn_{}", saavn.pid),
            title: saavn.title,
            duration: saavn.duration,
            cover: saavn.cover,
        });
    }

    Err(format!("Could not find playable track for {artist} - {title}"))
}

#[tauri::command]
async fn match_track_to_youtube(
    artist: String,
    title: String,
) -> Result<MatchedYouTubeTrack, String> {
    tauri::async_runtime::spawn_blocking(move || match_track_to_youtube_sync(artist, title))
        .await
        .map_err(|e| format!("YouTube match task error: {e}"))?
}

#[tauri::command]
async fn match_spotify_tracks_batch(
    tracks: Vec<SpotifyTrackItem>,
) -> Result<Vec<Option<MatchedYouTubeTrack>>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut results = Vec::with_capacity(tracks.len());
        let mut remaining = tracks.into_iter();
        loop {
            let batch: Vec<SpotifyTrackItem> = remaining.by_ref().take(8).collect();
            if batch.is_empty() {
                break;
            }
            let batch_results = std::thread::scope(|scope| {
                let handles = batch
                    .into_iter()
                    .map(|track| {
                        scope.spawn(move || match_track_to_youtube_sync(track.artist, track.title).ok())
                    })
                    .collect::<Vec<_>>();
                handles
                    .into_iter()
                    .map(|handle| handle.join().unwrap_or(None))
                    .collect::<Vec<_>>()
            });
            results.extend(batch_results);
        }
        Ok(results)
    })
    .await
    .map_err(|e| format!("Batch match task error: {e}"))?
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct DownloadedTrack {
    pub id: String,
    #[serde(rename = "videoId")]
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub year: Option<u32>,
    pub genre: Option<String>,
    pub duration: Option<u64>,
    pub cover: Option<String>,
    #[serde(rename = "downloadedAt")]
    pub downloaded_at: u64,
    #[serde(rename = "filePath")]
    pub file_path: String,
    #[serde(rename = "fileName")]
    pub file_name: String,
    #[serde(rename = "fileSize")]
    pub file_size: u64,
}

pub(crate) fn is_audio_file(path: &std::path::Path) -> bool {
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        matches!(
            ext.to_lowercase().as_str(),
            "m4a" | "mp3" | "wav" | "ogg" | "flac" | "aac" | "opus" | "webm" | "wma"
        )
    } else {
        false
    }
}

fn load_metadata(folder: &std::path::Path) -> std::collections::HashMap<String, DownloadedTrack> {
    let meta_file = folder.join(".rewind-metadata.json");
    if meta_file.exists() {
        if let Ok(data) = fs::read_to_string(&meta_file) {
            if let Ok(map) = serde_json::from_str::<std::collections::HashMap<String, DownloadedTrack>>(&data) {
                return map;
            }
        }
    }
    std::collections::HashMap::new()
}

fn save_metadata(folder: &std::path::Path, map: &std::collections::HashMap<String, DownloadedTrack>) {
    let meta_file = folder.join(".rewind-metadata.json");
    if let Ok(data) = serde_json::to_string_pretty(map) {
        let _ = fs::write(meta_file, data);
    }
}

pub(crate) fn parse_filename_metadata(stem: &str) -> (String, String) {
    if let Some((artist, title)) = stem.split_once(" - ") {
        (artist.trim().to_string(), title.trim().to_string())
    } else {
        ("Local Artist".to_string(), stem.trim().to_string())
    }
}

fn stream_http_audio_to_disk(url: &str, temp_file: &std::path::Path) -> Result<u64, String> {
    let resp = ureq::get(url)
        .set(
            "User-Agent",
            "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
        )
        .timeout(std::time::Duration::from_secs(90))
        .call()
        .map_err(|e| format!("Audio HTTP download failed: {e}"))?;

    let mut reader = resp.into_reader();
    let mut file = fs::File::create(temp_file)
        .map_err(|e| format!("Failed to create temporary audio file: {e}"))?;

    let mut buffer = [0u8; 16_384];
    let mut total_bytes = 0u64;
    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|e| format!("Stream read interrupted: {e}"))?;
        if read == 0 {
            break;
        }
        file.write_all(&buffer[..read])
            .map_err(|e| format!("Disk write error: {e}"))?;
        total_bytes += read as u64;
    }
    file.flush().ok();

    if total_bytes <= 16_384 {
        let _ = fs::remove_file(temp_file);
        return Err("Downloaded audio stream was incomplete (< 16 KB)".to_string());
    }
    Ok(total_bytes)
}

/// Echoic-style Pure Native Rust Offline Audio Downloader (`downloadSongToOfflineStorage`):
/// Zero `yt-dlp` subprocesses! Resolves verified full-length `.m4a` (itag 140 / 320kbps JioSaavn AAC)
/// and streams 16 KB chunks directly to `Music\Rewind Downloads` with atomic `.tmp` rename.
#[tauri::command]
#[allow(non_snake_case)]
async fn download_track_native(
    videoId: String,
    title: String,
    artist: Option<String>,
    album: Option<String>,
    year: Option<u32>,
    genre: Option<String>,
    duration: Option<u64>,
    cover: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let download_folder = PathBuf::from(get_downloads_folder_sync()?);
        if !download_folder.exists() {
            fs::create_dir_all(&download_folder)
                .map_err(|e| format!("Failed to create download folder: {e}"))?;
        }

        let resolved = resolve_multi_provider_stream_sync(
            &videoId,
            Some(&title),
            artist.as_deref(),
            None,
            true,
        )?;

        let sanitize = |s: &str| -> String {
            s.replace(['\\', '/', ':', '*', '?', '"', '<', '>', '|'], "_")
                .trim()
                .trim_end_matches('.')
                .to_string()
        };

        let clean_title = sanitize(&title);
        let ext = resolved.mime_ext;
        let filename = match artist.as_deref().map(sanitize).filter(|a| !a.is_empty()) {
            Some(clean_artist) => format!("{clean_artist} - {clean_title}.{ext}"),
            None => format!("{clean_title}.{ext}"),
        };

        let target_file = download_folder.join(&filename);
        let temp_file = download_folder.join(format!("{filename}.tmp"));

        let file_size = match stream_http_audio_to_disk(&resolved.url, &temp_file) {
            Ok(bytes) => bytes,
            Err(first_err) => {
                // Automatic retry via alternate stream source if first CDN throttled/dropped
                let _ = fs::remove_file(&temp_file);
                let alt = resolve_multi_provider_stream_sync(
                    &videoId,
                    Some(&title),
                    artist.as_deref(),
                    Some(&resolved.url),
                    true,
                )
                .map_err(|_| first_err)?;
                stream_http_audio_to_disk(&alt.url, &temp_file)?
            }
        };

        if target_file.exists() {
            let _ = fs::remove_file(&target_file);
        }
        if fs::rename(&temp_file, &target_file).is_err() {
            fs::copy(&temp_file, &target_file)
                .map_err(|e| format!("Failed to finalize downloaded audio file: {e}"))?;
            let _ = fs::remove_file(&temp_file);
        }

        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;

        let mut metadata = load_metadata(&download_folder);
        let track = DownloadedTrack {
            id: format!("local-{videoId}"),
            video_id: videoId.clone(),
            title: title.clone(),
            artist: artist.unwrap_or_else(|| "YouTube Artist".to_string()),
            album: album.or_else(|| Some("Single".to_string())),
            year,
            genre,
            duration,
            cover: cover.or_else(|| {
                if videoId.len() == 11 {
                    Some(format!("https://i.ytimg.com/vi/{videoId}/hqdefault.jpg"))
                } else {
                    None
                }
            }),
            downloaded_at: now,
            file_path: target_file.to_string_lossy().to_string(),
            file_name: filename.clone(),
            file_size,
        };
        metadata.insert(filename, track);
        save_metadata(&download_folder, &metadata);

        Ok(target_file.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Download task error: {e}"))?
}

fn get_downloads_folder_sync() -> Result<String, String> {
    let music_dir = dirs::audio_dir().unwrap_or_else(|| {
        dirs::home_dir()
            .map(|h| h.join("Music"))
            .unwrap_or_else(|| PathBuf::from("."))
    });
    let download_folder = music_dir.join("Rewind Downloads");
    if !download_folder.exists() {
        let _ = std::fs::create_dir_all(&download_folder);
    }
    Ok(download_folder.to_string_lossy().to_string())
}

#[tauri::command]
async fn get_downloads_folder() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(get_downloads_folder_sync)
        .await
        .map_err(|e| format!("Folder path task error: {e}"))?
}

fn scan_downloads_folder_sync() -> Result<Vec<DownloadedTrack>, String> {
    let folder_str = get_downloads_folder_sync()?;
    let folder = PathBuf::from(&folder_str);
    if !folder.exists() {
        return Ok(Vec::new());
    }

    let mut metadata = load_metadata(&folder);
    let mut tracks = Vec::new();
    let mut found_filenames = std::collections::HashSet::new();
    let mut dirty = false;

    let entries = fs::read_dir(&folder).map_err(|e| format!("Failed to read folder: {e}"))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() && is_audio_file(&path) {
            if let Some(filename) = path.file_name().and_then(|f| f.to_str()) {
                let filename_str = filename.to_string();
                found_filenames.insert(filename_str.clone());

                let file_size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                if file_size <= 16_384 {
                    continue;
                }
                let modified_at = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or_else(|| {
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_millis() as u64
                    });

                if let Some(mut existing) = metadata.get(&filename_str).cloned() {
                    existing.file_path = path.to_string_lossy().to_string();
                    existing.file_name = filename_str;
                    existing.file_size = file_size;
                    if existing.id.is_empty() {
                        existing.id = format!("local-{}", existing.video_id);
                    }
                    tracks.push(existing);
                } else {
                    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or(&filename_str);
                    let (artist, title) = parse_filename_metadata(stem);
                    let clean_id = format!("local-{}", filename_str.replace(' ', "_"));
                    let track = DownloadedTrack {
                        id: clean_id.clone(),
                        video_id: clean_id,
                        title,
                        artist,
                        album: Some("Rewind Downloads".to_string()),
                        year: None,
                        genre: Some("Local Audio".to_string()),
                        duration: Some(180),
                        cover: None,
                        downloaded_at: modified_at,
                        file_path: path.to_string_lossy().to_string(),
                        file_name: filename_str.clone(),
                        file_size,
                    };
                    metadata.insert(filename_str, track.clone());
                    tracks.push(track);
                    dirty = true;
                }
            }
        }
    }

    let initial_count = metadata.len();
    metadata.retain(|filename, _| found_filenames.contains(filename));
    if metadata.len() != initial_count {
        dirty = true;
    }

    if dirty {
        save_metadata(&folder, &metadata);
    }

    tracks.sort_by(|a, b| b.downloaded_at.cmp(&a.downloaded_at));

    Ok(tracks)
}

#[tauri::command]
async fn scan_downloads_folder() -> Result<Vec<DownloadedTrack>, String> {
    tauri::async_runtime::spawn_blocking(scan_downloads_folder_sync)
        .await
        .map_err(|e| format!("Folder scan task error: {e}"))?
}

fn delete_downloaded_track_sync(file_path: String) -> Result<bool, String> {
    let folder_str = get_downloads_folder_sync()?;
    let folder = PathBuf::from(&folder_str);
    let target = PathBuf::from(&file_path);

    if target.exists() {
        if target.starts_with(&folder) {
            fs::remove_file(&target).map_err(|e| format!("Failed to delete file: {e}"))?;

            if let Some(filename) = target.file_name().and_then(|f| f.to_str()) {
                let mut metadata = load_metadata(&folder);
                metadata.remove(filename);
                save_metadata(&folder, &metadata);
            }
            Ok(true)
        } else {
            Err("Target file is outside of Rewind Downloads directory".to_string())
        }
    } else {
        if let Some(filename) = target.file_name().and_then(|f| f.to_str()) {
            let mut metadata = load_metadata(&folder);
            metadata.remove(filename);
            save_metadata(&folder, &metadata);
        }
        Ok(true)
    }
}

#[tauri::command]
#[allow(non_snake_case)]
async fn delete_downloaded_track(filePath: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || delete_downloaded_track_sync(filePath))
        .await
        .map_err(|e| format!("Delete track task error: {e}"))?
}

#[tauri::command]
async fn open_downloads_folder() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let folder = get_downloads_folder_sync()?;
        #[cfg(windows)]
        {
            let mut cmd = std::process::Command::new("explorer.exe");
            cmd.arg(&folder);
            cmd.spawn()
                .map_err(|e| format!("Failed to launch explorer: {e}"))?;
        }
        #[cfg(not(windows))]
        {
            open::that(&folder).map_err(|e| format!("Failed to open folder: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Open folder task error: {e}"))?
}

// ============================================================================
// NATIVE GITHUB AUTO-UPDATE RELEASE CHECKER (Zero CORS / Rate-Limit Resilient)
// ============================================================================

const GITHUB_REPO_WEB_URL: &str = "https://github.com/Esca-Byte/Rewind-Music";
const GITHUB_LATEST_API_URL: &str =
    "https://api.github.com/repos/Esca-Byte/Rewind-Music/releases/latest";
const GITHUB_RELEASES_LIST_API_URL: &str =
    "https://api.github.com/repos/Esca-Byte/Rewind-Music/releases?per_page=10";
const GITHUB_LATEST_HTML_URL: &str =
    "https://github.com/Esca-Byte/Rewind-Music/releases/latest";

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct NativeReleaseAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct NativeReleaseCheckResult {
    current_version: String,
    version: String,
    tag_name: String,
    name: String,
    published_at: String,
    body: String,
    release_url: String,
    installer: Option<NativeReleaseAsset>,
    assets: Vec<NativeReleaseAsset>,
}

/// Extracts a clean multi-segment semantic version (e.g. "1.2.5") from release tags like
/// "exe@1.2.5", "v1.3.0", "exe%401.2.6", or titles/filenames like "Rewind 2 Music Player 1.2.5 (x64)".
/// Strictly requires at least `major.minor` so standalone numbers like "2" or "64" are never mistaken for versions.
fn extract_semantic_version(candidates: &[&str]) -> Option<String> {
    // Pass 1: prefer 3-or-4 segment semver (major.minor.patch[.build])
    // Pass 2: allow 2-segment semver (major.minor)
    for min_dots in [2usize, 1usize] {
        for raw in candidates {
            let decoded = raw
                .replace("%40", "@")
                .replace("%2B", "+")
                .replace("%2D", "-");
            let bytes = decoded.as_bytes();
            let mut i = 0;
            while i < bytes.len() {
                if bytes[i].is_ascii_digit() {
                    // Ensure not preceded immediately by a digit or dot
                    if i > 0 && (bytes[i - 1].is_ascii_digit() || bytes[i - 1] == b'.') {
                        i += 1;
                        continue;
                    }
                    let start = i;
                    let mut dots = 0usize;
                    let mut valid = true;
                    let mut seg_len = 0usize;
                    while i < bytes.len() {
                        if bytes[i].is_ascii_digit() {
                            seg_len += 1;
                            i += 1;
                        } else if bytes[i] == b'.' {
                            if seg_len == 0 || dots >= 3 {
                                valid = false;
                                break;
                            }
                            dots += 1;
                            seg_len = 0;
                            i += 1;
                        } else {
                            break;
                        }
                    }
                    if valid && seg_len > 0 && dots >= min_dots {
                        return Some(decoded[start..i].to_string());
                    }
                } else {
                    i += 1;
                }
            }
        }
    }
    None
}

fn parse_semver_parts(version: &str) -> Vec<u32> {
    let clean = extract_semantic_version(&[version]).unwrap_or_else(|| version.trim().to_string());
    clean
        .split('.')
        .map(|part| part.parse::<u32>().unwrap_or(0))
        .collect()
}

#[cfg(test)]
fn is_newer_semver(latest: &str, current: &str) -> bool {
    let left = parse_semver_parts(latest);
    let right = parse_semver_parts(current);
    let len = left.len().max(right.len());
    for idx in 0..len {
        let l = left.get(idx).copied().unwrap_or(0);
        let r = right.get(idx).copied().unwrap_or(0);
        if l != r {
            return l > r;
        }
    }
    false
}

fn pick_preferred_installer(assets: &[NativeReleaseAsset]) -> Option<NativeReleaseAsset> {
    assets
        .iter()
        .find(|a| a.name.to_ascii_lowercase().ends_with("setup.exe"))
        .or_else(|| {
            assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
        })
        .or_else(|| {
            assets.iter().find(|a| {
                let lower = a.name.to_ascii_lowercase();
                lower.ends_with(".msi") || lower.ends_with(".dmg") || lower.ends_with(".appimage")
            })
        })
        .cloned()
}

fn parse_github_release_json(
    value: &serde_json::Value,
    current_version: &str,
) -> Option<NativeReleaseCheckResult> {
    if value.get("draft").and_then(|v| v.as_bool()).unwrap_or(false) {
        return None;
    }
    let tag_name = value
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let raw_name = value
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let published_at = value
        .get("published_at")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let body = value
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let release_url = value
        .get("html_url")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("{GITHUB_REPO_WEB_URL}/releases"));

    let assets: Vec<NativeReleaseAsset> = value
        .get("assets")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let name = item.get("name")?.as_str()?.trim().to_string();
                    let url = item
                        .get("browser_download_url")?
                        .as_str()?
                        .trim()
                        .to_string();
                    if name.is_empty() || url.is_empty() {
                        return None;
                    }
                    let size = item.get("size").and_then(|s| s.as_u64()).unwrap_or(0);
                    Some(NativeReleaseAsset {
                        name,
                        browser_download_url: url,
                        size,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let installer = pick_preferred_installer(&assets);
    let installer_name = installer
        .as_ref()
        .map(|a| a.name.as_str())
        .unwrap_or("");
    let version = extract_semantic_version(&[&tag_name, &raw_name, installer_name])?;
    let display_name = if !raw_name.is_empty() {
        raw_name
    } else if !tag_name.is_empty() {
        format!("Rewind Music {version}")
    } else {
        "Rewind Update".to_string()
    };

    Some(NativeReleaseCheckResult {
        current_version: current_version.to_string(),
        version,
        tag_name,
        name: display_name,
        published_at,
        body,
        release_url,
        installer,
        assets,
    })
}

fn check_github_update_sync() -> Result<NativeReleaseCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let user_agent = format!("Rewind-Music-Player/{current_version}");
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(7))
        .timeout_read(std::time::Duration::from_secs(10))
        .user_agent(&user_agent)
        .build();

    // 1. Primary: GitHub REST API /releases/latest
    match agent
        .get(GITHUB_LATEST_API_URL)
        .set("Accept", "application/vnd.github+json")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .call()
    {
        Ok(resp) => {
            if let Ok(text) = resp.into_string() {
                if let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) {
                    if let Some(parsed) = parse_github_release_json(&json, &current_version) {
                        return Ok(parsed);
                    }
                }
            }
        }
        Err(ureq::Error::Status(404, _)) => {
            // Repo may only have prereleases or non-latest tags; inspect /releases list
            if let Ok(list_resp) = agent
                .get(GITHUB_RELEASES_LIST_API_URL)
                .set("Accept", "application/vnd.github+json")
                .set("X-GitHub-Api-Version", "2022-11-28")
                .call()
            {
                if let Ok(text) = list_resp.into_string() {
                    if let Ok(serde_json::Value::Array(items)) =
                        serde_json::from_str::<serde_json::Value>(&text)
                    {
                        let best = items
                            .iter()
                            .filter_map(|item| parse_github_release_json(item, &current_version))
                            .max_by(|a, b| {
                                let pa = parse_semver_parts(&a.version);
                                let pb = parse_semver_parts(&b.version);
                                pa.cmp(&pb)
                            });
                        if let Some(found) = best {
                            return Ok(found);
                        }
                    }
                }
            }
        }
        Err(_) => {
            // Fall through to HTML redirect fallback (handles 403 API rate limit cleanly)
        }
    }

    // 2. Fallback: GitHub Web `/releases/latest` HTTP redirect (not subject to 60/hr REST API rate limit)
    let html_resp = agent
        .get(GITHUB_LATEST_HTML_URL)
        .set("Accept", "text/html,application/xhtml+xml")
        .call()
        .map_err(|e| format!("Could not reach GitHub Releases ({e})"))?;

    let final_url = html_resp.get_url().to_string();
    if let Some((_, raw_tag_segment)) = final_url.rsplit_once("/releases/tag/") {
        let clean_segment = raw_tag_segment
            .split(['?', '#'])
            .next()
            .unwrap_or(raw_tag_segment)
            .trim();
        let decoded_tag = clean_segment.replace("%40", "@");
        if let Some(version) = extract_semantic_version(&[&decoded_tag, clean_segment]) {
            let predicted_installer_name =
                format!("Rewind.Music.Player_{version}_x64-setup.exe");
            let encoded_tag = decoded_tag.replace('@', "%40");
            let predicted_url = format!(
                "{GITHUB_REPO_WEB_URL}/releases/download/{encoded_tag}/{predicted_installer_name}"
            );
            // Verify if the standard NSIS installer asset exists via lightweight HEAD check
            let installer = match agent.head(&predicted_url).call() {
                Ok(head_resp) if head_resp.status() >= 200 && head_resp.status() < 400 => {
                    let size = head_resp
                        .header("Content-Length")
                        .and_then(|v| v.parse::<u64>().ok())
                        .unwrap_or(0);
                    Some(NativeReleaseAsset {
                        name: predicted_installer_name,
                        browser_download_url: predicted_url,
                        size,
                    })
                }
                _ => None,
            };
            let assets = installer.iter().cloned().collect();
            return Ok(NativeReleaseCheckResult {
                current_version,
                name: format!("Rewind Music {version}"),
                version,
                tag_name: decoded_tag,
                published_at: String::new(),
                body: String::new(),
                release_url: final_url,
                installer,
                assets,
            });
        }
    }

    Err("No published versioned release was found on GitHub.".to_string())
}

#[tauri::command]
async fn check_github_update() -> Result<NativeReleaseCheckResult, String> {
    tauri::async_runtime::spawn_blocking(check_github_update_sync)
        .await
        .map_err(|e| format!("Update check task error: {e}"))?
}

#[tauri::command]
async fn open_external_release_url(url: String) -> Result<(), String> {
    let trimmed = url.trim().to_string();
    let allowed = trimmed.starts_with("https://github.com/Esca-Byte/Rewind-Music")
        || trimmed.starts_with("https://objects.githubusercontent.com/")
        || trimmed.starts_with("https://release-assets.githubusercontent.com/");
    if !allowed {
        return Err("Blocked external URL outside official Rewind GitHub repository.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            std::process::Command::new("rundll32.exe")
                .args(["url.dll,FileProtocolHandler", &trimmed])
                .spawn()
                .map_err(|e| format!("Failed to open browser: {e}"))?;
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(&trimmed)
                .spawn()
                .map_err(|e| format!("Failed to open browser: {e}"))?;
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            std::process::Command::new("xdg-open")
                .arg(&trimmed)
                .spawn()
                .map_err(|e| format!("Failed to open browser: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Open URL task error: {e}"))?
}

// ============================================================================
// SPONSORBLOCK NON-MUSIC SKIP, ALBUM DETAILS & ON-DEMAND LYRICS TRANSLATION
// ============================================================================

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct SponsorSegment {
    category: String,
    start_time: f64,
    end_time: f64,
}

fn parse_sponsorblock_segments_json(body: &str) -> Vec<SponsorSegment> {
    let Ok(serde_json::Value::Array(items)) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in items {
        let category = item
            .get("category")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let Some(seg) = item.get("segment").and_then(|v| v.as_array()) else {
            continue;
        };
        if seg.len() < 2 {
            continue;
        }
        let start_time = seg[0].as_f64().unwrap_or(0.0);
        let end_time = seg[1].as_f64().unwrap_or(0.0);
        if end_time > start_time + 0.6 {
            out.push(SponsorSegment {
                category,
                start_time,
                end_time,
            });
        }
    }
    out.sort_by(|a, b| a.start_time.partial_cmp(&b.start_time).unwrap_or(std::cmp::Ordering::Equal));
    out
}

#[tauri::command]
async fn fetch_sponsorblock_segments(video_id: String) -> Result<Vec<SponsorSegment>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean = video_id.trim();
        if clean.len() != 11 || clean.starts_with("local-") || clean.starts_with("saavn_") {
            return Ok(Vec::new());
        }
        let cats = url_encode(r#"["music_offtopic","sponsor","intro","outro","selfpromo"]"#);
        let url = format!(
            "https://sponsor.ajay.app/api/skipSegments?videoID={}&categories={cats}",
            url_encode(clean)
        );
        let resp = match ureq::get(&url)
            .set("User-Agent", "Rewind-Music-Player/1.3")
            .timeout(std::time::Duration::from_secs(4))
            .call()
        {
            Ok(r) => r,
            Err(_) => return Ok(Vec::new()),
        };
        let Ok(body) = resp.into_string() else {
            return Ok(Vec::new());
        };
        Ok(parse_sponsorblock_segments_json(&body))
    })
    .await
    .map_err(|e| format!("SponsorBlock task error: {e}"))?
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct AlbumDetailsPayload {
    id: String,
    title: String,
    artist: String,
    year: String,
    artwork_url: String,
    release_type: String,
    tracks: Vec<SearchTrackResult>,
}

#[tauri::command]
async fn fetch_album_details_native(
    album_id: Option<String>,
    album_title: String,
    artist_name: String,
) -> Result<AlbumDetailsPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_artist = primary_artist_clean(&artist_name);
        let eff_artist = if clean_artist.is_empty() {
            artist_name.trim().to_string()
        } else {
            clean_artist
        };
        let eff_title = album_title.trim().to_string();
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(std::time::Duration::from_secs(5))
            .timeout_read(std::time::Duration::from_secs(6))
            .user_agent("Mozilla/5.0")
            .build();

        // 1. Resolve Deezer album numeric ID (direct ID or search fallback)
        let mut deezer_numeric_id = album_id
            .as_deref()
            .and_then(|s| s.strip_prefix("deezer_album_"))
            .map(str::to_string)
            .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()));

        if deezer_numeric_id.is_none() && !eff_title.is_empty() {
            let query = url_encode(&format!("{eff_artist} {eff_title}").trim().to_string());
            let search_url = format!("https://api.deezer.com/search/album?q={query}&limit=3");
            if let Ok(resp) = agent.get(&search_url).call() {
                if let Ok(body) = resp.into_string() {
                    if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) {
                        deezer_numeric_id = json
                            .pointer("/data/0/id")
                            .and_then(|v| v.as_u64())
                            .map(|id| id.to_string());
                    }
                }
            }
        }

        let mut resolved_title = eff_title.clone();
        let mut resolved_artist = eff_artist.clone();
        let mut resolved_year = String::new();
        let mut resolved_cover = String::new();
        let mut resolved_type = "Album".to_string();
        let mut resolved_id = album_id.unwrap_or_else(|| format!("album-{eff_artist}-{eff_title}"));

        // (track_title, track_artist, duration_secs)
        let mut deezer_tracks: Vec<(String, String, u64)> = Vec::new();

        if let Some(d_id) = deezer_numeric_id {
            let album_url = format!("https://api.deezer.com/album/{d_id}");
            if let Ok(resp) = agent.get(&album_url).call() {
                if let Ok(body) = resp.into_string() {
                    if let Ok(root) = serde_json::from_str::<serde_json::Value>(&body) {
                        resolved_id = format!("deezer_album_{d_id}");
                        if let Some(t) = root.get("title").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                            resolved_title = t.to_string();
                        }
                        if let Some(a) = root.pointer("/artist/name").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                            resolved_artist = a.to_string();
                        }
                        resolved_year = root
                            .get("release_date")
                            .and_then(|v| v.as_str())
                            .and_then(|d| d.get(..4))
                            .unwrap_or("")
                            .to_string();
                        resolved_cover = root
                            .get("cover_xl")
                            .or_else(|| root.get("cover_big"))
                            .or_else(|| root.get("cover_medium"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .replace("http://", "https://");
                        let rtype = root.get("record_type").and_then(|v| v.as_str()).unwrap_or("album");
                        resolved_type = match rtype.to_lowercase().as_str() {
                            "single" => "Single".to_string(),
                            "ep" => "EP".to_string(),
                            _ => "Album".to_string(),
                        };
                        if let Some(arr) = root.pointer("/tracks/data").and_then(|v| v.as_array()) {
                            for item in arr.iter().take(20) {
                                let Some(tt) = item.get("title").and_then(|v| v.as_str()).map(str::trim) else {
                                    continue;
                                };
                                let ta = item
                                    .pointer("/artist/name")
                                    .and_then(|v| v.as_str())
                                    .map(str::trim)
                                    .filter(|s| !s.is_empty())
                                    .unwrap_or(&resolved_artist)
                                    .to_string();
                                let dur = item.get("duration").and_then(|v| v.as_u64()).unwrap_or(180).max(30);
                                if !tt.is_empty() {
                                    deezer_tracks.push((tt.to_string(), ta, dur));
                                }
                            }
                        }
                    }
                }
            }
        }

        // Match ordered album tracks concurrently using InnerTube / JioSaavn
        let mut final_tracks: Vec<SearchTrackResult> = Vec::new();
        if !deezer_tracks.is_empty() {
            let mut matched_list: Vec<(String, String, u64, Option<MatchedYouTubeTrack>)> =
                Vec::with_capacity(deezer_tracks.len());
            let mut remaining = deezer_tracks.into_iter();
            loop {
                let batch: Vec<(String, String, u64)> = remaining.by_ref().take(8).collect();
                if batch.is_empty() {
                    break;
                }
                let batch_results = std::thread::scope(|scope| {
                    let handles: Vec<_> = batch
                        .into_iter()
                        .map(|(tt, ta, dur)| {
                            scope.spawn(move || {
                                let m = match_track_to_youtube_sync(ta.clone(), tt.clone()).ok();
                                (tt, ta, dur, m)
                            })
                        })
                        .collect();
                    handles
                        .into_iter()
                        .map(|h| h.join().unwrap_or_else(|_| (String::new(), String::new(), 180, None)))
                        .collect::<Vec<_>>()
                });
                matched_list.extend(batch_results);
            }

            for (tt, ta, dur, opt_m) in matched_list {
                if let Some(m) = opt_m {
                    final_tracks.push(SearchTrackResult {
                        id: format!("alb-{}", m.video_id),
                        video_id: m.video_id,
                        title: tt,
                        artist: ta,
                        album: resolved_title.clone(),
                        genre: resolved_type.clone(),
                        year: resolved_year.parse::<u32>().ok(),
                        duration: m.duration.max(dur),
                        cover: if !resolved_cover.is_empty() {
                            resolved_cover.clone()
                        } else {
                            m.cover
                        },
                        source: "youtube".to_string(),
                    });
                }
            }
        }

        // Fallback to InnerTube album search if Deezer returned nothing
        if final_tracks.is_empty() && !resolved_title.is_empty() {
            let query = format!("{resolved_artist} {resolved_title}").trim().to_string();
            if let Ok(found) = search_innertube_songs_sync(&query, &resolved_title, 14) {
                final_tracks = found;
            }
        }

        if resolved_cover.is_empty() {
            if let Some(first_cover) = final_tracks.first().map(|t| t.cover.clone()) {
                resolved_cover = first_cover;
            }
        }

        Ok(AlbumDetailsPayload {
            id: resolved_id,
            title: if resolved_title.is_empty() { "Album".to_string() } else { resolved_title },
            artist: if resolved_artist.is_empty() { "Artist".to_string() } else { resolved_artist },
            year: resolved_year,
            artwork_url: resolved_cover,
            release_type: resolved_type,
            tracks: final_tracks,
        })
    })
    .await
    .map_err(|e| format!("Album details task error: {e}"))?
}

#[tauri::command]
async fn translate_lyrics_lines(
    lines: Vec<String>,
    target_lang: String,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if lines.is_empty() {
            return Ok(Vec::new());
        }
        let lang = target_lang.trim();
        let tl = if lang.is_empty() { "en" } else { lang };
        // Join with an explicit indexed separator unlikely to appear in lyrics so a single request translates all lines quickly
        let joined = lines
            .iter()
            .take(120)
            .map(|l| l.replace('\n', " "))
            .collect::<Vec<_>>()
            .join("\n");
        let url = format!(
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl={}&dt=t&q={}",
            url_encode(tl),
            url_encode(&joined)
        );
        let resp = ureq::get(&url)
            .set("User-Agent", "Mozilla/5.0")
            .timeout(std::time::Duration::from_secs(7))
            .call()
            .map_err(|e| format!("Translation request failed: {e}"))?;
        let body = resp
            .into_string()
            .map_err(|e| format!("Translation read error: {e}"))?;
        let json: serde_json::Value =
            serde_json::from_str(&body).map_err(|e| format!("Translation JSON error: {e}"))?;

        let mut full_translated = String::new();
        if let Some(segments) = json.get(0).and_then(|v| v.as_array()) {
            for seg in segments {
                if let Some(piece) = seg.get(0).and_then(|v| v.as_str()) {
                    full_translated.push_str(piece);
                }
            }
        }
        let split_lines: Vec<String> = full_translated
            .lines()
            .map(|s| s.trim().to_string())
            .collect();
        Ok(split_lines)
    })
    .await
    .map_err(|e| format!("Lyrics translation task error: {e}"))?
}

#[tauri::command]
fn app_show_mini_player(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(mini) = app.get_webview_window("mini") {
        apply_mini_player_position(&app, &mini);
        mini.unminimize().map_err(|e| e.to_string())?;
        mini.show().map_err(|e| e.to_string())?;
        mini.set_always_on_top(true).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn app_restore_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(mini) = app.get_webview_window("mini") {
        let _ = mini.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        main.unminimize().map_err(|e| e.to_string())?;
        main.show().map_err(|e| e.to_string())?;
        main.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn app_minimize_window(window: tauri::Window, app: tauri::AppHandle) -> Result<(), String> {
    app_show_mini_player(app)?;
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn app_toggle_maximize_window(window: tauri::Window) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn app_close_window(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn app_is_maximized(window: tauri::Window) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            resolve_stream_url,
            resolve_stream_with_meta,
            fetch_alternate_streams,
            search_tracks_native,
            search_onboarding_artists,
            fetch_artist_profile_native,
            fetch_album_details_native,
            fetch_deezer_related_artists,
            fetch_sponsorblock_segments,
            translate_lyrics_lines,
            fetch_search_suggestions,
            fetch_jiosaavn_recommendations,
            fetch_youtube_automix,
            fetch_genre_radio_tracks,
            download_track_native,
            scan_downloads_folder,
            delete_downloaded_track,
            get_downloads_folder,
            open_downloads_folder,
            check_github_update,
            open_external_release_url,
            app_show_mini_player,
            app_restore_main_window,
            app_minimize_window,
            app_toggle_maximize_window,
            app_close_window,
            app_is_maximized,
            import_youtube_playlist,
            fetch_spotify_playlist,
            match_track_to_youtube,
            match_spotify_tracks_batch,
            desktop_integrations::set_close_to_tray,
            desktop_integrations::quit_app,
            desktop_integrations::update_tray_tooltip,
            desktop_integrations::update_discord_presence,
            desktop_integrations::clear_discord_presence,
            desktop_integrations::scan_local_music_folders,
            desktop_integrations::search_tracks_by_lyrics,
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            if let Err(err) = desktop_integrations::setup_system_tray(app) {
                log::warn!("System tray setup warning: {err}");
            }

            if let Some(mini) = app.get_webview_window("mini") {
                apply_mini_player_position(app.handle(), &mini);

                let app_handle = app.handle().clone();
                mini.on_window_event(move |event| {
                    if let tauri::WindowEvent::Moved(position) = event {
                        if let Some(mini) = app_handle.get_webview_window("mini") {
                            let position = MiniPlayerPosition {
                                x: position.x,
                                y: position.y,
                            };
                            if mini.is_visible().unwrap_or(false)
                                && !mini.is_minimized().unwrap_or(true)
                                && saved_position_is_visible(
                                    &mini,
                                    position,
                                    mini_player_size(&mini),
                                )
                            {
                                save_mini_player_position(&app_handle, position);
                            }
                        }
                    }
                });
            }

            if let Some(main) = app.get_webview_window("main") {
                let app_handle = app.handle().clone();
                let main_ref = main.clone();
                main.on_window_event(move |event| match event {
                    tauri::WindowEvent::Focused(true) => {
                        if let Some(mini) = app_handle.get_webview_window("mini") {
                            let _ = mini.hide();
                        }
                    }
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        if !desktop_integrations::APP_QUITTING.load(std::sync::atomic::Ordering::SeqCst)
                            && desktop_integrations::CLOSE_TO_TRAY.load(std::sync::atomic::Ordering::SeqCst)
                        {
                            api.prevent_close();
                            let _ = main_ref.hide();
                        }
                    }
                    _ => {}
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod mini_player_position_tests {
    use super::*;

    #[test]
    fn default_uses_bottom_right_of_work_area() {
        let origin = PhysicalPosition::new(-1920, 0);
        let area = PhysicalSize::new(1920, 1040);
        let size = PhysicalSize::new(340, 400);
        let position = bottom_right_position(size, origin, area);
        assert_eq!((position.x, position.y), (-364, 616));
        assert!(position_fits_work_area(position, size, origin, area));
    }

    #[test]
    fn rejects_disconnected_display_and_partially_hidden_positions() {
        let origin = PhysicalPosition::new(0, 40);
        let area = PhysicalSize::new(1920, 1040);
        let size = PhysicalSize::new(340, 400);
        for position in [
            MiniPlayerPosition { x: -800, y: 100 },
            MiniPlayerPosition { x: 1800, y: 100 },
            MiniPlayerPosition { x: 100, y: 0 },
            MiniPlayerPosition {
                x: i32::MAX,
                y: i32::MIN,
            },
        ] {
            assert!(!position_fits_work_area(position, size, origin, area));
        }
    }

    #[test]
    fn small_work_area_keeps_top_left_controls_reachable() {
        let position = bottom_right_position(
            PhysicalSize::new(340, 400),
            PhysicalPosition::new(0, 40),
            PhysicalSize::new(300, 300),
        );
        assert_eq!((position.x, position.y), (0, 40));
    }

    #[test]
    fn saved_coordinates_round_trip_and_invalid_json_is_rejected() {
        let position = MiniPlayerPosition { x: -364, y: 616 };
        let json = serde_json::to_string(&position).unwrap();
        let restored: MiniPlayerPosition = serde_json::from_str(&json).unwrap();
        assert_eq!((restored.x, restored.y), (position.x, position.y));
        for invalid in ["{", r#"{"x":null,"y":0}"#, r#"{"x":1e100,"y":0}"#] {
            assert!(serde_json::from_str::<MiniPlayerPosition>(invalid).is_err());
        }
    }
}

#[cfg(test)]
mod echoic_audio_engine_tests {
    use super::*;

    fn encode_base64_for_test(bytes: &[u8]) -> String {
        const ALPHABET: &[u8; 64] =
            b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for chunk in bytes.chunks(3) {
            let b0 = chunk[0] as u32;
            let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
            let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
            let n = (b0 << 16) | (b1 << 8) | b2;
            out.push(ALPHABET[((n >> 18) & 63) as usize] as char);
            out.push(ALPHABET[((n >> 12) & 63) as usize] as char);
            if chunk.len() > 1 {
                out.push(ALPHABET[((n >> 6) & 63) as usize] as char);
            } else {
                out.push('=');
            }
            if chunk.len() > 2 {
                out.push(ALPHABET[(n & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
        out
    }

    #[test]
    fn jiosaavn_des_ecb_decrypts_and_upgrades_to_320kbps_https() {
        let raw_media = "http://aac.saavncdn.com/123/abcdef0123456789_96.mp4";
        let encrypted = jiosaavn_crypto::des_ecb_encrypt_pkcs5(raw_media.as_bytes(), b"38346591");
        let b64 = encode_base64_for_test(&encrypted);

        let url_320 = jiosaavn_crypto::decrypt_jiosaavn_media_url(&b64, true).unwrap();
        assert_eq!(url_320, "https://aac.saavncdn.com/123/abcdef0123456789_320.mp4");

        let url_160 = jiosaavn_crypto::decrypt_jiosaavn_media_url(&b64, false).unwrap();
        assert_eq!(url_160, "https://aac.saavncdn.com/123/abcdef0123456789_160.mp4");
    }

    #[test]
    fn preview_clips_are_strictly_rejected() {
        assert!(is_preview_clip_url("https://cdns-preview-d.dzcdn.net/stream/c-123.mp3"));
        assert!(is_preview_clip_url("https://audio-ssl.itunes.apple.com/itunes-assets/p.m4a"));
        assert!(!is_full_length_stream_url("https://cdnt-preview.dzcdn.net/abc.mp3"));
        assert!(is_full_length_stream_url("https://aac.saavncdn.com/412/track_320.mp4"));
    }

    #[test]
    fn canonical_title_and_relevance_scoring_prevent_wrong_artist_or_karaoke() {
        assert_eq!(
            canonical_song_title("Kesariya (From \"Brahmastra\") [Official Audio] feat. Pritam"),
            "kesariya"
        );
        let exact = score_song_relevance("Kesariya (From \"Brahmastra\")", "Arijit Singh, Pritam", "Kesariya", "Arijit Singh");
        let wrong_artist = score_song_relevance("Kesariya", "Random Cover Band", "Kesariya", "Arijit Singh");
        let karaoke = score_song_relevance("Kesariya (Karaoke Instrumental)", "Arijit Singh", "Kesariya", "Arijit Singh");
        assert!(exact > 90);
        assert!(exact > wrong_artist + 40);
        assert!(exact > karaoke + 40);
    }

    #[test]
    fn youtube_playlist_id_extractor_handles_urls_and_raw_ids() {
        assert_eq!(
            extract_youtube_playlist_id("https://music.youtube.com/playlist?list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i&si=xyz"),
            Some("PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i".to_string())
        );
        assert_eq!(
            extract_youtube_playlist_id("https://www.youtube.com/watch?v=abc12345678&list=RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs"),
            Some("RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs".to_string())
        );
        assert_eq!(
            extract_youtube_playlist_id("VLPL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i"),
            Some("PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i".to_string())
        );
    }

    #[test]
    fn github_release_semver_extractor_handles_exe_at_tags_and_ignores_arch_numbers() {
        assert_eq!(
            extract_semantic_version(&["exe@1.2.5", "Rewind Music 1.2.5"]),
            Some("1.2.5".to_string())
        );
        assert_eq!(
            extract_semantic_version(&["exe%401.3.0"]),
            Some("1.3.0".to_string())
        );
        // Historical tag "exe" with version only in release title
        assert_eq!(
            extract_semantic_version(&["exe", "Rewind Music 1.0.1"]),
            Some("1.0.1".to_string())
        );
        // Must never mistake "2" or "64" for major version
        assert_eq!(
            extract_semantic_version(&["win64", "Rewind 2 Music Player (x64) v1.2.6"]),
            Some("1.2.6".to_string())
        );
        assert!(!is_newer_semver("exe@1.2.5", "1.2.5"));
        assert!(is_newer_semver("exe@1.2.6", "1.2.5"));
        assert!(is_newer_semver("v1.3.0", "1.2.9"));
        assert!(!is_newer_semver("exe@1.2.4", "1.2.5"));
    }

    #[test]
    fn sponsorblock_segment_parser_sorts_and_filters_short_segments() {
        let sample = r#"[
            {"category":"outro","segment":[185.4,210.2]},
            {"category":"intro","segment":[0.0,12.8]},
            {"category":"noise","segment":[20.0,20.2]}
        ]"#;
        let parsed = parse_sponsorblock_segments_json(sample);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].category, "intro");
        assert_eq!(parsed[1].category, "outro");
    }
}
