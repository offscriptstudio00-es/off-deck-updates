'use strict';
// Actualizador de Off Deck.
//  · Instalado con el .exe (NSIS): electron-updater. Descarga el instalador nuevo desde GitHub Releases,
//    comprueba su huella sha512 (latest.yml) y lo instala al cerrar. Funciona en Archivos de programa.
//  · Copia portable (carpeta + .bat): método antiguo con el zip, para no dejar a nadie atrás.
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const CURRENT_VERSION = require('../package.json').version;
const APP_ROOT = path.resolve(__dirname, '..');
const DEFAULT_REPO = 'offscriptstudio00-es/off-deck-updates';
let USER_DATA = path.join(os.homedir(), 'AppData', 'Roaming', 'off-deck-data');
let SETTINGS_FILE = path.join(USER_DATA, 'display-settings.json');
function setDataDir(dir) { USER_DATA = dir; SETTINGS_FILE = path.join(dir, 'display-settings.json'); }

function readSettings() { try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return {}; } }
function writeSettings(patch) {
  fs.mkdirSync(USER_DATA, { recursive: true });
  const next = { ...readSettings(), ...patch };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}
function getRepo() { const s = readSettings(); return String(s.updateRepo == null ? DEFAULT_REPO : s.updateRepo).trim(); }

// ¿Está instalado con el instalador? (electron-builder deja app-update.yml junto a los recursos)
let autoUpdater = null;
function installerUpdater() {
  if (autoUpdater !== null) return autoUpdater || null;
  autoUpdater = false;
  try {
    const { app } = require('electron');
    if (!app.isPackaged || !fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return null;
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;      // si se descargó y cierras Off Deck, se instala igualmente
    autoUpdater.allowPrerelease = false;
    autoUpdater.logger = { info() {}, warn() {}, debug() {}, error: e => { try { fs.appendFileSync(path.join(USER_DATA, 'update-error.log'), `${new Date().toISOString()} ${e && e.stack || e}\n`); } catch {} } };
  } catch { autoUpdater = false; }
  return autoUpdater || null;
}
const mode = () => installerUpdater() ? 'installer' : 'portable';

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'OffDeck-Updater', 'Accept': 'application/vnd.github+json', ...options.headers } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(request(res.headers.location, options));
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Respuesta HTTP ${res.statusCode}`)); }
      resolve(res);
    });
    req.setTimeout(30000, () => req.destroy(new Error('Tiempo de espera agotado')));
    req.on('error', reject);
  });
}
function compareVersions(a, b) {
  const pa = String(a).replace(/^v/i, '').split('.').map(Number);
  const pb = String(b).replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x - y; }
  return 0;
}
const notesText = n => Array.isArray(n) ? n.map(x => x.note || '').join('\n\n') : String(n || '');

async function check() {
  const repo = getRepo();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { configured: false, currentVersion: CURRENT_VERSION, message: 'Configura el repositorio de actualizaciones de Off Deck.' };
  const au = installerUpdater();
  if (au) {
    const [owner, name] = repo.split('/');
    au.setFeedURL({ provider: 'github', owner, repo: name, releaseType: 'release' });
    const r = await au.checkForUpdates();
    const info = r && r.updateInfo;
    if (!info) throw new Error('No se encontró información de versiones.');
    return {
      configured: true, mode: 'installer', currentVersion: CURRENT_VERSION, latestVersion: info.version,
      updateAvailable: compareVersions(info.version, CURRENT_VERSION) > 0,
      name: info.releaseName || `Off Deck ${info.version}`, notes: notesText(info.releaseNotes).replace(/<[^>]+>/g, '').slice(0, 12000),
      publishedAt: info.releaseDate || null,
    };
  }
  // Portable: busca el zip en la última Release
  const res = await request(`https://api.github.com/repos/${repo}/releases/latest`);
  let raw = ''; for await (const chunk of res) raw += chunk;
  const release = JSON.parse(raw);
  if (!release || !release.tag_name) throw new Error('El repositorio no tiene una versión publicada como Release.');
  const version = String(release.tag_name).replace(/^v/i, '');
  const zip = (release.assets || []).find(a => a.name === `Off-Deck-Desktop-${version}.zip`);
  const exe = (release.assets || []).find(a => /^Off-Deck-Setup-.*\.exe$/i.test(a.name));
  return {
    configured: true, mode: 'portable', currentVersion: CURRENT_VERSION, latestVersion: version,
    updateAvailable: compareVersions(version, CURRENT_VERSION) > 0,
    name: release.name || `Off Deck ${version}`, notes: String(release.body || '').slice(0, 12000), publishedAt: release.published_at || null,
    downloadUrl: zip ? zip.browser_download_url : null, size: zip ? zip.size : null,
    installerUrl: exe ? exe.browser_download_url : null, releaseUrl: release.html_url,
  };
}

