//! Native Rust FSRS-6/7 spaced repetition engine (`fsrs` v7.0.0), Incremental Reading,
//! 1-click knowledge-to-card creation (highlights, cloze, formulas, image occlusion),
//! clean-sheet Anki `.apkg` (SQLite + zstd) codec, and AnkiConnect JSON-RPC interoperability.

use std::io::{Cursor, Read, Write};

mod anki_package;
pub use anki_package::{
    PackageContents, PackageNote, cloze_numbers, read_anki_package, write_anki_package,
};

use folio_model::{CardKind, NormRect, SrsCard, SrsReviewLog, new_id, now_ms};
use fsrs::{FSRS, MemoryState};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SrsError {
    #[error("fsrs engine error: {0}")]
    Fsrs(String),
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("zip error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("ankiconnect error: {0}")]
    AnkiConnect(String),
    #[error("anki package error: {0}")]
    Package(String),
}

pub type Result<T> = std::result::Result<T, SrsError>;

/// Anki/FSRS review rating buttons.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum ReviewRating {
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SchedulePreview {
    pub again_days: f32,
    pub hard_days: f32,
    pub good_days: f32,
    pub easy_days: f32,
}

/// FSRS-6 scheduler wrapper (fsrs crate 7.x) with zero Burn/PyTorch runtime overhead.
pub struct SrsScheduler {
    fsrs: FSRS,
    desired_retention: f32,
}

impl Default for SrsScheduler {
    fn default() -> Self {
        Self::with_defaults(0.90).expect("default FSRS-6 parameters are valid")
    }
}

impl SrsScheduler {
    /// FSRS-6 with its published default weights. `FSRS::default()` in fsrs 7.x would select the
    /// newer 34-parameter FSRS-7 model; the app, its labels and the browser preview all use FSRS-6,
    /// which is also what Anki uses.
    pub fn with_defaults(desired_retention: f32) -> Result<Self> {
        let fsrs = FSRS::new(&fsrs::FSRS6_DEFAULT_PARAMETERS)
            .map_err(|e| SrsError::Fsrs(format!("{e:?}")))?;
        Ok(Self {
            fsrs,
            desired_retention: desired_retention.clamp(0.70, 0.98),
        })
    }

    pub fn with_parameters(params: &[f32], desired_retention: f32) -> Result<Self> {
        let fsrs = FSRS::new(params).map_err(|e| SrsError::Fsrs(format!("{e:?}")))?;
        Ok(Self {
            fsrs,
            desired_retention: desired_retention.clamp(0.70, 0.98),
        })
    }

    /// Previews next intervals for all 4 rating buttons without mutating the card.
    pub fn preview_intervals(&self, card: &SrsCard, now_epoch_ms: i64) -> Result<SchedulePreview> {
        let mem = memory_state_for_card(card);
        let elapsed_days = compute_elapsed_days(card, now_epoch_ms);
        let next = self
            .fsrs
            .next_states(mem, self.desired_retention, elapsed_days)
            .map_err(|e| SrsError::Fsrs(format!("{e:?}")))?;
        Ok(SchedulePreview {
            again_days: next.again.interval,
            hard_days: next.hard.interval,
            good_days: next.good.interval,
            easy_days: next.easy.interval,
        })
    }

    /// Applies a review rating to `card`, returning the updated `SrsCard` and immutable `SrsReviewLog`.
    pub fn review_card(
        &self,
        card: &SrsCard,
        rating: ReviewRating,
        duration_ms: u32,
        now_epoch_ms: i64,
    ) -> Result<(SrsCard, SrsReviewLog)> {
        let mem = memory_state_for_card(card);
        let elapsed_days = compute_elapsed_days(card, now_epoch_ms);
        let next = self
            .fsrs
            .next_states(mem, self.desired_retention, elapsed_days)
            .map_err(|e| SrsError::Fsrs(format!("{e:?}")))?;

        let chosen = match rating {
            ReviewRating::Again => next.again,
            ReviewRating::Hard => next.hard,
            ReviewRating::Good => next.good,
            ReviewRating::Easy => next.easy,
        };

        let mut updated = card.clone();
        updated.stability = chosen.memory.stability;
        updated.difficulty = chosen.memory.difficulty;
        updated.last_review_ms = Some(now_epoch_ms);
        updated.reps = updated.reps.saturating_add(1);
        if rating == ReviewRating::Again {
            updated.lapses = updated.lapses.saturating_add(1);
            updated.state = 3; // Relearning
        } else {
            updated.state = 2; // Review
        }
        let interval_days = chosen.interval.max(0.01);
        updated.due_at_ms = now_epoch_ms + (interval_days as f64 * 86_400_000.0).round() as i64;

        let log = SrsReviewLog {
            id: new_id(),
            card_id: card.id.clone(),
            rating: rating as u8,
            elapsed_days: elapsed_days as f32,
            scheduled_days: interval_days,
            duration_ms,
            reviewed_at_ms: now_epoch_ms,
        };

        Ok((updated, log))
    }
}

fn memory_state_for_card(card: &SrsCard) -> Option<MemoryState> {
    if card.reps == 0 || card.stability <= 0.0 {
        None
    } else {
        Some(MemoryState {
            stability: card.stability,
            difficulty: card.difficulty,
            stability_fast: card.stability,
        })
    }
}

fn compute_elapsed_days(card: &SrsCard, now_epoch_ms: i64) -> u32 {
    match card.last_review_ms {
        Some(prev) if now_epoch_ms > prev => ((now_epoch_ms - prev) / 86_400_000) as u32,
        _ => 0,
    }
}

/// Image occlusion geometry for masking labels on scientific figures/diagrams.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageOcclusionMask {
    pub image_blob_blake3: String,
    pub masks: Vec<OcclusionBox>,
    pub active_mask_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OcclusionBox {
    pub label: String,
    pub rect: NormRect,
}

/// 1-click knowledge-to-card constructor from a PDF/EPUB highlight anchor.
pub fn card_from_highlight(
    deck_id: &str,
    anchor_id: &str,
    prompt_question: &str,
    highlighted_quote: &str,
    citation_footer: &str,
) -> SrsCard {
    SrsCard {
        id: new_id(),
        deck_id: deck_id.to_string(),
        source_anchor_id: Some(anchor_id.to_string()),
        card_kind: CardKind::Basic,
        front_md: prompt_question.to_string(),
        back_md: format!("{highlighted_quote}\n\n*Source: {citation_footer}*"),
        occlusion_json: None,
        state: 0,
        stability: 0.0,
        difficulty: 0.0,
        due_at_ms: now_ms(),
        last_review_ms: None,
        reps: 0,
        lapses: 0,
        suspended: false,
        anki_guid: None,
        deleted_hlc: None,
    }
}

/// 1-click Image Occlusion card constructor anchored to a PDF figure/diagram crop.
pub fn card_from_image_occlusion(
    deck_id: &str,
    anchor_id: &str,
    title: &str,
    mask: &ImageOcclusionMask,
) -> Result<SrsCard> {
    let answer_label = mask
        .masks
        .get(mask.active_mask_index)
        .map(|m| m.label.as_str())
        .unwrap_or("Occluded Region");
    Ok(SrsCard {
        id: new_id(),
        deck_id: deck_id.to_string(),
        source_anchor_id: Some(anchor_id.to_string()),
        card_kind: CardKind::ImageOcclusion,
        front_md: format!("Identify the occluded region in **{title}**"),
        back_md: answer_label.to_string(),
        occlusion_json: Some(serde_json::to_string(mask)?),
        state: 0,
        stability: 0.0,
        difficulty: 0.0,
        due_at_ms: now_ms(),
        last_review_ms: None,
        reps: 0,
        lapses: 0,
        suspended: false,
        anki_guid: None,
        deleted_hlc: None,
    })
}

/// Clean-sheet Anki `.apkg` exporter (standard Anki SQLite `collection.anki2` packaged inside ZIP
/// for universal compatibility with Anki Desktop, AnkiMobile, and AnkiDroid).
pub fn export_cards_to_apkg_bytes(deck_name: &str, cards: &[SrsCard]) -> Result<Vec<u8>> {
    let tmp = tempfile::NamedTempFile::new()?;
    {
        let conn = Connection::open(tmp.path())?;
        conn.execute_batch(
            "CREATE TABLE col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text);
             CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
             CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
             CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
             CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);",
        )?;

        let now_sec = now_ms() / 1000;
        let deck_id: i64 = 1_700_000_001;
        let model_id: i64 = 1_700_000_002;
        let decks_json = serde_json::json!({
            deck_id.to_string(): { "id": deck_id, "name": deck_name, "mod": now_sec }
        });
        let models_json = serde_json::json!({
            model_id.to_string(): {
                "id": model_id,
                "name": "Folio Basic",
                "flds": [{"name": "Front", "ord": 0}, {"name": "Back", "ord": 1}],
                "tmpls": [{"name": "Card 1", "ord": 0, "qfmt": "{{Front}}", "afmt": "{{FrontSide}}<hr id=answer>{{Back}}"}]
            }
        });
        conn.execute(
            "INSERT INTO col VALUES (1, ?1, ?1, ?1, 11, 0, 0, 0, '{}', ?2, ?3, '{}', '{}')",
            params![now_sec, models_json.to_string(), decks_json.to_string()],
        )?;

        for (i, c) in cards.iter().enumerate() {
            let nid = now_ms() + i as i64;
            let cid = nid + 100_000;
            let guid = c.anki_guid.clone().unwrap_or_else(|| c.id.clone());
            let flds = format!("{}\x1f{}", c.front_md, c.back_md);
            conn.execute(
                "INSERT INTO notes VALUES (?1, ?2, ?3, ?4, -1, ' folio ', ?5, ?6, 0, 0, '')",
                params![nid, guid, model_id, now_sec, flds, c.front_md],
            )?;
            conn.execute(
                "INSERT INTO cards VALUES (?1, ?2, ?3, 0, ?4, -1, ?5, ?5, ?6, 0, 2500, ?7, ?8, 0, 0, 0, 0, '')",
                params![cid, nid, deck_id, now_sec, c.state as i64, i as i64, c.reps as i64, c.lapses as i64],
            )?;
        }
    }

    let db_bytes = std::fs::read(tmp.path())?;
    let mut zip_buf = Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut zip_buf);
        let opts = zip::write::SimpleFileOptions::default();
        z.start_file("collection.anki2", opts)?;
        z.write_all(&db_bytes)?;
        z.start_file("media", opts)?;
        z.write_all(b"{}")?;
        z.finish()?;
    }
    Ok(zip_buf.into_inner())
}

