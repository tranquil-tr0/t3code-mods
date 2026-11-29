// Userscript: runs in the T3 Code page (main world) on every load, after the app's scripts.
// `mod.name` is this folder's name; `mod.invoke(channel, ...args)` calls a handler that this
// mod's main.cjs registered with `api.handle(channel, fn)`.
// Copy this folder into ~/.t3/mods/ to try it.
console.log(`[t3mods] ${mod.name} loaded`);
mod.invoke("hello", "from the renderer").then((reply) => console.log(reply));
