"use strict";

// Cover resources are shared by the directory, deep links and the active work.
// FontFaceSet and the image element keep their downloads across route changes.
const projects = (() => {
  const views = new Map();
  const fonts = new WeakMap();
  let active;
  let fontDeadline;
  let sections;
  let disconnectIndex;

  for (const cover of document.querySelectorAll(".project-cover[data-route]")) {
    const next = cover.nextElementSibling;
    views.set(cover.dataset.route, {
      cover,
      content: cover.querySelector(".project-content"),
      body: next?.matches(".project-body") ? next : null
    });
  }

  function prepareFonts(block) {
    if (!document.fonts?.load) return Promise.resolve(false);
    if (fonts.has(block)) return fonts.get(block);
    const labels = Array.from(block.querySelectorAll("h1, h2, .part-links button"), heading => heading.textContent).join(" ");
    const jobs = [document.fonts.load('330 16px "Work MiSans"', block.textContent)];
    if (labels) jobs.push(document.fonts.load('450 20px "Work MiSans"', labels));
    const ready = Promise.all(jobs).then(results => results.every(faces => faces.length), () => false);
    fonts.set(block, ready);
    return ready;
  }

  // Choose the exact same crop when warming a hidden cover and when displaying it.
  function preparePhoto(view, lowPriority = false) {
    const { cover } = view;
    const header = document.documentElement.classList.contains("is-phone") ? document.querySelector(".site-header").offsetHeight : 0;
    const height = cover.clientHeight || ((isIphone ? Math.max(innerHeight, screen.height) : innerHeight) - header);
    const portrait = cover.dataset.portrait && (cover.clientWidth || innerWidth) <= height * 0.75;
    const src = portrait ? cover.dataset.portrait : cover.dataset.full;
    if (!src) return;
    if (view.photo?.getAttribute("src") === src) {
      if (!lowPriority) view.photo.fetchPriority = "high";
      return;
    }

    const photo = new Image();
    photo.className = "cover-photo";
    photo.alt = "";
    photo.decoding = "async";
    photo.fetchPriority = lowPriority ? "low" : "high";
    photo.onload = async () => {
      // If a resize selected another crop during decode, leave the new one alone.
      try { await photo.decode(); } catch { if (!photo.naturalWidth) return; }
      if (view.photo === photo) photo.classList.add("is-ready");
    };
    // Keep the failed URL until the next visit. Font/layout changes should
    // not repeatedly request a photo which just failed.
    photo.onerror = () => photo.remove();
    view.photo?.remove();
    view.photo = photo;
    cover.prepend(photo);
    photo.src = src;
  }

  function fit() {
    if (!active) return;
    const { content } = active;
    preparePhoto(active);
    content.classList.remove("is-compact", "is-split");
    content.style.removeProperty("--body-size");
    // Flex overflow can consume the bottom padding before scrollHeight grows.
    const bottom = content.getBoundingClientRect().bottom - parseFloat(getComputedStyle(content).paddingBottom);
    const fits = () => content.lastElementChild.getBoundingClientRect().bottom <= bottom + 0.1;
    if (fits()) return;
    // Use the extra width on landscape phones before reducing line height.
    if (document.documentElement.classList.contains("is-phone") && innerWidth > innerHeight) {
      content.classList.add("is-split");
      if (fits()) return;
    }
    content.classList.add("is-compact");
    // Preserve the title and section gaps even on short landscape screens.
    const initialSize = parseFloat(getComputedStyle(content).fontSize);
    for (let size = initialSize - 1; size >= 8 && !fits(); size--) {
      content.style.setProperty("--body-size", size + "px");
    }
  }

  function prepareSection(section) {
    // A chapter may use picture sources, a video poster and/or a video source.
    for (const media of section.querySelectorAll("[data-srcset], [data-poster], [data-src]")) {
      for (const key of ["srcset", "poster", "src"]) {
        if (!media.dataset[key]) continue;
        media.setAttribute(key, media.dataset[key]);
        delete media.dataset[key];
      }
    }
    for (const video of section.querySelectorAll("video")) {
      if (!video.currentSrc && video.querySelector("source[src]")) video.load();
    }
    if (section.dataset.type === "ready") return;
    prepareFonts(section).then(ready => {
      const rect = section.getBoundingClientRect();
      // Never reflow a chapter the visitor has already begun reading.
      section.dataset.type = ready && (rect.top >= innerHeight || rect.bottom <= 0) ? "ready" : "fallback";
    });
  }

  function watchBody(body) {
    if (!body) return;
    if (!window.IntersectionObserver) {
      Array.from(body.children).forEach(prepareSection);
      return;
    }
    // Scope the preload margin to the work's own viewport. An implicit
    // top-level root clips the margin at the edge of the preview iframe.
    sections = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || body.hidden) continue;
        sections.unobserve(entry.target);
        prepareSection(entry.target);
      }
    }, { root: isIphone ? body : document, rootMargin: "800px 0px" });
    for (const section of body.children) sections.observe(section);
  }

  // All gestures, index tracking and chapter jumps use the same scroll area.
  function trackParts(body) {
    const phone = document.documentElement.classList.contains("is-phone");
    const scroller = isIphone ? body : window;
    const position = () => isIphone ? body.scrollTop : window.scrollY;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const parts = Array.from(body.querySelectorAll(".part-links"), links => {
      const items = Array.from(links.querySelectorAll("button"), button => {
        // The same chapter DOM is reused after returning to the cover.
        button.removeAttribute("aria-current");
        const topic = document.getElementById(button.getAttribute("aria-controls"));
        return { button, topic, rule: topic.previousElementSibling };
      });
      return { links, marker: links.querySelector(".part-marker"), items };
    });
    let animation = 0;
    let lastY;
    let returningToCover = false;

    function positionMarker(part, animate) {
      const { links, marker, current } = part;
      const label = current.button.getBoundingClientRect();
      const origin = links.getBoundingClientRect();
      const x = label.right - origin.left - marker.width;
      const y = label.top - origin.top + (label.height - marker.height) / 2;
      // Reserving space on the active row also fires ResizeObserver. Don't
      // cancel a slide when the destination hasn't actually moved.
      const target = `translate3d(${x}px, ${y}px, 0)`;
      if (target === part.target) return;
      part.target = target;
      links.classList.toggle("can-slide", animate);
      marker.style.transform = target;
    }

    function select(part, item, animate) {
      part.current?.button.removeAttribute("aria-current");
      part.current = item;
      item.button.setAttribute("aria-current", "location");
      if (phone) part.links.classList.toggle("can-slide", animate);
      else positionMarker(part, animate);
    }

    function followScroll(event) {
      // A click selects its destination directly, bypassing intervening rules.
      const y = position();
      if (animation || (event?.type === "scroll" && y === lastY)) return;
      const scrollingUp = event?.type === "scroll" && y < lastY;
      if (event?.type === "scroll") returningToCover = scrollingUp;
      lastY = y;
      const threshold = (window.visualViewport?.height || innerHeight) / 3;
      for (const part of parts) {
        let current = part.items[0];
        for (const item of part.items) {
          if (item.rule && item.rule.getBoundingClientRect().top <= threshold) current = item;
        }
        // On a tall screen the next divider can already be above one third
        // after a jump. Scrolling back must never advance to that next topic.
        if (scrollingUp && part.items.indexOf(current) > part.items.indexOf(part.current)) continue;
        if (current !== part.current) select(part, current, Boolean(part.current));
      }
    }

    function goTo(part, item) {
      cancelAnimationFrame(animation);
      select(part, item, true);
      const start = position();
      const inset = parseFloat(getComputedStyle(item.topic).scrollMarginTop);
      const distance = item.topic.getBoundingClientRect().top - inset;
      const duration = Math.min(600, 260 + Math.abs(distance) * 0.16);
      const began = performance.now();
      let previous = start;
      function step(now) {
        animation = 0;
        // Yield immediately if a wheel, touch, keyboard or scrollbar takes over.
        if (Math.abs(position() - previous) > 1) {
          followScroll();
          return;
        }
        const t = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - began) / duration));
        scroller.scrollTo(0, start + distance * (1 - Math.pow(1 - t, 3)));
        previous = position();
        if (t < 1) animation = requestAnimationFrame(step);
        else lastY = previous;
      }
      animation = requestAnimationFrame(step);
    }

    const events = new AbortController();
    if (isIphone) {
      // A downward swipe can finish with a sliver of white paper visible only
      // through the toolbar. Finish that last bit after the gesture ends.
      body.addEventListener("scrollend", () => {
        if (!returningToCover || animation || body.scrollTop <= 0) return;
        if (body.scrollTop <= body.clientHeight - innerHeight) {
          body.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
        }
      }, { signal: events.signal });
    }
    const resize = phone ? null : new ResizeObserver(() => {
      for (const part of parts) positionMarker(part, false);
    });
    followScroll();
    for (const part of parts) {
      resize?.observe(part.links);
      for (const item of part.items) {
        resize?.observe(item.button);
        item.button.addEventListener("click", () => goTo(part, item), { signal: events.signal });
      }
    }
    scroller.addEventListener("scroll", followScroll, { passive: true, signal: events.signal });
    window.addEventListener("resize", followScroll, { signal: events.signal });
    return () => {
      events.abort();
      resize?.disconnect();
      cancelAnimationFrame(animation);
    };
  }

  const sizeObserver = new ResizeObserver(fit);
  function show(route) {
    clearTimeout(fontDeadline);
    disconnectIndex?.();
    disconnectIndex = null;
    sections?.disconnect();
    sizeObserver.disconnect();
    if (active) {
      active.cover.hidden = true;
      if (active.body) active.body.hidden = true;
    }
    active = views.get(route);
    document.documentElement.classList.toggle("is-long-work", Boolean(active?.body));
    if (!active) return;
    const { cover, content, body } = active;
    if (active.photo && !active.photo.isConnected) active.photo = null;
    cover.hidden = false;
    if (body) {
      body.hidden = false;
      if (isIphone) body.scrollTop = 0;
      disconnectIndex = trackParts(body);
    }
    // One decision per visit. Slow fonts can help the next visit without
    // replacing the type halfway through a paragraph on this one.
    content.dataset.type = "pending";
    const reveal = ready => {
      if (content !== active?.content || content.dataset.type !== "pending") return;
      clearTimeout(fontDeadline);
      content.dataset.type = ready ? "ready" : "fallback";
      fit();
      // Let the cover get its fonts first, then warm the next visible chapter.
      watchBody(body);
    };
    fontDeadline = setTimeout(() => reveal(false), 300);
    prepareFonts(content).then(reveal);
    sizeObserver.observe(content);
    return content.querySelector("h1");
  }

  function warm(view, idle) {
    if (view === active) return;
    prepareFonts(view.content);
    preparePhoto(view, idle);
  }

  function connect(links) {
    const candidates = [];
    for (const link of links) {
      const view = views.get(link.hash);
      if (!view) continue;
      candidates.push(view);
      for (const type of ["pointerenter", "pointerdown", "focus"]) {
        link.addEventListener(type, () => warm(view, false), { passive: true });
      }
    }

    // On the home page speculate about only the first finished project.
    // Other projects wait for intent. Respect a visitor's data saver setting.
    const connection = navigator.connection;
    if (!candidates.length || connection?.saveData || /2g/.test(connection?.effectiveType)) return;
    const idle = () => {
      if (!document.hidden && !homeView.hidden) warm(candidates[0], true);
    };
    window.addEventListener("load", () => {
      if (window.requestIdleCallback) requestIdleCallback(idle, { timeout: 1000 });
      else setTimeout(idle, 250);
    }, { once: true });
  }

  return { show, fit, connect };
})();
