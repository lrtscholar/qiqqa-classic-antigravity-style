//! Native page OCR (Windows.Media.Ocr on Windows; unavailable elsewhere).

#[cfg_attr(not(target_os = "windows"), allow(unused_imports))]
use super::*;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct NativeOcrWordBox {
    text: String,
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

#[tauri::command]
pub(crate) async fn run_native_page_ocr(
    png_base64: String,
) -> Result<Option<Vec<NativeOcrWordBox>>, String> {
    tauri::async_runtime::spawn_blocking(move || run_native_page_ocr_blocking(&png_base64))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
fn run_native_page_ocr_blocking(png_base64: &str) -> Result<Option<Vec<NativeOcrWordBox>>, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let raw = base64::engine::general_purpose::STANDARD
        .decode(png_base64)
        .map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_png = std::env::temp_dir().join(format!("folio_ocr_{stamp}.png"));
    fs::write(&tmp_png, &raw).map_err(|e| e.to_string())?;

    let ps_script = r#"
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $m = $asTask.MakeGenericMethod($t); $task = $m.Invoke($null, @($op)); $task.Wait(); return $task.Result }
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:FOLIO_OCR_IMG)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$w = [double][Math]::Max(1, $bmp.PixelWidth)
$h = [double][Math]::Max(1, $bmp.PixelHeight)
$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $eng) { Write-Output '[]'; exit 0 }
$res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
$out = New-Object System.Collections.Generic.List[object]
foreach ($line in $res.Lines) {
  foreach ($word in $line.Words) {
    $r = $word.BoundingRect
    $out.Add(@{ text = $word.Text; left = [Math]::Round($r.X / $w, 5); top = [Math]::Round($r.Y / $h, 5); width = [Math]::Round($r.Width / $w, 5); height = [Math]::Round($r.Height / $h, 5) })
  }
}
$stream.Dispose()
ConvertTo-Json -InputObject @($out) -Compress
"#;

    let output = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
        .env("FOLIO_OCR_IMG", &tmp_png)
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let _ = fs::remove_file(&tmp_png);

    let Ok(out) = output else {
        return Ok(None);
    };
    if !out.status.success() {
        return Ok(None);
    };
    let stdout = String::from_utf8_lossy(&out.stdout);
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let parsed: Vec<NativeOcrWordBox> = match serde_json::from_str::<serde_json::Value>(trimmed) {
        Ok(serde_json::Value::Array(arr)) => arr
            .into_iter()
            .filter_map(|v| serde_json::from_value::<NativeOcrWordBox>(v).ok())
            .collect(),
        Ok(obj @ serde_json::Value::Object(_)) => serde_json::from_value::<NativeOcrWordBox>(obj)
            .map(|w| vec![w])
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    Ok(Some(parsed))
}

#[cfg(not(target_os = "windows"))]
fn run_native_page_ocr_blocking(
    _png_base64: &str,
) -> Result<Option<Vec<NativeOcrWordBox>>, String> {
    Ok(None)
}
