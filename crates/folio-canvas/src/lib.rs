//! Qiqqa Brainstorm infinite visual canvas upgraded with open **`obsidianmd/jsoncanvas` 1.0**
//! (`.canvas`) import/export compatibility and non-breaking research-graph extension metadata.

use std::collections::HashSet;

use folio_model::EntityId;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum CanvasError {
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("invalid canvas: {0}")]
    Validation(String),
}

pub type Result<T> = std::result::Result<T, CanvasError>;

/// Top-level `obsidianmd/jsoncanvas` 1.0 document (`.canvas`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct JsonCanvas {
    #[serde(default)]
    pub nodes: Vec<CanvasNode>,
    #[serde(default)]
    pub edges: Vec<CanvasEdge>,
}

/// Optional research-studio extension metadata attached cleanly under `x_folio` (ignored by external
/// JSONCanvas viewers while preserving full live PDF/EPUB/Annotation/Theme links in Folio Studio).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FolioNodeMeta {
    Document {
        doc_id: EntityId,
        legacy_fp: Option<String>,
    },
    Annotation {
        doc_id: EntityId,
        anchor_id: EntityId,
    },
    Tag {
        name: String,
    },
    AutoTag {
        name: String,
    },
    Theme {
        topic_id: u32,
        label: String,
    },
    Author {
        name: String,
    },
    Portal {
        portal_id: EntityId,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasNode {
    pub id: String,
    #[serde(rename = "type")]
    pub node_type: CanvasNodeType,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subpath: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_folio: Option<FolioNodeMeta>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CanvasNodeType {
    Text,
    File,
    Link,
    Group,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CanvasSide {
    Top,
    Right,
    Bottom,
    Left,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EdgeEndCap {
    None,
    Arrow,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasEdge {
    pub id: String,
    pub from_node: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_side: Option<CanvasSide>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_end: Option<EdgeEndCap>,
    pub to_node: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_side: Option<CanvasSide>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_end: Option<EdgeEndCap>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

impl JsonCanvas {
    pub fn from_json(raw: &str) -> Result<Self> {
        let canvas: Self = serde_json::from_str(raw)?;
        canvas.validate()?;
        Ok(canvas)
    }

    pub fn to_pretty_json(&self) -> Result<String> {
        Ok(serde_json::to_string_pretty(self)?)
    }

    pub fn validate(&self) -> Result<()> {
        let mut ids = HashSet::with_capacity(self.nodes.len());
        for n in &self.nodes {
            if !ids.insert(&n.id) {
                return Err(CanvasError::Validation(format!(
                    "duplicate node id '{}'",
                    n.id
                )));
            }
        }
        for e in &self.edges {
            if !ids.contains(&e.from_node) || !ids.contains(&e.to_node) {
                return Err(CanvasError::Validation(format!(
                    "edge '{}' references missing node ({} -> {})",
                    e.id, e.from_node, e.to_node
                )));
            }
        }
        Ok(())
    }

    /// Creates a new research-linked document card on the infinite canvas.
    pub fn add_document_node(
        &mut self,
        doc_id: EntityId,
        title: &str,
        x: f64,
        y: f64,
        legacy_fp: Option<String>,
    ) -> String {
        let id = folio_model::new_id();
        self.nodes.push(CanvasNode {
            id: id.clone(),
            node_type: CanvasNodeType::Text,
            x,
            y,
            width: 280.0,
            height: 120.0,
            color: Some("4".into()),
            text: Some(format!("### {title}")),
            file: None,
            subpath: None,
            url: None,
            label: None,
            x_folio: Some(FolioNodeMeta::Document { doc_id, legacy_fp }),
        });
        id
    }

    pub fn connect(&mut self, from_node: &str, to_node: &str, label: Option<String>) -> String {
        let id = folio_model::new_id();
        self.edges.push(CanvasEdge {
            id: id.clone(),
            from_node: from_node.to_string(),
            from_side: Some(CanvasSide::Right),
            from_end: Some(EdgeEndCap::None),
            to_node: to_node.to_string(),
            to_side: Some(CanvasSide::Left),
            to_end: Some(EdgeEndCap::Arrow),
            color: None,
            label,
        });
        id
    }

    /// Viewport spatial filter for rendering large Brainstorm boards smoothly.
    pub fn nodes_in_viewport(&self, vx: f64, vy: f64, vw: f64, vh: f64) -> Vec<&CanvasNode> {
        self.nodes
            .iter()
            .filter(|n| {
                n.x + n.width >= vx && n.x <= vx + vw && n.y + n.height >= vy && n.y <= vy + vh
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jsoncanvas_roundtrip_and_validation() {
        let mut c = JsonCanvas::default();
        let n1 = c.add_document_node("doc1".into(), "Active Recall Paper", 0.0, 0.0, None);
        let n2 = c.add_document_node("doc2".into(), "FSRS-7 Algorithm", 400.0, 50.0, None);
        c.connect(&n1, &n2, Some("extends".into()));

        let json = c.to_pretty_json().unwrap();
        let parsed = JsonCanvas::from_json(&json).unwrap();
        assert_eq!(parsed.nodes.len(), 2);
        assert_eq!(parsed.edges.len(), 1);
        assert_eq!(
            parsed.nodes_in_viewport(-50.0, -50.0, 350.0, 300.0).len(),
            1
        );
    }
}
