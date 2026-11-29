"use strict";
// Closing the main window hides it to a tray icon. Quit from the tray menu (or Ctrl+Q / app menu).
const path = require("node:path");

module.exports = (api) => {
  const { app, Tray, Menu, nativeImage } = api.electron;
  let quitting = false;
  let tray = null;
  let win = null;

  // Registered before the stock app's handler, so the flag is set before it starts tearing down.
  app.on("before-quit", () => {
    quitting = true;
  });

  const show = () => {
    if (!win || win.isDestroyed()) {
      app.emit("activate");
      return;
    }
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  const createTray = () => {
    const icon = nativeImage.createFromPath(path.join(api.asarPath, "apps/desktop/prod-resources/icons/32x32.png"));
    tray = new Tray(icon);
    tray.setToolTip("T3 Code");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Show T3 Code", click: show },
        { type: "separator" },
        { label: "Quit T3 Code", click: () => app.quit() },
      ]),
    );
    tray.on("click", () => (win && !win.isDestroyed() && win.isVisible() && win.isFocused() ? win.hide() : show()));
  };

  api.onMainWindow((window) => {
    win = window;
    if (!tray) createTray();
    window.on("close", (event) => {
      if (quitting) return;
      event.preventDefault();
      window.hide();
      api.log("main window hidden to tray");
    });
  });
};
