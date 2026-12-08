//! Legacy `.brain` MS-NRBF brainstorm to JSON Canvas 1.0 conversion.

use super::*;

// ============================================================================
// 8. .brain (MS-NRBF) -> obsidianmd/jsoncanvas 1.0 Converter
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertedBrainstorm {
    pub title: String,
    pub description: String,
    pub canvas: JsonCanvas,
    pub skipped_deleted_nodes: usize,
    pub skipped_deleted_connectors: usize,
}

/// Converts a Classic Qiqqa `.brain` MS-NRBF file directly into an open **`obsidianmd/jsoncanvas` 1.0**
/// document, accurately translating Qiqqa's CentreX/CentreY (`original_left`, `original_top`) to
/// JSONCanvas top-left `(x = cx - w/2, y = cy - h/2)` coordinates and preserving PDF/URL links.
pub fn convert_qiqqa_brain_to_jsoncanvas(brain_bytes: &[u8]) -> Result<ConvertedBrainstorm> {
    let graph = nrbf::parse_nrbf(brain_bytes)?;
    let root = graph
        .root()
        .ok_or_else(|| QiqqaImportError::Nrbf(nrbf::NrbfError::Eof(0)))?;
    let root_dict = graph.extract_dictionary(root);

    let mut title = "Imported Qiqqa Brainstorm".to_string();
    let mut description = String::new();

    if let Some(meta_val) = root_dict.get("BrainstormMetadata") {
        let meta = graph.extract_dictionary(meta_val);
        if let Some(t) = meta.get("Title").and_then(|v| graph.as_str(v))
            && !t.trim().is_empty()
        {
            title = t.trim().to_string();
        }
        if let Some(d) = meta.get("Description").and_then(|v| graph.as_str(v)) {
            description = d.trim().to_string();
        }
    }

    let mut canvas = JsonCanvas::default();
    let mut valid_node_ids = std::collections::HashSet::new();
    let mut skipped_deleted_nodes = 0usize;
    let mut skipped_deleted_connectors = 0usize;

    if let Some(nodes_val) = root_dict.get("NodesV1") {
        for node_obj in graph.extract_list(nodes_val) {
            let nrbf::NrbfValue::Object { fields, .. } = node_obj else {
                continue;
            };
            let deleted = fields
                .get("<Deleted>k__BackingField")
                .or_else(|| fields.get("deleted"))
                .and_then(|v| graph.as_bool(v))
                .unwrap_or(false);
            if deleted {
                skipped_deleted_nodes += 1;
                continue;
            }

            let id = fields
                .get("guid")
                .and_then(|v| graph.extract_guid(v))
                .unwrap_or_else(new_id);
            let cx = fields
                .get("original_left")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(0.0);
            let cy = fields
                .get("original_top")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(0.0);
            let w = fields
                .get("original_width")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(200.0)
                .max(40.0);
            let h = fields
                .get("original_height")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(90.0)
                .max(30.0);

            // Qiqqa stores CentreX / CentreY in `original_left` / `original_top`!
            let top_left_x = cx - (w / 2.0);
            let top_left_y = cy - (h / 2.0);

            let (node_type, text, url, x_folio) =
                match fields.get("node_content").map(|v| graph.resolve(v)) {
                    Some(nrbf::NrbfValue::Object {
                        class_name,
                        fields: cf,
                    }) => {
                        if class_name.contains("PDFDocumentNodeContent") {
                            let fp = cf
                                .get("pdf_document_fingerprint")
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("")
                                .to_string();
                            (
                                CanvasNodeType::Text,
                                Some(format!("Document: {fp}")),
                                None,
                                Some(FolioNodeMeta::Document {
                                    doc_id: fp.clone(),
                                    legacy_fp: Some(fp),
                                }),
                            )
                        } else if class_name.contains("WebsiteNodeContent") {
                            let u = cf
                                .get("url")
                                .or_else(|| cf.get("uri"))
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("https://example.com")
                                .to_string();
                            (CanvasNodeType::Link, None, Some(u), None)
                        } else if class_name.contains("ImageNodeContent") {
                            let path = cf
                                .get("image_path")
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("[Embedded Image]")
                                .to_string();
                            (
                                CanvasNodeType::Text,
                                Some(format!("Image: {path}")),
                                None,
                                None,
                            )
                        } else {
                            // StringNodeContent or generic content node
                            let s = cf
                                .get("text")
                                .or_else(|| cf.get("Text"))
                                .or_else(|| cf.get("content"))
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("")
                                .to_string();
                            (CanvasNodeType::Text, Some(s), None, None)
                        }
                    }
                    Some(nrbf::NrbfValue::String(s)) => {
                        (CanvasNodeType::Text, Some(s.clone()), None, None)
                    }
                    _ => (CanvasNodeType::Text, Some(String::new()), None, None),
                };

            valid_node_ids.insert(id.clone());
            canvas.nodes.push(CanvasNode {
                id,
                node_type,
                x: top_left_x,
                y: top_left_y,
                width: w,
                height: h,
                color: None,
                text,
                file: None,
                subpath: None,
                url,
                label: None,
                x_folio,
            });
        }
    }

    if let Some(conns_val) = root_dict.get("ConnectorsV1") {
        for conn_obj in graph.extract_list(conns_val) {
            let nrbf::NrbfValue::Object { fields, .. } = conn_obj else {
                continue;
            };
            let deleted = fields
                .get("deleted")
                .and_then(|v| graph.as_bool(v))
                .unwrap_or(false);
            if deleted {
                skipped_deleted_connectors += 1;
                continue;
            }
            let Some(from_id) = fields
                .get("guid_node_from")
                .and_then(|v| graph.extract_guid(v))
            else {
                continue;
            };
            let Some(to_id) = fields
                .get("guid_node_to")
                .and_then(|v| graph.extract_guid(v))
            else {
                continue;
            };
            if !valid_node_ids.contains(&from_id) || !valid_node_ids.contains(&to_id) {
                continue;
            }
            let cid = fields
                .get("guid_connector")
                .and_then(|v| graph.extract_guid(v))
                .unwrap_or_else(new_id);
            canvas.edges.push(CanvasEdge {
                id: cid,
                from_node: from_id,
                from_side: None,
                from_end: None,
                to_node: to_id,
                to_side: None,
                to_end: Some(EdgeEndCap::Arrow),
                color: None,
                label: None,
            });
        }
    }

    Ok(ConvertedBrainstorm {
        title,
        description,
        canvas,
        skipped_deleted_nodes,
        skipped_deleted_connectors,
    })
}
