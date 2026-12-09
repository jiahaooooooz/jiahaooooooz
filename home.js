"use strict";

const canvas = document.querySelector("#artwork");
const homeTitle = document.title;
const homeView = document.querySelector("#home-view");
const detailView = document.querySelector("#detail-view");
const detailTitle = document.querySelector("#detail-title");
const detailNote = document.querySelector("#detail-note");
const projectLinks = Array.from(document.querySelectorAll(".project-list a"));
const brand = document.querySelector(".brand");

function fitBrandToHeader() {
  const header = document.querySelector(".site-header");
  const work = document.querySelector(".work");
  const fullWidth = parseFloat(getComputedStyle(brand).getPropertyValue("--full-width"));
  function update() {
    // Measure against the expanded logo even during a transition so the
    // space freed by the departing o's cannot immediately reopen the logo.
    const gap = work.getBoundingClientRect().left - brand.getBoundingClientRect().left - fullWidth;
    brand.classList.toggle("is-short", gap < 200);
  }
  update();
  requestAnimationFrame(() => brand.classList.add("can-animate"));
  const observer = new ResizeObserver(update);
  observer.observe(header);
  observer.observe(work.parentElement);
}

function showRoute(moveFocus = false) {
  const route = location.hash;
  const project = route === "#work" ? projectLinks[0] : projectLinks.find(link => link.hash === route);
  const resume = route === "#resume" || route === "#about";
  const detail = Boolean(project || resume);

  homeView.hidden = detail;
  detailView.hidden = !detail;
  const title = resume ? "简历" : project?.textContent;
  document.title = title ? title + " · " + homeTitle : homeTitle;

  if (detail) {
    detailTitle.textContent = title;
    detailNote.textContent = resume ? "简历内容待补充。" : "作品内容待补充。";
  }
  if (moveFocus) {
    const target = detail ? detailTitle : brand;
    target.focus({ preventScroll: true });
  }
}

