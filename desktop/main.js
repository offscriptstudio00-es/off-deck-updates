'use strict';
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, shell, utilityProcess, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const updater = require('./updater');

const APP_ROOT = app.getAppPath();
const AGENT_FILE = path.join(APP_ROOT, 'agent', 'server.js');
const PANEL_URL = 'http://127.0.0.1:7420/';
const USER_DATA = path.join(app.getPath('userData'), 'off-deck-data');
let agentProcess = null;
let managerWindow = null;
let editorWindow = null;
let offiWindow = null;
let offiRoamTimer = null;
let offiMoveTimer = null;
let offiMode = 'offdeck';
let offiVisible = true;
let offiPet = 'robot';
let tray = null;
const displayWindows = new Map();
const removedDisplayIds = new Set();
let quitting = false;
const DISPLAY_SETTINGS = path.join(USER_DATA, 'display-settings.json');
const AGENT_LOG = path.join(USER_DATA, 'agent.log');
updater.setDataDir(USER_DATA);
const MOUSE_LOCK_SCRIPT = path.join(APP_ROOT, 'desktop', 'mouse-lock.ps1');
const MOUSE_LOCK_STOP = path.join(USER_DATA, 'mouse-lock.stop');
let mouseLockProcess = null;
let mouseLockEnabled = false;
function logAgent(message) { try { fs.appendFileSync(AGENT_LOG, `[${new Date().toISOString()}] ${message}\n`); } catch {} }
function readDisplaySettings() { try { return { remembered: [], mouseLockEnabled: false, offiMode: 'offdeck', offiPet: 'robot', ...JSON.parse(fs.readFileSync(DISPLAY_SETTINGS, 'utf8')) }; } catch { return { remembered: [], mouseLockEnabled: false, offiMode: 'offdeck', offiPet: 'robot' }; } }
function writeDisplaySettings(patch = {}) { const current = readDisplaySettings(); const next = { ...current, ...patch }; fs.writeFileSync(DISPLAY_SETTINGS, JSON.stringify(next, null, 2)); return next; }
function displayProfile(id) { const d = screen.getAllDisplays().find(x => String(x.id) === String(id)); return d ? { id: String(id), label: d.label || '', width: d.size.width, height: d.size.height, primary: d.id === screen.getPrimaryDisplay().id } : { id: String(id) }; }
function rememberDisplay(id) { const s = readDisplaySettings(); const remembered = [...new Set([...(s.remembered || []).map(String), String(id)])]; const targets = (s.targets || []).filter(t => String(t.id) !== String(id)); targets.push(displayProfile(id)); writeDisplaySettings({ remembered, targets }); }
function forgetDisplay(id) { const s = readDisplaySettings(); writeDisplaySettings({ remembered: (s.remembered || []).filter(x => String(x) !== String(id)), targets: (s.targets || []).filter(t => String(t.id) !== String(id)) }); }
function updateRememberedDisplay(oldId, newId) { const s = readDisplaySettings(); const targets = (s.targets || []).filter(t => String(t.id) !== String(oldId)); targets.push(displayProfile(newId)); const remembered = [...new Set([...(s.remembered || []).filter(x => String(x) !== String(oldId)).map(String), String(newId)])]; writeDisplaySettings({ remembered, targets }); }
function restoreRememberedDisplays() {
  const settings = readDisplaySettings();
  const displays = screen.getAllDisplays();
  const targets = Array.isArray(settings.targets) ? settings.targets : (settings.remembered || []).map(id => ({ id }));
  for (const target of targets) {
    let display = displays.find(d => String(d.id) === String(target.id));
    if (!display && target.label && target.width && target.height) {
      const matches = displays.filter(d => (d.label || '') === target.label && d.size.width === target.width && d.size.height === target.height);
      if (matches.length === 1) display = matches[0];
    }
    if (display) { try { if (String(display.id) !== String(target.id)) updateRememberedDisplay(target.id, display.id); createDisplayWindow(String(display.id)); } catch (e) { logAgent(`No se pudo restaurar pantalla ${display.id}: ${e.message}`); } }
  }
}
function startMouseLock() {
  if (process.platform !== 'win32' || mouseLockProcess || !mouseLockEnabled) return;
  const primaryId = String(screen.getPrimaryDisplay().id);
  const hasAuxiliary = [...displayWindows.keys()].some(id => id !== primaryId);
  if (!hasAuxiliary) return;
  if (!fs.existsSync(MOUSE_LOCK_SCRIPT)) { logAgent('No se encuentra el script de bloqueo del ratón.'); return; }
  const ps = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe';
  try { fs.rmSync(MOUSE_LOCK_STOP, { force: true }); } catch {}
  mouseLockProcess = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', MOUSE_LOCK_SCRIPT, '-ParentPid', String(process.pid), '-StopFile', MOUSE_LOCK_STOP], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  mouseLockProcess.stderr?.on('data', b => logAgent(`Mouse lock: ${String(b).trimEnd()}`));
  mouseLockProcess.on('error', e => { logAgent(`No se pudo activar el bloqueo del ratón: ${e.message}`); mouseLockProcess = null; });
  mouseLockProcess.on('exit', code => { logAgent(`Bloqueo del ratón finalizado (${code}).`); mouseLockProcess = null; if (mouseLockEnabled && !quitting) startMouseLock(); });
  logAgent('Bloqueo del ratón solicitado: cursor confinado a la pantalla principal.');
}
function stopMouseLock() {
  if (mouseLockProcess) { try { fs.writeFileSync(MOUSE_LOCK_STOP, 'stop'); } catch { try { mouseLockProcess.kill(); } catch {} } }
}
function refreshMouseLock() { if (mouseLockEnabled) { stopMouseLock(); startMouseLock(); } else stopMouseLock(); }

