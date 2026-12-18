// Optional borderless Neutralino shell. Native frames own their window state.
(() => {
  let initialization;
  function init() {
    if (initialization) return initialization;
    const root = document.documentElement, native = globalThis.Neutralino;
    if (root.classList.contains("window-native") || !native?.window) return Promise.resolve();
    const win = native.window, byId = id => document.getElementById(id), button = byId("window-maximize");
    let request = 0, changing = false, resizeSetup;
    const run = action => Promise.resolve().then(action).catch(error => {
      console.warn("Window control failed:", error?.message ?? String(error));
    });
    // Neutralino 6.9 borderless startup removes WS_THICKFRAME on Windows.
    // Share a pending repair, retrying a failed one on the next window event.
    function ensureResizable() {
      if (globalThis.NL_OS === "Windows") {
        return resizeSetup ??= Promise.resolve().then(() => win.setSize({ resizable: true })).catch(error => {
          resizeSetup = undefined;
          throw error;
        });
      }
    }
    async function sync() {
      const id = ++request, maximized = Boolean(await win.isMaximized());
      if (id !== request) return;
      root.classList.toggle("window-maximized", maximized);
      if (!button) return;
      button.title = maximized ? "还原窗口" : "最大化";
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", String(maximized));
    }
    async function toggle() {
      if (changing) return;
      changing = true;
      if (button) button.disabled = true;
      ++request;
      try {
        await ensureResizable();
        if (await win.isMaximized()) await win.unmaximize();
        else await win.maximize();
        await sync();
      } finally {
        changing = false;
        if (button) button.disabled = false;
      }
    }
    byId("title-bar-drag")?.addEventListener("dblclick", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      return run(toggle);
    });
    const actions = { maximize: toggle, minimize: () => win.minimize(), close: () => native.app.exit() };
    for (const [name, fn] of Object.entries(actions)) byId("window-" + name)?.addEventListener("click", () => run(fn));
    const refresh = () => run(async () => { await ensureResizable(); await sync(); });
    globalThis.addEventListener("resize", refresh);
    const events = ["ready", "windowMaximize", "windowRestore", "windowFocus"];
    return initialization = Promise.all([
      run(() => win.setDraggableRegion("title-bar-drag")), refresh(),
      ...events.map(name => run(() => native.events.on(name, refresh))),
    ]).then(() => undefined);
  }
  globalThis.NpmSafeWindowControls = { init };
})();
