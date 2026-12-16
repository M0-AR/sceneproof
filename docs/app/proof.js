(async () => {
  const { fetchJSON, copyText, showToast } = SceneProofApp;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  function shortHash(value) {
    return `${value.slice(0, 12)}…${value.slice(-8)}`;
  }

  async function hashBytes(buffer) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function formatBytes(bytes) {
    return bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
  }

  try {
    const [report, manifest] = await Promise.all([
      fetchJSON("../assets/launch.report.json"),
      fetchJSON("../assets/launch.manifest.json"),
    ]);

    const samples = report.output.proof.sampleFrames;
    const times = samples.map((frame) => frame / report.output.video.fps);
    const positions = ["0% 0%", "50% 0%", "100% 0%", "0% 100%", "50% 100%", "100% 100%"];
    const crop = $("#proof-crop");
    const frameIndex = $("#frame-index");
    const frameSample = $("#frame-sample");
    const frameTime = $("#frame-time");

    function selectFrame(index) {
      const button = $$(".frame-thumb")[index];
      if (!button) return;
      crop.style.backgroundPosition = positions[index];
      crop.setAttribute("aria-label", `Proof sheet frame ${index + 1}, rendered at ${times[index].toFixed(2)} seconds`);
      frameIndex.textContent = `${index + 1} / ${samples.length}`;
      frameSample.textContent = String(samples[index]);
      frameTime.textContent = `${times[index].toFixed(2)}s`;
      $$(".frame-thumb").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
    }

    $$(".frame-thumb").forEach((button, index) => {
      button.addEventListener("click", () => selectFrame(index));
    });

    const sceneBytes = await (await fetch("../assets/launch.json")).arrayBuffer();
    const videoHash = report.output.video.sha256;
    const proofHash = report.output.proof.sha256;
    const sceneHash = await hashBytes(sceneBytes);

    if (sceneHash !== manifest.buildDefinition.sceneSha256) {
      showToast("The scene hash does not match the manifest build definition");
    }

    $("#video-hash").textContent = shortHash(videoHash);
    $("#proof-hash").textContent = shortHash(proofHash);
    $("#scene-hash").textContent = shortHash(sceneHash);

    const hashValues = { Video: videoHash, "Proof sheet": proofHash, "Scene JSON": sceneHash };
    $$(".hash-table-row button").forEach((button) => {
      const label = button.closest(".hash-table-row").querySelector("span").textContent;
      button.setAttribute("data-copy-value", hashValues[label] ?? "");
      button.addEventListener("click", () => copyText(hashValues[label], `${label} hash copied`));
    });

    $("#video-size").textContent = `${Math.round(report.output.video.bytes / 1024)} KB`;
    $("#proof-status").textContent = `${report.check.samples} samples · ${report.check.warnings.length} warnings`;
    const status = $("#report-status");
    status.textContent = report.check.ok ? "Verified" : "Needs attention";
    status.style.color = report.check.ok ? "var(--lime)" : "var(--amber)";
    $("#render-recipe").textContent = JSON.stringify({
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

    const table = $("#verify-table");
    const badge = $("#manifest-badge");
    const tamperButton = $("#tamper-button");
    const tamperResult = $("#tamper-result");
    const tamperNote = $("#tamper-note");
    const buffers = new Map();

    if (!globalThis.crypto?.subtle) {
      table.removeAttribute("aria-busy");
      table.textContent = "This browser does not expose Web Crypto in this context. Open the docs over HTTPS or localhost to hash files in the page.";
      badge.className = "badge amber";
      badge.textContent = "Web Crypto unavailable";
      tamperButton.disabled = true;
      return;
    }

    const checks = await Promise.all(manifest.subjects.map(async (subject) => {
      const buffer = await (await fetch(`../assets/${subject.file}`)).arrayBuffer();
      buffers.set(subject.file, buffer);
      const actualBytes = buffer.byteLength;
      const actualSha256 = await hashBytes(buffer);
      return {
        ...subject,
        actualBytes,
        actualSha256,
        ok: actualBytes === subject.bytes && actualSha256 === subject.sha256,
      };
    }));

    table.innerHTML = "";
    table.removeAttribute("aria-busy");
    table.style.setProperty("--cols", "minmax(110px, 1.1fr) minmax(90px, 0.8fr) minmax(150px, 1.4fr) minmax(150px, 1.4fr) auto");
    const header = document.createElement("div");
    header.className = "verify-row verify-row-head";
    header.setAttribute("aria-hidden", "true");
    header.innerHTML = "<span>Subject</span><span>Size</span><span>Expected SHA-256</span><span>Computed in browser</span><span>Result</span>";
    table.appendChild(header);

    checks.forEach((check) => {
      const row = document.createElement("div");
      row.className = `verify-row${check.ok ? "" : " mismatch"}`;
      row.innerHTML = `
        <span><b>${check.name}</b><code>${check.file}</code></span>
        <span>${formatBytes(check.actualBytes)}</span>
        <code title="${check.sha256}">${shortHash(check.sha256)}</code>
        <code title="${check.actualSha256}">${shortHash(check.actualSha256)}</code>
        <span class="verify-badge ${check.ok ? "ok" : "err"}">${check.ok ? "✓ match" : "✗ mismatch"}</span>`;
      table.appendChild(row);
    });

    const matched = checks.filter((check) => check.ok).length;
    const allOk = matched === checks.length;
    badge.className = `badge ${allOk ? "ok" : "err"}`;
    badge.textContent = `${matched} / ${checks.length} match`;

    const sceneCheck = checks.find((check) => check.file === "launch.json");
    tamperButton.addEventListener("click", async () => {
      const active = tamperButton.getAttribute("aria-pressed") === "true";
      if (active) {
        tamperButton.setAttribute("aria-pressed", "false");
        tamperButton.textContent = "Simulate 1-byte tamper";
        tamperResult.hidden = true;
        tamperNote.textContent = "Nothing is uploaded and no file is changed.";
        return;
      }
      const original = new Uint8Array(buffers.get("launch.json"));
      const tampered = original.slice();
      tampered[0] ^= 0x20;
      const beforeByte = original[0].toString(16).padStart(2, "0");
      const afterByte = tampered[0].toString(16).padStart(2, "0");
      const tamperedHash = await hashBytes(tampered);
      const ok = tamperedHash === sceneCheck.sha256;
      tamperButton.setAttribute("aria-pressed", "true");
      tamperButton.textContent = "Restore original bytes";
      tamperResult.hidden = false;
      tamperResult.className = `tamper-result ${ok ? "ok" : "err"}`;
      tamperResult.innerHTML = `
        <strong>${ok ? "No change detected" : "Tamper detected in memory"}</strong>
        <p>Scene byte 0 was flipped <code>0x${beforeByte} → 0x${afterByte}</code> in a copy held in this tab. No file on disk changed.</p>
        <div class="hash-table">
          <div class="hash-table-row"><span>Expected</span><code title="${sceneCheck.sha256}">${shortHash(sceneCheck.sha256)}</code><span>manifest</span></div>
          <div class="hash-table-row"><span>Tampered</span><code title="${tamperedHash}">${shortHash(tamperedHash)}</code><span>${ok ? "same" : "differs"}</span></div>
        </div>`;
      tamperNote.textContent = "Tamper simulated in memory only — the real launch.json is untouched.";
    });
  } catch (error) {
    const table = $("#verify-table");
    if (table) {
      table.removeAttribute("aria-busy");
      table.textContent = error instanceof Error ? error.message : "Could not verify the proof artifacts";
    }
    const badge = $("#manifest-badge");
    if (badge) {
      badge.className = "badge err";
      badge.textContent = "Verification failed";
    }
    showToast(error instanceof Error ? error.message : "Could not load the proof report");
  }
})();
