// Loaded by index.html ahead of T3's own scripts, so it still works if T3's UI fails to start.
(async () => {
  const [build, state] = await Promise.all([
    fetch("/t3mods/build.json", { cache: "no-store" }).then((response) => response.json()),
    window.desktopBridge?.getUpdateState(),
  ]);
  const running = state?.currentVersion;
  if (!running) return;

  const dismissedKey = "t3mods:dismissed-notice";
  const bridge = window.t3modsBridge;
  // Mods report failed patches and hooks up to 15 seconds after the page loads.
  const loaderProblems = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    return bridge.invoke("t3mods", "problems");
  };

  const outdated = running !== build.t3Version;
  const missingLoader = !bridge && build.loaderMods.length > 0;
  const problems = outdated || missingLoader || !bridge ? [] : await loaderProblems();
  if (!outdated && !missingLoader && problems.length === 0) return;
  const problem = JSON.stringify([build.t3Version, running, missingLoader, problems]);
  if (localStorage.getItem(dismissedKey) === problem) return;

  const host = document.createElement("div");
  host.id = "t3mods-notice";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      section { color-scheme: dark; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; box-sizing: border-box;
        width: 360px; max-width: calc(100vw - 32px); padding: 12px 14px; border: 1px solid #8886;
        border-radius: 10px; background: #1c1c1f; color: #f4f4f5; font: 13px/1.45 system-ui, sans-serif;
        box-shadow: 0 8px 24px #0006; }
      pre { max-height: 240px; margin: 8px 0 0; padding: 6px 8px; overflow: auto; border-radius: 6px;
        background: #0006; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
      footer { display: flex; gap: 8px; margin-top: 10px; }
      button { padding: 4px 10px; border: 1px solid #8886; border-radius: 6px; background: none;
        color: inherit; font: inherit; cursor: pointer; }
      button:disabled { opacity: 0.5; cursor: default; }
      #rebuild { border-color: transparent; background: #f4f4f5; color: #1c1c1f; }
      [hidden] { display: none; }
    </style>
    <section role="status">
      <div id="message"></div>
      <pre id="details" hidden></pre>
      <footer>
        <button type="button" id="rebuild" hidden>Rebuild</button>
        <button type="button" id="manage" hidden>Manage mods</button>
        <button type="button" id="dismiss">Dismiss</button>
      </footer>
    </section>`;
  const [message, details, rebuild, manage, dismiss] = ["message", "details", "rebuild", "manage", "dismiss"].map((id) =>
    root.getElementById(id),
  );
  const show = (text, detail) => {
    message.textContent = text;
    details.textContent = detail ?? "";
    details.hidden = !detail;
  };

  const outdatedText = `Your modded UI was built for T3 Code ${build.t3Version}, but this is ${running}.`;
  if (outdated && !build.rebuildCommand) {
    show(`${outdatedText} Build it again from a version of ${build.source} made for ${running}.`);
  } else if (outdated && !bridge) {
    show(`${outdatedText} Rebuild it with:`, build.rebuildCommand);
  } else if (outdated) {
    show(outdatedText);
    rebuild.hidden = false;
  } else if (missingLoader) {
    show(`The mod loader isn't running, so these mods don't work: ${build.loaderMods.join(", ")}. Reinstall it, then restart T3:`, build.installLoaderCommand);
  } else {
    show("Some mods have problems:", problems.join("\n"));
  }

  rebuild.addEventListener("click", async () => {
    rebuild.disabled = true;
    show(`Rebuilding for T3 Code ${running}. This takes a minute or two, and T3 reloads when it's done.`);
    const result = await bridge
      .invoke("t3mods", "rebuild")
      .catch((error) => ({ ok: false, message: error.message }));
    if (result.ok) return show("Rebuilt. Reloading…");
    show("The rebuild failed, so you're still on the old UI.", result.message);
    rebuild.textContent = "Try again";
    rebuild.disabled = false;
  });
  manage.hidden = !bridge;
  manage.addEventListener("click", () => bridge.invoke("t3mods", "open-manager"));
  dismiss.addEventListener("click", () => {
    localStorage.setItem(dismissedKey, problem);
    host.remove();
  });
  document.documentElement.append(host);
})().catch((error) => console.error("[t3mods] version check failed", error));
