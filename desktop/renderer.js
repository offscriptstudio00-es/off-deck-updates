const grid = document.getElementById('displayGrid');
const activeCount = document.getElementById('activeCount');
const mouseLock = document.getElementById('mouseLock');
const mouseLockHint = document.getElementById('mouseLockHint');
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function refresh(){
  const [displays,active,status,settings]=await Promise.all([window.offDeck.listDisplays(),window.offDeck.activeDisplays(),window.offDeck.agentStatus(),window.offDeck.getSettings()]);
  if (document.activeElement !== mouseLock) mouseLock.checked = !!settings.mouseLockEnabled;
  const hasSecondary = displays.some(d => !d.primary && active.includes(String(d.id)));
  mouseLock.disabled = !hasSecondary;
  mouseLockHint.textContent = hasSecondary ? (settings.mouseLockEnabled ? 'Activo: el cursor queda dentro del monitor principal.' : 'Desactivado: el cursor puede pasar a la tablet.') : 'Abre Off Deck en una pantalla secundaria para activar esta opción.';
  document.getElementById('displayCount').textContent=displays.length;
  activeCount.textContent=active.length;
  document.getElementById('connection').textContent=status.online?'Conectado':'Sin conexión';
  const badge=document.getElementById('agentStatus'); badge.classList.toggle('online',status.online); badge.innerHTML=`<i></i>${status.online?'Agente conectado':'Agente desconectado'}`;
  if(!displays.length){grid.innerHTML='<div class="empty">Windows no ha detectado pantallas.</div>';renderEditorTargets([]);return;}
  grid.innerHTML=displays.map((d,i)=>{const running=active.includes(String(d.id));return `<article class="display-card"><div class="display-top"><h3>${esc(d.label||`Pantalla ${i+1}`)}</h3>${d.primary?'<span class="tag">Principal</span>':''}</div><div class="monitor-icon">▱</div><div class="display-meta"><span>${d.size.width} × ${d.size.height}</span><span>${d.scaleFactor}× · ${d.rotation}°</span></div><button class="launch ${running?'running':''}" data-id="${esc(d.id)}" data-running="${running}">${running?'Cerrar dashboard':'Mostrar Off Deck aquí'}</button><button class="edit-target" data-edit="${esc(d.id)}">Editar este dashboard</button></article>`}).join('');
  grid.querySelectorAll('button[data-id]').forEach(btn=>btn.addEventListener('click',async()=>{btn.disabled=true;try{if(btn.dataset.running==='true')await window.offDeck.closeDisplay(btn.dataset.id);else await window.offDeck.openDisplay(btn.dataset.id);}catch(e){alert(e.message)}await refresh();}));
  grid.querySelectorAll('[data-edit]').forEach(btn=>btn.addEventListener('click',()=>window.offDeck.openEditor(btn.dataset.edit)));
  renderEditorTargets(displays);
}
mouseLock.addEventListener('change', async () => { mouseLock.disabled = true; try { await window.offDeck.setMouseLock(mouseLock.checked); } catch(e) { alert(e.message); } await refresh(); });
document.getElementById('refresh').addEventListener('click',refresh);
document.getElementById('openPc').addEventListener('click',()=>window.offDeck.openExternal('http://localhost:7420/pc.html'));
window.offDeck.onDisplaysChanged(refresh);
refresh();setInterval(refresh,5000);


