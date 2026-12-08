//! Plain file read/write commands for user-chosen paths.

use super::*;

#[tauri::command]
pub(crate) fn write_base64_file(
    output_path: String,
    bytes_base64: String,
) -> Result<usize, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&bytes_base64)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &bytes).map_err(|e| e.to_string())?;
    Ok(bytes.len())
}

#[tauri::command]
pub(crate) fn write_text_file(output_path: String, content: String) -> Result<usize, String> {
    fs::write(&output_path, content.as_bytes()).map_err(|e| e.to_string())?;
    Ok(content.len())
}

#[tauri::command]
pub(crate) fn read_text_file(input_path: String) -> Result<String, String> {
    fs::read_to_string(&input_path).map_err(|e| e.to_string())
}
