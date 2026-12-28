"use strict";
// TEMPORARY MOD, see README.md.
const net = require("node:net");
const path = require("node:path");

const TIMEOUT_MS = 500;
const DISPLAY_ID = 1;
const REGISTRY_ID = 2;
const ACTIVATION_ID = 3;
const SEAT_ID = 4;
const TOKEN_ID = 5;

const uint = (value) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};

const string = (value) => {
  const text = Buffer.from(`${value}\0`);
  return Buffer.concat([uint(text.length), text, Buffer.alloc(-text.length & 3)]);
};

const message = (object, opcode, ...args) => {
  const body = Buffer.concat(args);
  return Buffer.concat([uint(object), uint(((body.length + 8) << 16) | opcode), body]);
};

const bind = (name, iface, id) => message(REGISTRY_ID, 0, uint(name), string(iface), uint(1), uint(id));

const readString = (bytes, offset) => {
  const length = bytes.readUInt32LE(offset);
  return bytes.toString("utf8", offset + 4, offset + 3 + length);
};

/** Asks the Wayland compositor for an xdg-activation token. Resolves to undefined if it can't get one. */
module.exports = function requestActivationToken(env = process.env) {
  const { WAYLAND_DISPLAY: display, XDG_RUNTIME_DIR: runtimeDir } = env;
  if (!display || (!runtimeDir && !path.isAbsolute(display))) return Promise.resolve(undefined);

  return new Promise((resolve) => {
    const socket = net.connect(path.isAbsolute(display) ? display : path.join(runtimeDir, display));
    const finish = (token) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(token);
    };
    const timer = setTimeout(() => finish(), TIMEOUT_MS);
    socket.once("error", () => finish());
    socket.once("close", () => finish());
    socket.once("connect", () => socket.write(message(DISPLAY_ID, 1, uint(REGISTRY_ID)))); // get_registry

    let pending = Buffer.alloc(0);
    const globals = new Map();
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 8) {
        const object = pending.readUInt32LE(0);
        const header = pending.readUInt32LE(4);
        const size = header >>> 16;
        if (size < 8) return finish();
        if (pending.length < size) return;
        const body = pending.subarray(8, size);
        const opcode = header & 0xffff;
        pending = pending.subarray(size);

        if (object === DISPLAY_ID && opcode === 0) return finish(); // error
        if (object === TOKEN_ID && opcode === 0) return finish(readString(body, 0)); // done
        if (object !== REGISTRY_ID || opcode !== 0 || globals.size === 2) continue;

        const iface = readString(body, 4);
        if (iface === "xdg_activation_v1" || iface === "wl_seat") globals.set(iface, body.readUInt32LE(0));
        if (globals.size < 2) continue;
        socket.write(
          Buffer.concat([
            bind(globals.get("xdg_activation_v1"), "xdg_activation_v1", ACTIVATION_ID),
            bind(globals.get("wl_seat"), "wl_seat", SEAT_ID),
            message(ACTIVATION_ID, 1, uint(TOKEN_ID)), // get_activation_token
            message(TOKEN_ID, 0, uint(0), uint(SEAT_ID)), // set_serial: niri only marks windows urgent without one
            message(TOKEN_ID, 3), // commit
          ]),
        );
      }
    });
  });
};