function ensureUserData() {
  fs.mkdirSync(USER_DATA, { recursive: true });
  const seed = path.join(APP_ROOT, 'data');
  for (const name of ['layout.json', 'tft.json', 'tft-dd-champion.json', 'tft-dd-item.json', 'tft-dd-trait.json', 'tft-raw-latest.json', 'tft-raw-pbe.json']) {
    const from = path.join(seed, name), to = path.join(USER_DATA, name);
    if (!fs.existsSync(to) && fs.existsSync(from)) fs.copyFileSync(from, to);
  }
  for (const dir of ['icons', 'images']) {
    const from = path.join(seed, dir), to = path.join(USER_DATA, dir);
    if (!fs.existsSync(to) && fs.existsSync(from)) fs.cpSync(from, to, { recursive: true });
  }
}
function request(url, timeout = 1200) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, res => { let data=''; res.setEncoding('utf8'); res.on('data', c => data += c); res.on('end', () => resolve({ status: res.statusCode, data })); });
    req.setTimeout(timeout, () => req.destroy(new Error('timeout'))); req.on('error', reject);
  });
}
function postAgent(pathname, body) {
  return new Promise(resolve => {
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request({ hostname: '127.0.0.1', port: 7420, path: pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode >= 200 && res.statusCode < 300)); });
    req.on('error', () => resolve(false)); req.end(data);
  });
}
async function waitForAgent(ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { const r = await request('http://127.0.0.1:7420/api/info', 1000); if (r.status === 200) return true; } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}
async function startAgent() {
  try { const r = await request('http://127.0.0.1:7420/api/info'); if (r.status === 200) { logAgent('Agente ya estaba iniciado; se reutiliza el proceso existente.'); return; } } catch {}
  const env = { ...process.env, OFFDECK_DATA_DIR: USER_DATA, OFFDECK_DESKTOP: '1' };
  logAgent(`Iniciando agente. APP_ROOT=${APP_ROOT}; AGENT_FILE=${AGENT_FILE}; execPath=${process.execPath}`);
  try {
    agentProcess = utilityProcess.fork(AGENT_FILE, [], { cwd: APP_ROOT, env, stdio: 'pipe' });
    if (agentProcess.stdout) agentProcess.stdout.on('data', b => logAgent(String(b).trimEnd()));
    if (agentProcess.stderr) agentProcess.stderr.on('data', b => logAgent(`ERROR: ${String(b).trimEnd()}`));
    agentProcess.on('exit', (code) => { logAgent(`Agente (utilityProcess) terminó con código ${code}`); agentProcess = null; });
    if (await waitForAgent(7000)) { logAgent('Agente iniciado correctamente mediante utilityProcess.'); return; }
    logAgent('utilityProcess no abrió el puerto 7420; se probará el arranque alternativo.');
    try { agentProcess.kill(); } catch {}
    agentProcess = null;
  } catch (e) { logAgent(`utilityProcess falló: ${e.stack || e.message}`); }
  // Compatibilidad: ejecutar el runtime de Electron como Node cuando utilityProcess no arranca.
  const fallbackEnv = { ...env, ELECTRON_RUN_AS_NODE: '1' };
  const child = spawn(process.execPath, [AGENT_FILE], { cwd: APP_ROOT, env: fallbackEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  agentProcess = child;
  child.stdout.on('data', b => logAgent(String(b).trimEnd()));
  child.stderr.on('data', b => logAgent(`ERROR: ${String(b).trimEnd()}`));
  child.on('error', e => logAgent(`No se pudo crear el proceso del agente: ${e.stack || e.message}`));
  child.on('exit', (code, signal) => { logAgent(`Agente (proceso alternativo) terminó. código=${code}; señal=${signal}`); if (agentProcess === child) agentProcess = null; });
  if (await waitForAgent(12000)) { logAgent('Agente iniciado correctamente mediante proceso alternativo.'); return; }
  throw new Error(`No se pudo iniciar el agente. Consulta el registro: ${AGENT_LOG}`);
}
function getDisplays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id), label: d.label || `Pantalla ${i+1}`, primary: d.id === primary,
    bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor,
    size: d.size, rotation: d.rotation
  }));
}
function createDisplayWindow(displayId) {
  const display = screen.getAllDisplays().find(d => String(d.id) === String(displayId));
  if (!display) throw new Error('La pantalla seleccionada ya no está disponible.');
  const existing = displayWindows.get(String(displayId));
  if (existing && !existing.isDestroyed()) { existing.focus(); return; }
  const win = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
    frame: false, fullscreen: true, autoHideMenuBar: true, backgroundColor: '#0b0d12',
    title: 'Off Deck Display',
    skipTaskbar: true,
    minimizable: false,
    maximizable: false,
    webPreferences: { preload: path.join(__dirname, 'display-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  displayWindows.set(String(displayId), win);
  refreshMouseLock();
  // Escala la interfaz según el tamaño lógico del monitor. Esto hace que
  // los widgets sean legibles en pantallas Full HD sin alterar su resolución.
  const uiZoom = Math.max(1.35, Math.min(1.65, display.size.width / 1280));
  win.webContents.setZoomFactor(uiZoom);
  win.loadURL(`${PANEL_URL}?display=${encodeURIComponent(String(displayId))}`);
  win.webContents.on('did-finish-load', () => win.webContents.send('offi:mode', offiMode));
  win.on('closed', () => { displayWindows.delete(String(displayId)); if (!quitting && !removedDisplayIds.has(String(displayId))) forgetDisplay(displayId); else removedDisplayIds.delete(String(displayId)); refreshMouseLock(); });
}
function openDeckEditor(displayId) {
  const displays = screen.getAllDisplays();
  const chosen = displays.find(d => String(d.id) === String(displayId)) || displays.find(d => d.id !== screen.getPrimaryDisplay().id) || screen.getPrimaryDisplay();
  const url = `${PANEL_URL}?display=${encodeURIComponent(String(chosen.id))}&desktopEditor=1`;
  if (editorWindow && !editorWindow.isDestroyed()) { editorWindow.loadURL(url); editorWindow.show(); editorWindow.focus(); return; }
  editorWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 680,
    title: 'Off Deck · Deck Editor', backgroundColor: '#0b0d12', autoHideMenuBar: true, ...DARK_FRAME,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  // Barra de título integrada: franja superior para arrastrar la ventana, por encima del panel
  editorWindow.webContents.on('did-finish-load', () => editorWindow?.webContents.insertCSS('html{padding-top:34px;box-sizing:border-box;background:#0b0d12}body{height:calc(100vh - 34px)!important;min-height:0!important}html::before{content:"Off Deck · Deck Editor";position:fixed;top:0;left:0;right:0;height:34px;padding-left:14px;display:flex;align-items:center;font:600 12px "Segoe UI",system-ui;letter-spacing:.04em;color:#8993a6;background:#0b0d12;-webkit-app-region:drag;z-index:2147483647}').catch(() => {}));
  editorWindow.loadURL(url);
  editorWindow.on('closed', () => { editorWindow = null; });
}
function offiTargetDisplay() {
  const all = screen.getAllDisplays();
  if (offiMode === 'desktop') return screen.getPrimaryDisplay();
  const active = [...displayWindows.keys()].map(id => all.find(d => String(d.id) === String(id))).filter(Boolean);
  return active.find(d => d.id !== screen.getPrimaryDisplay().id) || active[0] || all.find(d => d.id !== screen.getPrimaryDisplay().id) || screen.getPrimaryDisplay();
}
function placeOffiAtStart() {
  if (!offiWindow || offiWindow.isDestroyed()) return;
  const d = offiTargetDisplay(); const a = d.workArea; const w = 112, h = 112;
  const x = Math.round(a.x + Math.max(12, a.width - w - 24));
  const y = Math.round(a.y + Math.max(12, a.height - h - 36));
  offiWindow.setBounds({ x, y, width: w, height: h });
  offiWindow.webContents.send('offi:mode', offiMode);
  offiWindow.webContents.send('offi:pet', offiPet);
}
function setOffiMode(mode) {
  offiMode = mode === 'desktop' ? 'desktop' : 'offdeck';
  writeDisplaySettings({ offiMode });
  offiVisible = true;
  postAgent('/api/offi', { mode: offiMode, visible: true }).catch(() => {});
  for (const win of displayWindows.values()) if (!win.isDestroyed()) { win.webContents.send('offi:mode', offiMode); win.webContents.send('offi:visibility', true); }
  if (offiMode === 'desktop') {
    if (!offiWindow || offiWindow.isDestroyed()) createOffiWindow();
    else { placeOffiAtStart(); offiWindow.showInactive(); scheduleOffiRoam(); }
  } else if (offiWindow && !offiWindow.isDestroyed()) {
    clearTimeout(offiRoamTimer); clearInterval(offiMoveTimer); offiWindow.hide();
  }
  if (tray) createTrayMenu();
  return offiMode;
}
// El cerebro de OFFI vive en el agente: el proceso principal escucha sus reacciones y se las pasa a la mascota del escritorio
let agentEvents = null;
function subscribeAgentEvents() {
  if (agentEvents) return;
  const req = http.get('http://127.0.0.1:7420/api/stream', res => {
    agentEvents = req; let buf = '';
    res.setEncoding('utf8');
    res.on('data', chunk => {
      buf += chunk; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (block.match(/^event: (.+)$/m) || [])[1], data = (block.match(/^data: (.+)$/m) || [])[1];
        if (!ev || !data || !offiWindow || offiWindow.isDestroyed()) continue;
        if (ev === 'offi-react') offiWindow.webContents.send('offi:say', JSON.parse(data));
        if (ev === 'offi-life') offiWindow.webContents.send('offi:life', JSON.parse(data));
      }
    });
    res.on('end', () => { agentEvents = null; if (!quitting) setTimeout(subscribeAgentEvents, 3000); });
  });
  req.on('error', () => { agentEvents = null; if (!quitting) setTimeout(subscribeAgentEvents, 3000); });
}
ipcMain.handle('offi:act', async (_e, action) => postAgent('/api/offi/act', { action: String(action || '') }));
function createOffiWindow() {
  if (offiWindow && !offiWindow.isDestroyed()) { placeOffiAtStart(); offiWindow.showInactive(); return offiWindow; }
  const d = offiTargetDisplay(); const a = d.workArea;
  offiWindow = new BrowserWindow({
    x: a.x + Math.max(12, a.width - 136), y: a.y + Math.max(12, a.height - 148),
    width: 112, height: 112, frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, movable: true, minimizable: false, maximizable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: true,
    webPreferences: { preload: path.join(__dirname, 'offi-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  offiWindow.setAlwaysOnTop(true, 'floating');
  offiWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  offiWindow.loadFile(path.join(__dirname, 'offi-desktop.html'));
  offiWindow.webContents.on('did-finish-load', () => offiWindow?.webContents.send('offi:pet', offiPet));
  offiWindow.on('closed', () => { offiWindow = null; clearTimeout(offiRoamTimer); clearInterval(offiMoveTimer); offiRoamTimer = null; offiMoveTimer = null; });
  scheduleOffiRoam();
  return offiWindow;
}
function scheduleOffiRoam() {
  clearTimeout(offiRoamTimer);
  offiRoamTimer = setTimeout(() => {
    if (!offiWindow || offiWindow.isDestroyed() || !offiWindow.isVisible()) return scheduleOffiRoam();
    const d = offiTargetDisplay(); const a = d.workArea; const width = 112, height = 112;
    const from = offiWindow.getBounds();
    const to = { x: Math.round(a.x + Math.random() * Math.max(0, a.width - width)), y: Math.round(a.y + Math.random() * Math.max(0, a.height - height)) };
    const started = Date.now(), duration = 3600;
    clearInterval(offiMoveTimer);
    offiWindow.webContents.send('offi:motion', 'walk');
    offiMoveTimer = setInterval(() => {
      if (!offiWindow || offiWindow.isDestroyed()) { clearInterval(offiMoveTimer); return; }
      const t = Math.min(1, (Date.now() - started) / duration); const eased = t * t * (3 - 2 * t);
      offiWindow.setPosition(Math.round(from.x + (to.x - from.x) * eased), Math.round(from.y + (to.y - from.y) * eased), false);
      if (t >= 1) { clearInterval(offiMoveTimer); offiWindow.webContents.send('offi:motion', 'idle'); scheduleOffiRoam(); }
    }, 30);
  }, 90000 + Math.random() * 90000);   // paseos tranquilos: cada 1,5–3 min
}
// Ventanas sin el marco blanco de Windows: botones nativos (minimizar, maximizar, cerrar) sobre fondo oscuro
const DARK_FRAME = process.platform === 'win32'
  ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#0b0d12', symbolColor: '#9da6b8', height: 34 } }
  : {};
function createManager() {
  managerWindow = new BrowserWindow({
    width: 1180, height: 780, minWidth: 900, minHeight: 620,
    title: 'Off Deck', backgroundColor: '#0b0d12', show: false, autoHideMenuBar: true, ...DARK_FRAME,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  managerWindow.loadFile(path.join(__dirname, 'index.html'));
  managerWindow.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) managerWindow.show(); });
  managerWindow.on('close', e => { if (!quitting) { e.preventDefault(); managerWindow.hide(); } });
}
function createTray() {
  const iconPath = path.join(APP_ROOT, 'panel', 'icon-192.png');
  let img = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Off Deck');
  createTrayMenu();
  tray.on('double-click', () => managerWindow?.show());
}
function createTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir Off Deck', click: () => managerWindow?.show() },
    { label: 'OFFI en pantalla Off Deck', type: 'radio', checked: offiMode === 'offdeck', click: () => setOffiMode('offdeck') },
    { label: 'Enviar OFFI al escritorio principal', type: 'radio', checked: offiMode === 'desktop', click: () => setOffiMode('desktop') },
    { label: 'Mostrar / ocultar OFFI', click: () => { if (offiVisible) { offiVisible = false; if (offiWindow && !offiWindow.isDestroyed()) offiWindow.hide(); for (const win of displayWindows.values()) if (!win.isDestroyed()) win.webContents.send('offi:visibility', false); } else { offiVisible = true; if (offiMode === 'desktop') createOffiWindow(); else for (const win of displayWindows.values()) if (!win.isDestroyed()) win.webContents.send('offi:visibility', true); } } },
    { label: 'Cerrar pantallas Off Deck', click: () => { for (const w of displayWindows.values()) w.close(); } },
    { type: 'separator' }, { label: 'Salir', click: () => { quitting = true; app.quit(); } }
  ]));
}
ipcMain.handle('offi:show', () => { offiVisible = true; postAgent('/api/offi', { mode: offiMode, visible: true }).catch(() => {}); if (offiMode === 'desktop') createOffiWindow(); else for (const win of displayWindows.values()) if (!win.isDestroyed()) win.webContents.send('offi:visibility', true); return true; });
ipcMain.handle('offi:hide', () => { offiVisible = false; postAgent('/api/offi', { mode: offiMode, visible: false }).catch(() => {}); if (offiWindow && !offiWindow.isDestroyed()) offiWindow.hide(); for (const win of displayWindows.values()) if (!win.isDestroyed()) win.webContents.send('offi:visibility', false); return true; });
ipcMain.handle('offi:toggle', () => { offiVisible = !offiVisible; postAgent('/api/offi', { mode: offiMode, visible: offiVisible }).catch(() => {}); if (offiMode === 'desktop') { if (offiVisible) createOffiWindow(); else if (offiWindow && !offiWindow.isDestroyed()) offiWindow.hide(); } else for (const win of displayWindows.values()) if (!win.isDestroyed()) win.webContents.send('offi:visibility', offiVisible); return offiVisible; });
ipcMain.handle('offi:set-mode', (_e, mode) => setOffiMode(mode));
ipcMain.handle('offi:get-mode', () => offiMode);
ipcMain.handle('offi:get-pet', () => offiPet);
ipcMain.handle('offi:set-pet', async (_e, type) => { offiPet = ['robot','ghost','fox','cat','slime','dragon','penguin','frog','owl'].includes(type) ? type : 'robot'; writeDisplaySettings({ offiPet }); await postAgent('/api/offi', { mode: offiMode, visible: offiVisible, pet: offiPet }).catch(() => {}); if (offiWindow && !offiWindow.isDestroyed()) offiWindow.webContents.send('offi:pet', offiPet); for (const win of displayWindows.values()) if (!win.isDestroyed()) win.webContents.send('offi:pet', offiPet); return offiPet; });
ipcMain.on('offi:move', (_e, x, y) => { if (offiWindow && !offiWindow.isDestroyed() && Number.isFinite(x) && Number.isFinite(y)) offiWindow.setPosition(Math.round(x), Math.round(y)); });
ipcMain.on('offi:reaction', (_e, action) => { if (offiWindow && !offiWindow.isDestroyed()) offiWindow.webContents.send('offi:motion', ['happy','dance','sleep','idle'].includes(action) ? action : 'happy'); });
ipcMain.handle('displays:list', () => getDisplays());
ipcMain.handle('editor:open', (_e, id) => { openDeckEditor(id); return true; });
ipcMain.handle('displays:open', (_e, id) => { createDisplayWindow(id); rememberDisplay(id); return true; });
ipcMain.handle('displays:close', (_e, id) => { const w = displayWindows.get(String(id)); if (w && !w.isDestroyed()) w.close(); return true; });
ipcMain.handle('displays:active', () => [...displayWindows.keys()]);
function applyAutostart(enabled) {
  // Inicio con Windows: el usuario lo decide en Configuración (activado por defecto)
  try { app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath, args: app.isPackaged ? ['--hidden'] : [APP_ROOT, '--hidden'] }); }
  catch (e) { logAgent(`No se pudo cambiar el inicio automático: ${e.message}`); }
}
ipcMain.handle('settings:get', () => { const s = readDisplaySettings(); return { mouseLockEnabled: s.mouseLockEnabled === true, autostart: s.autostart !== false, version: app.getVersion() }; });
ipcMain.handle('settings:autostart', (_e, enabled) => { const autostart = enabled === true; writeDisplaySettings({ autostart }); applyAutostart(autostart); return { autostart }; });
ipcMain.handle('settings:mouse-lock', (_e, enabled) => { mouseLockEnabled = enabled === true; writeDisplaySettings({ mouseLockEnabled }); refreshMouseLock(); return { mouseLockEnabled }; });
ipcMain.handle('pair:qr', async (_e, ip) => { const r = await request('http://127.0.0.1:7420/api/pair/qr' + (ip ? '?ip=' + encodeURIComponent(ip) : ''), 4000); const d = JSON.parse(r.data || '{}'); if (r.status !== 200) throw new Error(d.error || 'No se pudo generar el QR'); return d; });
ipcMain.handle('pair:devices', async () => { try { const r = await request('http://127.0.0.1:7420/api/pc'); return JSON.parse(r.data).devices || []; } catch { return []; } });
ipcMain.handle('agent:status', async () => { try { const r = await request('http://127.0.0.1:7420/api/info'); return { online: r.status === 200, info: JSON.parse(r.data) }; } catch { return { online: false }; } });
ipcMain.handle('app:openExternal', (_e, url) => { if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url); });
ipcMain.handle('updates:repo:get', () => updater.getRepo());
ipcMain.handle('updates:repo:set', (_e, repo) => updater.setRepo(repo));
ipcMain.handle('updates:check', () => updater.check());
// Ventanita visible mientras se actualiza: barra de progreso y qué está pasando en cada momento
let updateWindow = null;
function showUpdateWindow(version) {
  if (updateWindow && !updateWindow.isDestroyed()) return updateWindow;
  updateWindow = new BrowserWindow({ width: 380, height: 150, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: false, center: true, backgroundColor: '#121620', title: 'Actualizando Off Deck', webPreferences: { contextIsolation: true, sandbox: true } });
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:22px 24px;font:14px/1.4 "Segoe UI",system-ui;background:#121620;color:#eef1f7;-webkit-app-region:drag;user-select:none}b{font-size:15px}p{margin:6px 0 14px;color:#8993a6;font-size:12px}i{display:block;height:8px;border-radius:5px;background:#252c3a;overflow:hidden}u{display:block;height:100%;width:0;background:#ffb454;transition:width .25s}u.ind{width:35%;animation:m 1.1s ease-in-out infinite alternate}@keyframes m{from{margin-left:0}to{margin-left:65%}}</style>
    <b>Actualizando Off Deck a la ${String(version || '').replace(/[^\w.]/g, '')}</b><p id="t">Descargando… 0 %</p><i><u id="u"></u></i>`;
  updateWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  updateWindow.on('closed', () => { updateWindow = null; });
  return updateWindow;
}
function setUpdateWindow(text, pct) {
  if (!updateWindow || updateWindow.isDestroyed()) return;
  updateWindow.webContents.executeJavaScript(`document.getElementById('t').textContent=${JSON.stringify(text)};const u=document.getElementById('u');${pct == null ? "u.className='ind'" : `u.className='';u.style.width='${pct}%'`}`).catch(() => {});
  updateWindow.setProgressBar(pct == null ? 2 : pct / 100);   // 2 = indeterminado en la barra de tareas
}
ipcMain.handle('updates:install', async (_e, info) => {
  showUpdateWindow(info && info.latestVersion);
  let result;
  try {
    result = await updater.install(info, {
      progress: pct => { managerWindow?.webContents.send('updates:progress', pct); setUpdateWindow(`Descargando… ${pct} %`, pct); },
      installing: () => setUpdateWindow('Instalando… Off Deck se cerrará y se abrirá solo en unos segundos.', null),
      beforeQuit: () => { quitting = true; },
    });
  } catch (e) { if (updateWindow && !updateWindow.isDestroyed()) updateWindow.close(); throw e; }
  if (result.openUrl) { if (updateWindow && !updateWindow.isDestroyed()) updateWindow.close(); shell.openExternal(result.openUrl); }
  else if (result.accepted && !result.quits) setTimeout(() => { quitting = true; app.quit(); }, 1500);
  writeDisplaySettings({ updatingTo: info && info.latestVersion, updatingFrom: app.getVersion() });
  return result;
});
ipcMain.handle('updates:mode', () => updater.mode());
// Comprobación en segundo plano: al minuto de arrancar y cada 6 horas. Solo avisa, nunca instala sin permiso.
let lastUpdateNotified = '';
async function backgroundUpdateCheck() {
  try {
    const r = await updater.check();
    if (!r.updateAvailable || r.latestVersion === lastUpdateNotified) return;
    lastUpdateNotified = r.latestVersion;
    if (Notification.isSupported()) {
      const n = new Notification({ title: `Off Deck ${r.latestVersion} disponible`, body: 'Abre Configuración para ver las novedades e instalarla.' });
      n.on('click', () => { if (!managerWindow || managerWindow.isDestroyed()) createManager(); managerWindow.show(); managerWindow?.webContents.send('updates:open'); });
      n.show();
    }
    managerWindow?.webContents.send('updates:available', r);
  } catch {}
}
setTimeout(backgroundUpdateCheck, 60000);
setInterval(backgroundUpdateCheck, 6 * 60 * 60 * 1000);

app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('com.offscript.offdeck');
  ensureUserData();
  const savedSettings = readDisplaySettings();
  offiPet = ['robot','ghost','fox','cat','slime','dragon','penguin','frog','owl'].includes(savedSettings.offiPet) ? savedSettings.offiPet : 'robot';
  mouseLockEnabled = savedSettings.mouseLockEnabled === true;
  offiMode = savedSettings.offiMode === 'desktop' ? 'desktop' : 'offdeck';
  try { await startAgent(); } catch (e) { logAgent(e.stack || e.message); }
  subscribeAgentEvents();
  // Registrar el inicio con Windows para que el agente y las pantallas se restauren al iniciar sesión.
  applyAutostart(savedSettings.autostart !== false);
  createManager(); createTray();
  // ¿Venimos de una actualización? Confírmalo para que no quede la duda
  const upd = readDisplaySettings();
  if (upd.updatingTo) {
    const ok = app.getVersion() === upd.updatingTo;
    writeDisplaySettings({ updatingTo: null, updatingFrom: null });
    if (Notification.isSupported()) new Notification({ title: ok ? `Off Deck actualizado a la ${app.getVersion()}` : 'La actualización no se completó', body: ok ? 'Todo listo. Mira las novedades en Configuración.' : `Sigues en la ${app.getVersion()}. Descarga el instalador desde GitHub e instálalo encima.` }).show();
    if (!ok) shell.openExternal(`https://github.com/${updater.getRepo() || updater.DEFAULT_REPO}/releases/latest`);
  }
  if (offiMode === 'desktop') createOffiWindow();
  // Recupera las pantallas que estaban activas en la sesión anterior.
  restoreRememberedDisplays();
  placeOffiAtStart();
  screen.on('display-added', () => { managerWindow?.webContents.send('displays:changed', getDisplays()); setTimeout(() => { restoreRememberedDisplays(); refreshMouseLock(); placeOffiAtStart(); }, 1200); });
  screen.on('display-removed', (_e, removed) => {
    const id = String(removed.id); const win = displayWindows.get(id);
    if (win && !win.isDestroyed()) { removedDisplayIds.add(id); win.close(); }
    managerWindow?.webContents.send('displays:changed', getDisplays());
    if (offiMode === 'offdeck') placeOffiAtStart();
  });
  screen.on('display-metrics-changed', () => managerWindow?.webContents.send('displays:changed', getDisplays()));
});
app.on('before-quit', () => { quitting = true; clearTimeout(offiRoamTimer); clearInterval(offiMoveTimer); if (offiWindow && !offiWindow.isDestroyed()) offiWindow.destroy(); stopMouseLock(); for (const w of displayWindows.values()) if (!w.isDestroyed()) w.destroy(); if (agentProcess) agentProcess.kill(); });
app.on('window-all-closed', e => {});
