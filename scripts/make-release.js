// Prepara todo lo que hay que subir a una Release de GitHub, en release/subir-vX.Y.Z/:
//   Off-Deck-Setup-X.Y.Z.exe + .blockmap + latest.yml  → actualizaciones automáticas (instalador)
//   Off-Deck-Desktop-X.Y.Z.zip                         → copias portables antiguas (transición)
//   NOTAS.md                                           → texto de la Release (sale del CHANGELOG)
// y abre la página de "nueva Release" con la etiqueta y el título ya puestos.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const v = pkg.version, rel = path.join(root, 'release');
const out = path.join(rel, `subir-v${v}`);
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });

const need = [`Off-Deck-Setup-${v}.exe`, `Off-Deck-Setup-${v}.exe.blockmap`, 'latest.yml'];
for (const f of need) {
  const p = path.join(rel, f);
  if (!fs.existsSync(p)) { console.error(`Falta ${f}. Primero ejecuta: npm run dist`); process.exit(1); }
  fs.copyFileSync(p, path.join(out, f));
}

// Zip con el código para quien aún usa la carpeta portable (sin datos personales ni node_modules)
const SKIP = new Set(['node_modules', 'release', 'data', '.git', 'dist']);
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'offdeck-zip-'));
for (const name of fs.readdirSync(root)) if (!SKIP.has(name)) fs.cpSync(path.join(root, name), path.join(stage, name), { recursive: true });
const zip = path.join(out, `Off-Deck-Desktop-${v}.zip`);
const r = process.platform === 'win32'
  ? spawnSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${stage}\\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' })
  : spawnSync('zip', ['-qr', zip, '.'], { cwd: stage, stdio: 'inherit' });
fs.rmSync(stage, { recursive: true, force: true });
if (r.status !== 0) { console.error('No se pudo crear el zip'); process.exit(1); }

// Notas: el apartado de esta versión en CHANGELOG.md
const log = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');   // Windows guarda con CRLF
const m = log.match(new RegExp(`## ${v.replace(/\./g, '\\.')}\\n([\\s\\S]*?)(?=\\n## |$)`));
const notes = m ? m[1].trim() : `Off Deck ${v}`;
fs.writeFileSync(path.join(rel, `NOTAS-v${v}.md`), notes);   // fuera de la carpeta: es el texto de la Release, no un archivo para descargar

const repo = (pkg.build.publish && pkg.build.publish[0]) || {};
const url = `https://github.com/${repo.owner}/${repo.repo}/releases/new?tag=v${v}&title=${encodeURIComponent('Off Deck Desktop ' + v)}`;
console.log(`\nListo. Sube TODO lo que hay en:\n  ${out}\n\nY pega como descripción el contenido de release/NOTAS-v${v}.md.\n${url}\n`);
if (process.platform === 'win32' && !process.env.CI) { spawnSync('explorer.exe', [out]); spawnSync('cmd', ['/c', 'start', '', url]); }