// hooks.progress(percent) y hooks.beforeQuit() los pone main.js
async function install(updateInfo, hooks = {}) {
  const au = installerUpdater();
  if (au) {
    const onProgress = p => hooks.progress && hooks.progress(Math.round(p.percent || 0));
    au.on('download-progress', onProgress);
    try { await au.downloadUpdate(); } finally { au.removeListener('download-progress', onProgress); }
    hooks.installing && hooks.installing();
    setTimeout(() => { hooks.beforeQuit && hooks.beforeQuit(); au.quitAndInstall(true, true); }, 1500);
    return { accepted: true, quits: true, message: 'Actualización descargada y verificada. Off Deck se cerrará, se instalará la versión nueva y volverá a abrirse.' };
  }
  if (!updateInfo || !updateInfo.downloadUrl) {
    if (updateInfo && updateInfo.installerUrl) return { accepted: false, openUrl: updateInfo.installerUrl, message: 'Esta versión se instala con el instalador. Se está descargando: ábrelo cuando termine. A partir de ahí Off Deck se actualizará solo.' };
    throw new Error('La Release no contiene ni el zip ni el instalador.');
  }
  if (!/^https:\/\/github\.com\//i.test(updateInfo.downloadUrl)) throw new Error('Enlace de actualización no válido.');
  if (process.platform !== 'win32') throw new Error('El actualizador integrado está disponible en Windows.');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'offdeck-update-'));
  const zipPath = path.join(tempDir, 'update.zip');
  const res = await request(updateInfo.downloadUrl);
  const total = +res.headers['content-length'] || updateInfo.size || 0; let got = 0, lastPct = -1;
  res.on('data', c => { got += c.length; const pct = total ? Math.min(100, Math.round(got * 100 / total)) : 0; if (pct !== lastPct) { lastPct = pct; hooks.progress && hooks.progress(pct); } });
  await new Promise((resolve, reject) => { const out = fs.createWriteStream(zipPath); res.pipe(out); out.on('finish', resolve); out.on('error', reject); });
  if (updateInfo.size && fs.statSync(zipPath).size !== updateInfo.size) throw new Error('La descarga está incompleta. Inténtalo de nuevo.');
  const scriptPath = path.join(tempDir, 'apply-update.ps1');
  const batPath = path.join(APP_ROOT, 'Abrir Off Deck Desktop.bat');
  const ps = `param([string]$Zip,[string]$Target,[string]$Temp,[int]$ParentPid,[string]$Launch)
$ErrorActionPreference = 'Stop'
try {
  try { Wait-Process -Id $ParentPid -Timeout 90 -ErrorAction SilentlyContinue } catch {}
  $extract = Join-Path $Temp 'extracted'; New-Item -ItemType Directory -Force -Path $extract | Out-Null
  Expand-Archive -LiteralPath $Zip -DestinationPath $extract -Force
  $items = Get-ChildItem -LiteralPath $extract
  foreach ($item in $items) {
    if ($item.Name -eq 'data' -or $item.Name -eq 'node_modules') { continue }
    Copy-Item -LiteralPath $item.FullName -Destination $Target -Recurse -Force
  }
  Start-Process -FilePath $Launch -WorkingDirectory $Target
  Remove-Item -LiteralPath $Temp -Recurse -Force -ErrorAction SilentlyContinue
} catch {
  Add-Content -LiteralPath (Join-Path $env:APPDATA 'off-deck-data\\update-error.log') -Value ((Get-Date).ToString('s') + ' ' + $_.Exception.Message)
  Start-Process -FilePath $Launch -WorkingDirectory $Target
}`;
  fs.writeFileSync(scriptPath, ps, 'utf8');
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Zip', zipPath, '-Target', APP_ROOT, '-Temp', tempDir, '-ParentPid', String(process.pid), '-Launch', batPath], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  hooks.installing && hooks.installing();
  return { accepted: true, quits: false, message: 'La actualización se aplicará al cerrar Off Deck. La aplicación se volverá a abrir automáticamente.' };
}
module.exports = { check, install, getRepo, mode, setRepo: repo => writeSettings({ updateRepo: String(repo || '').trim() }), setDataDir, CURRENT_VERSION, DEFAULT_REPO };