/// Imports cards from an Anki `.apkg` archive (supporting `collection.anki2`, `collection.anki21`,
/// and Zstd-compressed `collection.anki21b`!).
pub fn import_cards_from_apkg_bytes(deck_id: &str, apkg_bytes: &[u8]) -> Result<Vec<SrsCard>> {
    let mut archive = zip::ZipArchive::new(Cursor::new(apkg_bytes))?;
    let db_bytes = if let Ok(mut f) = archive.by_name("collection.anki21b") {
        let mut compressed = Vec::new();
        f.read_to_end(&mut compressed)?;
        zstd::decode_all(compressed.as_slice())?
    } else if let Ok(mut f) = archive.by_name("collection.anki21") {
        let mut raw = Vec::new();
        f.read_to_end(&mut raw)?;
        raw
    } else {
        let mut f = archive.by_name("collection.anki2")?;
        let mut raw = Vec::new();
        f.read_to_end(&mut raw)?;
        raw
    };

    let tmp = tempfile::NamedTempFile::new()?;
    std::fs::write(tmp.path(), &db_bytes)?;
    let conn = Connection::open(tmp.path())?;
    let mut stmt = conn.prepare("SELECT guid, flds FROM notes")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;

    let mut out = Vec::new();
    let ts = now_ms();
    for row in rows {
        let (guid, flds) = row?;
        let mut parts = flds.split('\x1f');
        let front = parts.next().unwrap_or_default().to_string();
        let back = parts.next().unwrap_or_default().to_string();
        out.push(SrsCard {
            id: new_id(),
            deck_id: deck_id.to_string(),
            source_anchor_id: None,
            card_kind: CardKind::Basic,
            front_md: front,
            back_md: back,
            occlusion_json: None,
            state: 0,
            stability: 0.0,
            difficulty: 0.0,
            due_at_ms: ts,
            last_review_ms: None,
            reps: 0,
            lapses: 0,
            suspended: false,
            anki_guid: Some(guid),
            deleted_hlc: None,
        });
    }
    Ok(out)
}