const views = { overview: document.getElementById('overviewView'), editor: document.getElementById('editorView'), widgets: document.getElementById('widgetsView'), pet: document.getElementById('petView'), settings: document.getElementById('settingsView') };
async function showView(name) {
  Object.entries(views).forEach(([key, el]) => { if (el) el.hidden = key !== name; });
  const head = document.querySelector('main > header'); if (head) head.hidden = name !== 'overview';
  document.querySelectorAll('.nav[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'editor') {
    const host = document.getElementById('editorTargets');
    if (host) host.innerHTML = '<p class="muted">Detectando pantallas…</p>';
    try { renderEditorTargets(await window.offDeck.listDisplays()); }
    catch (error) { if (host) host.innerHTML = `<p class="muted">No se pudieron cargar las pantallas: ${esc(error.message || 'error desconocido')}</p>`; }
  }
}
document.querySelectorAll('.nav[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
function renderEditorTargets(displays) {
  const host = document.getElementById('editorTargets'); if (!host) return;
  const list = displays || [];
  host.innerHTML = list.length ? list.map((d,i) => `<button class="target-row" data-open-editor="${esc(d.id)}"><span class="target-screen">▱</span><span><b>${esc(d.label || `Pantalla ${i+1}`)}</b><small>${d.size.width} × ${d.size.height}${d.primary ? ' · Principal' : ''}</small></span><strong>Editar →</strong></button>`).join('') : '<p class="muted">No hay pantallas detectadas todavía.</p>';
  host.querySelectorAll('[data-open-editor]').forEach(b => b.addEventListener('click', () => window.offDeck.openEditor(b.dataset.openEditor)));
}
const widgetGroups = [
  { id:'system', name:'Sistema y PC', icon:'⌘', desc:'Supervisa y controla tu ordenador', items:[
    ['Estadísticas del PC','CPU, RAM, disco, GPU y tráfico de red'],['Temperaturas','CPU y gráfica en °C con aviso de color'],['Mezclador','Control de volumen por aplicación'],['Salida de audio','Cambia entre auriculares, altavoces y otros dispositivos'],['Brillo','Ajusta el brillo de pantallas compatibles'],['Procesos','Consulta y cierra procesos del PC'],['Volumen','Control del volumen general'],['Micrófono','Silenciar o activar el micrófono'],['Internet','Estado de conexión, ping y velocidad'],['Conexión con el PC','Estado del enlace entre tablet y ordenador']
  ]},
  { id:'productivity', name:'Productividad', icon:'✦', desc:'Organiza tu tiempo y tus tareas', items:[
    ['Reloj','Hora, fecha y segundos'],['Hoy','Tu día de un vistazo'],['Prior','Lo que toca hacer ahora, desde tu app Prior'],['Hoi','Tus chats de Hoi y respuesta rápida'],['Prioridades','Lista corta de lo importante'],['Calendario','Mes y próximos eventos'],['Cuenta atrás','Días que faltan para una fecha'],['Temporizador','Cuenta atrás rápida'],['Pomodoro','Bloques de concentración con estadísticas'],['Posdata','Notas rápidas sincronizadas entre dispositivos'],['Portapapeles','Envía y recibe texto entre tablet y PC']
  ]},
  { id:'media', name:'Multimedia', icon:'♫', desc:'Controla lo que estás escuchando o emitiendo', items:[
    ['Música','Se adapta a Spotify o YouTube y puede cambiarte de página'],['OBS Studio','Escenas, grabación, emisión y fuentes de audio'],['Discord','Silenciar micrófono y audio con atajos']
  ]},
  { id:'control', name:'Accesos y control', icon:'▣', desc:'Acciones rápidas para el ordenador', items:[
    ['Botones personalizados','Apps, webs, atajos y macros de varios pasos'],['Ventanas','Mueve y coloca la ventana activa'],['Notificaciones','Los avisos de Windows en la tablet'],['Luces','Bombillas inteligentes con Home Assistant'],['Captura de pantalla','Captura el escritorio del PC y la muestra en el dashboard'],['Escritorios virtuales','Cambia, crea y cierra escritorios de Windows']
  ]},
  { id:'information', name:'Información', icon:'◉', desc:'Información útil a simple vista', items:[
    ['Tiempo','Previsión actual y próximos días'],['Mis comps (TFT)','Comps importadas de MetaTFT con guía de niveles'],['Rango TFT','Liga, LP y últimas partidas'],['Claude','Estado del servicio y uso de Claude Code'],['YouTube','Consulta las estadísticas del canal']
  ]},
  { id:'personal', name:'Personalización', icon:'♡', desc:'Contenido visual y mensajes', items:[
    ['Fotos','Marco de fotos de una carpeta del PC'],['Texto','Frases, saludos y recordatorios']
  ]}
];
const catalog = document.getElementById('widgetCatalog');
const searchBox = document.getElementById('widgetSearch');
function renderWidgetFolders(filter='') {
  if (!catalog) return;
  const q = filter.trim().toLocaleLowerCase();
  const groups = widgetGroups.map(g => ({...g, items:g.items.filter(([n,d]) => !q || `${n} ${d} ${g.name}`.toLocaleLowerCase().includes(q))})).filter(g => g.items.length);
  catalog.innerHTML = groups.length ? groups.map((g,i) => `<details class="widget-folder" ${q || i===0 ? 'open':''}><summary><span class="folder-icon">${g.icon}</span><span class="folder-copy"><b>${g.name}</b><small>${g.desc}</small></span><em>${g.items.length} widgets</em></summary><div class="folder-items">${g.items.map(([name,desc]) => `<article class="catalog-item"><span>${g.icon}</span><div><b>${name}</b><small>${desc}</small></div></article>`).join('')}</div></details>`).join('') : '<p class="muted">No hay widgets que coincidan con la búsqueda.</p>';
}
renderWidgetFolders();
searchBox?.addEventListener('input', () => renderWidgetFolders(searchBox.value));
document.getElementById('showOffi')?.addEventListener('click', async () => { await window.offDeck.setOffiMode('offdeck'); await window.offDeck.showOffi(); updateOffiModeLabel(); });
document.getElementById('sendOffiDesktop')?.addEventListener('click', async () => { await window.offDeck.setOffiMode('desktop'); updateOffiModeLabel(); });
async function updateOffiModeLabel(){ const mode=await window.offDeck.getOffiMode(); const el=document.getElementById('offiModeLabel'); if(el) el.textContent=mode==='desktop'?'OFFI está en el escritorio principal.':'OFFI está dentro de la pantalla Off Deck.'; }
updateOffiModeLabel();
document.getElementById('hideOffi')?.addEventListener('click', () => window.offDeck.hideOffi());
const petMeta={robot:{name:'Robo',title:'Robo · Tu compañero'},ghost:{name:'Glim',title:'Glim · Tu compañero'},fox:{name:'Foxy',title:'Foxy · Tu compañero'},cat:{name:'Miau',title:'Miau · Tu compañero'},slime:{name:'Blub',title:'Blub · Tu compañero'},dragon:{name:'Drako',title:'Drako · Tu compañero'},penguin:{name:'Polo',title:'Polo · Tu compañero'},frog:{name:'Croac',title:'Croac · Tu compañero'},owl:{name:'Nok',title:'Nok · Tu compañero'}};
async function chooseOffiPet(type){const selected=await window.offDeck.setOffiPet(type);document.querySelectorAll('.pet-choice').forEach(b=>b.classList.toggle('selected',b.dataset.pet===selected));const preview=document.getElementById('petPreviewSprite');if(preview){preview.className='pet-preview-sprite '+selected;}const meta=petMeta[selected]||petMeta.robot;const name=document.getElementById('petPreviewName');const title=document.getElementById('petNameTitle');if(name)name.textContent=meta.name.toUpperCase();if(title)title.textContent=meta.title;}
document.querySelectorAll('.pet-choice[data-pet]').forEach(b=>b.addEventListener('click',()=>chooseOffiPet(b.dataset.pet)));
window.offDeck.getOffiPet().then(chooseOffiPet).catch(()=>chooseOffiPet('robot'));

// Actualizador integrado (edición portable de Windows)
let pendingUpdate = null;
const updateRepoInput = document.getElementById('updateRepo');
const updateStatus = document.getElementById('updateStatus');
const installUpdateButton = document.getElementById('installUpdate');
const updateNotes = document.getElementById('updateNotes');
function setUpdateMessage(message, error=false){ if(updateStatus){updateStatus.textContent=message;updateStatus.style.color=error?'#ff8b8b':'';} }
window.offDeck.getUpdateRepo().then(repo=>{if(updateRepoInput)updateRepoInput.value=repo||'';}).catch(()=>{});
document.getElementById('saveUpdateRepo')?.addEventListener('click',async()=>{
  const repo=(updateRepoInput?.value||'').trim();
  if(repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)){setUpdateMessage('Formato incorrecto. Usa usuario/repositorio.',true);return;}
  try{await window.offDeck.setUpdateRepo(repo);setUpdateMessage(repo?'Repositorio guardado. Ya puedes comprobar versiones.':'Repositorio eliminado. Actualizaciones desactivadas.');pendingUpdate=null;if(installUpdateButton)installUpdateButton.hidden=true;}catch(e){setUpdateMessage(e.message,true);}
});
document.getElementById('checkUpdates')?.addEventListener('click',async()=>{
  const button=document.getElementById('checkUpdates');button.disabled=true;button.textContent='Comprobando…';setUpdateMessage('Conectando con el servidor de versiones…');
  try{
    const result=await window.offDeck.checkUpdates();
    pendingUpdate=result;
    if(!result.configured){setUpdateMessage(result.message);if(installUpdateButton)installUpdateButton.hidden=true;}
    else if(result.updateAvailable){setUpdateMessage(`Hay una versión nueva: ${result.latestVersion} (actual: ${result.currentVersion}).`);if(installUpdateButton)installUpdateButton.hidden=false;if(updateNotes){updateNotes.hidden=!result.notes;updateNotes.textContent=result.notes||'';}}
    else{setUpdateMessage(`Ya tienes la última versión (${result.currentVersion}).`);if(installUpdateButton)installUpdateButton.hidden=true;if(updateNotes)updateNotes.hidden=true;}
  }catch(e){setUpdateMessage(`No se pudo comprobar: ${e.message}`,true);if(installUpdateButton)installUpdateButton.hidden=true;}
  finally{button.disabled=false;button.textContent='Comprobar actualizaciones';}
});
installUpdateButton?.addEventListener('click',async()=>{
  if(!pendingUpdate?.updateAvailable)return;
  if(!confirm(`Se descargará Off Deck ${pendingUpdate.latestVersion}. La aplicación se cerrará y volverá a abrirse al terminar. ¿Continuar?`))return;
  installUpdateButton.disabled=true;setUpdateMessage('Descargando actualización. Off Deck se reiniciará automáticamente…');
  try{const result=await window.offDeck.installUpdate(pendingUpdate);setUpdateMessage(result.message);if(result.openUrl)installUpdateButton.disabled=false;}
  catch(e){setUpdateMessage(`No se pudo iniciar la actualización: ${e.message}`,true);installUpdateButton.disabled=false;}
});

