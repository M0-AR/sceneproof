const { $, $$, showToast, formatTime, clamp, fetchJSON } = window.SceneProofApp;

const state = {
  baseScene: null,
  scene: null,
  handle: null,
  shot: "hero",
  time: 0,
  playing: true,
  speed: 1,
  loop: true,
  lastFrame: 0,
  selectedId: null,
  remounting: false,
};

const stage = $("#studio-stage");
const timeInput = $("#time");
const timeLabel = $("#time-label");
const playButton = $("#play");
const playIcon = $("#play-icon");

function clone(value) {
  return structuredClone(value);
}

function cameraOverride(scene, position, target, fov) {
  const next = clone(scene);
  next.camera.position = position;
  next.camera.target = target;
  next.camera.fov = fov;
  next.tracks = next.tracks.filter((track) => track.target !== "camera");
  return next;
}

function sceneForShot(shot) {
  const base = state.baseScene;
  if (shot === "wide") return cameraOverride(base, [1.1, 3.4, 13.8], [0.2, 0.3, 0], 24);
  if (shot === "detail") return cameraOverride(base, [1.65, 1.65, 5.7], [0.52, 0.44, 0], 34);
  return clone(base);
}

function updatePlayIcon() {
  playIcon.innerHTML = state.playing
    ? '<rect x="7" y="5" width="3.4" height="14" rx="1"/><rect x="13.6" y="5" width="3.4" height="14" rx="1"/>'
    : '<path d="M8 5v14l11-7z"/>';
  playButton.setAttribute("aria-label", state.playing ? "Pause scene" : "Play scene");
}

function setTime(value, render = true) {
  if (!state.scene) return;
  state.time = clamp(Number(value), 0, state.scene.duration);
  timeInput.value = String(state.time);
  timeLabel.textContent = `${formatTime(state.time)} / ${formatTime(state.scene.duration)}`;
  $$(".timeline-playhead").forEach((el) => {
    el.style.left = `${(state.time / state.scene.duration) * 100}%`;
  });
  if (render && state.handle) state.handle.renderAt(state.time);
}

function tick(now) {
  if (!state.lastFrame) state.lastFrame = now;
  const delta = Math.min(0.1, (now - state.lastFrame) / 1000);
  state.lastFrame = now;
  if (state.playing && state.handle && state.scene) {
    let next = state.time + delta * state.speed;
    if (next >= state.scene.duration) {
      if (state.loop) next = next % state.scene.duration;
      else {
        next = state.scene.duration;
        state.playing = false;
        updatePlayIcon();
      }
    }
    setTime(next);
  }
  requestAnimationFrame(tick);
}

function buildMiniTimeline(scene) {
  const labels = $("#mini-labels");
  const track = $("#mini-track");
  labels.innerHTML = "";
  track.innerHTML = "";
  const head = document.createElement("div");
  head.textContent = "TRACKS";
  labels.appendChild(head);
  const headTrack = document.createElement("div");
  headTrack.className = "timeline-strip-row";
  headTrack.style.position = "relative";
  track.appendChild(headTrack);
  const grouped = new Map();
  for (const item of scene.tracks) {
    if (!grouped.has(item.target)) grouped.set(item.target, []);
    grouped.get(item.target).push(item);
  }
  const rows = [...grouped.entries()].slice(0, 9);
  rows.forEach(([target, items], rowIndex) => {
    const label = document.createElement("div");
    label.textContent = target;
    labels.appendChild(label);
    const row = document.createElement("div");
    row.className = "timeline-strip-row";
    items.forEach((item) => {
      for (const key of item.keys) {
        const dot = document.createElement("span");
        dot.className = "timeline-key";
        dot.style.left = `${(key.t / scene.duration) * 100}%`;
        dot.style.background = ["var(--cyan)", "var(--violet)", "var(--pink)", "var(--lime)"][rowIndex % 4];
        dot.title = `${target}.${item.property} · ${key.t.toFixed(2)}s`;
        row.appendChild(dot);
      }
    });
    track.appendChild(row);
  });
  const playhead = document.createElement("div");
  playhead.className = "timeline-playhead";
  playhead.style.left = "0%";
  headTrack.appendChild(playhead);
}

function renderEntityList(scene) {
  const list = $("#entity-list");
  list.innerHTML = "";
  const items = [
    { id: "camera", type: "camera", label: "camera" },
    ...scene.entities.map((entity) => ({ id: entity.id, type: entity.type, label: entity.id })),
    ...(scene.overlays ?? []).map((overlay) => ({ id: overlay.id, type: "overlay", label: overlay.id })),
  ];
  items.forEach((item) => {
    const button = document.createElement("button");
    button.className = "entity-row";
    button.type = "button";
    button.setAttribute("aria-pressed", String(item.id === state.selectedId));
    button.innerHTML = `<code>${item.label}</code><span>${item.type}</span>`;
    button.addEventListener("click", () => selectEntity(item.id));
    list.appendChild(button);
  });
}

