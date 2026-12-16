const { $, $$, showToast, formatTime, clamp, fetchJSON } = window.SceneProofApp;

const state = {
  scene: null,
  selectedTrack: 0,
  selectedKey: 0,
  time: 0,
  playing: false,
  speed: 1,
  loop: true,
  filter: "all",
  lastFrame: 0,
  verify: null,
  expectations: [],
};

const colors = ["cyan", "violet", "pink", "lime"];

function trackColor(target) {
  let hash = 0;
  for (const char of target) hash = (hash * 31 + char.charCodeAt(0)) % colors.length;
  return colors[hash];
}

function keyValueLabel(value) {
  if (Array.isArray(value)) return value.map((item) => Number(item).toFixed(2)).join(" · ");
  return Number(value).toFixed(2);
}

function updatePlayIcon() {
  $("#play-icon").innerHTML = state.playing
    ? '<rect x="7" y="5" width="3.4" height="14" rx="1"/><rect x="13.6" y="5" width="3.4" height="14" rx="1"/>'
    : '<path d="M8 5v14l11-7z"/>';
  $("#play").setAttribute("aria-label", state.playing ? "Pause timeline" : "Play timeline");
}

function positionPlayhead() {
  const row = $(".timeline-row-track");
  if (!row || !state.scene) return;
  const editor = $("#timeline-editor");
  const rowRect = row.getBoundingClientRect();
  const editorRect = editor.getBoundingClientRect();
  const left = rowRect.left - editorRect.left + rowRect.width * (state.time / state.scene.duration);
  $("#playhead").style.left = `${left}px`;
  $("#playhead").style.top = `${rowRect.top - editorRect.top}px`;
  $("#playhead").style.bottom = "12px";
}

function setTime(value) {
  if (!state.scene) return;
  state.time = clamp(Number(value) || 0, 0, state.scene.duration);
  $("#time-label").textContent = `${formatTime(state.time)} / ${formatTime(state.scene.duration)}`;
  $("#frame-label").textContent = `Frame ${Math.round(state.time * state.scene.fps)}`;
  positionPlayhead();
}

