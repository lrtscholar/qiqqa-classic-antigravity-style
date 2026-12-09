//! Spaced-repetition decks, cards and review logs.

use super::*;

impl StudioStore {
    pub fn upsert_srs_deck(&self, deck: &SrsDeck) -> Result<()> {
        self.conn.execute(
            "INSERT INTO srs_decks (id, library_id, name, fsrs_params_json, anki_deck_id, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, fsrs_params_json = excluded.fsrs_params_json, deleted_hlc = excluded.deleted_hlc",
            params![deck.id, deck.library_id, deck.name, deck.fsrs_params_json, deck.anki_deck_id, deck.created_at_ms, deck.deleted_hlc],
        )?;
        Ok(())
    }

    pub fn upsert_srs_card(&self, card: &SrsCard) -> Result<()> {
        self.conn.execute(
            "INSERT INTO srs_cards (
                id, deck_id, source_anchor_id, card_kind, front_md, back_md, occlusion_json,
                state, stability, difficulty, due_at_ms, last_review_ms, reps, lapses,
                suspended, anki_guid, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(id) DO UPDATE SET
                front_md = excluded.front_md,
                back_md = excluded.back_md,
                state = excluded.state,
                stability = excluded.stability,
                difficulty = excluded.difficulty,
                due_at_ms = excluded.due_at_ms,
                last_review_ms = excluded.last_review_ms,
                reps = excluded.reps,
                lapses = excluded.lapses,
                suspended = excluded.suspended,
                deleted_hlc = excluded.deleted_hlc",
            params![
                card.id,
                card.deck_id,
                card.source_anchor_id,
                card.card_kind.as_str(),
                card.front_md,
                card.back_md,
                card.occlusion_json,
                card.state as i64,
                card.stability as f64,
                card.difficulty as f64,
                card.due_at_ms,
                card.last_review_ms,
                card.reps as i64,
                card.lapses as i64,
                i32::from(card.suspended),
                card.anki_guid,
                card.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_due_srs_cards(
        &self,
        deck_id: &str,
        as_of_ms: i64,
        limit: u32,
    ) -> Result<Vec<SrsCard>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, deck_id, source_anchor_id, card_kind, front_md, back_md, occlusion_json,
                    state, stability, difficulty, due_at_ms, last_review_ms, reps, lapses,
                    suspended, anki_guid, deleted_hlc
             FROM srs_cards
             WHERE deck_id = ?1 AND suspended = 0 AND deleted_hlc IS NULL AND due_at_ms <= ?2
             ORDER BY due_at_ms ASC LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![deck_id, as_of_ms, limit as i64], |r| {
            let ck: String = r.get(3)?;
            Ok(SrsCard {
                id: r.get(0)?,
                deck_id: r.get(1)?,
                source_anchor_id: r.get(2)?,
                card_kind: CardKind::parse(&ck),
                front_md: r.get(4)?,
                back_md: r.get(5)?,
                occlusion_json: r.get(6)?,
                state: r.get::<_, i64>(7)? as u8,
                stability: r.get::<_, f64>(8)? as f32,
                difficulty: r.get::<_, f64>(9)? as f32,
                due_at_ms: r.get(10)?,
                last_review_ms: r.get(11)?,
                reps: r.get::<_, i64>(12)? as u32,
                lapses: r.get::<_, i64>(13)? as u32,
                suspended: r.get::<_, i32>(14)? != 0,
                anki_guid: r.get(15)?,
                deleted_hlc: r.get(16)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn list_all_srs_cards(&self, limit: u32) -> Result<Vec<SrsCard>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, deck_id, source_anchor_id, card_kind, front_md, back_md, occlusion_json,
                    state, stability, difficulty, due_at_ms, last_review_ms, reps, lapses,
                    suspended, anki_guid, deleted_hlc
             FROM srs_cards
             WHERE suspended = 0 AND deleted_hlc IS NULL
             ORDER BY due_at_ms ASC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |r| {
            let ck: String = r.get(3)?;
            Ok(SrsCard {
                id: r.get(0)?,
                deck_id: r.get(1)?,
                source_anchor_id: r.get(2)?,
                card_kind: CardKind::parse(&ck),
                front_md: r.get(4)?,
                back_md: r.get(5)?,
                occlusion_json: r.get(6)?,
                state: r.get::<_, i64>(7)? as u8,
                stability: r.get::<_, f64>(8)? as f32,
                difficulty: r.get::<_, f64>(9)? as f32,
                due_at_ms: r.get(10)?,
                last_review_ms: r.get(11)?,
                reps: r.get::<_, i64>(12)? as u32,
                lapses: r.get::<_, i64>(13)? as u32,
                suspended: r.get::<_, i32>(14)? != 0,
                anki_guid: r.get(15)?,
                deleted_hlc: r.get(16)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    /// Every live card, suspended ones included, with its deck's name. Used once to move the desktop
    /// cards into the Anki studio, so it has no limit.
    pub fn list_srs_cards_with_deck_names(&self) -> Result<Vec<(SrsCard, Option<String>)>> {
        let mut stmt = self.conn.prepare(
            "SELECT c.id, c.deck_id, c.source_anchor_id, c.card_kind, c.front_md, c.back_md, c.occlusion_json,
                    c.state, c.stability, c.difficulty, c.due_at_ms, c.last_review_ms, c.reps, c.lapses,
                    c.suspended, c.anki_guid, c.deleted_hlc, d.name
             FROM srs_cards c LEFT JOIN srs_decks d ON d.id = c.deck_id AND d.deleted_hlc IS NULL
             WHERE c.deleted_hlc IS NULL
             ORDER BY c.due_at_ms ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let ck: String = r.get(3)?;
            Ok((
                SrsCard {
                    id: r.get(0)?,
                    deck_id: r.get(1)?,
                    source_anchor_id: r.get(2)?,
                    card_kind: CardKind::parse(&ck),
                    front_md: r.get(4)?,
                    back_md: r.get(5)?,
                    occlusion_json: r.get(6)?,
                    state: r.get::<_, i64>(7)? as u8,
                    stability: r.get::<_, f64>(8)? as f32,
                    difficulty: r.get::<_, f64>(9)? as f32,
                    due_at_ms: r.get(10)?,
                    last_review_ms: r.get(11)?,
                    reps: r.get::<_, i64>(12)? as u32,
                    lapses: r.get::<_, i64>(13)? as u32,
                    suspended: r.get::<_, i32>(14)? != 0,
                    anki_guid: r.get(15)?,
                    deleted_hlc: r.get(16)?,
                },
                r.get::<_, Option<String>>(17)?,
            ))
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn insert_srs_review_log(&self, log: &SrsReviewLog) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO srs_review_logs (id, card_id, rating, elapsed_days, scheduled_days, duration_ms, reviewed_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                log.id,
                log.card_id,
                log.rating as i64,
                log.elapsed_days as f64,
                log.scheduled_days as f64,
                log.duration_ms as i64,
                log.reviewed_at_ms,
            ],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(id: &str, due_at_ms: i64, suspended: bool) -> SrsCard {
        SrsCard {
            id: id.into(),
            deck_id: "deck1".into(),
            source_anchor_id: None,
            card_kind: CardKind::Cloze,
            front_md: format!("front {id}"),
            back_md: "back".into(),
            occlusion_json: None,
            state: 2,
            stability: 3.5,
            difficulty: 5.0,
            due_at_ms,
            last_review_ms: Some(1),
            reps: 4,
            lapses: 1,
            suspended,
            anki_guid: None,
            deleted_hlc: None,
        }
    }

    fn store_with_deck() -> StudioStore {
        let store = StudioStore::open_in_memory().unwrap();
        store
            .upsert_srs_deck(&SrsDeck {
                id: "deck1".into(),
                library_id: "lib1".into(),
                name: "Theory".into(),
                fsrs_params_json: "{}".into(),
                anki_deck_id: None,
                created_at_ms: 0,
                deleted_hlc: None,
            })
            .unwrap();
        store
    }

    #[test]
    fn due_cards_skip_suspended_and_future_cards_and_sort_by_due_time() {
        let store = store_with_deck();
        for c in [
            card("late", 300, false),
            card("early", 100, false),
            card("suspended", 50, true),
            card("future", 10_000, false),
        ] {
            store.upsert_srs_card(&c).unwrap();
        }
        let due: Vec<String> = store
            .list_due_srs_cards("deck1", 1_000, 10)
            .unwrap()
            .into_iter()
            .map(|c| c.id)
            .collect();
        assert_eq!(due, vec!["early".to_string(), "late".to_string()]);

        let limited = store.list_due_srs_cards("deck1", 1_000, 1).unwrap();
        assert_eq!(limited.len(), 1);
        assert_eq!(limited[0].card_kind, CardKind::Cloze);
        assert_eq!(limited[0].reps, 4);

        // The all-cards list leaves out suspended cards too.
        assert_eq!(store.list_all_srs_cards(10).unwrap().len(), 3);
    }

    #[test]
    fn upserting_a_card_twice_updates_it_in_place() {
        let store = store_with_deck();
        store.upsert_srs_card(&card("c1", 100, false)).unwrap();
        let mut c = card("c1", 900, false);
        c.front_md = "edited".into();
        store.upsert_srs_card(&c).unwrap();
        let all = store.list_all_srs_cards(10).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].front_md, "edited");
        assert_eq!(all[0].due_at_ms, 900);
    }

    #[test]
    fn migration_list_has_every_live_card_with_its_deck_name() {
        let store = store_with_deck();
        for i in 0..250 {
            store
                .upsert_srs_card(&card(&format!("c{i}"), i, false))
                .unwrap();
        }
        store.upsert_srs_card(&card("susp", 5, true)).unwrap();
        let mut gone = card("gone", 5, false);
        gone.deleted_hlc = Some("1".into());
        store.upsert_srs_card(&gone).unwrap();
        let all = store.list_srs_cards_with_deck_names().unwrap();
        assert_eq!(all.len(), 251);
        assert!(all.iter().any(|(c, _)| c.id == "susp" && c.suspended));
        assert!(all.iter().all(|(_, d)| d.as_deref() == Some("Theory")));
        assert_eq!(
            all.iter()
                .find(|(c, _)| c.id == "c0")
                .unwrap()
                .0
                .last_review_ms,
            Some(1)
        );
    }
}
