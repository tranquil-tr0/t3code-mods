// Sidebar-footer button that lists linked environments with an on/off switch each, the same
// switch as Settings → Connections. Data and the toggle come from patches.cjs
// (globalThis.__t3mods.envToggle).
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/></svg>`;

const PHASE_TEXT = {
  connected: "Connected",
  connecting: "Connecting",
  reconnecting: "Reconnecting",
  available: "Not connected",
  offline: "Offline",
  error: "Connection failed",
  unsupported: "Needs an update",
};

// All patches have run once all four fields are set.
const api = () => {
  const e = globalThis.__t3mods?.envToggle;
  return e?.catalog && e.registry && e.run && e.presentations ? e : undefined;
};
const errors = new Map();
const pending = new Set();
let popover = null;

function environments() {
  const e = api();
  if (!e) return [];
  return [...e.registry.get(e.presentations).entries()]
    .filter(([, p]) => p.entry.target._tag !== "PrimaryConnectionTarget")
    .map(([id, p]) => ({
      id,
      label: p.entry.target.label ?? id,
      enabled: p.entry.enabled,
      phase: p.connection?.phase ?? "available",
    }));
}

function status(env) {
  if (!env.enabled) return { text: "Off", tone: "off" };
  return { text: PHASE_TEXT[env.phase] ?? env.phase, tone: env.phase === "connected" ? "ok" : env.phase === "error" ? "error" : "pending" };
}

async function setEnabled(id, enabled) {
  const e = api();
  pending.add(id);
  errors.delete(id);
  render();
  try {
    const exit = await e.run(e.registry, e.catalog.setEnabled, { environmentId: id, enabled }, { reportFailure: false });
    if (exit?._tag === "Failure") errors.set(id, `Could not switch ${enabled ? "on" : "off"}`);
  } catch (error) {
    errors.set(id, String(error?.message ?? error));
  } finally {
    pending.delete(id);
    render();
  }
}

function renderPopover() {
  if (!popover) return;
  const envs = environments();
  popover.replaceChildren();
  const title = document.createElement("div");
  title.className = "t3m-env-title";
  title.textContent = "Environments";
  popover.append(title);
  if (envs.length === 0) {
    const empty = document.createElement("div");
    empty.className = "t3m-env-empty";
    empty.textContent = "No linked environments";
    popover.append(empty);
  }
  for (const env of envs) {
    const s = status(env);
    const row = document.createElement("label");
    row.className = "t3m-env-row";
    row.innerHTML = `<span class="t3m-env-dot" data-tone="${s.tone}"></span><span class="t3m-env-text"><span class="t3m-env-label"></span><span class="t3m-env-status"></span></span>`;
    row.querySelector(".t3m-env-label").textContent = env.label;
    row.querySelector(".t3m-env-status").textContent = errors.get(env.id) ?? s.text;
    if (errors.has(env.id)) row.querySelector(".t3m-env-status").dataset.error = "";
    const sw = document.createElement("button");
    sw.type = "button";
    sw.role = "switch";
    sw.className = "t3m-env-switch";
    sw.ariaChecked = String(env.enabled);
    sw.ariaLabel = `${env.enabled ? "Switch off" : "Switch on"} ${env.label}`;
    sw.disabled = pending.has(env.id) || env.phase === "unsupported";
    sw.addEventListener("click", () => setEnabled(env.id, !env.enabled));
    row.append(sw);
    popover.append(row);
  }
}

function renderButton() {
  const envs = environments();
  const button = document.querySelector("[data-t3m-env-button]");
  if (!button) return;
  const on = envs.filter((e) => e.enabled);
  const tone = envs.length === 0 ? null : on.length === 0 ? "off" : on.every((e) => e.phase === "connected") ? "ok" : on.some((e) => e.phase === "error") ? "error" : "pending";
  if (tone) button.dataset.tone = tone;
  else delete button.dataset.tone;
  button.title = envs.length ? `Environments: ${on.length}/${envs.length} on` : "Environments";
}

function render() {
  renderButton();
  renderPopover();
}

function closePopover() {
  popover?.remove();
  popover = null;
  document.querySelector("[data-t3m-env-button]")?.setAttribute("aria-expanded", "false");
}

function openPopover(button) {
  popover = document.createElement("div");
  popover.className = "t3m-env-popover";
  popover.role = "dialog";
  document.body.append(popover);
  renderPopover();
  const r = button.getBoundingClientRect();
  popover.style.left = `${Math.max(8, r.left)}px`;
  popover.style.bottom = `${window.innerHeight - r.top + 6}px`;
  button.setAttribute("aria-expanded", "true");
}

let item = null;

function createItem(template, settings) {
  item = document.createElement("li");
  item.className = template.className;
  item.dataset.sidebar = "menu-item";
  item.dataset.t3mEnvItem = "";
  const button = document.createElement("button");
  button.type = "button";
  button.className = settings.className;
  button.ariaLabel = "Environments";
  button.setAttribute("aria-haspopup", "dialog");
  button.dataset.t3mEnvButton = "";
  button.innerHTML = ICON;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    popover ? closePopover() : openPopover(button);
  });
  item.append(button);
}

// Keep the item on the right, just before the updates item (the first footer item that isn't a
// sidebar menu button), or last if there is none. React reorders/re-mounts the list on navigation,
// so this re-checks on every DOM change and only moves our own node. Settings is only needed
// once, as the style template; other pages (e.g. pull requests) have a different footer.
function ensureButton() {
  if (!item) {
    const settings = document.querySelector('[data-sidebar="footer"] [data-sidebar="menu-item"] button[aria-label="Settings"]');
    if (!settings) return;
    createItem(settings.closest('[data-sidebar="menu-item"]'), settings);
  }
  const menu = document.querySelector('[data-sidebar="footer"] [data-sidebar="menu"]');
  if (!menu) return;
  const updates = [...menu.children].find(
    (li) => li !== item && !li.querySelector(':scope > [data-sidebar="menu-button"]'),
  ) ?? null;
  if (item.parentElement !== menu || item.nextElementSibling !== updates) {
    menu.insertBefore(item, updates);
    renderButton();
  }
}

document.addEventListener("pointerdown", (event) => {
  if (popover && !popover.contains(event.target) && !event.target.closest?.("[data-t3m-env-button]")) closePopover();
}, true);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && popover) closePopover();
});

new MutationObserver(ensureButton).observe(document.body, { childList: true, subtree: true });
ensureButton();

const subscribe = () => {
  const e = api();
  if (!e) return setTimeout(subscribe, 500);
  e.registry.subscribe(e.presentations, render, { immediate: true });
};
subscribe();
