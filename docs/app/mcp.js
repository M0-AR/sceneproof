const { $, $$, showToast, fetchJSON, copyText } = window.SceneProofApp;

const state = {
  session: null,
  replaying: false,
};

const toolLabels = {
  get_schema: "read",
  validate_scene: "read",
  check_scene: "read",
  verify_scene: "read",
  import_captions: "read",
  verify_artifact: "read",
  render_still: "write",
  render_video: "write",
  patch_scene: "write",
  fix_scene: "write",
  export_scene: "write",
  export_captions: "write",
};

function shortJson(value, max = 120) {
  const text = JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function summarizeCall(call) {
  const result = call.result ?? {};
  if (call.tool === "validate_scene") return `ok: ${result.ok} · ${result.issues?.length ?? 0} issues`;
  if (call.tool === "check_scene") return `ok: ${result.ok} · ${result.samples} samples · ${result.warnings?.length ?? 0} warnings`;
  if (call.tool === "verify_scene") return `ok: ${result.ok} · ${result.passed} passed · ${result.failed} failed · ${result.samples} samples`;
  if (call.tool === "render_still") return `ok: ${result.ok} · ${result.width} × ${result.height} · ${Math.round((result.bytes ?? 0) / 1024)} KB`;
  if (call.tool === "patch_scene") return `ok: ${result.ok} · ${result.appliedSteps} applied · rolled back: ${result.rolledBack} · ${result.issues?.length ?? 0} issues`;
  if (call.tool === "fix_scene") return `ok: ${result.ok} · ${result.applied?.length ?? 0} fixes · ${result.remainingIssues?.length ?? 0} remaining`;
  if (call.tool === "export_scene") return `ok: ${result.ok} · ${result.mode} · ${result.presets?.length ?? 0} presets · ${result.captions?.length ?? 0} captions`;
  if (call.tool === "export_captions") return `ok: ${result.ok} · ${String(result.format ?? "").toUpperCase()} · ${result.cues} cues · ${result.bytes} B`;
  if (call.tool === "import_captions") return `ok: ${result.ok} · ${result.captions?.length ?? 0} captions`;
  if (call.tool === "verify_artifact") return `ok: ${result.ok} · ${result.checkedSubjects} subjects · ${result.issues?.length ?? 0} issues`;
  return shortJson(result, 80);
}

function renderTools(tools) {
  const list = $("#tool-list");
  list.innerHTML = "";
  tools.forEach((tool, index) => {
    const card = document.createElement("div");
    card.className = "tool-card";
    const kind = toolLabels[tool.name] ?? "tool";
    card.innerHTML = `
      <div class="tool-card-head">
        <code>${tool.name}</code>
        <span class="tool-kind ${kind}">${kind}</span>
      </div>
      <p>${tool.description}</p>
      <div class="tool-meta">
        <span>${tool.annotations?.readOnlyHint ? "readOnly" : "writes files"}</span>
        <span>${tool.annotations?.idempotentHint ? "idempotent" : "not idempotent"}</span>
      </div>`;
    list.appendChild(card);
  });
}

function renderSession(session) {
  const lines = $("#session-lines");
  lines.innerHTML = "";
  let cursor = 0.024;
  session.calls.forEach((call, index) => {
    cursor += 0.006;
    const started = cursor;
    cursor += call.durationMs / 1000;
    const args = shortJson(call.arguments, 96);
    const result = summarizeCall(call);
    const row = document.createElement("div");
    row.className = "terminal-line";
    row.style.animationDelay = `${index * 90}ms`;
    row.innerHTML = `
      <span class="terminal-time">${started.toFixed(3)}</span>
      <span class="terminal-cmd">tools/call ${call.tool} ${args}</span>`;
    const out = document.createElement("div");
    out.className = "terminal-line terminal-result";
    out.style.animationDelay = `${index * 90 + 45}ms`;
    out.innerHTML = `
      <span class="terminal-time">${cursor.toFixed(3)}</span>
      <span class="terminal-ok">← ${result}</span>
      <span class="terminal-dur">${call.durationMs} ms</span>`;
    lines.append(row, out);
  });
  $("#session-summary").textContent = `${session.calls.length} calls · ${session.calls.reduce((sum, call) => sum + call.durationMs, 0)} ms total · ${session.tools.length} tools`;
}

function replay() {
  if (state.replaying) return;
  state.replaying = true;
  const button = $("#replay");
  button.disabled = true;
  $$("#session-lines .terminal-line").forEach((line) => {
    line.style.animation = "none";
    line.style.opacity = "0";
  });
  requestAnimationFrame(() => {
    $$("#session-lines .terminal-line").forEach((line, index) => {
      line.style.animation = "";
      line.style.animationDelay = `${index * 90}ms`;
      line.style.opacity = "";
    });
  });
  setTimeout(() => {
    state.replaying = false;
    button.disabled = false;
  }, 900);
}

async function init() {
  try {
    state.session = await fetchJSON("../assets/mcp.session.json");
    renderTools(state.session.tools);
    renderSession(state.session);
    const env = await fetchJSON("../assets/check.json");
    $("#fact-node").textContent = env.environment.node ?? "—";
    $("#fact-browser").textContent = `Chromium ${String(env.environment.browser ?? "").split(".")[0]}`;
    $("#session-meta").textContent = `${state.session.server.name} ${state.session.server.version} · ${state.session.server.transport}`;
    $("#mcp-status").textContent = `${state.session.tools.length} tools · ${state.session.server.transport}`;
    const config = {
      mcpServers: {
        sceneproof: {
          command: "node",
          args: ["/absolute/path/to/sceneproof/dist/cli.js", "mcp"],
        },
      },
    };
    $("#desktop-config").textContent = JSON.stringify(config, null, 2);
    $("#cli-config").textContent = [
      "node dist/cli.js mcp",
      "",
      "node dist/cli.js validate examples/launch.json",
      "node dist/cli.js check examples/launch.json --strict",
      "node dist/cli.js verify examples/launch.json --expect examples/launch.expect.json",
      "node dist/cli.js still examples/launch.json --time 3.2 -o out/aura.png",
      "node dist/cli.js render examples/launch.json -o out/aura.mp4 --strict",
    ].join("\n");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not load the captured session");
  }
}

$("#replay").addEventListener("click", replay);

$$("[data-copy-value]").forEach((button) => {
  button.addEventListener("click", () => copyText(button.dataset.copyValue, "Launch command copied"));
});

init();
