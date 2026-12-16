const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function ensureToast() {
  let toast = $(".toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    toast.setAttribute("aria-atomic", "true");
    document.body.appendChild(toast);
  }
  if (!toast.dataset.dismissible) {
    toast.dataset.dismissible = "true";
    toast.title = "Dismiss message";
    toast.addEventListener("click", () => dismissToast());
  }
  return toast;
}

function dismissToast() {
  const toast = $(".toast");
  if (!toast) return;
  clearTimeout(showToast.timer);
  toast.classList.remove("show");
}

function showToast(message) {
  const toast = ensureToast();
  clearTimeout(showToast.timer);
  toast.textContent = message;
  toast.classList.add("show");
  showToast.timer = setTimeout(dismissToast, 5000);
}

async function copyText(text, message = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(message);
  } catch {
    showToast("Copy unavailable in this browser");
  }
}

function initCopyButtons() {
  $$("[data-copy]").forEach((button) => {
    button.addEventListener("click", () => {
      const selector = button.getAttribute("data-copy");
      const source = selector ? $(selector) : null;
      copyText(source?.textContent ?? button.getAttribute("data-copy-text") ?? "");
    });
  });
}

function initTabGroups() {
  $$("[data-tab-group]").forEach((group) => {
    const tabs = $$('[role="tab"]', group);
    const panels = $$('[role="tabpanel"]', group);
    const select = (tab, focus = true) => {
      tabs.forEach((item) => {
        const active = item === tab;
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
        const panel = document.getElementById(item.getAttribute("aria-controls"));
        if (panel) panel.hidden = !active;
      });
      if (focus) tab.focus();
    };
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => select(tab, false));
      tab.addEventListener("keydown", (event) => {
        let next = null;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") next = tabs[(index + 1) % tabs.length];
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = tabs[(index - 1 + tabs.length) % tabs.length];
        if (event.key === "Home") next = tabs[0];
        if (event.key === "End") next = tabs[tabs.length - 1];
        if (next) {
          event.preventDefault();
          select(next);
        }
      });
    });
    if (tabs.length && !tabs.some((tab) => tab.getAttribute("aria-selected") === "true")) select(tabs[0], false);
    panels.forEach((panel) => {
      const tab = tabs.find((item) => item.getAttribute("aria-controls") === panel.id);
      if (tab) panel.hidden = tab.getAttribute("aria-selected") !== "true";
    });
  });
}

function initSwitches() {
  $$(".switch").forEach((button) => {
    button.addEventListener("click", () => {
      button.setAttribute("aria-pressed", button.getAttribute("aria-pressed") === "true" ? "false" : "true");
      button.dispatchEvent(new CustomEvent("switchchange", { bubbles: true }));
    });
  });
}

function initYear() {
  $$("[data-year]").forEach((el) => { el.textContent = String(new Date().getFullYear()); });
}

function formatTime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(1).padStart(4, "0")}`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

window.SceneProofApp = {
  $, $$, showToast, dismissToast, copyText, initCopyButtons, initTabGroups, initSwitches, initYear, formatTime, clamp, fetchJSON,
};

document.addEventListener("DOMContentLoaded", () => {
  ensureToast();
  initCopyButtons();
  initTabGroups();
  initSwitches();
  initYear();
});
