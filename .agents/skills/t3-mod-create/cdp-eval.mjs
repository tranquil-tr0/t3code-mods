// Evaluate a JS expression in the test instance's T3 page and print the result as JSON.
// Usage: node cdp-eval.mjs '<expression>'   (promises are awaited; CDP_PORT defaults to 9336)
const port = process.env.CDP_PORT ?? "9336";
const targets = await (await fetch(`http://localhost:${port}/json`)).json();
const page = targets.find((t) => t.url.startsWith("t3code://app"));
if (!page) throw new Error(`no t3code://app page on port ${port}`);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener("open", resolve));
ws.send(JSON.stringify({
  id: 1,
  method: "Runtime.evaluate",
  params: { expression: process.argv[2], awaitPromise: true, returnByValue: true },
}));
ws.addEventListener("message", (message) => {
  const data = JSON.parse(message.data);
  if (data.id !== 1) return;
  const { result, exceptionDetails } = data.result;
  console.log(JSON.stringify(exceptionDetails ?? result.value ?? result, null, 1));
  process.exit(exceptionDetails ? 1 : 0);
});
