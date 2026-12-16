const { $, $$, showToast, fetchJSON } = window.SceneProofApp;

const groups = {
  layout: ["overlay-offscreen", "overlay-safe-area", "overlay-clipped", "overlay-overlap"],
  contrast: ["overlay-contrast"],
  captions: ["caption-offscreen", "caption-safe-area", "caption-clipped", "caption-contrast"],
  entities: ["entity-offscreen", "entity-safe-area"],
};

const details = {
  layout: {
    title: "Overlay layout · 4 rules",
    body: "Every overlay is tested for leaving the canvas, crossing the safe area, clipping its own text box, and colliding with another overlay. At all 33 samples the eyebrow, headline, subtitle, and footer resolve as one readable stack.",
    code: "overlay-offscreen · overlay-safe-area · overlay-clipped · overlay-overlap · 0 findings",
  },
  contrast: {
    title: "Text contrast · 1 rule",
    body: "Each visible overlay is compared against the pixels behind it at sample time. The AURA One headline and footer keep sufficient contrast against the dark studio and glow.",
    code: "overlay-contrast · 0 findings",
  },
  captions: {
    title: "Caption legibility · 4 rules",
    body: "Scenes with timed cues are checked for captions leaving the canvas, crossing the safe area, clipping their wrapped text, and failing contrast. This launch scene has no caption cues; the rules run on any scene that adds them.",
    code: "caption-offscreen · caption-safe-area · caption-clipped · caption-contrast · 0 findings",
  },
  entities: {
    title: "Entity visibility · 2 rules",
    body: "All 18 scene entities stay on camera at all 33 samples, and protected export entities stay inside their configured export safe area. The speaker, body, glow, ring, and particles never leave the frame.",
    code: "entity-offscreen · entity-safe-area · 0 findings",
  },
};

const state = {
  check: null,
  report: null,
  samples: 33,
  running: false,
  selected: "layout",
  guides: true,
  handle: null,
  probing: false,
};

function selectCheck(id) {
  state.selected = id;
  const detail = details[id];
  if (!detail) return;
  $("#finding-detail").innerHTML = `<h3>${detail.title}</h3><p>${detail.body}</p><code>${detail.code}</code>`;
  $$(".check-item").forEach((item) => item.setAttribute("aria-pressed", String(item.dataset.check === id)));
}

function setGuides(visible) {
  state.guides = visible;
  $("#safe-frame").hidden = !visible;
  $("#live-safe-frame").hidden = !visible;
  $$(".focus-marker").forEach((marker) => { marker.hidden = !visible; });
  $("#toggle-guides").setAttribute("aria-pressed", String(visible));
  $("#toggle-guides").textContent = visible ? "Guides on" : "Guides off";
}

function setResult(ok, title, body) {
  const box = $("#result-box");
  box.className = `result-box${ok ? "" : " err"}`;
  box.innerHTML = `<strong>${title}</strong><p>${body}</p>`;
}

function refreshGroups() {
  const warnings = state.check?.warnings ?? [];
  for (const [group, codes] of Object.entries(groups)) {
    const count = warnings.filter((warning) => codes.includes(warning.code)).length;
    const item = $(`.check-item[data-check="${group}"]`);
    const label = item?.querySelector(".count");
    if (!item || !label) continue;
    label.textContent = `${count} finding${count === 1 ? "" : "s"}`;
    item.classList.toggle("warn", count > 0);
    item.querySelector(".status-icon").textContent = count > 0 ? "!" : "✓";
  }
}

async function replayCheck() {
  if (state.running) return;
  state.running = true;
  const button = $("#run-check");
  button.disabled = true;
  button.textContent = "Replaying…";
  $("#result-badge").className = "badge";
  $("#result-badge").textContent = "Captured pass";
  setResult(true, "Replaying the captured pass", "Stepping through the 33 samples recorded from the real Chromium run. This is a replay of check.json, not a new render.");
  const bars = $$(".coverage-strip i");
  bars.forEach((bar) => bar.classList.remove("done"));
  let index = 0;
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      index = Math.min(state.samples, index + 1);
      const shown = Math.min(bars.length, index);
      for (let i = 0; i < shown; i++) bars[i].classList.add("done");
      $("#check-status").textContent = `Replaying ${index} / ${state.samples}`;
      $("#result-badge").textContent = `${index} / ${state.samples}`;
      if (index >= state.samples) {
        clearInterval(timer);
        resolve();
      }
    }, 38);
  });
  state.running = false;
  button.disabled = false;
  button.textContent = "Replay 33-sample pass";
  const warningCount = state.check?.warnings?.length ?? 0;
  $("#check-status").textContent = `${state.samples} samples · ${warningCount} warnings`;
  $("#result-badge").className = `badge ${warningCount === 0 ? "ok" : "err"}`;
  $("#result-badge").textContent = `${warningCount} warnings`;
  setResult(warningCount === 0, warningCount === 0 ? "Ready for render" : "Warnings found", `${state.samples} samples at 4 per second. Strict mode ${state.check?.strict ? "is enabled" : "is off"} and the captured pass found ${warningCount} warning${warningCount === 1 ? "" : "s"}.`);
  showToast(`${state.samples} samples · ${warningCount} warnings`);
}

