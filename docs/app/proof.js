(async () => {
  const { fetchJSON, copyText } = SceneProofApp;
  const report = await fetchJSON("../assets/launch.report.json");

  const samples = report.output.proof.sampleFrames;
  const times = samples.map((frame) => frame / report.output.video.fps);
  const positions = ["0% 0%", "50% 0%", "100% 0%", "0% 100%", "50% 100%", "100% 100%"];
  const crop = document.querySelector("#proof-crop");
  const frameIndex = document.querySelector("#frame-index");
  const frameSample = document.querySelector("#frame-sample");
  const frameTime = document.querySelector("#frame-time");

  function selectFrame(index) {
    const button = document.querySelectorAll(".frame-thumb")[index];
    if (!button) return;
    crop.style.backgroundPosition = positions[index];
    crop.setAttribute("aria-label", `Proof sheet frame ${index + 1}, rendered at ${times[index].toFixed(2)} seconds`);
    frameIndex.textContent = `${index + 1} / ${samples.length}`;
    frameSample.textContent = String(samples[index]);
    frameTime.textContent = `${times[index].toFixed(2)}s`;
    document.querySelectorAll(".frame-thumb").forEach((item) => {
      item.setAttribute("aria-pressed", String(item === button));
    });
  }

  document.querySelectorAll(".frame-thumb").forEach((button, index) => {
    button.addEventListener("click", () => selectFrame(index));
  });

  function shortHash(value) {
    return `${value.slice(0, 12)}…${value.slice(-8)}`;
  }

  async function hashBytes(buffer) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  const sceneBytes = await (await fetch("../assets/launch.json")).arrayBuffer();
  const videoHash = report.output.video.sha256;
  const proofHash = report.output.proof.sha256;
  const sceneHash = await hashBytes(sceneBytes);

  document.querySelector("#video-hash").textContent = shortHash(videoHash);
  document.querySelector("#proof-hash").textContent = shortHash(proofHash);
  document.querySelector("#scene-hash").textContent = shortHash(sceneHash);

  const hashValues = { Video: videoHash, "Proof sheet": proofHash, "Scene JSON": sceneHash };
  document.querySelectorAll(".hash-table-row button").forEach((button) => {
    const label = button.closest(".hash-table-row").querySelector("span").textContent;
    button.setAttribute("data-copy-value", hashValues[label] ?? "");
    button.addEventListener("click", () => copyText(hashValues[label], `${label} hash copied`));
  });

  document.querySelector("#video-size").textContent = `${Math.round(report.output.video.bytes / 1024)} KB`;
  document.querySelector("#proof-status").textContent = `${report.check.samples} samples · ${report.check.warnings.length} warnings`;
  const status = document.querySelector("#report-status");
  status.textContent = report.check.ok ? "Verified" : "Needs attention";
  status.style.color = report.check.ok ? "var(--lime)" : "var(--amber)";
  document.querySelector("#render-recipe").textContent = JSON.stringify({
    scene: "launch.json",
    width: report.scene.width,
    height: report.scene.height,
    fps: report.scene.fps,
    duration: report.scene.duration,
    check: { strict: report.check.strict, samples: report.check.samples },
    encode: {
      codec: report.output.video.codec,
      crf: report.output.video.crf,
      preset: report.output.video.preset,
      pixelFormat: report.output.video.pixelFormat
    }
  }, null, 2);
})();
