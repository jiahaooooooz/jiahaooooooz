"use strict";

const canvas = document.querySelector("#artwork");
const artworkFrame = canvas.parentElement;
const homeView = document.querySelector("#home-view");
const root = document.documentElement;
const isIphone = root.classList.contains("is-iphone");
const floatingSafari = isIphone && !navigator.standalone &&
  Number(navigator.userAgent.match(/\bVersion\/(\d+).* Safari\//)?.[1]) >= 26;
const detailView = document.querySelector("#detail-view");
const detailTitle = document.querySelector("#detail-title");
const detailNote = document.querySelector("#detail-note");
const projectLinks = Array.from(document.querySelectorAll(".project-list a"));
const brand = document.querySelector(".brand");
// Each work opens on its complete cover, including after reloading a deep link.
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

function fitBrandToHeader() {
  const header = document.querySelector(".site-header");
  const work = document.querySelector(".work");
  const desktop = !root.classList.contains("is-phone");
  function update() {
    if (desktop) {
      // The desktop index stays in place when the content stacks.
      const narrow = innerWidth * 3 < screen.width;
      root.classList.toggle("is-narrow-desktop", narrow);
      brand.classList.toggle("is-short", narrow);
      return;
    }
    // On phones measure the expanded logo so the transition cannot
    // reopen it as the extra o's disappear.
    const fullWidth = parseFloat(getComputedStyle(brand).getPropertyValue("--full-width"));
    const gap = work.getBoundingClientRect().left - brand.getBoundingClientRect().left - fullWidth;
    brand.classList.toggle("is-short", gap < 200);
  }
  update();
  requestAnimationFrame(() => brand.classList.add("can-animate"));
  const observer = new ResizeObserver(update);
  observer.observe(header);
  observer.observe(work.parentElement);
  if (desktop) screen.addEventListener?.("change", update);
}

// Keep the home page and chapter-only previews free of motion resources.
const motionLoads = new Map();
function loadCoverMotion() {
  return Promise.all(motionFiles.map(src => {
    if (motionLoads.has(src)) return motionLoads.get(src);
    const job = new Promise(resolve => {
      const css = src.includes(".css?");
      const asset = document.createElement(css ? "link" : "script");
      asset.fetchPriority = "high";
      if (css) {
        asset.rel = "stylesheet";
        asset.href = src;
      } else asset.src = src;
      asset.onload = () => resolve(true);
      asset.onerror = () => {
        // A transient error should not disable all subsequent works.
        asset.remove();
        motionLoads.delete(src);
        resolve(false);
      };
      document.head.append(asset);
    });
    motionLoads.set(src, job);
    return job;
  })).then(loaded => loaded.every(Boolean));
}

// Recover only the current cover, without navigating, resetting scroll or
// restarting a running animation. The player reuses an already active scene.
let coverRetry;
async function recoverCover() {
  clearTimeout(coverRetry);
  const cover = document.querySelector(".project-cover:not([hidden])");
  if (!cover || root.dataset.coverPreview) return;
  projects.retryCover(cover);
  if (playCovers(cover) && await loadCoverMotion() && !cover.hidden) {
    await window.showCoverMotion?.(cover.dataset.route);
    projects.coverReady(cover);
  }
}

function showRoute(moveFocus = false) {
  clearTimeout(coverRetry);
  const path = workPath(location.hash);
  if (path !== location.hash && !root.dataset.coverPreview && location.protocol !== "file:") {
    history.replaceState(history.state, "", path);
  }
  const route = location.hash;
  const project = path === "#work" ? projectLinks[0] : projectLinks.find(link => link.hash === path);
  const resume = route === "#resume" || route === "#about";
  const detail = Boolean(project || resume);
  // Establish the full-screen layout before making the selected cover visible.
  homeView.hidden = detail;
  root.classList.toggle("is-work", Boolean(project));
  root.classList.remove("opening-work");
  const heading = projects.show(project?.hash);
  if (detailView) detailView.hidden = !detail || Boolean(heading);
  sizePageViewport();
  if (!detail) mountArtwork();
  projects.prepare();
  const notifyPreview = () => {
    if (!root.dataset.preview) return;
    const hash = root.dataset.coverPreview && cover ? cover.dataset.route :
      project?.hash || (resume ? "#resume" : "#home");
    window.parent.postMessage({ type: "portfolio-preview-route", hash }, location.protocol === "file:" ? "*" : location.origin);
  };
  const cover = heading?.closest(".project-cover");
  if (cover && playCovers(cover)) {
    // Keep the entry screen visible while a lazy renderer loads, even when
    // the directory has already warmed the static cover.
    const opening = cover.dataset.motionScript && !root.dataset.coverPreview;
    if (opening) cover.setAttribute("data-starting", "");
    loadCoverMotion().then(async ready => {
      if (route !== location.hash) return;
      if (!root.dataset.coverPreview) notifyPreview();
      const started = ready && await window.showCoverMotion?.(cover.dataset.route) !== false;
      if (opening) cover.removeAttribute("data-starting");
      if (route !== location.hash) return;
      projects.coverReady(cover);
      if (root.dataset.coverPreview) notifyPreview();
      else if (!started && navigator.onLine) coverRetry = setTimeout(recoverCover, 1600);
    });
  } else {
    window.showCoverMotion?.();
    projects.coverReady(cover);
    notifyPreview();
  }

  if (detailView && !detailView.hidden) {
    detailTitle.textContent = resume ? "简历" : project.textContent;
    detailNote.textContent = resume ? "简历内容待补充。" : "作品内容待补充。";
  }
  if (moveFocus || heading) window.scrollTo(0, 0);
  if (moveFocus) {
    const target = heading || (detail ? detailTitle : brand);
    target?.focus({ preventScroll: true });
  }
  projects.connectBody();
}

// Navigation ink works on direct project links without the home animation.
let art, paintInk, loadingArtwork = false;
let dotHover = "";
function mountArtwork() {
  if (art || loadingArtwork || homeView.hidden) return;
  if (window.PortfolioArtwork) {
    art = window.PortfolioArtwork(canvas, paintInk);
    connectCanvas(art);
    art.setButtonHovered(Boolean(dotHover), dotHover === "mouse" && !reducedMotion.matches);
    return;
  }
  loadingArtwork = true;
  const script = document.createElement("script");
  script.src = artworkFile;
  script.onload = () => {
    loadingArtwork = false;
    if (window.PortfolioArtwork) mountArtwork();
  };
  script.onerror = () => { loadingArtwork = false; script.remove(); };
  document.head.append(script);
}

function connectLinks() {
  const linkSelector = ".site-header a, .project-list a, .detail a";
  const menu = homeView.querySelector(".project-list");
  let highlightedLink = null;
  let overMenu = false;
  let releaseDots;
  let lastInput = null;
  let pressedTouchId = null;

  // Bridge the gap only where both neighboring titles reach the pointer.
  // Hit-test the real links so their uneven ends stay open to the artwork.
  function betweenTitles({ clientX, clientY }) {
    const gap = parseFloat(getComputedStyle(menu).rowGap);
    const rowAt = y => document.elementFromPoint(clientX, y)?.closest(".project-list a");
    const above = rowAt(clientY - gap);
    return above && rowAt(clientY + gap)?.previousElementSibling === above;
  }

  function highlight(target, event) {
    const link = target?.closest?.(linkSelector) ?? null;
    const mouse = event?.pointerType === "mouse" && !root.classList.contains("is-phone") && !homeView.hidden;
    // The header and directory share one fade. Only the directory bridges gaps.
    overMenu = mouse && (link ? link.parentElement === menu :
      target && overMenu && betweenTitles(event));
    const next = link || overMenu ? (mouse ? "mouse" : "link") : "";
    if (next !== dotHover) {
      const fade = mouse && !reducedMotion.matches;
      dotHover = next;
      clearTimeout(releaseDots);
      if (!next && fade) releaseDots = setTimeout(() => art?.setButtonHovered(false, true), 120);
      else art?.setButtonHovered(Boolean(next), fade);
    }

    if (link === highlightedLink) return;
    highlightedLink?.classList.remove("is-hovered");
    highlightedLink = link;
    link?.classList.add("is-hovered");
  }

  function endTouchPress(event) {
    if (event.pointerId !== pressedTouchId) return;
    pressedTouchId = null;
    highlight(null);
  }

  function usePointer(event) {
    if (event.pointerType === "touch") {
      if (event.type === "pointerover") return;
      lastInput = "pointer";
      if (event.type === "pointerdown") {
        highlight(event.isPrimary ? event.target : null);
        pressedTouchId = highlightedLink ? event.pointerId : null;
      } else if (event.pointerId === pressedTouchId) {
        // Touch capture keeps event.target on the original link even after sliding off.
        const hit = document.elementFromPoint(event.clientX, event.clientY);
        if (!highlightedLink?.contains(hit)) endTouchPress(event);
      }
      return;
    }
    pressedTouchId = null;
    lastInput = "pointer";
    highlight(event.target, event);
  }
  document.addEventListener("pointerdown", usePointer, true);
  document.addEventListener("pointermove", usePointer, { passive: true });
  document.addEventListener("pointerup", endTouchPress, true);
  document.addEventListener("pointercancel", endTouchPress, true);
  document.addEventListener("pointerover", event => {
    // A route change can move a link under a stationary mouse during keyboard navigation.
    if (lastInput !== "keyboard") usePointer(event);
  });
  document.addEventListener("pointerout", event => {
    if (!event.relatedTarget && lastInput === "pointer") highlight(null, event);
  });
  document.addEventListener("keydown", () => {
    pressedTouchId = null;
    lastInput = "keyboard";
    highlight(document.activeElement);
  }, true);
  document.addEventListener("focusin", event => {
    if (lastInput === "keyboard" || (lastInput === null && event.target.matches(":focus-visible"))) {
      lastInput = "keyboard";
      highlight(event.target);
    }
  });
  document.addEventListener("focusout", event => {
    if (lastInput === "keyboard") highlight(event.relatedTarget);
  });
  window.addEventListener("focus", () => {
    if (lastInput === "keyboard") highlight(document.activeElement);
  });
  window.addEventListener("blur", () => {
    pressedTouchId = null;
    highlight(null);
  });
}

function connectCanvas(art) {
  const contacts = new Map();
  let lastHover = null;
  let pinch = null;
  let pinchFrame = 0;
  let safariScale = null;
  let wheelMode = null;
  let lastWheelTime = -Infinity;

  function position(event) {
    const bounds = artworkFrame.getBoundingClientRect();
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
    if (safariScale !== null || contacts.size) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? artworkFrame.clientHeight : 1;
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
    const middle = event.pointerType === "mouse" && event.button === 1;
    if (event.button !== 0 && !middle) return;
    const first = contacts.values().next().value;
    if (first && (first.type !== "touch" || event.pointerType !== "touch")) return;
    if (middle) event.preventDefault();
    if (pinchFrame) applyTouchGesture();
    const p = position(event);
    contacts.set(event.pointerId, { ...p, start: p, tap: !middle, type: event.pointerType });
    canvas.setPointerCapture(event.pointerId);
    lastHover = null;
    if (middle) canvas.classList.add("is-panning");
    if (contacts.size > 1) {
      for (const contact of contacts.values()) contact.tap = false;
    }
    pinch = fingerPair();
  });

  function moveContact(contact, p) {
    let dx = p.x - contact.x;
    let dy = p.y - contact.y;
    contact.x = p.x;
    contact.y = p.y;
    if (contacts.size === 1) {
      if (contact.tap) {
        dx = p.x - contact.start.x;
        dy = p.y - contact.start.y;
        if (Math.hypot(dx, dy) <= 7) return;
        contact.tap = false;
        canvas.classList.add("is-panning");
      }
      if (dx || dy) art.panBy(dx, dy);
    } else if (pinch && (dx || dy) && !pinchFrame) {
      pinchFrame = requestAnimationFrame(applyTouchGesture);
    }
  }

  canvas.addEventListener("pointermove", event => {
    const p = position(event);
    const contact = contacts.get(event.pointerId);
    if (contact) {
      moveContact(contact, p);
      return;
    }
    if (contacts.size || event.pointerType === "touch" || event.buttons) return;
    if (lastHover && (p.x !== lastHover.x || p.y !== lastHover.y)) {
      art.sweep(p.x, p.y, p.x - lastHover.x, p.y - lastHover.y);
    }
    lastHover = p;
  });

  function release(event) {
    const contact = contacts.get(event.pointerId);
    if (!contact) return;
    if (event.type === "pointerup") moveContact(contact, position(event));
    if (pinchFrame) applyTouchGesture();
    contacts.delete(event.pointerId);
    pinch = fingerPair();
    if (!contacts.size) canvas.classList.remove("is-panning");
    if (event.type === "pointerup" && contact.tap) {
      art.blow(contact.x, contact.y);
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
      const { clientWidth, clientHeight } = artworkFrame;
      const inside = p.x >= 0 && p.x <= clientWidth && p.y >= 0 && p.y <= clientHeight;
      const anchor = inside ? p : lastHover || { x: clientWidth / 2, y: clientHeight / 2 };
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
    canvas.classList.remove("is-panning");
    wheelMode = null;
    lastHover = null;
    pinch = null;
    safariScale = null;
  });

  canvas.addEventListener("keydown", event => {
    const x = artworkFrame.clientWidth / 2;
    const y = artworkFrame.clientHeight / 2;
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

// Compact Safari paints behind the floating toolbar, beyond visualViewport.
// Only use that strip when subtracting the expanded or collapsed bar leaves
// a plausible portrait status bar. Other layouts use the visible viewport.
function safariStatusHeight(outsideViewport) {
  if (!floatingSafari || innerWidth >= innerHeight) return;
  const tallScreen = screen.height > 2 * screen.width;
  for (const toolbar of [98, 58]) {
    const status = outsideViewport - toolbar;
    if (tallScreen ? status >= 44 && status <= 64 : status === 20) return status;
  }
}

let iphoneCoverLayout;
function sizePageViewport() {
  const isWork = root.classList.contains("is-work");
  const longWork = root.classList.contains("is-long-work");
  const fullHeight = isIphone ? Math.max(innerHeight, screen.height) : innerHeight;
  if (!longWork) iphoneCoverLayout = null;
  if (isWork) {
    const viewport = window.visualViewport;
    const visibleHeight = Math.round(viewport?.height * viewport?.scale || innerHeight);
    if (isIphone) {
      const outside = Math.max(0, fullHeight - visibleHeight);
      let status = safariStatusHeight(outside);
      // Never chase the toolbar down. If the page opened with collapsed bars,
      // keep the smaller height once they expand so the last line stays visible.
      if (longWork) {
        const size = [innerWidth, screen.width, screen.height].join("/");
        const previous = iphoneCoverLayout?.size === size ? iphoneCoverLayout : null;
        // Discard an initial transient measurement (e.g. a keyboard or the
        // previous tab's viewport) when Safari reports its actual bar sizes.
        if (previous && visibleHeight >= previous.height &&
            (previous.status != null || status == null)) return;
        status = previous?.status ?? status;
        iphoneCoverLayout = { size, height: visibleHeight, status };
      }
      root.style.setProperty("--cover-inset", (status ?? outside) + "px");
    }
    root.style.setProperty("--work-viewport", visibleHeight + "px");
  }
  if (!isIphone) return;
  // Safari can paint the cover beneath its toolbar; keep the text above it.
  const singleScreen = !homeView.hidden || (isWork && !longWork);
  const pageHeight = singleScreen ? fullHeight + "px" : "";
  root.style.height = pageHeight;
  document.body.style.height = pageHeight;
  homeView.style.height = homeView.hidden ? "" : pageHeight;
  root.style.setProperty("--work-screen", fullHeight + "px");
  if (longWork) {
    const content = document.querySelector(".project-cover:not([hidden]) .project-content");
    if (content) {
      content.style.removeProperty("padding-bottom");
      content.style.paddingBottom = getComputedStyle(content).paddingBottom;
    }
  }
  lockIphoneScroll();
}

function lockIphoneScroll() {
  if (!isIphone || root.classList.contains("is-long-work") || (homeView.hidden && !root.classList.contains("is-work"))) return;
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
}

window.addEventListener("resize", sizePageViewport);
window.visualViewport?.addEventListener("resize", sizePageViewport);
window.addEventListener("scroll", lockIphoneScroll, { passive: true });
window.visualViewport?.addEventListener("scroll", lockIphoneScroll);

// In WebKit, even DOMContentLoaded can fire before a stylesheet arrives.
// Wait for the font rules before measuring the logo or starting the font timer.
function waitForStyles() {
  const links = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).filter(link => !link.sheet);
  if (!links.length) return Promise.resolve();
  return new Promise(resolve => {
    function check() {
      if (links.every(link => link.sheet)) resolve();
    }
    for (const link of links) link.addEventListener("load", check, { once: true });
    // A failed stylesheet should never prevent navigation.
    window.addEventListener("load", resolve, { once: true });
  });
}

waitForStyles().then(() => {
  fitBrandToHeader();
  connectLinks();
  paintInk = window.PortfolioContrastInk?.(artworkFrame);
  projects.connect(projectLinks);
  window.addEventListener("hashchange", () => showRoute(true));
  window.addEventListener("pageshow", sizePageViewport);
  window.addEventListener("online", recoverCover);
  showRoute();
  // Load a player on demand if the visitor re-enables motion mid-visit.
  reducedMotion.addEventListener("change", async () => {
    if (root.dataset.coverPreview) return;
    const cover = document.querySelector(".project-cover:not([hidden])");
    if (!cover) return;
    if (playCovers(cover)) {
      if (!await loadCoverMotion() || cover.hidden) return;
    }
    await window.showCoverMotion?.(cover.dataset.route);
    projects.coverReady(cover);
  });
});

// Leave local previews untouched. No prefetch or installation UI.
if (location.protocol === "https:" && !root.dataset.preview && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("asset-cache.js").catch(() => {});
  }, { once: true });
}
