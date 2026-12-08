// Copia la versión de package.json al agente y al panel para que nunca se desincronicen.
// Uso: npm run sync-version   (o automático con: npm version patch|minor|major)
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const targets = [
  ['agent/server.js', /const VERSION = '[^']*'/, `const VERSION = '${version}'`],
  ['panel/app.js', /const PANEL_VERSION = '[^']*'/, `const PANEL_VERSION = '${version}'`],
  ['panel/sw.js', /const CACHE = '[^']*'/, `const CACHE = 'offdeck-${version}'`],
];
for (const [file, re, rep] of targets) {
  const p = path.join(root, file), src = fs.readFileSync(p, 'utf8');
  if (!re.test(src)) { console.error(`No encuentro la versión en ${file}`); process.exit(1); }
  fs.writeFileSync(p, src.replace(re, rep));
  console.log(`${file} → ${version}`);
}