function selectEntity(id) {
  state.selectedId = id;
  const scene = state.scene;
  const entity = scene.entities.find((item) => item.id === id);
  const overlay = (scene.overlays ?? []).find((item) => item.id === id);
  const name = $("#object-name");
  const type = $("#object-type");
  const material = $("#object-material");
  const geometry = $("#object-geometry");
  const tracks = $("#object-tracks");
  tracks.innerHTML = "";
  $$(".entity-row").forEach((row) => row.setAttribute("aria-pressed", String(row.querySelector("code")?.textContent === id)));

  if (id === "camera") {
    name.textContent = "camera";
    type.textContent = "perspective camera";
    material.textContent = `${scene.camera.fov}° fov`;
    geometry.textContent = `near ${scene.camera.near} · far ${scene.camera.far}`;
    $("#pos-x").value = String(scene.camera.position[0]);
    $("#pos-y").value = String(scene.camera.position[1]);
    $("#pos-z").value = String(scene.camera.position[2]);
    $("#scale").value = "1";
  } else if (entity) {
    name.textContent = entity.id;
    type.textContent = entity.type;
    const position = entity.position ?? [0, 0, 0];
    $("#pos-x").value = String(position[0]);
    $("#pos-y").value = String(position[1]);
    $("#pos-z").value = String(position[2]);
    const scale = entity.scale ?? 1;
    $("#scale").value = Array.isArray(scale) ? scale.join(", ") : String(scale);
    if (entity.type === "mesh") {
      material.textContent = entity.material;
      geometry.textContent = entity.geometry.type;
    } else if (entity.type === "particles") {
      material.textContent = "points";
      geometry.textContent = `${entity.count} particles`;
    } else {
      material.textContent = "—";
      geometry.textContent = entity.type;
    }
  } else if (overlay) {
    name.textContent = overlay.id;
    type.textContent = "overlay";
    material.textContent = overlay.font ?? "Inter";
    geometry.textContent = overlay.origin ?? "top-left";
    $("#pos-x").value = String(overlay.x ?? 0);
    $("#pos-y").value = String(overlay.y ?? 0);
    $("#pos-z").value = "0";
    $("#scale").value = "1";
  }

  const matched = scene.tracks.filter((track) => track.target === id);
  if (!matched.length) {
    const empty = document.createElement("div");
    empty.className = "schema-node";
    empty.textContent = "No animation tracks";
    tracks.appendChild(empty);
  }
  matched.forEach((track) => {
    const row = document.createElement("div");
    row.className = "schema-node";
    row.innerHTML = `<b>${track.property}</b> <span>${track.keys.length} keys</span>`;
    tracks.appendChild(row);
  });
}

function populateScene(scene) {
  $("#scene-title").textContent = scene.meta.title;
  $("#scene-meta").textContent = `${scene.canvas.width} × ${scene.canvas.height} · ${scene.duration.toFixed(2)}s · ${scene.fps} fps`;
  $("#fps-label").textContent = `${scene.fps} fps · ${Math.round(scene.duration * scene.fps)} frames`;
  $("#look-canvas").textContent = `${scene.canvas.width} × ${scene.canvas.height}`;
  $("#look-duration").textContent = `${scene.duration.toFixed(2)} s`;
  $("#look-fps").textContent = String(scene.fps);
  $("#look-frames").textContent = String(Math.round(scene.duration * scene.fps));
  $("#look-env").textContent = scene.environment;
  $("#look-exposure").textContent = String(scene.look.exposure);
  $("#look-vignette").textContent = String(scene.look.vignette);
  $("#look-entities").textContent = String(scene.entities.length);
  $("#fov").value = String(scene.camera.fov);
  $("#fov-value").textContent = `${scene.camera.fov}°`;
  $("#near").value = String(scene.camera.near);
  $("#far").value = String(scene.camera.far);
  $("#cam-x").value = String(scene.camera.position[0]);
  $("#cam-y").value = String(scene.camera.position[1]);
  $("#cam-z").value = String(scene.camera.position[2]);
  $("#target-x").value = String(scene.camera.target[0]);
  $("#target-y").value = String(scene.camera.target[1]);
  timeInput.max = String(scene.duration);
  setTime(0, false);
  buildMiniTimeline(scene);
  renderEntityList(scene);
  $("#object-name").textContent = "Select an entity";
  $("#object-type").textContent = "scene graph inspector";
  $("#object-material").textContent = "—";
  $("#object-geometry").textContent = "—";
  $("#object-tracks").innerHTML = "";
}

