const previewPart = new URLSearchParams(location.search).get("parts");
if (previewPart === "next") {
  // Keep the last chapter in view on resize until the reader scrolls up.
  let atEnd = false;
  window.addEventListener("scroll", () => {
    atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
  }, { passive: true });
  window.addEventListener("resize", () => {
    if (atEnd) window.scrollTo(0, document.documentElement.scrollHeight);
  });
  window.addEventListener("message", event => {
    if (event.source !== window.parent || (location.protocol !== "file:" && event.origin !== location.origin)) return;
    if (event.data?.type !== "portfolio-preview-next") return;
    function seekEnd() {
      document.dispatchEvent(new Event("preview-next"));
      window.scrollTo(0, document.documentElement.scrollHeight);
    }
    if (location.hash !== "#work/insta360") {
      window.addEventListener("hashchange", seekEnd, { once: true });
      location.hash = "#work/insta360";
    } else seekEnd();
  });
}

// Loaded only by the chapter preview. Jump directly to the requested position.
window.addEventListener("load", async () => {
  const body = document.querySelector(".project-body:not([hidden])");
  if (!body) return;
  const chapters = Array.from(body.querySelectorAll(".project-part"));

  // The later chapters load on approach. Only the first sets the initial offset.
  const deadline = performance.now() + 1800;
  while (!chapters[0].dataset.type && performance.now() < deadline) {
    await new Promise(requestAnimationFrame);
  }
  if (body.hidden) return;
  body.classList.add("preview-seek");
  if (previewPart === "next") {
    window.scrollTo(0, document.documentElement.scrollHeight);
  } else if (previewPart === "break") {
    const second = chapters[1];
    const gap = parseFloat(getComputedStyle(second).getPropertyValue("--rule-gap"));
    scrollBy(0, second.getBoundingClientRect().top - gap - innerHeight / 2);
  } else {
    const topic = chapters[0].querySelector(".part-topic");
    const start = previewPart === "text" ? topic.querySelector(".topic-block + .topic-block") : topic;
    scrollBy(0, start.getBoundingClientRect().top - parseFloat(getComputedStyle(topic).scrollMarginTop));
  }
  requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove("preview-seek")));
}, { once: true });
