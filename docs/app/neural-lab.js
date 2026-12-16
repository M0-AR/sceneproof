import * as THREE from "../assets/vendor/three.module.js";
import "./quiz-data.js";

const { $, $$, showToast, clamp } = window.SceneProofApp;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const questions = window.SceneProofQuiz.questions;
const state = {
  index: 0,
  score: 0,
  answered: false,
  narration: !reducedMotion,
  complete: false,
  layers: [],
  edgeLines: null,
  dragging: false,
  pointerId: null,
  lastX: 0,
  lastY: 0,
  azimuth: 0.18,
  polar: 1.28,
  radius: 7.6,
};

const layerColors = [0x61e7ff, 0x9584ff, 0xff7ac2, 0x7bf1b3];
const layerNames = ["scene", "runtime", "render", "proof"];
const layerX = [-3.4, -1.15, 1.15, 3.4];
const initialCounts = [2, 3, 3, 2];

let renderer = null;
let scene = null;
let camera = null;
let network = null;
let timer = null;
let glowTexture = null;
let resizeObserver = null;
let stage = null;

function glowSprite(color) {
  const material = new THREE.SpriteMaterial({
    map: glowTexture,
    color,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(0.5);
  return sprite;
}

function nodeTargetY(layer, index) {
  const count = state.layers[layer].length;
  return (index - (count - 1) / 2) * 0.95;
}

function addNode(layerIndex, animate = true) {
  const layer = state.layers[layerIndex];
  const color = layerColors[layerIndex];
  const geometry = new THREE.SphereGeometry(0.155, 22, 18);
  const material = new THREE.MeshStandardMaterial({
    color: 0x0b1a26,
    emissive: color,
    emissiveIntensity: 1.35,
    roughness: 0.3,
    metalness: 0.15,
  });
  const mesh = new THREE.Mesh(geometry, material);
  const index = layer.length;
  const targetY = nodeTargetY(layerIndex, index);
  mesh.position.set(layerX[layerIndex], targetY, (Math.random() - 0.5) * 0.5);
  mesh.userData.phase = Math.random() * Math.PI * 2;
  mesh.userData.birth = animate ? performance.now() : 0;
  mesh.userData.targetY = targetY;
  mesh.userData.zOffset = mesh.position.z;
  mesh.scale.setScalar(animate ? 0.02 : 1);
  const sprite = glowSprite(color);
  sprite.position.copy(mesh.position);
  mesh.userData.glow = sprite;
  network.add(mesh, sprite);
  layer.push(mesh);
  layer.forEach((node, nodeIndex) => {
    node.userData.targetY = nodeTargetY(layerIndex, nodeIndex);
  });
  return mesh;
}

function rebuildEdges() {
  if (state.edgeLines) {
    network.remove(state.edgeLines);
    state.edgeLines.geometry.dispose();
    state.edgeLines.material.dispose();
    state.edgeLines = null;
  }
  const points = [];
  for (let layer = 0; layer < state.layers.length - 1; layer++) {
    for (const from of state.layers[layer]) {
      for (const to of state.layers[layer + 1]) {
        points.push(from.position.x, from.position.y, from.position.z);
        points.push(to.position.x, to.position.y, to.position.z);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  const material = new THREE.LineBasicMaterial({
    color: 0x2f6f92,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  state.edgeLines = new THREE.LineSegments(geometry, material);
  network.add(state.edgeLines);
  updateCounts();
}

function updateCounts() {
  const nodes = state.layers.reduce((sum, layer) => sum + layer.length, 0);
  const edges = state.edgeLines ? state.edgeLines.geometry.attributes.position.count / 2 : 0;
  $("#lab-nodes").textContent = `${nodes} nodes`;
  $("#lab-edges").textContent = `${edges} edges`;
  $("#meta-nodes").textContent = String(nodes);
  $("#meta-edges").textContent = String(edges);
  $("#quiz-nodes") && ($("#quiz-nodes").textContent = String(nodes));
  return { nodes, edges };
}

function buildNetwork() {
  for (const child of [...network.children]) {
    network.remove(child);
    child.geometry?.dispose?.();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((item) => item.dispose());
      else child.material.dispose();
    }
  }
  state.layers = layerX.map(() => []);
  initialCounts.forEach((count, layerIndex) => {
    for (let i = 0; i < count; i++) addNode(layerIndex, false);
  });
  rebuildEdges();
}

function growNetwork() {
  const layerIndex = state.score % state.layers.length;
  addNode(layerIndex);
  rebuildEdges();
}

function updateCamera() {
  if (!camera) return;
  const x = state.radius * Math.sin(state.polar) * Math.sin(state.azimuth);
  const y = state.radius * Math.cos(state.polar);
  const z = state.radius * Math.sin(state.polar) * Math.cos(state.azimuth);
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
}

function animate() {
  requestAnimationFrame(animate);
  if (!renderer) return;
  timer.update();
  const delta = timer.getDelta();
  const time = timer.getElapsed();
  if (!state.dragging && !reducedMotion) state.azimuth += delta * 0.11;
  updateCamera();
  for (const layer of state.layers) {
    for (const node of layer) {
      const birth = node.userData.birth;
      const age = birth ? (performance.now() - birth) / 1000 : 1;
      const pop = clamp(age / 0.45, 0, 1);
      const eased = 1 - Math.pow(1 - pop, 3);
      const pulse = reducedMotion ? 1 : 1 + Math.sin(time * 1.9 + node.userData.phase) * 0.09;
      node.scale.setScalar(eased * pulse);
      node.position.y += (node.userData.targetY - node.position.y) * 0.06;
      const glow = node.userData.glow;
      if (glow) {
        glow.position.copy(node.position);
        glow.scale.setScalar(0.5 * eased * (reducedMotion ? 1 : 1 + Math.sin(time * 1.6 + node.userData.phase) * 0.12));
        glow.material.opacity = 0.4 * eased;
      }
    }
  }
  if (state.edgeLines && !reducedMotion) {
    state.edgeLines.material.opacity = 0.36 + Math.sin(time * 1.3) * 0.06;
  }
  renderer.render(scene, camera);
}

function resize() {
  if (!renderer || !stage) return;
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  state.radius = width < 640 ? 10.4 : 7.6;
  camera.updateProjectionMatrix();
}

function initScene() {
  stage = $("#lab-stage");
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    $("#lab-fallback").hidden = false;
    $("#lab-status").textContent = "WebGL unavailable";
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  stage.appendChild(renderer.domElement);
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x05080e, 0.032);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80);
  timer = new THREE.Timer();
  timer.connect(document);
  network = new THREE.Group();
  scene.add(network);
  scene.add(new THREE.AmbientLight(0x334466, 1.4));
  const key = new THREE.PointLight(0x61e7ff, 42, 40);
  key.position.set(4.5, 6, 6);
  scene.add(key);
  const fill = new THREE.PointLight(0x9584ff, 30, 36);
  fill.position.set(-5.5, -2.5, 4);
  scene.add(fill);
  const rim = new THREE.PointLight(0xff7ac2, 18, 30);
  rim.position.set(0, 3, -6);
  scene.add(rim);
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,0.9)");
  gradient.addColorStop(0.4, "rgba(255,255,255,0.28)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(canvas);
  buildNetwork();
  resize();
  resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  updateCamera();
  animate();
}

function narrate(text) {
  if (!state.narration || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.pitch = 0.98;
    window.speechSynthesis.speak(utterance);
  } catch {
    showToast("Narration is unavailable in this browser");
  }
}

function setLevel(level) {
  $("#lab-level").textContent = level;
  $("#meta-level").textContent = level;
}

function renderQuestion() {
  const question = questions[state.index];
  state.answered = false;
  $("#quiz-progress-label").textContent = `Question ${state.index + 1} / ${questions.length}`;
  $("#quiz-progress").style.width = `${(state.index / questions.length) * 100}%`;
  $("#quiz-score").textContent = String(state.score);
  $("#quiz-streak").textContent = `${state.score} / ${questions.length}`;
  setLevel(question.level);
  $("#question-title").textContent = question.title;
  $("#quiz-feedback").hidden = true;
  $("#quiz-next").hidden = true;
  const list = $("#question-options");
  list.innerHTML = "";
  question.options.forEach((option, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lab-option";
    button.innerHTML = `<span class="lab-option-key">${String.fromCharCode(65 + index)}</span><span>${option}</span>`;
    button.addEventListener("click", () => answer(index, button));
    list.appendChild(button);
  });
  $("#lab-status").textContent = `Question ${state.index + 1} of ${questions.length}`;
}

function answer(index, button) {
  if (state.answered || state.complete) return;
  state.answered = true;
  const question = questions[state.index];
  const correct = index === question.answer;
  $$(".lab-option").forEach((option, optionIndex) => {
    option.disabled = true;
    if (optionIndex === question.answer) option.classList.add("correct");
    else if (optionIndex === index) option.classList.add("wrong");
  });
  const feedback = $("#quiz-feedback");
  feedback.hidden = false;
  feedback.className = `lab-feedback ${correct ? "ok" : "warn"}`;
  feedback.innerHTML = `<strong>${correct ? "Correct" : "Not quite"} — ${question.options[question.answer]}</strong><p>${question.explanation}</p>`;
  if (correct) {
    state.score += 1;
    $("#quiz-score").textContent = String(state.score);
    $("#quiz-streak").textContent = `${state.score} / ${questions.length}`;
    growNetwork();
    $("#lab-status").textContent = "Network expanded";
    narrate(`Correct. ${question.explanation}`);
  } else {
    $("#lab-status").textContent = "Review the explanation";
    narrate(`Not quite. ${question.explanation}`);
  }
  $("#quiz-next").hidden = false;
  $("#quiz-next").textContent = state.index === questions.length - 1 ? "See results" : "Next question";
  $("#quiz-next").focus();
}

function nextQuestion() {
  if (!state.answered) return;
  if (state.index === questions.length - 1) {
    finish();
    return;
  }
  state.index += 1;
  renderQuestion();
  $("#question-title").focus({ preventScroll: true });
}

function finish() {
  state.complete = true;
  $("#quiz-progress").style.width = "100%";
  $("#quiz-progress-label").textContent = "Sequence complete";
  $("#question-title").textContent = "Launch sequence complete";
  $("#question-options").innerHTML = "";
  const feedback = $("#quiz-feedback");
  feedback.hidden = false;
  feedback.className = "lab-feedback ok";
  feedback.innerHTML = `<strong>${state.score} of ${questions.length} correct</strong><p>The network is fully grown. Every node you added maps to a real SceneProof concept — schema, validation, runtime checks, rendering, proof, and MCP.</p>`;
  $("#quiz-next").hidden = true;
  $("#lab-status").textContent = `Complete · ${state.score} / ${questions.length}`;
  setLevel("Complete");
  narrate(`Sequence complete. ${state.score} of ${questions.length} correct. The network is fully grown.`);
}

function restart() {
  state.index = 0;
  state.score = 0;
  state.complete = false;
  state.answered = false;
  if (network) buildNetwork();
  renderQuestion();
  $("#question-title").focus({ preventScroll: true });
  $("#lab-status").textContent = "WebGL scene ready";
  $("#quiz-score").textContent = "0";
  $("#quiz-streak").textContent = `0 / ${questions.length}`;
  $("#quiz-progress").style.width = "0%";
  $("#quiz-feedback").hidden = true;
  $("#question-title").textContent = questions[0].title;
  $("#quiz-next").hidden = true;
  $("#quiz-progress-label").textContent = `Question 1 / ${questions.length}`;
  $("#lab-level").textContent = questions[0].level;
  $("#meta-level").textContent = questions[0].level;
  if (stage && renderer) {
    $("#lab-fallback").hidden = true;
    resize();
  }
}

function initPointer() {
  if (!stage) return;
  stage.addEventListener("pointerdown", (event) => {
    state.dragging = true;
    state.pointerId = event.pointerId;
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("grabbing");
  });
  stage.addEventListener("pointermove", (event) => {
    if (!state.dragging || event.pointerId !== state.pointerId) return;
    const dx = event.clientX - state.lastX;
    const dy = event.clientY - state.lastY;
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    state.azimuth -= dx * 0.005;
    state.polar = clamp(state.polar - dy * 0.004, 0.55, 1.48);
  });
  const release = () => {
    state.dragging = false;
    stage.classList.remove("grabbing");
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  stage.addEventListener("wheel", (event) => {
    event.preventDefault();
    state.radius = clamp(state.radius + event.deltaY * 0.0035, 5, 14);
  }, { passive: false });
  stage.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 0.24 : 0.1;
    let handled = true;
    if (event.key === "ArrowLeft") state.azimuth += step;
    else if (event.key === "ArrowRight") state.azimuth -= step;
    else if (event.key === "ArrowUp") state.polar = clamp(state.polar - step, 0.55, 1.48);
    else if (event.key === "ArrowDown") state.polar = clamp(state.polar + step, 0.55, 1.48);
    else if (event.key === "+" || event.key === "=") state.radius = clamp(state.radius - 0.7, 5, 14);
    else if (event.key === "-" || event.key === "_") state.radius = clamp(state.radius + 0.7, 5, 14);
    else if (event.key === "Home") { state.azimuth = 0.18; state.polar = 1.28; state.radius = 7.6; }
    else handled = false;
    if (handled) {
      event.preventDefault();
      updateCamera();
    }
  });
}

$("#quiz-next").addEventListener("click", nextQuestion);
$("#quiz-restart").addEventListener("click", restart);

$("#narration-toggle").addEventListener("click", (event) => {
  state.narration = event.currentTarget.getAttribute("aria-pressed") !== "true";
  event.currentTarget.setAttribute("aria-pressed", String(state.narration));
  event.currentTarget.textContent = state.narration ? "Narration on" : "Narration off";
  if (!state.narration && "speechSynthesis" in window) window.speechSynthesis.cancel();
  showToast(state.narration ? "Narration enabled" : "Narration muted");
});

initScene();
initPointer();
renderQuestion();
$("#narration-toggle").setAttribute("aria-pressed", String(state.narration));
$("#narration-toggle").textContent = state.narration ? "Narration on" : "Narration off";