function connectCanvas(art) {
  for (const link of document.querySelectorAll(".site-header a, .project-list a")) {
    link.addEventListener("pointerenter", event => art.setButtonHovered(event.pointerType !== "touch"));
    link.addEventListener("pointerleave", () => art.setButtonHovered(false));
  }

  const contacts = new Map();
  let lastHover = null;
  let pinch = null;
  let pinchFrame = 0;
  let safariScale = null;
  let middleDrag = null;
  let wheelMode = null;
  let lastWheelTime = -Infinity;

  function position(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function fingerPair() {
    if (contacts.size !== 2) return null;
    const [a, b] = contacts.values();
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      span: Math.hypot(a.x - b.x, a.y - b.y)
    };
  }

  // A single touch sample can arrive as two separate pointermove events.
  // Read both contacts together so a two-finger pan has no intermediate zoom.
  function applyTouchGesture() {
    cancelAnimationFrame(pinchFrame);
    pinchFrame = 0;
    const pair = fingerPair();
    if (pair && pinch && pinch.span > 1 && pair.span > 1) {
      if (Math.abs(pair.span - pinch.span) < 0.001) {
        art.panBy(pair.x - pinch.x, pair.y - pinch.y);
      } else {
        art.zoomBy(pair.span / pinch.span, pinch.x, pinch.y, pair.x, pair.y);
      }
    }
    pinch = pair;
  }

  // Browsers send wheel events for both devices. Keep a pixel scroll gesture
  // in pan mode through its momentum tail, including purely vertical swipes.
  function modeForWheel(event) {
    const vertical = Math.abs(event.deltaY);
    const ticks = Math.abs(event.wheelDeltaY || 0);
    const newGesture = event.timeStamp - lastWheelTime > 180;
    lastWheelTime = event.timeStamp;
    if (event.deltaMode !== 0) wheelMode = "zoom";
    else if (event.deltaX) wheelMode = "pan";
    else if (newGesture || !wheelMode) {
      // Chromium can report a 120-unit legacy tick even for a tiny pixel
      // swipe. Only let that hint identify a wheel on a coarse vertical step.
      const legacyNotch = vertical >= 40 && ticks > 0 && ticks % 120 === 0 &&
        (vertical === 40 || Math.abs(ticks - 3 * vertical) > 1);
      const pixelNotch = vertical > 0 && (vertical % 100 === 0 || vertical % 120 === 0);
      wheelMode = legacyNotch || pixelNotch ? "zoom" : "pan";
    }
    return wheelMode;
  }

  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    if (safariScale !== null || contacts.size > 1 || middleDrag) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const pinchZoom = event.ctrlKey || event.metaKey;
    if (!pinchZoom && modeForWheel(event) === "pan") {
      art.panBy(-event.deltaX * unit, -event.deltaY * unit);
      return;
    }
    if (pinchZoom) wheelMode = null;
    const delta = event.deltaY * unit * (pinchZoom ? 0.009 : 0.002);
    const { x, y } = position(event);
    art.zoomBy(Math.exp(-Math.max(-1, Math.min(1, delta))), x, y);
  }, { passive: false });

  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" && event.button === 1) {
      event.preventDefault();
      middleDrag = { id: event.pointerId, ...position(event) };
      lastHover = null;
      canvas.classList.add("is-panning");
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (event.button !== 0) return;
    if (pinchFrame) applyTouchGesture();
    const p = position(event);
    contacts.set(event.pointerId, { ...p, start: p, tap: true });
    canvas.setPointerCapture(event.pointerId);
    if (contacts.size > 1) {
      for (const contact of contacts.values()) contact.tap = false;
    }
    pinch = fingerPair();
  });

  canvas.addEventListener("pointermove", event => {
    const p = position(event);
    if (middleDrag && event.pointerId === middleDrag.id) {
      art.panBy(p.x - middleDrag.x, p.y - middleDrag.y);
      middleDrag.x = p.x;
      middleDrag.y = p.y;
      return;
    }
    const contact = contacts.get(event.pointerId);
    if (contact) {
      contact.x = p.x;
      contact.y = p.y;
      if (Math.hypot(p.x - contact.start.x, p.y - contact.start.y) > 7) contact.tap = false;
    }
    if (contacts.size === 2 && pinch) {
      if (!pinchFrame) pinchFrame = requestAnimationFrame(applyTouchGesture);
    } else if (contacts.size < 2 && event.pointerType !== "touch" && lastHover) {
      const dx = p.x - lastHover.x;
      const dy = p.y - lastHover.y;
      if (dx || dy) art.sweep(p.x, p.y, dx, dy);
    }
    lastHover = event.pointerType === "touch" ? null : p;
  });

  function release(event) {
    if (middleDrag && event.pointerId === middleDrag.id) {
      middleDrag = null;
      lastHover = null;
      canvas.classList.remove("is-panning");
      return;
    }
    const contact = contacts.get(event.pointerId);
    if (!contact) return;
    if (pinchFrame) applyTouchGesture();
    contacts.delete(event.pointerId);
    pinch = fingerPair();
    if (event.type === "pointerup" && contact.tap) {
      const { x, y } = position(event);
      if (Math.hypot(x - contact.start.x, y - contact.start.y) <= 7) art.blow(x, y);
    }
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", release);
  canvas.addEventListener("pointerleave", () => { lastHover = null; });
  canvas.addEventListener("auxclick", event => {
    if (event.button === 1) event.preventDefault();
  });

  // Safari desktop sends GestureEvents for trackpad pinches. On touchscreens
  // the two captured pointers already supply the scale and moving midpoint.
  canvas.addEventListener("gesturestart", event => {
    event.preventDefault();
    safariScale = event.scale || 1;
  }, { passive: false });
  canvas.addEventListener("gesturechange", event => {
    event.preventDefault();
    if (safariScale !== null && !contacts.size && event.scale > 0) {
      const p = position(event);
      const inside = p.x >= 0 && p.x <= canvas.clientWidth && p.y >= 0 && p.y <= canvas.clientHeight;
      const anchor = inside ? p : lastHover || { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
      art.zoomBy(event.scale / safariScale, anchor.x, anchor.y);
    }
    safariScale = event.scale;
  }, { passive: false });
  canvas.addEventListener("gestureend", event => {
    event.preventDefault();
    safariScale = null;
  }, { passive: false });

  window.addEventListener("blur", () => {
    cancelAnimationFrame(pinchFrame);
    pinchFrame = 0;
    contacts.clear();
    middleDrag = null;
    canvas.classList.remove("is-panning");
    wheelMode = null;
    lastHover = null;
    pinch = null;
    safariScale = null;
  });

  canvas.addEventListener("keydown", event => {
    const x = canvas.clientWidth / 2;
    const y = canvas.clientHeight / 2;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
      case "ArrowLeft": art.panBy(80, 0); break;
      case "ArrowRight": art.panBy(-80, 0); break;
      case "ArrowUp": art.panBy(0, 80); break;
      case "ArrowDown": art.panBy(0, -80); break;
      case "+":
      case "=": art.zoomBy(1.2, x, y); break;
      case "-": art.zoomBy(1 / 1.2, x, y); break;
      case " ":
      case "Enter": art.blow(x, y); break;
      default: return;
    }
    event.preventDefault();
  });
}

fitBrandToHeader();
showRoute();
window.addEventListener("hashchange", () => showRoute(true));
connectCanvas(window.PortfolioArtwork(canvas));
