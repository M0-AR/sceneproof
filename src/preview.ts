export const PREVIEW_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SceneProof Preview</title>
<style>
@font-face{font-family:"Inter";src:url("/__sceneproof/inter.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}
:root{color-scheme:dark;--bg:#070a10;--panel:#0d121b;--line:rgba(255,255,255,.08);--text:#eef4fb;--muted:#8b98ab;--accent:#4fd1ff;--accent-2:#8b7bff}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg);color:var(--text);font-family:"Inter",system-ui,sans-serif;font-size:14px}
body{overflow:hidden}
#app{display:flex;flex-direction:column;height:100%;background:radial-gradient(1200px 600px at 50% -10%,rgba(79,209,255,.09),transparent 60%),radial-gradient(900px 500px at 85% 110%,rgba(139,123,255,.08),transparent 60%),var(--bg)}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:20px;height:56px;padding:0 22px;border-bottom:1px solid var(--line);background:rgba(9,13,20,.72);backdrop-filter:blur(16px);flex:0 0 auto}
.brand{display:flex;align-items:center;gap:10px;font-weight:650;letter-spacing:-.01em;font-size:15px}
.mark{width:18px;height:18px;border-radius:6px;background:conic-gradient(from 210deg at 50% 50%,#4fd1ff,#8b7bff,#ff7ac2,#4fd1ff);box-shadow:0 0 22px rgba(79,209,255,.4)}
.badge{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);background:rgba(79,209,255,.1);border:1px solid rgba(79,209,255,.24);border-radius:999px;padding:3px 8px}
.meta{display:flex;align-items:center;gap:14px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden}
.meta strong{color:var(--text);font-weight:550}
.meta .dot{width:3px;height:3px;border-radius:50%;background:#3a4556}
#viewport{position:relative;flex:1 1 auto;min-height:0;margin:14px 18px 10px;border:1px solid var(--line);border-radius:16px;overflow:hidden;background:#000;box-shadow:0 26px 80px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.04)}
#stage{position:absolute;inset:0}
#loading{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(5,7,12,.86);z-index:20;transition:opacity .25s ease;font-size:13px;color:var(--muted);text-align:center;padding:24px}
#loading.hidden{opacity:0;pointer-events:none}
.spinner{width:26px;height:26px;border-radius:50%;border:2px solid rgba(255,255,255,.12);border-top-color:var(--accent);animation:spin .8s linear infinite}
#loading.error .spinner{display:none}
#loading.error{color:#ff9fb0}
@keyframes spin{to{transform:rotate(360deg)}}
.controls{display:flex;align-items:center;gap:14px;height:62px;padding:0 22px 6px;flex:0 0 auto}
.play{appearance:none;border:1px solid rgba(79,209,255,.36);background:linear-gradient(180deg,rgba(79,209,255,.2),rgba(79,209,255,.08));color:#e9fbff;height:34px;min-width:76px;padding:0 16px;border-radius:999px;font:inherit;font-weight:600;font-size:13px;cursor:pointer;transition:transform .12s ease,background .12s ease}
.play:hover{background:linear-gradient(180deg,rgba(79,209,255,.3),rgba(79,209,255,.12))}
.play:active{transform:translateY(1px)}
.play:focus-visible,#scrub:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
#scrub{appearance:none;-webkit-appearance:none;flex:1;height:18px;background:transparent;cursor:pointer}
#scrub::-webkit-slider-runnable-track{height:4px;border-radius:999px;background:linear-gradient(90deg,var(--accent),var(--accent-2)) 0/var(--fill,0%) 100% no-repeat,rgba(255,255,255,.12)}
#scrub::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:#fff;border:2px solid var(--accent);box-shadow:0 2px 10px rgba(0,0,0,.5)}
#scrub::-moz-range-track{height:4px;border-radius:999px;background:rgba(255,255,255,.12)}
#scrub::-moz-range-progress{height:4px;border-radius:999px;background:linear-gradient(90deg,var(--accent),var(--accent-2))}
#scrub::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#fff;border:2px solid var(--accent)}
.readout{min-width:132px;text-align:right;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.readout b{color:var(--text);font-weight:550}
.loop{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:12px;cursor:pointer;user-select:none}
.loop input{accent-color:var(--accent)}
@media (max-width:680px){.meta .optional{display:none}.topbar{padding:0 14px}.controls{padding:0 14px 6px;gap:10px}#viewport{margin:10px 10px 8px}.readout{min-width:104px}}
</style>
</head>
<body>
<div id="app">
  <header class="topbar">
    <div class="brand"><span class="mark"></span>SceneProof<span class="badge">preview</span></div>
    <div id="meta" class="meta"></div>
  </header>
  <main id="viewport">
    <div id="stage"></div>
    <div id="loading"><div class="spinner"></div><span id="loading-text">Preparing scene…</span></div>
  </main>
  <footer class="controls">
    <button id="play" class="play" type="button">Pause</button>
    <input id="scrub" type="range" min="0" max="1000" step="1" value="0" aria-label="Timeline">
    <div id="time" class="readout"><b>0.00</b> / 0.00s</div>
    <label class="loop"><input id="loop" type="checkbox" checked>Loop</label>
  </footer>
</div>
<script src="/__sceneproof/runtime.js"></script>
<script src="/__sceneproof/preview.js"></script>
</body>
</html>
`;

export const PREVIEW_JS = `(() => {
  const loading = document.getElementById("loading");
  const loadingText = document.getElementById("loading-text");
  const playButton = document.getElementById("play");
  const scrub = document.getElementById("scrub");
  const timeLabel = document.getElementById("time");
  const loopInput = document.getElementById("loop");
  const meta = document.getElementById("meta");

  const fmt = (value) => Number(value).toFixed(2);

  function fail(error) {
    loading.classList.add("error");
    loading.classList.remove("hidden");
    loadingText.textContent = "Could not load preview: " + (error && error.message ? error.message : String(error));
    document.documentElement.dataset.error = "1";
  }

  async function boot() {
    const response = await fetch("/__sceneproof/scene.json");
    if (!response.ok) throw new Error("scene.json returned " + response.status);
    const scene = await response.json();
    document.title = (scene.meta && scene.meta.title ? scene.meta.title + " · " : "") + "SceneProof Preview";

    const parts = [];
    if (scene.meta && scene.meta.title) {
      const strong = document.createElement("strong");
      strong.textContent = scene.meta.title;
      parts.push(strong);
    }
    const add = (text, optional) => {
      const dot = document.createElement("span");
      dot.className = "dot" + (optional ? " optional" : "");
      parts.push(dot);
      const span = document.createElement("span");
      if (optional) span.className = "optional";
      span.textContent = text;
      parts.push(span);
    };
    add(scene.canvas.width + "×" + scene.canvas.height);
    add(scene.fps + " fps");
    add(fmt(scene.duration) + "s");
    if (scene.meta && scene.meta.description) add(scene.meta.description, true);
    for (const part of parts) meta.appendChild(part);

    const handle = await window.SceneProof.mount("#stage", scene, {
      fontUrl: "/__sceneproof/inter.woff2",
      assetBaseUrl: "/assets/",
      fit: true
    });
    window.__preview = handle;

    const duration = scene.duration;
    scrub.max = String(Math.round(duration * 1000));
    let current = 0;
    let playing = true;
    let startedAt = performance.now();
    let startedFrom = 0;
    let lastFrame = 0;

    function paint() {
      handle.renderAt(current);
      scrub.value = String(Math.round(current * 1000));
      scrub.style.setProperty("--fill", (duration > 0 ? (current / duration) * 100 : 0) + "%");
      timeLabel.innerHTML = "";
      const b = document.createElement("b");
      b.textContent = fmt(current);
      timeLabel.append(b, " / " + fmt(duration) + "s");
    }

    function setPlaying(value) {
      playing = value;
      playButton.textContent = playing ? "Pause" : "Play";
      if (playing) {
        if (current >= duration - 0.0001) current = 0;
        startedAt = performance.now();
        startedFrom = current;
        lastFrame = 0;
        requestAnimationFrame(tick);
      }
    }

    function tick(now) {
      if (!playing) return;
      const elapsed = (now - startedAt) / 1000;
      let next = startedFrom + elapsed;
      if (next >= duration) {
        if (loopInput.checked) {
          startedAt = now;
          startedFrom = 0;
          next = 0;
        } else {
          next = duration;
          current = next;
          paint();
          setPlaying(false);
          return;
        }
      }
      current = next;
      if (now - lastFrame >= 1000 / 60 || now - lastFrame > 30) {
        lastFrame = now;
        paint();
      }
      requestAnimationFrame(tick);
    }

    scrub.addEventListener("input", () => {
      current = Math.min(duration, Math.max(0, Number(scrub.value) / 1000));
      if (playing) {
        startedAt = performance.now();
        startedFrom = current;
      }
      paint();
    });
    playButton.addEventListener("click", () => setPlaying(!playing));
    loopInput.addEventListener("change", () => {
      if (playing) {
        startedAt = performance.now();
        startedFrom = current;
      }
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Space" && event.target.tagName !== "INPUT" && event.target.tagName !== "BUTTON") {
        event.preventDefault();
        setPlaying(!playing);
      } else if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
        event.preventDefault();
        setPlaying(false);
        current = Math.min(duration, Math.max(0, current + (event.code === "ArrowRight" ? 1 : -1) / scene.fps));
        paint();
      }
    });

    loading.classList.add("hidden");
    document.documentElement.dataset.ready = "1";
    paint();
    setPlaying(true);
  }

  boot().catch(fail);
})();
`;