function tick(now) {
  if (!state.lastFrame) state.lastFrame = now;
  const delta = Math.min(0.1, (now - state.lastFrame) / 1000);
  state.lastFrame = now;
  if (state.playing && state.scene) {
    let next = state.time + delta * state.speed;
    if (next >= state.scene.duration) {
      if (state.loop) next %= state.scene.duration;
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

function selectKey(trackIndex, keyIndex) {
  state.selectedTrack = trackIndex;
  state.selectedKey = keyIndex;
  const track = state.scene.tracks[trackIndex];
  const key = track.keys[keyIndex];
  setTime(key.t);
  $("#selected-track").textContent = `${track.target}.${track.property}`;
  $("#selected-time").textContent = `keyframe ${keyIndex} · ${key.t.toFixed(2)}s`;
  $("#key-count").textContent = `${track.keys.length} key${track.keys.length === 1 ? "" : "s"}`;
  $("#value-grid").innerHTML = "";
  const values = Array.isArray(key.value)
    ? key.value.map((value, index) => ({ label: ["X", "Y", "Z"][index] ?? `V${index}`, value }))
    : [{ label: "Value", value: key.value }];
  values.forEach(({ label, value }) => {
    const item = document.createElement("div");
    item.className = "kv";
    item.innerHTML = `<small>${label}</small><strong>${Number(value).toFixed(3)}</strong>`;
    $("#value-grid").appendChild(item);
  });
  const ease = document.createElement("div");
  ease.className = "kv";
  ease.innerHTML = `<small>Ease</small><strong>${key.ease ?? "linear"}</strong>`;
  $("#value-grid").appendChild(ease);
  renderCurve(track, keyIndex);
  renderKeyList(track, keyIndex);
  $$(".key").forEach((button) => {
    const active = Number(button.dataset.track) === trackIndex && Number(button.dataset.key) === keyIndex;
    button.setAttribute("aria-pressed", String(active));
    button.style.outline = active ? "2px solid rgba(255,255,255,0.8)" : "";
    button.style.outlineOffset = active ? "2px" : "";
  });
}

function renderKeyList(track, activeKey) {
  const list = $("#key-list");
  list.innerHTML = "";
  track.keys.forEach((key, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "entity-row";
    button.setAttribute("aria-pressed", String(index === activeKey));
    button.innerHTML = `<code>${key.t.toFixed(2)}s</code><span>${keyValueLabel(key.value)}</span>`;
    button.addEventListener("click", () => selectKey(state.scene.tracks.indexOf(track), index));
    list.appendChild(button);
  });
}

function renderCurve(track, activeKey) {
  const width = 260;
  const height = 170;
  const pad = { left: 22, right: 12, top: 14, bottom: 22 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const vectors = track.keys.map((key) => (Array.isArray(key.value) ? key.value : [key.value]));
  const componentIndex = vectors[0].reduce((best, _, index) => {
    const values = vectors.map((vector) => Number(vector[index] ?? 0));
    const spread = Math.max(...values) - Math.min(...values);
    const bestValues = vectors.map((vector) => Number(vector[best] ?? 0));
    const bestSpread = Math.max(...bestValues) - Math.min(...bestValues);
    return spread > bestSpread ? index : best;
  }, 0);
  const component = (value) => Number((Array.isArray(value) ? value[componentIndex] : value) ?? 0);
  const values = track.keys.map((key) => component(key.value));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (t) => pad.left + (t / state.scene.duration) * innerW;
  const y = (value) => pad.top + (1 - (value - min) / span) * innerH;
  const path = track.keys.map((key, index) => `${index ? "L" : "M"}${x(key.t).toFixed(1)},${y(component(key.value)).toFixed(1)}`).join(" ");
  $("#curve-path").setAttribute("d", path);
  $("#curve-path").style.stroke = ["#61e7ff", "#9584ff", "#ff7ac2", "#7bf1b3"][state.scene.tracks.indexOf(track) % 4];
  const grid = $("#curve-grid");
  grid.innerHTML = "";
  for (let i = 0; i <= 4; i++) {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(pad.left));
    line.setAttribute("x2", String(width - pad.right));
    line.setAttribute("y1", String(pad.top + (innerH / 4) * i));
    line.setAttribute("y2", String(pad.top + (innerH / 4) * i));
    line.setAttribute("class", "curve-grid");
    grid.appendChild(line);
  }
  const labels = [
    { x: pad.left, y: height - 5, text: "0s" },
    { x: width - pad.right, y: height - 5, text: `${state.scene.duration}s` },
    { x: 2, y: pad.top + 3, text: max.toFixed(1) },
    { x: 2, y: pad.top + innerH, text: min.toFixed(1) },
  ];
  labels.forEach((item) => {
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", String(item.x));
    text.setAttribute("y", String(item.y));
    text.setAttribute("class", "curve-label");
    text.textContent = item.text;
    grid.appendChild(text);
  });
  const keys = $("#curve-keys");
  keys.innerHTML = "";
  track.keys.forEach((key, index) => {
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", String(x(key.t)));
    circle.setAttribute("cy", String(y(component(key.value))));
    circle.setAttribute("r", index === activeKey ? "5" : "3.6");
    circle.setAttribute("class", "curve-key");
    circle.setAttribute("tabindex", "0");
    circle.setAttribute("role", "button");
    circle.setAttribute("aria-label", `Key ${index} at ${key.t.toFixed(2)} seconds`);
    circle.addEventListener("click", () => selectKey(state.scene.tracks.indexOf(track), index));
    circle.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectKey(state.scene.tracks.indexOf(track), index);
      }
    });
    keys.appendChild(circle);
  });
}

