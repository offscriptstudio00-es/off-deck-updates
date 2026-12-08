'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('offi', {
  move: (x, y) => ipcRenderer.send('offi:move', x, y),
  react: action => ipcRenderer.send('offi:reaction', action),
  onMotion: callback => ipcRenderer.on('offi:motion', (_event, action) => callback(action)),
  act: action => ipcRenderer.invoke('offi:act', action),
  onSay: callback => ipcRenderer.on('offi:say', (_event, r) => callback(r)),
  onLife: callback => ipcRenderer.on('offi:life', (_event, l) => callback(l)),
  onPet: callback => ipcRenderer.on('offi:pet', (_event, type) => callback(type))
});
