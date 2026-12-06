param([Parameter(Mandatory = $true)][string]$BackupPath)
$ErrorActionPreference = 'Stop'
$resolved = (Resolve-Path -LiteralPath $BackupPath -ErrorAction Stop).Path
if (!(Test-Path -LiteralPath (Join-Path $resolved 'player.sqlite') -PathType Leaf) -or !(Test-Path -LiteralPath (Join-Path $resolved 'identity.sqlite') -PathType Leaf)) {
    throw 'Backup tidak lengkap: player.sqlite dan identity.sqlite wajib tersedia.'
}
$code = @'
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const root = process.argv[1];
const files = ['player.sqlite', 'identity.sqlite'];
const rooms = path.join(root, 'rooms');
if (fs.existsSync(rooms)) {
  for (const name of fs.readdirSync(rooms)) {
    if (!/^[a-f0-9-]{36}\.sqlite$/.test(name)) throw new Error('Nama database ruang tidak valid: ' + name);
    files.push(path.join('rooms', name));
  }
}
for (const name of files) {
  const filename = path.join(root, name);
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    const result = db.prepare('PRAGMA integrity_check').get();
    if (Object.values(result)[0] !== 'ok') throw new Error('Integritas SQLite gagal: ' + name);
    console.log('OK ' + name);
  } finally { db.close(); }
}
'@
node -e $code $resolved
if ($LASTEXITCODE -ne 0) { throw 'Verifikasi backup gagal.' }
