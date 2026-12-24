"use strict";
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "t3code:" && location.host === "app") {
  contextBridge.exposeInMainWorld("t3modsBridge", {
    invoke: (mod, channel, ...args) => ipcRenderer.invoke(`t3mods:${mod}:${channel}`, ...args),
  });
}
