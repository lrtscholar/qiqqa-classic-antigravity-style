//! Complete SQLite DDL for the studio store.

/// Complete clean-sheet SQLite DDL engineered for 100,000+ PDF/EPUB libraries.
pub const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS libraries (
    id              TEXT PRIMARY KEY,
    title           TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    watch_json      TEXT NOT NULL DEFAULT '[]',
    created_at_ms   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id                TEXT PRIMARY KEY,
    library_id        TEXT NOT NULL,
    doc_kind          TEXT NOT NULL CHECK (doc_kind IN ('pdf','epub_reflow','epub_fixed','vanilla')),
    content_blake3    TEXT,
    legacy_qiqqa_fp   TEXT,
    simhash64         INTEGER,
    simhash_b0        INTEGER,
    simhash_b1        INTEGER,
    simhash_b2        INTEGER,
    simhash_b3        INTEGER,
    file_size_bytes   INTEGER NOT NULL DEFAULT 0,
    page_or_spine_cnt INTEGER NOT NULL DEFAULT 0,

    title             TEXT NOT NULL DEFAULT '',
    title_sort        TEXT NOT NULL DEFAULT '',
    authors_display   TEXT NOT NULL DEFAULT '',
    year              INTEGER,
    venue             TEXT NOT NULL DEFAULT '',
    doi               TEXT,
    arxiv_id          TEXT,
    isbn              TEXT,
    openalex_id       TEXT,
    citekey           TEXT,
    csl_json          TEXT NOT NULL DEFAULT '{}',
    bibtex_raw        TEXT NOT NULL DEFAULT '',
    abstract_text     TEXT NOT NULL DEFAULT '',

    reading_stage     TEXT NOT NULL DEFAULT 'Unread',
    rating            INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
    is_favourite      INTEGER NOT NULL DEFAULT 0,
    have_hardcopy     INTEGER NOT NULL DEFAULT 0,
    color_argb        INTEGER,
    last_location_json TEXT,
    ocr_status        TEXT NOT NULL DEFAULT 'none' CHECK (ocr_status IN ('none','embedded','ocr_done','failed')),
    index_generation  INTEGER NOT NULL DEFAULT 0,

    added_at_ms       INTEGER NOT NULL,
    modified_at_ms    INTEGER NOT NULL,
    last_read_at_ms   INTEGER,
    deleted_hlc       TEXT
);

CREATE INDEX IF NOT EXISTS idx_docs_lib_added   ON documents(library_id, added_at_ms DESC, id DESC) WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_lib_title   ON documents(library_id, title_sort ASC, id ASC)    WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_lib_year    ON documents(library_id, year DESC, id DESC)        WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_lib_stage   ON documents(library_id, reading_stage, rating DESC) WHERE deleted_hlc IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_docs_blake3 ON documents(library_id, content_blake3)          WHERE content_blake3 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_qiqqa_fp    ON documents(legacy_qiqqa_fp)                       WHERE legacy_qiqqa_fp IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_docs_doi         ON documents(doi)                                   WHERE doi IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b0      ON documents(library_id, simhash_b0)                WHERE simhash_b0 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b1      ON documents(library_id, simhash_b1)                WHERE simhash_b1 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b2      ON documents(library_id, simhash_b2)                WHERE simhash_b2 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b3      ON documents(library_id, simhash_b3)                WHERE simhash_b3 IS NOT NULL AND deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS tags (
    id          TEXT PRIMARY KEY,
    library_id  TEXT NOT NULL,
    name        TEXT NOT NULL,
    tag_kind    TEXT NOT NULL CHECK (tag_kind IN ('manual','auto','theme')),
    color_argb  INTEGER,
    UNIQUE(library_id, name, tag_kind)
);

