"use strict";
// Main-process side. Runs once, before T3 Code boots.
module.exports = (api) => {
  api.handle("hello", (text) => `main process got: ${text}`);
  api.onMainWindow((window) => api.log(`main window ${window.id} is up`));
};