function buildTimeline(scene) {
  const rows = $("#timeline-rows");
  rows.innerHTML = "";
  scene.tracks.forEach((track, trackIndex) => {
    if (state.filter !== "all" && track.target !== state.filter) return;
    const row = document.createElement("div");
    row.className = "timeline-row";
    const label = document.createElement("div");
    label.className = "timeline-row-label";
    label.title = `${track.target}.${track.property}`;
    label.innerHTML = `<span class="track-dot ${trackColor(track.target)}"></span>${track.target}.${track.property}`;
    const lane = document.createElement("div");
    lane.className = "timeline-row-track";
    const first = track.keys[0];
    const last = track.keys[track.keys.length - 1];
    if (first && last && last.t > first.t) {
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.style.left = `${(first.t / scene.duration) * 100}%`;
      bar.style.width = `${((last.t - first.t) / scene.duration) * 100}%`;
      lane.appendChild(bar);
    }
    track.keys.forEach((key, keyIndex) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `key ${trackColor(track.target)}`;
      button.style.left = `${(key.t / scene.duration) * 100}%`;
      button.dataset.track = String(trackIndex);
      button.dataset.key = String(keyIndex);
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", `${track.target}.${track.property} key ${keyIndex}, ${key.t.toFixed(2)} seconds, ${keyValueLabel(key.value)}`);
      button.title = `${track.target}.${track.property} · ${key.t.toFixed(2)}s · ${keyValueLabel(key.value)}`;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        selectKey(trackIndex, keyIndex);
      });
      lane.appendChild(button);
    });
    lane.addEventListener("click", (event) => {
      if (event.target.closest(".key")) return;
      const rect = lane.getBoundingClientRect();
      state.playing = false;
      updatePlayIcon();
      setTime(((event.clientX - rect.left) / rect.width) * scene.duration);
    });
    row.append(label, lane);
    rows.appendChild(row);
  });
  requestAnimationFrame(positionPlayhead);
}

function buildTargets(scene, report) {
  const map = new Map();
  scene.tracks.forEach((track, index) => {
    if (!map.has(track.target)) map.set(track.target, { count: 0, first: index });
    map.get(track.target).count += track.keys.length;
  });
  const list = $("#target-list");
  list.innerHTML = "";
  [...map.entries()].forEach(([target, info]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "entity-row";
    button.setAttribute("aria-pressed", String(state.filter === target));
    button.innerHTML = `<code>${target}</code><span>${info.count} keys</span>`;
    button.addEventListener("click", () => {
      state.filter = state.filter === target ? "all" : target;
      buildTimeline(scene);
      buildTargets(scene, report);
      selectKey(info.first, 0);
    });
    list.appendChild(button);
  });
}

function expectationTime(id, result) {
  const item = state.expectations.find((expectation) => expectation.id === id);
  if (!item) return 0;
  if (item.type === "visible" || item.type === "hidden" || item.type === "moves" || item.type === "staysInFrame") {
    return Array.isArray(item.during) ? item.during[0] : 0;
  }
  if (item.type === "appearsBefore" && Array.isArray(result?.trace)) {
    return result.trace.find((entry) => entry.then)?.t ?? 0;
  }
  return 0;
}

