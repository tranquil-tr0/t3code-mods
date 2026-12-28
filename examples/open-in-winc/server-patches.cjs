"use strict";
// Applied by server-hook.cjs, not the loader; t3-mod-check checks it like patches.cjs.
// source.patch adds Winc to the web client; T3 bundles its own copy of the editor table into the
// server, which is patched here. Winc goes just before the file manager, so it never becomes
// the default over another editor.
module.exports = [
  {
    name: "server-editor-table",
    file: /^editor-.*\.mjs$/,
    find: /(\{id:`file-manager`,label:`File Manager`,commands:null)/,
    replace: "{id:`winc`,label:`Winc`,commands:[`winc`],launchStyle:`direct-path`,remoteScheme:`winc`},$1",
  },
];
