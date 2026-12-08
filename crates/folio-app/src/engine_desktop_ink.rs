//! Desktop commands for ink page transcripts and handwritten-note search.

use super::*;

impl StudioEngine {
    /// Saves searchable handwritten/stylus transcript, keywords, or OCR text for an ink notebook
    /// page and immediately indexes it into Tantivy so stylus notes can be searched and retrieved.
    pub fn upsert_ink_page_transcript(
        &mut self,
        library_id: &str,
        notebook_id: &str,
        page_index: u32,
        transcript: &str,
    ) -> Result<Note> {
        let note_id = format!("ink-transcript:{notebook_id}:{page_index}");
        let nb_title = self
            .store
            .list_notebooks(library_id)?
            .into_iter()
            .find(|n| n.id == notebook_id)
            .map(|n| n.title)
            .unwrap_or_else(|| "Ink Notebook".into());
        let title = format!("Ink · {nb_title} · p.{}", page_index + 1);
        let note = self.save_note_markdown(Some(&note_id), library_id, &title, transcript)?;
        let chunk = IndexableChunk {
            chunk_id: note_id.clone(),
            doc_id: notebook_id.to_string(),
            library_id: library_id.to_string(),
            title: title.clone(),
            authors: "Handwritten Ink".into(),
            tags: "ink handwriting stylus".into(),
            notes: transcript.to_string(),
            location: format!("ink:{notebook_id}:p{page_index}"),
            body: transcript.to_string(),
            doc_kind: "ink".into(),
            year: 0,
        };
        let _ = self.search.index_chunks(&[chunk]);
        let vec = self.embedder.embed(transcript);
        self.vectors.insert(&note_id, &vec);
        Ok(note)
    }

    /// Retrieves the saved searchable transcript / OCR text for an ink notebook page.
    pub fn get_ink_page_transcript(&self, notebook_id: &str, page_index: u32) -> Result<String> {
        let note_id = format!("ink-transcript:{notebook_id}:{page_index}");
        Ok(self
            .store
            .get_note(&note_id)?
            .map(|n| n.markdown_cache)
            .unwrap_or_default())
    }

    /// Searches handwritten/stylus ink notebook pages by transcript, keywords, notebook title, or
    /// attached document, returning direct `(notebook_id, page_index)` retrieval hits.
    pub fn search_ink_notes(&self, library_id: &str, query: &str) -> Result<Vec<InkNoteHit>> {
        let q = query.trim().to_ascii_lowercase();
        let notebooks = self.store.list_notebooks(library_id)?;
        let nb_titles: HashMap<String, String> = notebooks
            .iter()
            .map(|n| (n.id.clone(), n.title.clone()))
            .collect();
        let notes = self.store.list_notes(library_id)?;
        let mut hits = Vec::new();

        for note in notes {
            let Some(rest) = note.id.strip_prefix("ink-transcript:") else {
                continue;
            };
            let Some((nb_id, page_str)) = rest.rsplit_once(':') else {
                continue;
            };
            let page_index: u32 = page_str.parse().unwrap_or(0);
            let nb_title = nb_titles
                .get(nb_id)
                .cloned()
                .unwrap_or_else(|| "Ink Notebook".into());
            let haystack = format!("{} {}", nb_title, note.markdown_cache).to_ascii_lowercase();
            let score = if q.is_empty() {
                1.0
            } else {
                let terms: Vec<&str> = q.split_whitespace().collect();
                let matched = terms.iter().filter(|t| haystack.contains(**t)).count();
                if matched == 0 {
                    continue;
                }
                matched as f32 / terms.len().max(1) as f32
            };
            let stroke_count = self
                .store
                .list_ink_strokes(nb_id, page_index)
                .map(|v| v.len())
                .unwrap_or(0);
            hits.push(InkNoteHit {
                notebook_id: nb_id.to_string(),
                notebook_title: nb_title,
                page_index,
                snippet: note.markdown_cache.chars().take(160).collect(),
                stroke_count,
                score,
            });
        }
        hits.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.stroke_count.cmp(&a.stroke_count))
        });
        Ok(hits)
    }
}
