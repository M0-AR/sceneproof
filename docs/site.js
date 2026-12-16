(() => {
  const nav = document.getElementById("site-nav");
  const onScroll = () => nav?.classList.toggle("is-scrolled", window.scrollY > 12);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  const year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  const revealElements = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    revealElements.forEach((el) => observer.observe(el));
  } else {
    revealElements.forEach((el) => el.classList.add("is-visible"));
  }

  document.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("pointermove", (event) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      card.style.setProperty("--my", `${event.clientY - rect.top}px`);
    });
  });

  function initDemo() {
    const tablist = document.querySelector('[role="tablist"][aria-label="Live product pages"]');
    const panel = document.getElementById("demo-panel");
    const poster = document.getElementById("demo-poster");
    const posterImage = document.getElementById("demo-poster-img");
    const posterHint = document.getElementById("demo-poster-hint");
    const launchButton = document.getElementById("demo-launch");
    const openLink = document.getElementById("demo-open");
    const caption = document.getElementById("demo-caption");
    const urlPath = document.getElementById("demo-url-path");
    const mode = document.getElementById("demo-mode");
    if (!tablist || !panel || !poster || !posterImage || !launchButton || !openLink || !caption) return;

    mode?.setAttribute("aria-live", "polite");
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    let iframe = null;
    let current = tabs[0];

    function stopIframe() {
      if (!iframe) return;
      iframe.remove();
      iframe = null;
    }

    function selectTab(tab) {
      current = tab;
      const page = tab.dataset.page || "studio";
      const src = tab.dataset.src;
      const label = tab.textContent.trim();
      const captionText = tab.dataset.caption || "";

      for (const item of tabs) {
        const selected = item === tab;
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
      }

      panel.setAttribute("aria-labelledby", tab.id);
      stopIframe();
      poster.hidden = false;
      launchButton.hidden = false;
      posterImage.src = tab.dataset.poster || "";
      posterImage.alt = `Screenshot of the SceneProof ${label} page`;
      posterHint.textContent = `Loads the real ${label} page in this frame.`;
      poster.setAttribute("aria-label", `Launch the ${label} page in the live demo`);
      caption.innerHTML = `<strong>${label}.</strong> ${captionText}`;
      urlPath.textContent = `m0-ar.github.io/sceneproof/app/${page === "lab" ? "neural-lab" : page}.html`;
      openLink.href = src;
      openLink.setAttribute("aria-label", `Open the ${label} page in a new tab`);
      if (mode) mode.textContent = "Poster";
    }

    function launch() {
      if (iframe) return;
      const src = current.dataset.src;
      const label = current.textContent.trim();
      iframe = document.createElement("iframe");
      iframe.src = src;
      iframe.title = `${label} — live SceneProof page`;
      iframe.loading = "eager";
      iframe.setAttribute("allow", "fullscreen");
      iframe.addEventListener("load", () => {
        if (mode) mode.textContent = "Live iframe";
      });
      panel.append(iframe);
      poster.hidden = true;
      launchButton.hidden = true;
      if (mode) mode.textContent = "Loading…";
    }

    tablist.addEventListener("click", (event) => {
      const tab = event.target.closest('[role="tab"]');
      if (!tab) return;
      selectTab(tab);
    });

    tablist.addEventListener("keydown", (event) => {
      const index = tabs.indexOf(document.activeElement);
      if (index === -1) return;
      let next = null;
      if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
      else if (event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
      else if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      for (const item of tabs) item.tabIndex = item === next ? 0 : -1;
      next.focus();
      selectTab(next);
    });

    poster.addEventListener("click", launch);
    launchButton.addEventListener("click", launch);
    selectTab(tabs[0]);
  }

  async function initHero() {
    const host = document.getElementById("hero-stage");
    if (!host) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let handle = null;

    try {
      if (!window.SceneProof || typeof window.SceneProof.mount !== "function") {
        throw new Error("Runtime unavailable");
      }
      const response = await fetch("assets/launch.json");
      if (!response.ok) throw new Error(`Scene unavailable (${response.status})`);
      const scene = await response.json();
      handle = await window.SceneProof.mount(host, scene, {
        fit: true,
        fontUrl: "assets/inter.woff2",
      });
      handle.renderAt(reduced ? 3.2 : 0);
      if (reduced) {
        document.querySelector(".stage-live")?.replaceChildren("Rendered still");
        return;
      }

      let time = 0;
      let visible = true;
      let last = performance.now();
      if ("IntersectionObserver" in window) {
        new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          last = performance.now();
        }, { threshold: 0.04 }).observe(host);
      }
      const loop = (now) => {
        const delta = Math.min(0.1, (now - last) / 1000);
        last = now;
        if (visible) {
          time = (time + delta) % scene.duration;
          handle.renderAt(time);
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    } catch {
      host.innerHTML = '<img class="stage-fallback" src="assets/aura-still.png" alt="AURA One launch scene, rendered still" width="1280" height="720">';
      const live = document.querySelector(".stage-live");
      if (live) live.textContent = "Static fallback";
    }
  }

  initDemo();
  initHero();
})();
