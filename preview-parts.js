// Loaded only by the chapter preview. Jump directly to the requested position.
window.addEventListener("load", async () => {
  const body = document.querySelector("#insta360-view + .project-body");
  const chapters = Array.from(body.querySelectorAll(".project-part"));
  const params = new URLSearchParams(location.search);

  // The later chapters load on approach. Only the first sets the initial offset.
  const deadline = performance.now() + 1800;
  while (!chapters[0].dataset.type && performance.now() < deadline) {
    await new Promise(requestAnimationFrame);
  }
  if (body.hidden) return;
  body.classList.add("preview-seek");
  if (params.get("parts") === "break") {
    const second = chapters[1];
    const gap = parseFloat(getComputedStyle(second).getPropertyValue("--rule-gap"));
    scrollBy(0, second.getBoundingClientRect().top - gap - innerHeight / 2);
  } else {
    const topic = chapters[0].querySelector(".part-topic");
    const start = params.get("parts") === "text" ? topic.querySelector(".topic-block + .topic-block") : topic;
    scrollBy(0, start.getBoundingClientRect().top - parseFloat(getComputedStyle(topic).scrollMarginTop));
  }
  requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove("preview-seek")));
}, { once: true });
