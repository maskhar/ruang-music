param(
    [Parameter(Mandatory = $true)][string]$BackupPath,
    [Parameter(Mandatory = $true)][string]$ConfirmRestore
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$backupRoot = [IO.Path]::GetFullPath((Join-Path $projectRoot 'backups'))
$resolved = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $BackupPath -ErrorAction Stop).Path)
if (!$resolved.StartsWith($backupRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Restore hanya menerima folder di dalam backups project development.'
}
if ($ConfirmRestore -cne 'RESTORE DEVELOPMENT DATABASES') {
    throw 'Untuk lanjut, berikan -ConfirmRestore "RESTORE DEVELOPMENT DATABASES".'
}
$container = 'dev-spotify-player'
$volume = docker inspect $container --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Name}}{{end}}{{end}}'
if ($LASTEXITCODE -ne 0 -or $volume -ne 'dev-spotify-player_dev-player-data') {
    throw 'Container atau volume development tidak sesuai; restore dibatalkan.'
}
& (Join-Path $PSScriptRoot 'verify-backup.ps1') -BackupPath $resolved
if ($LASTEXITCODE -ne 0) { throw 'Backup tidak valid; restore dibatalkan.' }
& (Join-Path $PSScriptRoot 'backup.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Snapshot kondisi saat ini gagal; restore dibatalkan.' }
$stopped = $false
try {
    docker stop $container | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Container development gagal dihentikan.' }
    $stopped = $true
    docker cp (Join-Path $resolved '.') "${container}:/app/data/"
    if ($LASTEXITCODE -ne 0) { throw 'Penyalinan database restore gagal.' }
    $databaseFiles = @('player.sqlite', 'identity.sqlite')
    $roomsPath = Join-Path $resolved 'rooms'
    if (Test-Path -LiteralPath $roomsPath -PathType Container) {
        $databaseFiles += @(Get-ChildItem -LiteralPath $roomsPath -File -Filter '*.sqlite' | ForEach-Object { 'rooms/' + $_.Name })
    }
    $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($databaseFiles | ConvertTo-Json -Compress)))
    $cleanup = @'
const fs = require('node:fs');
const path = require('node:path');
const files = JSON.parse(Buffer.from(process.argv[1], 'base64').toString('utf8'));
for (const relative of files) {
  if (!/^(player|identity)\.sqlite$/.test(relative) && !/^rooms\/[a-f0-9-]{36}\.sqlite$/.test(relative)) throw Error('Database tidak valid.');
  for (const suffix of ['-wal','-shm','-journal']) fs.rmSync(path.join('/app/data',relative+suffix),{force:true});
}
'@
    docker run --rm --user 0 -v "${volume}:/app/data" node:24-bookworm-slim node -e $cleanup $encoded
    if ($LASTEXITCODE -ne 0) { throw 'Pembersihan file sementara SQLite gagal.' }
    docker run --rm --user 0 -v "${volume}:/app/data" node:24-bookworm-slim chown -R 1000:1000 /app/data
    if ($LASTEXITCODE -ne 0) { throw 'Perbaikan kepemilikan volume database gagal.' }
} finally {
    if ($stopped) {
        docker start $container | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Database tersalin, tetapi container development gagal dinyalakan.' }
    }
}
$healthy = $false
for ($attempt = 0; $attempt -lt 18; $attempt++) {
    try {
        $response = Invoke-RestMethod -Uri 'http://127.0.0.1:3211/healthz' -TimeoutSec 4
        if ($response.ok -eq $true) { $healthy = $true; break }
    } catch { Start-Sleep -Seconds 5 }
}
if (!$healthy) { throw 'Restore tersalin, tetapi health check dev belum sehat.' }
Write-Output ('Restore development selesai dari: ' + $resolved)