/// Builds an AnkiConnect v6 JSON-RPC payload (`http://127.0.0.1:8765`) for optional live sync.
pub fn build_ankiconnect_add_note_payload(deck_name: &str, card: &SrsCard) -> serde_json::Value {
    serde_json::json!({
        "action": "addNote",
        "version": 6,
        "params": {
            "note": {
                "deckName": deck_name,
                "modelName": "Basic",
                "fields": {
                    "Front": card.front_md,
                    "Back": card.back_md
                },
                "tags": ["folio-studio"]
            }
        }
    })
}

/// Incremental Reading queue priority scorer combining FSRS retrievability & user reading priority.
pub fn incremental_reading_priority(card: &SrsCard, reading_rating: u8, now_epoch_ms: i64) -> f32 {
    let overdue_days = ((now_epoch_ms - card.due_at_ms) as f32 / 86_400_000.0).max(-7.0);
    let rating_boost = (reading_rating.min(5) as f32) * 0.4;
    overdue_days + rating_boost
}

/// Clean-sheet Anki `.apkg` exporter with embedded media blobs (e.g., figure crops) and inline
/// SVG mask overlays for **Image Occlusion** cards so figures render natively in Anki Desktop.
pub fn export_image_occlusion_cards_apkg(
    deck_name: &str,
    cards: &[SrsCard],
    media_blobs: &[(&str, &[u8])],
) -> Result<Vec<u8>> {
    use std::fmt::Write as _;

    let tmp = tempfile::NamedTempFile::new()?;
    {
        let conn = Connection::open(tmp.path())?;
        conn.execute_batch(
            "CREATE TABLE col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text);
             CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
             CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
             CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
             CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);",
        )?;

        let now_sec = now_ms() / 1000;
        let deck_id: i64 = 1_700_000_011;
        let model_id: i64 = 1_700_000_012;
        let decks_json = serde_json::json!({
            deck_id.to_string(): { "id": deck_id, "name": deck_name, "mod": now_sec }
        });
        let models_json = serde_json::json!({
            model_id.to_string(): {
                "id": model_id,
                "name": "Folio Image Occlusion",
                "flds": [{"name": "Front", "ord": 0}, {"name": "Back", "ord": 1}],
                "tmpls": [{"name": "Occlusion 1", "ord": 0, "qfmt": "{{Front}}", "afmt": "{{FrontSide}}<hr id=answer>{{Back}}"}]
            }
        });
        conn.execute(
            "INSERT INTO col VALUES (1, ?1, ?1, ?1, 11, 0, 0, 0, '{}', ?2, ?3, '{}', '{}')",
            params![now_sec, models_json.to_string(), decks_json.to_string()],
        )?;

        for (i, c) in cards.iter().enumerate() {
            let nid = now_ms() + i as i64;
            let cid = nid + 100_000;
            let guid = c.anki_guid.clone().unwrap_or_else(|| c.id.clone());
            let front_html = if let Some(occ_raw) = &c.occlusion_json
                && let Ok(mask) = serde_json::from_str::<ImageOcclusionMask>(occ_raw)
            {
                let mut svg = String::from(
                    r##"<div style="position:relative;display:inline-block"><svg viewBox="0 0 100 100" width="420" height="300">"##,
                );
                let _ = write!(
                    svg,
                    r##"<image href="{}.png" width="100" height="100" preserveAspectRatio="none"/>"##,
                    mask.image_blob_blake3
                );
                for (mi, b) in mask.masks.iter().enumerate() {
                    let fill = if mi == mask.active_mask_index {
                        "#b45309"
                    } else {
                        "#fde68a"
                    };
                    let _ = write!(
                        svg,
                        r##"<rect x="{:.2}" y="{:.2}" width="{:.2}" height="{:.2}" fill="{fill}" stroke="#1c1917" stroke-width="0.6"/>"##,
                        b.rect.x * 100.0,
                        b.rect.y * 100.0,
                        b.rect.w * 100.0,
                        b.rect.h * 100.0
                    );
                }
                svg.push_str("</svg></div>");
                format!("{}\n{svg}", c.front_md)
            } else {
                c.front_md.clone()
            };
            let flds = format!("{front_html}\x1f{}", c.back_md);
            conn.execute(
                "INSERT INTO notes VALUES (?1, ?2, ?3, ?4, -1, ' folio image-occlusion ', ?5, ?6, 0, 0, '')",
                params![nid, guid, model_id, now_sec, flds, c.front_md],
            )?;
            conn.execute(
                "INSERT INTO cards VALUES (?1, ?2, ?3, 0, ?4, -1, ?5, ?5, ?6, 0, 2500, ?7, ?8, 0, 0, 0, 0, '')",
                params![cid, nid, deck_id, now_sec, c.state as i64, i as i64, c.reps as i64, c.lapses as i64],
            )?;
        }
    }

    let db_bytes = std::fs::read(tmp.path())?;
    let mut media_manifest = serde_json::Map::new();
    let mut zip_buf = Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut zip_buf);
        let opts = zip::write::SimpleFileOptions::default();
        z.start_file("collection.anki2", opts)?;
        z.write_all(&db_bytes)?;
        for (idx, (filename, bytes)) in media_blobs.iter().enumerate() {
            let key = idx.to_string();
            media_manifest.insert(key.clone(), serde_json::Value::String((*filename).into()));
            z.start_file(key, opts)?;
            z.write_all(bytes)?;
        }
        z.start_file("media", opts)?;
        z.write_all(serde_json::to_string(&media_manifest)?.as_bytes())?;
        z.finish()?;
    }
    Ok(zip_buf.into_inner())
}

