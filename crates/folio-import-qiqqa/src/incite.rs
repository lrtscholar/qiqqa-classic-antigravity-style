//! Legacy InCite Word `MERGEFIELD` cluster parsing and .docx migration.

use super::*;

// ============================================================================
// 7. Legacy InCite Word MERGEFIELD Parser
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InCiteReference {
    pub reference_key: String,
    pub library_hint: String,
    pub attributes: HashMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InCiteCluster {
    pub rtf_hash: String,
    pub cluster_id: String,
    pub references: Vec<InCiteReference>,
}

/// Parses Classic Qiqqa InCite Word `MERGEFIELD` instructions:
/// `MERGEFIELD .wWw.<rtf_hash>.wWw.QIQQA_CLUSTER.oOo.<cluster_id>[.oOo.<ref_key>.oOo.<lib_hint>[.xXx.<k>.xXx.<v>]*]*.oOo.`
pub fn parse_incite_mergefield(field_code: &str) -> Option<InCiteCluster> {
    let idx = field_code.find(".wWw.")?;
    let body = &field_code[idx + 5..];
    let (rtf_hash, rest) = body.split_once(".wWw.")?;
    let after_marker = rest.strip_prefix("QIQQA_CLUSTER.oOo.")?;
    let tokens: Vec<&str> = after_marker
        .split(".oOo.")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if tokens.is_empty() {
        return None;
    }
    let cluster_id = tokens[0].to_string();
    let mut references = Vec::new();
    let mut i = 1;
    while i + 1 < tokens.len() {
        let ref_key = tokens[i].to_string();
        let lib_and_attrs = tokens[i + 1];
        let mut attr_parts = lib_and_attrs.split(".xXx.");
        let library_hint = attr_parts.next().unwrap_or("").to_string();
        let mut attributes = HashMap::new();
        let rest_attrs: Vec<&str> = attr_parts.collect();
        let mut a = 0;
        while a + 1 < rest_attrs.len() {
            attributes.insert(rest_attrs[a].to_string(), rest_attrs[a + 1].to_string());
            a += 2;
        }
        references.push(InCiteReference {
            reference_key: ref_key,
            library_hint,
            attributes,
        });
        i += 2;
    }
    Some(InCiteCluster {
        rtf_hash: rtf_hash.to_string(),
        cluster_id,
        references,
    })
}

/// Summary of migrating a legacy Microsoft Word `.docx` containing Classic Qiqqa InCite
/// `MERGEFIELD .wWw.<hash>.wWw.QIQQA_CLUSTER.oOo....` instructions into portable `[@citekey]` markers.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DocxInCiteMigrationReport {
    pub clusters_migrated: usize,
    pub references_mapped: usize,
    pub unmapped_fingerprints: Vec<String>,
}

/// Rewrites Classic Qiqqa InCite `MERGEFIELD ...QIQQA_CLUSTER...` Word instructions inside
/// `word/document.xml` into portable `[@citekey]` / `[@citekey, p. X]` citations ready for Folio
/// Studio's Hayagriva CSL engine, preserving all other OOXML archive entries verbatim.
pub fn migrate_legacy_qiqqa_docx(
    docx_bytes: &[u8],
    fingerprint_to_citekey: &HashMap<String, String>,
) -> Result<(Vec<u8>, DocxInCiteMigrationReport)> {
    use std::io::{Cursor, Read, Write};

    let mut zin = zip::ZipArchive::new(Cursor::new(docx_bytes)).map_err(|e| {
        QiqqaImportError::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            e.to_string(),
        ))
    })?;
    let mut out_buf = Cursor::new(Vec::new());
    let mut report = DocxInCiteMigrationReport::default();

    {
        let mut zout = zip::ZipWriter::new(&mut out_buf);
        let opts = zip::write::SimpleFileOptions::default();

        for i in 0..zin.len() {
            let mut file = zin
                .by_index(i)
                .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?;
            let name = file
                .name()
                .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?
                .into_owned();
            let mut data = Vec::new();
            file.read_to_end(&mut data)?;

            if name == "word/document.xml" {
                let xml = String::from_utf8_lossy(&data).into_owned();
                let mut rebuilt = String::with_capacity(xml.len());
                let mut cursor = 0usize;
                while let Some(rel) = xml[cursor..].find("MERGEFIELD") {
                    let start = cursor + rel;
                    rebuilt.push_str(&xml[cursor..start]);
                    // Scan until closing XML tag '<' (Word stores instruction text inside `<w:instrText>...`)
                    let end = xml[start..]
                        .find('<')
                        .map(|off| start + off)
                        .unwrap_or(xml.len());
                    let field_code = &xml[start..end];
                    if let Some(cluster) = parse_incite_mergefield(field_code) {
                        report.clusters_migrated += 1;
                        let mut parts = Vec::new();
                        for r in &cluster.references {
                            if let Some(ck) = fingerprint_to_citekey.get(&r.reference_key) {
                                report.references_mapped += 1;
                                if let Some(loc) = r
                                    .attributes
                                    .get("PAGES")
                                    .or_else(|| r.attributes.get("SUFFIX"))
                                {
                                    parts.push(format!("@{ck}, {loc}"));
                                } else {
                                    parts.push(format!("@{ck}"));
                                }
                            } else {
                                report.unmapped_fingerprints.push(r.reference_key.clone());
                                parts.push(format!("@qiqqa_{}", r.reference_key));
                            }
                        }
                        rebuilt.push('[');
                        rebuilt.push_str(&parts.join("; "));
                        rebuilt.push(']');
                    } else {
                        rebuilt.push_str(field_code);
                    }
                    cursor = end;
                }
                rebuilt.push_str(&xml[cursor..]);
                data = rebuilt.into_bytes();
            }

            zout.start_file(name, opts)
                .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?;
            zout.write_all(&data)?;
        }
        zout.finish()
            .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?;
    }

    Ok((out_buf.into_inner(), report))
}