// Comprueba en segundo plano al iniciar, sin descargar ni instalar automáticamente.
setTimeout(async()=>{try{const repo=await window.offDeck.getUpdateRepo();if(repo)document.getElementById('checkUpdates')?.click();}catch{}},2200);
window.offDeck.onUpdateProgress?.(pct=>setUpdateMessage(`Descargando actualización… ${pct}%`));
window.offDeck.onUpdateAvailable?.(info=>{pendingUpdate=info;setUpdateMessage(`Hay una versión nueva: ${info.latestVersion} (actual: ${info.currentVersion}).`);if(installUpdateButton)installUpdateButton.hidden=false;if(updateNotes){updateNotes.hidden=!info.notes;updateNotes.textContent=info.notes||'';}});
window.offDeck.onUpdateOpen?.(()=>showView('settings'));
window.offDeck.updateMode?.().then(m=>{const el=document.getElementById('updateModeHint');if(el)el.textContent=m==='installer'?'Instalado con el instalador: las actualizaciones se descargan, se verifican y se instalan solas.':'Copia portable (carpeta): se actualiza con el zip. Para actualizaciones automáticas, instala Off Deck con el instalador .exe.';}).catch(()=>{});


// ---------- Emparejamiento por QR ----------
let pairTimer = null, pairDeviceCount = -1;
async function loadPairQr() {
  clearTimeout(pairTimer);
  const box = document.getElementById('pairQr'), urlEl = document.getElementById('pairUrl'), sel = document.getElementById('pairIp');
  if (!box) return;
  try {
    const d = await window.offDeck.pairQr(sel.value || '');
    box.innerHTML = d.svg; urlEl.textContent = d.url.replace(/\?pair=.*/, '');
    sel.innerHTML = d.ips.map(ip => `<option ${ip === d.ip ? 'selected' : ''}>${esc(ip)}</option>`).join('');
    sel.hidden = d.ips.length < 2;
    pairTimer = setTimeout(loadPairQr, 9 * 60 * 1000);
  } catch (e) { box.innerHTML = `<span>${esc((e.message || '').replace(/^Error invoking remote method[^:]*: (Error: )?/, '') || 'Agente no disponible')}</span>`; pairTimer = setTimeout(loadPairQr, 5000); }
}
async function watchPairedDevices() {
  const list = await window.offDeck.pairedDevices();
  const el = document.getElementById('pairDevices');
  if (el) el.textContent = list.length ? `Emparejados: ${list.map(d => d.name).join(', ')}` : 'Ningún dispositivo emparejado todavía.';
  if (pairDeviceCount >= 0 && list.length > pairDeviceCount) {
    const card = document.querySelector('.pair-card'); card?.classList.add('ok');
    if (el) el.textContent = `✔ ${list[list.length - 1].name} se ha emparejado.`;
    setTimeout(() => { card?.classList.remove('ok'); loadPairQr(); }, 3000);
  }
  pairDeviceCount = list.length;
}
document.getElementById('pairNew')?.addEventListener('click', loadPairQr);
document.getElementById('pairIp')?.addEventListener('change', loadPairQr);
loadPairQr(); watchPairedDevices(); setInterval(watchPairedDevices, 4000);

// ---------- Inicio con Windows y versión ----------
(async () => {
  const s = await window.offDeck.getSettings();
  const box = document.getElementById('autostart');
  if (box) { box.checked = s.autostart; box.addEventListener('change', async () => { box.disabled = true; await window.offDeck.setAutostart(box.checked); box.disabled = false; }); }
  if (s.version) { document.getElementById('versionPill').textContent = `Versión ${s.version}`; document.getElementById('footerVersion').textContent = s.version; }
})();