/// Zero-dependency pure-std localhost HTTP/1.1 client for **AnkiConnect v6** (`127.0.0.1:8765`),
/// enabling 1-click live card push without requiring cloud sync or external HTTP crates.
pub fn send_ankiconnect_request(
    addr: std::net::SocketAddr,
    payload: &serde_json::Value,
) -> Result<serde_json::Value> {
    use std::net::TcpStream;
    use std::time::Duration;

    let body = serde_json::to_vec(payload)?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let req = format!(
        "POST / HTTP/1.1\r\nHost: {addr}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let mut wire = Vec::with_capacity(req.len() + body.len());
    wire.extend_from_slice(req.as_bytes());
    wire.extend_from_slice(&body);
    stream.write_all(&wire)?;
    stream.flush()?;

    let mut resp = Vec::new();
    stream.read_to_end(&mut resp)?;
    let split = resp
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| SrsError::AnkiConnect("malformed HTTP response from AnkiConnect".into()))?;
    let json_val: serde_json::Value = serde_json::from_slice(&resp[split + 4..])?;
    if let Some(err) = json_val.get("error").and_then(|v| v.as_str()) {
        return Err(SrsError::AnkiConnect(err.to_string()));
    }
    Ok(json_val
        .get("result")
        .cloned()
        .unwrap_or(serde_json::Value::Null))
}