function renderBrief(verify, expectations) {
  const list = $("#brief-list");
  const badge = $("#brief-badge");
  list.innerHTML = "";
  const byId = new Map(verify.results.map((result) => [result.id, result]));
  badge.className = `badge ${verify.ok ? "ok" : "err"}`;
  badge.textContent = `${verify.passed} / ${verify.passed + verify.failed} pass`;
  expectations.forEach((expectation) => {
    const result = byId.get(expectation.id);
    if (!result) return;
    const card = document.createElement("article");
    card.className = `brief-card${result.ok ? "" : " fail"}`;
    card.setAttribute("role", "listitem");
    const time = expectationTime(expectation.id, result);
    const traceCount = Array.isArray(result.trace) ? result.trace.length : 0;
    card.innerHTML = `
      <div class="brief-card-head">
        <code>${expectation.id}</code>
        <span class="badge ${result.ok ? "ok" : "err"}">${result.ok ? "pass" : "fail"}</span>
      </div>
      <p><b>${result.expected}</b></p>
      <p>${result.actual}</p>
      <small>${expectation.type} · ${traceCount} trace samples · ${result.ok ? "✓ matched" : "✗ mismatch"}</small>
      <button class="btn-app" type="button">Jump to ${time.toFixed(2)}s</button>`;
    card.querySelector("button").addEventListener("click", () => {
      state.playing = false;
      updatePlayIcon();
      setTime(time);
      positionPlayhead();
    });
    list.appendChild(card);
  });
}

async function init() {
  try {
    state.scene = await fetchJSON("../assets/launch.json");
    const report = await fetchJSON("../assets/launch.report.json");
    const [expectations, verify] = await Promise.all([
      fetchJSON("../assets/launch.expect.json"),
      fetchJSON("../assets/launch.verify.json"),
    ]);
    state.expectations = expectations.expectations ?? [];
    state.verify = verify;
    const totalKeys = state.scene.tracks.reduce((sum, track) => sum + track.keys.length, 0);
    $("#scene-title").textContent = state.scene.meta.title;
    $("#scene-meta").textContent = `${state.scene.canvas.width} × ${state.scene.canvas.height} · ${state.scene.duration.toFixed(2)}s · ${state.scene.fps} fps`;
    $("#stat-entities").textContent = String(state.scene.entities.length);
    $("#stat-materials").textContent = String(Object.keys(state.scene.materials).length);
    $("#stat-overlays").textContent = String(state.scene.overlays.length);
    $("#stat-tracks").textContent = String(state.scene.tracks.length);
    $("#stat-keys").textContent = String(totalKeys);
    $("#stat-frames").textContent = String(report.scene.duration * state.scene.fps);
    $("#timeline-status").textContent = `${state.scene.tracks.length} tracks · ${totalKeys} keys`;
    $("#time-label").textContent = `00:00.0 / ${formatTime(state.scene.duration)}`;
    buildTargets(state.scene, report);
    buildTimeline(state.scene);
    const first = state.scene.tracks.findIndex((track) => track.target === "aura" && track.property === "position");
    selectKey(first >= 0 ? first : 0, 0);
    setTime(state.scene.tracks[first >= 0 ? first : 0].keys[0].t);
    renderBrief(verify, state.expectations);
    updatePlayIcon();
    requestAnimationFrame(tick);
    window.addEventListener("resize", positionPlayhead);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not load the timeline");
  }
}

$("#play").addEventListener("click", () => {
  state.playing = !state.playing;
  state.lastFrame = 0;
  updatePlayIcon();
});

$("#go-start").addEventListener("click", () => {
  state.playing = false;
  updatePlayIcon();
  setTime(0);
});

$("#go-end").addEventListener("click", () => {
  state.playing = false;
  updatePlayIcon();
  setTime(state.scene?.duration ?? 0);
});

$("#speed").addEventListener("change", (event) => { state.speed = Number(event.target.value); });

$("#loop-switch").addEventListener("click", (event) => {
  state.loop = event.currentTarget.getAttribute("aria-pressed") !== "true";
});


$("#ruler").addEventListener("click", (event) => {
  if (!state.scene) return;
  const rows = $("#timeline-rows");
  const row = $(".timeline-row-track");
  if (!row) return;
  const rect = row.getBoundingClientRect();
  state.playing = false;
  updatePlayIcon();
  setTime(((event.clientX - rect.left) / rect.width) * state.scene.duration);
  rows.focus?.();
});


$$("[data-copy-value]").forEach((button) => {
  button.addEventListener("click", () => window.SceneProofApp.copyText(button.dataset.copyValue, "Copied"));
});

init();