async function mountScene(scene) {
  state.remounting = true;
  if (state.handle) {
    state.handle.destroy();
    state.handle = null;
  }
  stage.innerHTML = "";
  state.scene = scene;
  populateScene(scene);
  try {
    state.handle = await window.SceneProof.mount(stage, scene, {
      fit: true,
      fontUrl: "../assets/inter.woff2",
    });
    state.handle.renderAt(state.time);
    const info = state.handle.info();
    $("#runtime-status").textContent = `WebGL ${info.webglVersion.includes("2") ? "2" : "1"} · Three ${info.three}`;
    $("#runtime-status").className = "app-pill cyan";
    setTime(state.time);
  } catch (error) {
    stage.innerHTML = `<div style="position:absolute;inset:0;display:grid;place-items:center;padding:30px;text-align:center;color:#ffb3bf;font-size:0.8rem">${error instanceof Error ? error.message : String(error)}</div>`;
    $("#runtime-status").textContent = "WebGL unavailable";
    $("#runtime-status").className = "app-pill amber";
  } finally {
    state.remounting = false;
  }
}

async function init() {
  try {
    state.baseScene = await fetchJSON("../assets/launch.json");
    state.scene = sceneForShot("hero");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) state.playing = false;
    await mountScene(state.scene);
    updatePlayIcon();
    requestAnimationFrame(tick);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not load the scene");
  }
}

playButton.addEventListener("click", () => {
  state.playing = !state.playing;
  state.lastFrame = 0;
  updatePlayIcon();
});

timeInput.addEventListener("input", () => {
  state.playing = false;
  updatePlayIcon();
  setTime(Number(timeInput.value));
});

$("#loop").addEventListener("change", (event) => { state.loop = event.target.value === "on"; });
$("#speed").addEventListener("change", (event) => { state.speed = Number(event.target.value); });

$$("[data-shot]").forEach((button) => {
  button.addEventListener("click", async () => {
    const shot = button.dataset.shot;
    $$("[data-shot]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    state.shot = shot;
    $("#scene-select").value = shot;
    await mountScene(sceneForShot(shot));
  });
});

$("#scene-select").addEventListener("change", async (event) => {
  const shot = event.target.value;
  $$("[data-shot]").forEach((item) => item.setAttribute("aria-pressed", String(item.dataset.shot === shot)));
  state.shot = shot;
  await mountScene(sceneForShot(shot));
});

function toggleGuide() {
  const frame = $("#safe-frame");
  frame.hidden = !frame.hidden;
  $("#grid-switch").setAttribute("aria-pressed", String(!frame.hidden));
  $("#toggle-grid").setAttribute("aria-pressed", String(!frame.hidden));
  if (frame.hidden) {
    frame.style.display = "none";
  } else {
    frame.style.display = "";
    frame.style.position = "absolute";
    frame.style.inset = "7.5% 7.8%";
    frame.style.zIndex = "5";
  }
}

$("#toggle-grid").addEventListener("click", toggleGuide);
$("#grid-switch").addEventListener("click", toggleGuide);

$("#toggle-reduce").addEventListener("click", () => {
  state.playing = !state.playing;
  $("#toggle-reduce").setAttribute("aria-pressed", String(!state.playing));
  $("#motion-switch").setAttribute("aria-pressed", String(!state.playing));
  updatePlayIcon();
});

$("#motion-switch").addEventListener("click", () => {
  state.playing = !state.playing;
  $("#toggle-reduce").setAttribute("aria-pressed", String(!state.playing));
  updatePlayIcon();
});

$("#fov").addEventListener("input", (event) => {
  $("#fov-value").textContent = `${event.target.value}°`;
});

$("#fov").addEventListener("change", async (event) => {
  if (!state.baseScene) return;
  const next = sceneForShot(state.shot);
  next.camera.fov = Number(event.target.value);
  next.tracks = next.tracks.filter((track) => !(track.target === "camera" && track.property === "fov"));
  await mountScene(next);
});

$("#export-still").addEventListener("click", () => {
  const canvas = stage.querySelector("canvas");
  if (!canvas) {
    showToast("The renderer is not ready yet");
    return;
  }
  const link = document.createElement("a");
  link.download = `sceneproof-studio-${state.time.toFixed(2)}s.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  showToast("Still exported from the live renderer");
});

$("#run-check").addEventListener("click", () => {
  const result = $("#runtime-result");
  if (!state.handle) {
    showToast("The renderer is not ready yet");
    return;
  }
  const issues = state.handle.check();
  result.className = `result-box${issues.length ? " err" : ""}`;
  result.innerHTML = issues.length
    ? `<strong>${issues.length} runtime issue${issues.length === 1 ? "" : "s"}</strong><p>${issues.slice(0, 2).map((issue) => issue.message).join(" · ")}</p>`
    : "<strong>0 runtime issues</strong><p>All runtime rules pass at this timecode: layout, contrast, captions, and entities.</p>";
  showToast(issues.length ? `${issues.length} issue(s) found` : "Runtime check passed");
});

$("#copy-scene").addEventListener("click", () => {
  if (!state.scene) return;
  window.SceneProofApp.copyText(JSON.stringify(state.scene, null, 2), "Scene JSON copied");
});

$("#open-json").addEventListener("click", () => {
  window.open("../assets/launch.json", "_blank", "noopener");
});

init();