/// Pushes a single Folio Studio card directly into a running local Anki Desktop via AnkiConnect v6.
pub fn push_card_to_ankiconnect(
    addr: std::net::SocketAddr,
    deck_name: &str,
    card: &SrsCard,
) -> Result<i64> {
    let payload = build_ankiconnect_add_note_payload(deck_name, card);
    let result = send_ankiconnect_request(addr, &payload)?;
    result
        .as_i64()
        .ok_or_else(|| SrsError::AnkiConnect("expected numeric Anki note id".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fsrs6_schedules_and_apkg_roundtrips() {
        let sched = SrsScheduler::with_defaults(0.90).unwrap();
        let card = card_from_highlight(
            "deck1",
            "anc1",
            "What does FSRS model?",
            "Difficulty, Stability, and Retrievability (DSR).",
            "Ye (2024), p. 2",
        );
        let t0 = 1_750_000_000_000i64;
        let preview = sched.preview_intervals(&card, t0).unwrap();
        assert!(preview.easy_days >= preview.good_days);
        assert!(preview.good_days >= preview.again_days);

        let (updated, log) = sched
            .review_card(&card, ReviewRating::Good, 3200, t0)
            .unwrap();
        assert_eq!(updated.reps, 1);
        // FSRS-6 default weights: a first "Good" review starts at stability w[2] = 2.3065 days,
        // the same value the browser preview (fsrs6_core.ts) uses.
        assert!(
            (updated.stability - 2.3065).abs() < 0.01,
            "{}",
            updated.stability
        );
        assert!(updated.due_at_ms > t0);
        assert_eq!(log.rating, 3);

        // .apkg round-trip
        let apkg =
            export_cards_to_apkg_bytes("Folio Research", std::slice::from_ref(&updated)).unwrap();
        let imported = import_cards_from_apkg_bytes("deck2", &apkg).unwrap();
        assert_eq!(imported.len(), 1);
        assert_eq!(imported[0].front_md, card.front_md);
        assert!(imported[0].back_md.contains("DSR"));
    }

    #[test]
    fn ankiconnect_v6_http_client_and_image_occlusion_apkg_work() {
        // 1. Image Occlusion .apkg export with embedded figure media & SVG mask overlays
        let mask = ImageOcclusionMask {
            image_blob_blake3: "fig1hash".into(),
            masks: vec![
                OcclusionBox {
                    label: "Hippocampus".into(),
                    rect: NormRect {
                        x: 0.2,
                        y: 0.3,
                        w: 0.25,
                        h: 0.15,
                    },
                },
                OcclusionBox {
                    label: "Neocortex".into(),
                    rect: NormRect {
                        x: 0.55,
                        y: 0.15,
                        w: 0.3,
                        h: 0.2,
                    },
                },
            ],
            active_mask_index: 0,
        };
        let occ_card =
            card_from_image_occlusion("deck-bio", "anc-fig1", "Figure 1", &mask).unwrap();
        let apkg = export_image_occlusion_cards_apkg(
            "Neuroscience",
            std::slice::from_ref(&occ_card),
            &[("fig1hash.png", b"\x89PNG\r\n\x1a\nfakepng")],
        )
        .unwrap();
        let mut zin = zip::ZipArchive::new(Cursor::new(&apkg)).unwrap();
        let mut media_str = String::new();
        zin.by_name("media")
            .unwrap()
            .read_to_string(&mut media_str)
            .unwrap();
        assert!(media_str.contains("fig1hash.png"));
        let imported = import_cards_from_apkg_bytes("deck-bio", &apkg).unwrap();
        assert_eq!(imported.len(), 1);
        assert!(imported[0].front_md.contains("<svg"));
        assert!(imported[0].front_md.contains("#b45309"));
        assert_eq!(imported[0].back_md, "Hippocampus");

        // 2. Live loopback HTTP test against a mock AnkiConnect v6 server
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let srv = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let mut raw = Vec::new();
            let mut chunk = [0u8; 1024];
            let mut expected_total = None;
            loop {
                let n = sock.read(&mut chunk).unwrap();
                if n == 0 {
                    break;
                }
                raw.extend_from_slice(&chunk[..n]);
                if expected_total.is_none()
                    && let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n")
                {
                    let hdr = String::from_utf8_lossy(&raw[..pos]);
                    let cl: usize = hdr
                        .lines()
                        .find_map(|l| {
                            let (k, v) = l.split_once(':')?;
                            k.eq_ignore_ascii_case("content-length")
                                .then(|| v.trim().parse().ok())
                                .flatten()
                        })
                        .unwrap_or(0);
                    expected_total = Some(pos + 4 + cl);
                }
                if let Some(tot) = expected_total
                    && raw.len() >= tot
                {
                    break;
                }
            }
            let req_text = String::from_utf8_lossy(&raw);
            assert!(req_text.contains("\"action\":\"addNote\""));
            let body = r#"{"result":1742000123456,"error":null}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            sock.write_all(resp.as_bytes()).unwrap();
        });

        let note_id = push_card_to_ankiconnect(addr, "Research Deck", &occ_card).unwrap();
        assert_eq!(note_id, 1_742_000_123_456);
        srv.join().unwrap();
    }
}
