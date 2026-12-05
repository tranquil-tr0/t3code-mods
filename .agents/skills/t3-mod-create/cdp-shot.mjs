// Screenshot the test instance's T3 page to a PNG (2x scale).
// Usage: node cdp-shot.mjs out.png [x y width height]   (CDP_PORT defaults to 9336)
import { writeFileSync } from "node:fs";

const [out, ...box] = process.argv.slice(2);
if (!out) throw new Error("usage: node cdp-shot.mjs out.png [x y width height]");
const port = process.env.CDP_PORT ?? "9336";
const targets = await (await fetch(`http://localhost:${port}/json`)).json();
const page = targets.find((t) => t.url.startsWith("t3code://app"));
if (!page) throw new Error(`no t3code://app page on port ${port}`);
const [x, y, width, height] = box.map(Number);
const clip = box.length === 4 ? { x, y, width, height, scale: 2 } : undefined;
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener("open", resolve));
ws.send(JSON.stringify({ id: 1, method: "Page.captureScreenshot", params: { format: "png", clip } }));
ws.addEventListener("message", (message) => {
  const data = JSON.parse(message.data);
  if (data.id !== 1) return;
  writeFileSync(out, Buffer.from(data.result.data, "base64"));
  process.exit(0);
});
