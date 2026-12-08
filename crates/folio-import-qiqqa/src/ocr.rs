//! Legacy Qiqqa OCR `WordList` v3 reader and page-count sanitising.

use super::*;

// ============================================================================
// 6. OCR WordList v3 Reader (Double-Newline, First ':', Fake-Word Filter)
// ============================================================================

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OcrWord {
    pub text: String,
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// Parses a Classic Qiqqa OCR `WordList` v3 text file (`ocr/<XX>/<fp>.text.<page>.txt`),
/// skipping `*QiqqaOCRFailedFakedWord.{0,1,2}*` sentinels and splitting strictly on the FIRST `:`.
pub fn parse_qiqqa_wordlist_v3(raw: &str) -> Vec<OcrWord> {
    let mut words = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        // Format: `left,top,width,height:word_text_which_may_contain:colons`
        let Some((coords, word_text)) = trimmed.split_once(':') else {
            continue;
        };
        let wtext = word_text.trim();
        if wtext.is_empty()
            || wtext.contains("QiqqaOCRFailedFakedWord")
            || wtext == "*QiqqaOCRFailedFakedWord*"
        {
            continue;
        }
        let nums: Vec<f64> = coords
            .split(',')
            .filter_map(|p| p.trim().parse::<f64>().ok())
            .collect();
        if nums.len() >= 4 {
            words.push(OcrWord {
                text: wtext.to_string(),
                left: nums[0],
                top: nums[1],
                width: nums[2],
                height: nums[3],
            });
        }
    }
    words
}

/// Parses Qiqqa's `pagecount` sentinel: negative values `-10..-1` represent OCR failure states, not page counts!
pub fn sanitize_qiqqa_page_count(raw_count: i64) -> (u32, OcrStatus) {
    if raw_count < 0 {
        (0, OcrStatus::Failed)
    } else if raw_count == 0 {
        (0, OcrStatus::None)
    } else {
        (raw_count as u32, OcrStatus::Embedded)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wordlist_skips_comments_short_coordinates_and_blank_words() {
        let words = parse_qiqqa_wordlist_v3(
            "# header\n1,2,3:short\n0.1,0.2,0.3,0.4:   \n0.1,0.2,0.3,0.4:ok\n",
        );
        assert_eq!(words.len(), 1);
        assert_eq!(words[0].text, "ok");
        assert_eq!(words[0].height, 0.4);
    }

    #[test]
    fn page_count_sentinels_map_to_ocr_status() {
        assert_eq!(sanitize_qiqqa_page_count(-3), (0, OcrStatus::Failed));
        assert_eq!(sanitize_qiqqa_page_count(0), (0, OcrStatus::None));
        assert_eq!(sanitize_qiqqa_page_count(12), (12, OcrStatus::Embedded));
    }
}
