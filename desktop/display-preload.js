'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('offDeckDisplay', {
  onOffiMode: callback => ipcRenderer.on('offi:mode', (_event, mode) => callback(mode)),
  onOffiVisibility: callback => ipcRenderer.on('offi:visibility', (_event, visible) => callback(visible)),
    onOffiPet: callback => ipcRenderer.on('offi:pet', (_event, type) => callback(type))
});
