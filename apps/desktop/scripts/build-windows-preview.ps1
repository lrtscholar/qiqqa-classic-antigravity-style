# Build a standalone, unsigned x64 preview. Run npm ci first.
# The preview uses a separate Tauri identity and library under LOCALAPPDATA.
[CmdletBinding()]
param(
    [string] $TargetDirectory = (Join-Path $PSScriptRoot '..\..\..\target\windows-preview'),
    [switch] $Offline
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT' -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'Use an x64 Windows shell with the MSVC Rust toolchain.'
}
$previewConfig = Join-Path $PSScriptRoot 'research-preview.json'
$target = [IO.Path]::GetFullPath($TargetDirectory)
$oldTarget = $env:CARGO_TARGET_DIR
$oldConfig = $env:TAURI_CONFIG
Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
try {
    $env:CARGO_TARGET_DIR = $target
    $env:TAURI_CONFIG = (Get-Content -Raw -LiteralPath $previewConfig | ConvertFrom-Json | ConvertTo-Json -Depth 12 -Compress)
    # npm run build first checks the entire frontend with tsc.
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }

    $options = @('build', '--release', '--manifest-path', 'src-tauri\Cargo.toml', '--features', 'tauri/custom-protocol')
    if ($Offline) { $options += '--offline' }
    & cargo @options
    if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed.' }

    # Refuse a stale frontend, debug URL or production profile before copying.
    $binary = Join-Path $target 'release\folio-desktop.exe'
    @'
const fs = require('node:fs');
const file = fs.readFileSync(process.argv[2]);
const html = fs.readFileSync('dist/index.html', 'utf8');
const assets = [...html.matchAll(/assets\/([a-zA-Z0-9_.-]+\.(?:js|css))/g)].map((match) => match[1]);
const config = JSON.parse(process.env.TAURI_CONFIG);
const required = [config.identifier, config.app.windows[0].title, ...assets];
const forbidden = ['org.foliostudio.desktop', 'http://localhost:5173', 'qa-only.js'];
if (file.toString('ascii', 0, 2) !== 'MZ' || file.readUInt16LE(file.readUInt32LE(60) + 4) !== 0x8664 ||
    assets.length < 2 || required.some(item => !file.includes(item)) || forbidden.some(item => file.includes(item))) {
  throw Error('Unexpected architecture, profile or embedded assets.');
}
'@ | & node - $binary
    if ($LASTEXITCODE -ne 0) { throw 'The preview could not be verified.' }
    if ((Get-Item -LiteralPath $binary).VersionInfo.ProductName -ne 'Folio Studio Research Preview') {
        throw 'The executable is missing its Research Preview identity.'
    }
    $name = 'Folio Studio Preview.exe'
    $output = Join-Path $target $name
    Copy-Item -LiteralPath $binary -Destination $output
    $digest = (Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash
    if ($digest -ne (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash) { throw 'Copy failed verification.' }
    [IO.File]::WriteAllText($output + '.sha256', "$digest  $name" + [Environment]::NewLine)
    Write-Output $output
    Write-Output "SHA256 $digest"
} finally {
    $env:CARGO_TARGET_DIR = $oldTarget
    $env:TAURI_CONFIG = $oldConfig
    Pop-Location
}