CREATE TABLE IF NOT EXISTS document_tags (
    doc_id      TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    score       REAL NOT NULL DEFAULT 1.0,
    PRIMARY KEY (doc_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_doctags_tag ON document_tags(tag_id, doc_id);

-- Last change (HLC) to each manual tag on each document, so adds and removals synced from other
-- devices resolve last-writer-wins whatever order their op-logs arrive in.
CREATE TABLE IF NOT EXISTS tag_membership_clock (
    doc_id    TEXT NOT NULL,
    tag_name  TEXT NOT NULL,
    hlc       TEXT NOT NULL,
    present   INTEGER NOT NULL,
    PRIMARY KEY (doc_id, tag_name)
);

-- Manual, nested collections. `hlc` is the last change applied (last writer wins across devices).
CREATE TABLE IF NOT EXISTS collections (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    parent_id       TEXT,
    name            TEXT NOT NULL,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at_ms   INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT,
    hlc             TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_collections_lib ON collections(library_id, parent_id);

-- Per-field clocks of a collection: the HLC of the last change applied to its name, its place
-- (parent and position) and its trash state, so a rename on one device and a move or trash on
-- another both survive. Rows without clocks fall back to `collections.hlc`.
CREATE TABLE IF NOT EXISTS collection_field_clock (
    collection_id   TEXT NOT NULL,
    field           TEXT NOT NULL,
    hlc             TEXT NOT NULL,
    PRIMARY KEY (collection_id, field)
) WITHOUT ROWID;

-- Collection IDs permanently removed from the library. A late edit or restore cannot recreate
-- an ID after its membership and metadata have been deleted.
CREATE TABLE IF NOT EXISTS purged_collections (
    collection_id   TEXT PRIMARY KEY
) WITHOUT ROWID;

-- Documents deleted for good, with the HLC of the purge, so an older change to the record that
-- arrives later from another device cannot bring it back.
CREATE TABLE IF NOT EXISTS purged_documents (
    doc_id          TEXT PRIMARY KEY,
    hlc             TEXT NOT NULL
) WITHOUT ROWID;

-- The newest HLC of a synced change to a document's record (an edit, a trash or a restore).
CREATE TABLE IF NOT EXISTS document_clock (
    doc_id          TEXT PRIMARY KEY,
    hlc             TEXT NOT NULL
) WITHOUT ROWID;

-- The newest HLC of a synced edit of a document's content (an upsert; a trash is not one), so
-- an older edit that arrives after a newer trash still updates the fields it is newest for.
CREATE TABLE IF NOT EXISTS document_content_clock (
    doc_id          TEXT PRIMARY KEY,
    hlc             TEXT NOT NULL
) WITHOUT ROWID;

-- A move to the trash that arrived before its record: the record is created trashed when an
-- older upsert of it arrives later (the same result as one sorted replay).
CREATE TABLE IF NOT EXISTS document_pending_trash (
    doc_id          TEXT PRIMARY KEY,
    hlc             TEXT NOT NULL
) WITHOUT ROWID;

-- Marks on library records ("my-publication": key = document id; "not-duplicate": key = "a|b").
-- `present = 0` rows are removals kept so an older add replayed later cannot bring a mark back.
CREATE TABLE IF NOT EXISTS library_marks (
    library_id      TEXT NOT NULL,
    mark            TEXT NOT NULL,
    key             TEXT NOT NULL,
    present         INTEGER NOT NULL,
    hlc             TEXT NOT NULL,
    PRIMARY KEY (library_id, mark, key)
) WITHOUT ROWID;

-- Which documents sit in which collections (many-to-many). `present = 0` rows are removals kept
-- so an older add replayed later from another device cannot bring the item back.
CREATE TABLE IF NOT EXISTS collection_items (
    collection_id   TEXT NOT NULL,
    doc_id          TEXT NOT NULL,
    present         INTEGER NOT NULL,
    hlc             TEXT NOT NULL,
    PRIMARY KEY (collection_id, doc_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_collection_items_doc ON collection_items(doc_id, collection_id);

-- Two-way "related" links between documents (doc_a < doc_b), last writer wins per pair.
CREATE TABLE IF NOT EXISTS item_relations (
    doc_a           TEXT NOT NULL,
    doc_b           TEXT NOT NULL,
    present         INTEGER NOT NULL,
    hlc             TEXT NOT NULL,
    PRIMARY KEY (doc_a, doc_b)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_item_relations_b ON item_relations(doc_b, doc_a);

-- Extra attachments of a document (the document's own file is its primary attachment).
-- `hlc` is the last change applied (last writer wins across devices).
CREATE TABLE IF NOT EXISTS attachments (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    doc_id          TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('stored','linked','snapshot')),
    title           TEXT NOT NULL DEFAULT '',
    file_name       TEXT NOT NULL DEFAULT '',
    content_blake3  TEXT,
    ext             TEXT NOT NULL DEFAULT '',
    link_path       TEXT,
    link_relative   INTEGER NOT NULL DEFAULT 0,
    mime            TEXT NOT NULL DEFAULT '',
    size_bytes      INTEGER NOT NULL DEFAULT 0,
    source_url      TEXT NOT NULL DEFAULT '',
    highlights_json TEXT NOT NULL DEFAULT '[]',
    added_at_ms     INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT,
    hlc             TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_attachments_doc ON attachments(doc_id, added_at_ms);
CREATE INDEX IF NOT EXISTS idx_attachments_lib ON attachments(library_id);
CREATE INDEX IF NOT EXISTS idx_attachments_blob ON attachments(content_blake3) WHERE content_blake3 IS NOT NULL;

CREATE TABLE IF NOT EXISTS anchors (
    id            TEXT PRIMARY KEY,
    library_id    TEXT NOT NULL,
    anchor_kind   TEXT NOT NULL,
    target_id     TEXT NOT NULL,
    page_or_idx   INTEGER,
    locator_json  TEXT NOT NULL,
    quote_exact   TEXT,
    quote_prefix  TEXT,
    quote_suffix  TEXT,
    created_at_ms INTEGER NOT NULL,
    deleted_hlc   TEXT
);
CREATE INDEX IF NOT EXISTS idx_anchors_target_page ON anchors(target_id, page_or_idx) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS annotations (
    id                 TEXT PRIMARY KEY,
    library_id         TEXT NOT NULL,
    anchor_id          TEXT NOT NULL REFERENCES anchors(id) ON DELETE CASCADE,
    ann_kind           TEXT NOT NULL,
    color_argb         INTEGER NOT NULL,
    body_md            TEXT NOT NULL DEFAULT '',
    tags_json          TEXT NOT NULL DEFAULT '[]',
    rating             INTEGER NOT NULL DEFAULT 0,
    follow_up_ms       INTEGER,
    suppress_in_report INTEGER NOT NULL DEFAULT 0,
    legacy_pdf_native  INTEGER NOT NULL DEFAULT 0,
    created_at_ms      INTEGER NOT NULL,
    modified_at_ms     INTEGER NOT NULL,
    deleted_hlc        TEXT
);
CREATE INDEX IF NOT EXISTS idx_annotations_anchor ON annotations(anchor_id) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS portals (
    id               TEXT PRIMARY KEY,
    library_id       TEXT NOT NULL,
    source_anchor_id TEXT NOT NULL REFERENCES anchors(id) ON DELETE CASCADE,
    target_anchor_id TEXT NOT NULL REFERENCES anchors(id) ON DELETE CASCADE,
    label            TEXT NOT NULL DEFAULT '',
    auto_generated   INTEGER NOT NULL DEFAULT 0,
    created_at_ms    INTEGER NOT NULL,
    deleted_hlc      TEXT
);
CREATE INDEX IF NOT EXISTS idx_portals_source ON portals(source_anchor_id) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS ink_notebooks (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    attached_doc_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    paper_mode      TEXT NOT NULL,
    template_json   TEXT NOT NULL,
    created_at_ms   INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS ink_strokes (
    id              TEXT PRIMARY KEY,
    notebook_id     TEXT NOT NULL REFERENCES ink_notebooks(id) ON DELETE CASCADE,
    page_index      INTEGER NOT NULL,
    layer_id        TEXT NOT NULL DEFAULT 'default',
    tool_kind       TEXT NOT NULL,
    color_argb      INTEGER NOT NULL,
    base_width      REAL NOT NULL,
    bbox_min_x      REAL NOT NULL,
    bbox_min_y      REAL NOT NULL,
    bbox_max_x      REAL NOT NULL,
    bbox_max_y      REAL NOT NULL,
    points_zstd     BLOB NOT NULL,
    recording_id    TEXT,
    audio_offset_ms INTEGER,
    legacy_isf_blob BLOB,
    created_at_ms   INTEGER NOT NULL,
    deleted_hlc     TEXT
);
CREATE INDEX IF NOT EXISTS idx_ink_nb_page ON ink_strokes(notebook_id, page_index) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS notes (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    attached_doc_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    markdown_cache  TEXT NOT NULL DEFAULT '',
    yrs_state       BLOB,
    created_at_ms   INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS canvases (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    title           TEXT NOT NULL,
    jsoncanvas_blob TEXT NOT NULL,
    created_at_ms   INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS graph_edges (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    src_kind        TEXT NOT NULL,
    src_id          TEXT NOT NULL,
    dst_kind        TEXT NOT NULL,
    dst_id          TEXT NOT NULL,
    relation        TEXT NOT NULL,
    created_at_ms   INTEGER NOT NULL,
    deleted_hlc     TEXT
);
CREATE INDEX IF NOT EXISTS idx_edges_src ON graph_edges(src_id, relation) WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_edges_dst ON graph_edges(dst_id, relation) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS srs_decks (
    id               TEXT PRIMARY KEY,
    library_id       TEXT NOT NULL,
    name             TEXT NOT NULL,
    fsrs_params_json TEXT NOT NULL,
    anki_deck_id     INTEGER,
    created_at_ms    INTEGER NOT NULL,
    deleted_hlc      TEXT
);

CREATE TABLE IF NOT EXISTS srs_cards (
    id                TEXT PRIMARY KEY,
    deck_id           TEXT NOT NULL REFERENCES srs_decks(id) ON DELETE CASCADE,
    source_anchor_id  TEXT REFERENCES anchors(id) ON DELETE SET NULL,
    card_kind         TEXT NOT NULL,
    front_md          TEXT NOT NULL,
    back_md           TEXT NOT NULL,
    occlusion_json    TEXT,
    state             INTEGER NOT NULL DEFAULT 0,
    stability         REAL NOT NULL DEFAULT 0.0,
    difficulty        REAL NOT NULL DEFAULT 0.0,
    due_at_ms         INTEGER NOT NULL,
    last_review_ms    INTEGER,
    reps              INTEGER NOT NULL DEFAULT 0,
    lapses            INTEGER NOT NULL DEFAULT 0,
    suspended         INTEGER NOT NULL DEFAULT 0,
    anki_guid         TEXT,
    deleted_hlc       TEXT
);
CREATE INDEX IF NOT EXISTS idx_srs_due ON srs_cards(deck_id, suspended, due_at_ms) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS srs_review_logs (
    id              TEXT PRIMARY KEY,
    card_id         TEXT NOT NULL REFERENCES srs_cards(id) ON DELETE CASCADE,
    rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
    elapsed_days    REAL NOT NULL,
    scheduled_days  REAL NOT NULL,
    duration_ms     INTEGER NOT NULL,
    reviewed_at_ms  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_srs_logs_card ON srs_review_logs(card_id, reviewed_at_ms);

CREATE TABLE IF NOT EXISTS citation_edges (
    library_id      TEXT NOT NULL,
    citing_work_key TEXT NOT NULL,
    cited_work_key  TEXT NOT NULL,
    source_api      TEXT NOT NULL,
    PRIMARY KEY (library_id, citing_work_key, cited_work_key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_cite_cited ON citation_edges(library_id, cited_work_key);

CREATE TABLE IF NOT EXISTS review_projects (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    name            TEXT NOT NULL,
    model_preset    TEXT NOT NULL DEFAULT 'elas_ultra_svm',
    created_at_ms   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS review_decisions (
    project_id      TEXT NOT NULL REFERENCES review_projects(id) ON DELETE CASCADE,
    doc_id          TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    decision        INTEGER NOT NULL CHECK (decision IN (-1, 0, 1)),
    predicted_score REAL NOT NULL DEFAULT 0.5,
    decided_at_ms   INTEGER,
    reason          TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (project_id, doc_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_review_queue ON review_decisions(project_id, decision, predicted_score DESC);

CREATE TABLE IF NOT EXISTS audio_recordings (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    blob_blake3     TEXT NOT NULL,
    duration_ms     INTEGER NOT NULL,
    transcript_json TEXT,
    created_at_ms   INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS background_jobs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    priority        INTEGER NOT NULL,
    job_kind        TEXT NOT NULL,
    target_id       TEXT NOT NULL,
    payload_json    TEXT NOT NULL DEFAULT '{}',
    status          TEXT NOT NULL DEFAULT 'queued',
    attempts        INTEGER NOT NULL DEFAULT 0,
    updated_at_ms   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_dequeue ON background_jobs(status, priority ASC, id ASC);

-- An extension op-log whose next op names a document that hasn't arrived waits here: since when,
-- for how many replay passes, and the newest op already applied from it (for honest counts).
CREATE TABLE IF NOT EXISTS sync_holds (
    log_key        TEXT PRIMARY KEY,
    first_held_ms  INTEGER NOT NULL,
    passes         INTEGER NOT NULL,
    applied_upto   TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sync_watermarks (
    device_id       TEXT PRIMARY KEY,
    last_offset     INTEGER NOT NULL DEFAULT 0,
    last_hlc        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS studio_suite_state (
    suite_key       TEXT PRIMARY KEY,
    payload_json    TEXT NOT NULL,
    blake3_hex      TEXT NOT NULL,
    hlc             TEXT NOT NULL DEFAULT '',
    updated_at_ms   INTEGER NOT NULL
) WITHOUT ROWID;
"#;
