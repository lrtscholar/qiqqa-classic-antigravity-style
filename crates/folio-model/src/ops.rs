//! The op-log: entries and the operations they carry.

use super::*;

/// Append-only cloud-folder-safe CRDT operation log entry.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpLogEntry {
    pub hlc: HlcTimestamp,
    pub library_id: EntityId,
    pub payload: OpPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum OpPayload {
    UpsertDocument(Box<Document>),
    SoftDeleteDocument {
        doc_id: EntityId,
    },
    AddTag {
        doc_id: EntityId,
        name: String,
        kind: TagKind,
        score: f32,
    },
    /// Extension op (written to the `opsx-` log, see [`OpPayload::is_extension`]).
    RemoveTag {
        doc_id: EntityId,
        name: String,
    },
    UpsertAnchor(Box<Anchor>),
    UpsertAnnotation(Box<Annotation>),
    UpsertPortal(Box<Portal>),
    UpsertNote(Box<Note>),
    UpsertCanvas(Box<CanvasRecord>),
    UpsertGraphEdge(Box<GraphEdge>),
    UpsertSrsCard(Box<SrsCard>),
    RecordReviewLog(Box<SrsReviewLog>),
    UpsertCitationEdge(Box<CitationEdge>),
    RecordScreeningDecision(Box<ReviewDecision>),
    /// Extension op: an ink notebook's record (title, template, attached document).
    UpsertInkNotebook(Box<InkNotebook>),
    /// Extension op: a collection's record (name, parent, order, trash state). Last writer wins
    /// by HLC per collection.
    UpsertCollection(Box<Collection>),
    /// Extension op: puts a document in a collection (`present`) or takes it out. Last writer
    /// wins by HLC per (collection, document).
    SetCollectionMembership {
        collection_id: EntityId,
        doc_id: EntityId,
        present: bool,
    },
    /// Extension op: a two-way "related" link between two documents (order does not matter).
    /// Last writer wins by HLC per pair.
    SetItemRelation {
        doc_a: EntityId,
        doc_b: EntityId,
        present: bool,
    },
    /// Extension op: removes a trashed document for good ("Delete permanently", "Empty trash").
    PurgeDocument {
        doc_id: EntityId,
    },
    /// Extension op: removes a trashed collection (and its memberships) for good.
    PurgeCollection {
        collection_id: EntityId,
        /// Older writers also emitted purges for live descendants, which were skipped locally.
        /// Only a sender that checked the collection is in the trash can retire an unseen ID.
        #[serde(default)]
        confirmed_trashed: bool,
    },
    /// Extension op: an extra attachment's record (title, file, link, highlights, trash state).
    /// Last writer wins by HLC per attachment.
    UpsertAttachment(Box<Attachment>),
    /// Extension op: deletes an attachment record for good.
    PurgeAttachment {
        attachment_id: EntityId,
    },
    /// Extension op: puts a mark on (`present`) or takes it off one library key, last writer
    /// wins by HLC per (library, mark, key), so marks made on two devices at once all survive.
    /// Marks: [`LIBRARY_MARK_MY_PUBLICATION`] (key: a document id) and
    /// [`LIBRARY_MARK_NOT_DUPLICATE`] (key: two document ids, sorted, joined by `|`).
    SetLibraryMark {
        mark: String,
        key: String,
        present: bool,
    },
    /// Any op this build does not know (written by a newer build). Decoding it never fails, so
    /// replay skips it instead of stopping; it is never written.
    #[serde(other)]
    Unknown,
}

impl OpPayload {
    /// Ops added after v1.1. Builds up to v1.1 can't decode them, so they go to a separate
    /// `opsx-<device>.zlog` log that those builds never read; v1.0/v1.1 peers keep syncing the
    /// rest and simply don't see these changes.
    pub fn is_extension(&self) -> bool {
        matches!(
            self,
            Self::RemoveTag { .. }
                | Self::UpsertInkNotebook(_)
                | Self::UpsertCollection(_)
                | Self::SetCollectionMembership { .. }
                | Self::SetItemRelation { .. }
                | Self::PurgeDocument { .. }
                | Self::PurgeCollection { .. }
                | Self::UpsertAttachment(_)
                | Self::PurgeAttachment { .. }
                | Self::SetLibraryMark { .. }
                | Self::Unknown
        )
    }
}
