// Loaded only by the chapter preview. Drive the real page's scroll position.
window.addEventListener("load", async () => {
  const body = document.querySelector("#insta360-view + .project-body");
  const chapters = Array.from(body.querySelectorAll(".project-part"));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let animation = 0;

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
  }

  function play() {
    stop();
    if (body.hidden) return;
    body.classList.add("preview-seek");
    const firstTopic = chapters[1].querySelector(".part-topic");
    const origin = firstTopic.getBoundingClientRect().top + scrollY;
    const start = origin - innerHeight * 1.04;
    const end = origin - parseFloat(getComputedStyle(firstTopic).scrollMarginTop);
    scrollTo(0, start);
    requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove("preview-seek")));
    if (reduced.matches) return;

    // Yield to any manual gesture.
    const begin = performance.now() + 450;
    let previous = scrollY;
    function step(now) {
      if (body.hidden || Math.abs(previous - scrollY) > 1) return;
      const t = Math.max(0, Math.min(1, (now - begin) / 2600));
      scrollTo(0, start + (end - start) * t * t * (3 - 2 * t));
      previous = scrollY;
      if (t < 1) animation = requestAnimationFrame(step);
    }
    animation = requestAnimationFrame(step);
  }

  // Wait for the two font decisions so the preview starts at the same
  // paragraph even when opening from a cold local file cache.
  const deadline = performance.now() + 1800;
  while (chapters.slice(0, 2).some(part => !part.dataset.type) && performance.now() < deadline) {
    await new Promise(requestAnimationFrame);
  }
  for (const name of ["wheel", "touchstart", "pointerdown", "keydown", "hashchange", "resize"]) {
    window.addEventListener(name, stop, { passive: true });
  }
  window.addEventListener("message", event => {
    if (event.source !== parent || event.data?.type !== "portfolio-preview-play") return;
    play();
  });
  play();
  parent.postMessage({ type: "portfolio-preview-ready" }, location.protocol === "file:" ? "*" : location.origin);
}, { once: true });
