// Run in T3's page each time the mod manager is opened. It uses nothing of T3's UI, so broken mods can't take it down.
(() => {
  const ID = "t3mods-manager";
  document.getElementById(ID)?.remove();
  const invoke = (channel, ...args) => window.t3modsBridge.invoke("t3mods", channel, ...args);

  const host = document.createElement("div");
  host.id = ID;
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      dialog { color-scheme: dark; box-sizing: border-box; width: 480px; max-width: calc(100vw - 32px); max-height: 80vh;
        padding: 16px; border: 1px solid #8886; border-radius: 12px; background: #1c1c1f; color: #f4f4f5;
        font: 13px/1.45 system-ui, sans-serif; box-shadow: 0 8px 24px #0006; }
      dialog::backdrop { background: #0008; }
      header, li, .pending { display: flex; align-items: center; gap: 10px; }
      h2 { flex: 1; margin: 0; font-size: 15px; }
      ul { margin: 12px 0 0; padding: 0; list-style: none; }
      li { padding: 8px 0; border-top: 1px solid #8883; }
      label { flex: 1; display: flex; align-items: center; gap: 10px; min-width: 0; overflow-wrap: anywhere; cursor: pointer; }
      input { width: 16px; height: 16px; margin: 0; flex: none; accent-color: #f4f4f5; }
      small { color: #a1a1aa; font-size: 12px; }
      button { flex: none; padding: 4px 10px; border: 1px solid #8886; border-radius: 6px; background: none;
        color: inherit; font: inherit; cursor: pointer; }
      button:disabled, input:disabled { opacity: 0.5; cursor: default; }
      .primary { border-color: transparent; background: #f4f4f5; color: #1c1c1f; }
      .danger { border-color: #f87171; color: #f87171; }
      .pending { margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: #fff1; }
      .pending span { flex: 1; }
      pre { max-height: 200px; margin: 10px 0 0; padding: 6px 8px; overflow: auto; border-radius: 6px; background: #0006;
        font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
      [hidden] { display: none; }
    </style>
    <dialog aria-labelledby="title">
      <header><h2 id="title">Mods</h2><button type="button" id="close">Close</button></header>
      <ul></ul>
      <div id="pending"></div>
      <pre role="status" hidden></pre>
    </dialog>`;
  const [dialog, rows, pending, output] = ["dialog", "ul", "#pending", "pre"].map((query) => root.querySelector(query));

  const element = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const say = (text) => {
    output.textContent = text;
    output.hidden = !text;
  };

  /** Runs one action with the controls disabled, then shows the current state. */
  async function act(action) {
    say("");
    for (const control of root.querySelectorAll("li input, li button, #pending button")) control.disabled = true;
    try {
      await action();
    } catch (error) {
      say(error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ""));
    }
    render(await invoke("list"));
  }

  async function rebuild(frontendDir) {
    say("Rebuilding. This takes a minute or two, and T3 reloads when it's done, which clears unsent text.");
    const result = await invoke("rebuild");
    say(
      result.ok
        ? `Rebuilt. If T3 doesn't reload, open View > Use Custom Frontend… and paste:\n${frontendDir}`
        : `The rebuild failed, so you're still on the old UI.\n${result.message}`,
    );
  }

  function modRow(mod) {
    const toggle = element("input", { type: "checkbox", checked: mod.enabled });
    toggle.addEventListener("change", () => act(() => invoke("set-enabled", mod.name, toggle.checked)));
    const kind = [mod.usesBuild && "UI", mod.usesLoader && "loader"].filter(Boolean).join(" + ");
    const remove = element("button", {
      type: "button",
      textContent: "Delete",
      ariaLabel: `Delete ${mod.name}`,
      disabled: !mod.deletable,
      title: mod.deletable ? "" : "Still running. Turn it off and restart T3 before deleting it.",
    });
    remove.addEventListener("click", () => {
      if (remove.className) return act(() => invoke("delete", mod.name));
      remove.className = "danger";
      remove.textContent = "Move to trash?";
    });
    remove.addEventListener("blur", () => {
      remove.className = "";
      remove.textContent = "Delete";
    });
    return element("li", {}, element("label", {}, toggle, mod.name, element("small", { textContent: kind })), remove);
  }

  function render({ mods, rebuild: toBuild, restart, customSource, frontendDir }) {
    rows.replaceChildren(...mods.map(modRow));
    if (mods.length === 0) rows.append(element("li", { textContent: "No mods in ~/.t3/mods." }));
    pending.replaceChildren();
    if (toBuild.length > 0) {
      const text = `Rebuild to apply: ${toBuild.join(", ")}`;
      const button = element("button", { type: "button", className: "primary", textContent: "Rebuild" });
      button.addEventListener("click", () => act(() => rebuild(frontendDir)));
      pending.append(
        customSource
          ? element("div", { className: "pending" }, element("span", { textContent: `${text}. Run the build command again with --from ${customSource}.` }))
          : element("div", { className: "pending" }, element("span", { textContent: text }), button),
      );
    }
    if (restart.length > 0) {
      const text = `Quit T3 (File > Quit) and open it again to apply: ${restart.join(", ")}`;
      pending.append(element("div", { className: "pending" }, element("span", { textContent: text })));
    }
  }

  // T3's shortcuts must not react to keys pressed in here.
  host.addEventListener("keydown", (event) => event.stopPropagation());
  root.getElementById("close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => host.remove());
  document.documentElement.append(host);
  dialog.showModal();
  void act(async () => {});
})();
