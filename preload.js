'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const __hawaApi = {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  createProject: (name, parentDir) => ipcRenderer.invoke('projects:create', { name, parentDir }),
  pickDirectory: () => ipcRenderer.invoke('projects:pickDir'),
  importProject: () => ipcRenderer.invoke('projects:import'),
  openProject: (projectPath) => ipcRenderer.invoke('projects:open', { projectPath }),
  deleteProject: (projectPath, deleteDisk) => ipcRenderer.invoke('projects:delete', { projectPath, deleteDisk: !!deleteDisk }),
  openProjectFolder: (projectPath) => ipcRenderer.invoke('projects:openFolder', { projectPath }),
  openPlayMode: (fx) => ipcRenderer.invoke('mode:openPlay', fx),
  openMyGames: () => ipcRenderer.invoke('mode:openMyGames'),
  returnMyGames: () => ipcRenderer.invoke('play:returnMyGames'),
  openProjectsMode: (fx) => ipcRenderer.invoke('mode:openProjects', fx),
  openStoreMode: (fx) => ipcRenderer.invoke('mode:openStore', fx),
  openModeSelect: () => ipcRenderer.invoke('mode:openSelect'),
  storeList: () => ipcRenderer.invoke('store:list'),
  storeSetApiKey: (key) => ipcRenderer.invoke('store:setApiKey', { key }),
  storeSetScriptUrl: (url) => ipcRenderer.invoke('store:setScriptUrl', { url }),
  storeGetScriptUrl: () => ipcRenderer.invoke('store:getScriptUrl'),
  storeDownload: (fileId, opts) => ipcRenderer.invoke('store:download', Object.assign({ fileId }, opts || {})),
  storeReadTemp: (tempPath) => ipcRenderer.invoke('store:readTemp', { tempPath }),
  storeImportDownloaded: (payload) => ipcRenderer.invoke('store:importDownloaded', payload || {}),
  storeDownloadPause: () => ipcRenderer.invoke('store:downloadPause'),
  storeDownloadResume: () => ipcRenderer.invoke('store:downloadResume'),
  storeDownloadCancel: () => ipcRenderer.invoke('store:downloadCancel'),
  onStoreDownloadProgress: (cb) => {
    const handler = (_e, data) => { try { cb(data); } catch (_) {} };
    ipcRenderer.on('store:download-progress', handler);
    return () => { try { ipcRenderer.removeListener('store:download-progress', handler); } catch (_) {} };
  },
  listGames: () => ipcRenderer.invoke('games:list'),
  importGame: () => ipcRenderer.invoke('games:import'),
  openGame: (gamePath) => ipcRenderer.invoke('games:open', { gamePath }),
  deleteGame: (gamePath) => ipcRenderer.invoke('games:delete', { gamePath }),
  revealGame: (gamePath) => ipcRenderer.invoke('games:reveal', { path: gamePath }),
  openQuickPlay: () => ipcRenderer.invoke('games:quickPlay'),
  getVersion: () => ipcRenderer.invoke('app:version'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  /* مكتبة الألعاب */
  libraryGetRoot: () => ipcRenderer.invoke('library:getRoot'),
  libraryPickRoot: () => ipcRenderer.invoke('library:pickRoot'),
  libraryList: () => ipcRenderer.invoke('library:list'),
  libraryGetAbout: (id) => ipcRenderer.invoke('library:getAbout', { id }),
  libraryImport: (payload) => ipcRenderer.invoke('library:import', payload),
  libraryDelete: (id) => ipcRenderer.invoke('library:delete', { id }),
  libraryOpenStorage: () => ipcRenderer.invoke('library:openStorage'),
  libraryListProgressByGameName: (name, playNet) => ipcRenderer.invoke('library:listProgressByGameName', { name, playNet }),
  libraryMove: (id) => ipcRenderer.invoke('library:move', { id }),
  libraryMoveAllPrompt: () => ipcRenderer.invoke('library:moveAll'),
  libraryPlay: (id, mode, progressFile) => ipcRenderer.invoke('library:play', { id, mode, progressFile: progressFile || '' }),
  libraryPending: () => ipcRenderer.invoke('library:pending'),
  displayHz: () => ipcRenderer.invoke('sys:displayHz'),
  libraryClearPending: () => ipcRenderer.invoke('library:clearPending'),
  libraryListProgress: (id) => ipcRenderer.invoke('library:listProgress', { id }),
  librarySaveProgress: (id, name, data, auto) => ipcRenderer.invoke('library:saveProgress', { id, name, data, auto: !!auto }),
  libraryImportProgressFile: (id, name) => ipcRenderer.invoke('library:importProgressFile', { id, name }),
  // alias: قائمة الألعاب كانت تنادي libraryUploadProgress
  libraryUploadProgress: (id, name) => ipcRenderer.invoke('library:importProgressFile', { id, name }),
  libraryReadProgress: (id, file) => ipcRenderer.invoke('library:readProgress', { id, file }),
  playPrepare: (payload) => ipcRenderer.invoke('play:prepare', payload || {}),
  playPending: () => ipcRenderer.invoke('play:pending'),
  playOpen: (url) => ipcRenderer.invoke('play:open', url),
  saveTextFile: (name, text) => ipcRenderer.invoke('fs:saveText', { name, text }),
  /* التحديث التلقائي: الحالة بتتعرض في شاشة اختيار الوضع */
  updater: {
    getStatus: () => ipcRenderer.invoke('updater:getStatus'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    onStatus: (cb) => {
      const handler = (_e, data) => { try { cb(data); } catch (_) {} };
      ipcRenderer.on('updater:status', handler);
      return () => { try { ipcRenderer.removeListener('updater:status', handler); } catch (_) {} };
    }
  }
};
try {
  contextBridge.exposeInMainWorld('hawaDesktop', __hawaApi);
} catch (_e) {
  /* preload قد يتعمل مرتين عبر setPreloads + webPreferences */
}