async function liveProbe() {
  if (state.probing) return;
  const button = $("#live-probe");
  const badge = $("#live-badge");
  const result = $("#live-result");
  const stage = $("#live-stage");
  const mount = $("#live-mount");
  state.probing = true;
  button.disabled = true;
  button.textContent = "Mounting…";
  badge.className = "badge";
  badge.textContent = "Mounting";
  result.className = "result-box";
  result.innerHTML = "<strong>Mounting the real scene</strong><p>Loading launch.json into the browser runtime and rendering 3.20s.</p>";
  try {
    const scene = await fetchJSON("../assets/launch.json");
    stage.hidden = false;
    mount.innerHTML = "";
    if (state.handle) {
      state.handle.destroy();
      state.handle = null;
    }
    const handle = await window.SceneProof.mount(mount, scene, {
      fit: true,
      fontUrl: "../assets/inter.woff2",
    });
    state.handle = handle;
    setGuides(state.guides);
    handle.renderAt(3.2);
    const issues = handle.check();
    const probe = handle.probe();
    const info = handle.info();
    $("#live-issues").textContent = String(issues.length);
    $("#live-overlays").textContent = `${probe.overlays?.length ?? scene.overlays?.length ?? 0} measured`;
    $("#live-entities").textContent = `${probe.entities?.length ?? scene.entities.length} measured`;
    $("#live-runtime").textContent = `Three ${info.three} · WebGL ${String(info.webglVersion).includes("2") ? "2" : "1"}`;
    $("#live-meta").hidden = false;
    const ok = issues.length === 0;
    badge.className = `badge ${ok ? "ok" : "err"}`;
    badge.textContent = ok ? "0 issues at 3.20s" : `${issues.length} issue${issues.length === 1 ? "" : "s"}`;
    result.className = `result-box${ok ? "" : " err"}`;
    result.innerHTML = ok
      ? `<strong>Live runtime check passed</strong><p>Rendered frame 96 at 3.20s in this tab and ran handle.check(): 0 issues. The probe measured ${probe.overlays?.length ?? 0} overlays and ${probe.entities?.length ?? 0} entities with ${info.webglVersion}.</p>`
      : `<strong>${issues.length} issue${issues.length === 1 ? "" : "s"} at 3.20s</strong><p>${issues.slice(0, 3).map((issue) => `${issue.code}: ${issue.message}`).join(" · ")}</p>`;
    showToast(ok ? "Live runtime check passed at 3.20s" : `${issues.length} live issue(s) found`);
  } catch (error) {
    badge.className = "badge err";
    badge.textContent = "Probe unavailable";
    result.className = "result-box err";
    result.innerHTML = `<strong>Could not mount the live runtime</strong><p>${error instanceof Error ? error.message : String(error)}</p>`;
    showToast(error instanceof Error ? error.message : "Live probe failed");
  } finally {
    state.probing = false;
    button.disabled = false;
    button.textContent = "Probe live runtime";
  }
}

async function init() {
  try {
    state.check = await fetchJSON("../assets/check.json");
    state.report = await fetchJSON("../assets/launch.report.json");
    state.samples = state.check.samples ?? 33;
    const env = state.check.environment ?? {};
    const runtime = env.runtime ?? {};
    const browser = String(env.browser ?? "Chromium");
    $("#meta-three").textContent = runtime.three ?? "187";
    $("#meta-webgl").textContent = String(runtime.webglVersion ?? "WebGL 2.0").replace("WebGL ", "").split(" ")[0];
    $("#meta-samples").textContent = String(state.samples);
    $("#meta-browser").textContent = browser.startsWith("160") ? `Chromium ${browser.split(".")[0]}` : browser;
    const warningCount = state.check.warnings?.length ?? 0;
    $("#check-status").textContent = `${state.samples} samples · ${warningCount} warnings`;
    $("#sum-samples").textContent = `${state.samples} / ${state.samples}`;
    $("#sum-warnings").textContent = String(warningCount);
    $("#foot-meta").textContent = `${state.check.summary.entities} entities · ${state.check.summary.overlays} overlays · ${state.check.summary.tracks} tracks`;
    const bars = $$(".coverage-strip i");
    bars.forEach((bar) => bar.classList.add("done"));
    refreshGroups();
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not load check data");
  }
  selectCheck("layout");
}

$("#run-check").addEventListener("click", replayCheck);
$("#live-probe").addEventListener("click", liveProbe);
$("#toggle-guides").addEventListener("click", () => setGuides(!state.guides));

$$(".check-item").forEach((item) => {
  item.addEventListener("click", () => selectCheck(item.dataset.check));
});

$$(".focus-marker").forEach((marker) => {
  marker.addEventListener("click", () => {
    $$(".focus-marker").forEach((item) => item.setAttribute("aria-pressed", "false"));
    marker.setAttribute("aria-pressed", "true");
    const map = { safe: "layout", read: "contrast" };
    selectCheck(map[marker.dataset.check] ?? "layout");
  });
});

window.addEventListener("pagehide", () => {
  if (state.handle) state.handle.destroy();
});

init();
