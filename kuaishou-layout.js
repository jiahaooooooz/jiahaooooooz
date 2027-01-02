(() => {
  const flow = document.querySelector("#ks-flow");
  const demo = flow.querySelector(".ks-flagship");
  // Reuse the decoded 2x/3x artwork selected by the cover. The complete
  // export below it retains the bottom of the last card and the safe area.
  function sharePrint(selector, variable) {
    const img = document.querySelector("#kuaishou-cover .ks-stage:not(.first-frame) " + selector);
    function share() {
      if (img.naturalWidth) flow.style.setProperty(variable, `url("${img.currentSrc}")`);
    }
    img.addEventListener("load", share);
    share();
  }
  sharePrint(".ks-scroll img", "--ks-print");
  sharePrint(".ks-product", "--ks-product");

  const sheet = demo.querySelector(".ks-flagship-sheet");
  const phone = document.documentElement.classList.contains("is-phone");
  // WebKit can move the scroll layer before delivering its elastic scrollTop.
  // Keep the gesture native, but display the artwork outside that layer so it
  // moves only once and cannot bounce past the photo.
  if (phone) {
    const viewport = document.createElement("div");
    viewport.className = "ks-flagship-window";
    demo.parentElement.prepend(viewport);
    viewport.append(sheet);
    sheet.id = "ks-flagship-sheet";
    demo.setAttribute("aria-owns", sheet.id);
    if (typeof ScrollTimeline === "function") {
      // 222pt of photo + 1263pt of artwork inside an 896pt screen.
      const travel = (222 + 1263 - 896) / 1263;
      sheet.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-100 * travel}%)` }], {
        timeline: new ScrollTimeline({ source: demo }), fill: "both"
      });
    }
  }

  // The centre of the original nameplate meets the 56pt compact bar at 38pt.
  function pinTitle() {
    const y = demo.scrollTop;
    demo.classList.toggle("is-pinned", y > demo.clientWidth * 38 / 414);
    if (phone) {
      demo.classList.toggle("is-at-start", y <= 0);
      if (typeof ScrollTimeline !== "function") {
        const offset = Math.max(0, Math.min(y, demo.scrollHeight - demo.clientHeight));
        sheet.style.transform = `translateY(${-offset}px)`;
      }
    } else if (y < 0) sheet.style.translate = "0 " + y + "px";
    else if (sheet.style.translate) sheet.style.removeProperty("translate");
  }
  demo.addEventListener("scroll", pinTitle, { passive: true });
  new ResizeObserver(pinTitle).observe(demo);

  // Touch, wheel and keyboard use native scrolling, including handoff at the
  // ends. Mouse dragging is the only gesture the browser doesn't supply.
  demo.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const origin = demo.scrollTop + event.clientY;
    demo.setPointerCapture(event.pointerId);
    function drag(move) {
      if (move.pointerId === event.pointerId) demo.scrollTop = origin - move.clientY;
    }
    demo.addEventListener("pointermove", drag);
    demo.addEventListener("lostpointercapture", () => demo.removeEventListener("pointermove", drag), { once: true });
  });

  // Measure at the full diagram's copy width, independent of the current view.
  const map = flow.querySelector(".ks-map");
  const measure = document.createElement("div");
  measure.className = "ks-copy-measure";
  measure.setAttribute("aria-hidden", "true");
  measure.textContent = flow.querySelector(".ks-note-mast p").textContent;
  map.append(measure);

  new ResizeObserver(() => {
    const fits = measure.clientHeight > 0 && measure.scrollHeight <= measure.clientHeight;
    flow.classList.toggle("is-diagram", fits);
  }).observe(measure);

  // Move only the text in the middle layout. The bands stay on the phone.
  const svg = name => document.createElementNS("http://www.w3.org/2000/svg", name);
  const leaders = svg("svg");
  leaders.classList.add("ks-leaders");
  leaders.setAttribute("aria-hidden", "true");
  const notes = Array.from(map.querySelectorAll(".ks-note"), note => {
    const path = svg("path");
    leaders.append(path);
    return { note, path, title: note.querySelector("h4") };
  });
  map.append(leaders);

  const lines = new ResizeObserver(() => {
    const { width, top, height } = leaders.getBoundingClientRect();
    if (!width) return;
    const gap = parseFloat(getComputedStyle(map).rowGap);
    const rows = notes.map(({ note, path, title }) => {
      const band = getComputedStyle(note, "::before");
      const start = parseFloat(band.top) + parseFloat(band.height) / 2;
      const box = note.getBoundingClientRect();
      const target = start - title.getBoundingClientRect().height / 2;
      return { note, path, start, target, origin: box.top - top, height: box.height };
    });

    // Place the two middle captions first, reserving space for both ends.
    // The grid's natural height already accounts for all four texts and gaps.
    const [first, second, third, last] = rows;
    function place(row, min, bottom) {
      row.y = Math.max(min, Math.min(row.target, bottom - row.height));
    }
    const thirdBottom = height - last.height - gap;
    place(second, first.height + gap, thirdBottom - third.height - gap);
    place(third, second.y + second.height + gap, thirdBottom);
    place(first, 0, second.y - gap);
    place(last, third.y + third.height + gap, height);

    const x = width / 2;
    for (const { note, path, start, target, origin, y } of rows) {
      note.style.setProperty("--copy-shift", (y - origin) + "px");
      // Keep the 1px horizontal stroke crisp without flattening rounded turns.
      path.style.shapeRendering = y === target ? "crispEdges" : "";
      if (y === target) {
        path.setAttribute("d", `M0 ${start} H${width}`);
        continue;
      }
      const end = start + (y - target);
      // Flatten shallow turns without pinching their horizontal radius.
      const radius = 12;
      const turn = Math.max(-radius, Math.min(radius, (end - start) / 2));
      path.setAttribute("d", `M0 ${start} H${x - radius} Q${x} ${start} ${x} ${start + turn}
        V${end - turn} Q${x} ${end} ${x + radius} ${end} H${width}`);
    }
  });
  lines.observe(leaders);
  for (const { note } of notes) lines.observe(note);
})();
