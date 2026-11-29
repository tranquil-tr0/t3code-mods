"use strict";
// Source patches on the web client bundle, applied as the files are served (nothing on disk
// changes). `file` matches the asset's file name; `find`/`replace` go to String.replace.
// A patch that never applies gets logged (T3 Code update changed the code).
module.exports = [
  // { name: "my-patch", file: /^SomeChunk-.*\.js$/, find: /regex/, replace: "replacement" },
];
