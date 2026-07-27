const { contextBridge, ipcRenderer } = require("electron");

// جسر نافذة الموبايل الحرة: تستقبل أوامر المحرر (تغيير الرابط / تحديث)
contextBridge.exposeInMainWorld("mapi", {
  onSetUrl: (cb) => ipcRenderer.on("mobile:setUrl", (_e, url) => cb(url)),
  onReload: (cb) => ipcRenderer.on("mobile:reload", () => cb()),
});
