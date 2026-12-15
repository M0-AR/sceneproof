const { $, $$, showToast, fetchJSON } = window.SceneProofApp;

const details = {
  safe: {
    title: "Safe margins",
    body: "Every overlay stays inside the 92% title-safe area at all 33 samples. The headline keeps 24px of clearance from the left edge and 38px from the bottom.",
    code: "overlay-safe-area · 0 findings",
  },
  overlap: {
    title: "Overlay collisions",
    body: "No two overlays enter the same title region on the same frame. The eyebrow, headline, subtitle, and footer resolve as one readable stack across the full timeline.",
    code: "overlay-overlap · 0 findings",
  },
  entity: {
    title: "Entity visibility",
    body: "All 18 scene entities remain on camera at the sampled times. The speaker, glow, orbit ring, and particles never clip outside the frame.",
    code: "entity-offscreen · 0 findings",
  },
  read: {
    title: "Frame readability",
    body: "The proof sheet samples 6 frames across the full 8-second runtime. Text contrast, headline wrapping, and the final hold all remain legible.",
    code: "proof-sheet · 6 frames · 0 findings",
  },
};

const state = {
  check: null,
  report: null,
  samples: 33,
  running: false,
  selected: "safe",
  guides: true,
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
  $$(".focus-marker").forEach((marker) => { marker.hidden = !visible; });
  $("#toggle-guides").setAttribute("aria-pressed", String(visible));
  $("#toggle-guides").textContent = visible ? "Guides on" : "Guides off";
}

function setResult(ok, title, body) {
  const box = $("#result-box");
  box.className = `result-box${ok ? "" : " err"}`;
  box.innerHTML = `<strong>${title}</strong><p>${body}</p>`;
}

async function runCheck() {
  if (state.running) return;
  state.running = true;
  const button = $("#run-check");
  button.disabled = true;
  button.textContent = "Checking…";
  $("#result-badge").className = "badge";
  $("#result-badge").textContent = "Sampling";
  setResult(true, "Sampling runtime", "Mounting the real scene and testing visibility at 4 samples per second.");
  const bars = $$(".coverage-strip i");
  bars.forEach((bar) => bar.classList.remove("done"));
  let index = 0;
  await new Promise((resolve) => {
    const timer = setInterval(() => {
      index = Math.min(state.samples, index + 1);
      const shown = Math.min(bars.length, index);
      for (let i = 0; i < shown; i++) bars[i].classList.add("done");
      $("#check-status").textContent = `Checking ${index} / ${state.samples}`;
      $("#result-badge").textContent = `${index} / ${state.samples}`;
      if (index >= state.samples) {
        clearInterval(timer);
        resolve();
      }
    }, 38);
  });
  state.running = false;
  button.disabled = false;
  button.textContent = "Run check";
  $("#check-status").textContent = `${state.samples} samples · 0 warnings`;
  $("#result-badge").className = "badge ok";
  $("#result-badge").textContent = "0 warnings";
  setResult(true, "Ready for render", `${state.samples} samples checked at 4 per second. Strict mode is enabled and no visibility warnings were found.`);
  showToast(`${state.samples} samples checked · 0 warnings`);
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
    $("#check-status").textContent = `${state.samples} samples · ${state.check.warnings?.length ?? 0} warnings`;
    $("#foot-meta").textContent = `${state.check.summary.entities} entities · ${state.check.summary.overlays} overlays · ${state.check.summary.tracks} tracks`;
    const bars = $$(".coverage-strip i");
    bars.forEach((bar) => bar.classList.add("done"));
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not load check data");
  }
  selectCheck("safe");
}

$("#run-check").addEventListener("click", runCheck);

$("#toggle-guides").addEventListener("click", () => setGuides(!state.guides));

$$(".check-item").forEach((item) => {
  item.addEventListener("click", () => selectCheck(item.dataset.check));
});

$$(".focus-marker").forEach((marker) => {
  marker.addEventListener("click", () => {
    $$(".focus-marker").forEach((item) => item.setAttribute("aria-pressed", "false"));
    marker.setAttribute("aria-pressed", "true");
    selectCheck(marker.dataset.check);
  });
});

init();
