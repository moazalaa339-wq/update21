'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('exitConfirm', function (yes) {
  ipcRenderer.send('exit-confirm-result', !!yes);
});
