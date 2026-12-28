"use strict";

// Cover resources are shared by the directory, deep links and the active work.
// FontFaceSet and the image element keep their downloads across route changes.
const projects = (() => {
  const views = new Map();
  const fonts = new WeakMap();
  let active;
  let fontDeadline;
  let sections;
  let navigation;

  for (const cover of document.querySelectorAll(".project-cover[data-route]")) {
    const next = cover.nextElementSibling;
    views.set(cover.dataset.route, {
      cover,
      artwork: cover.querySelector(".cover-photo"),
      content: cover.querySelector(".project-content"),
      body: next?.matches(".project-body") ? next : null
    });
  }

  function prepareFonts(block) {
    if (!document.fonts?.load) return Promise.resolve(false);
    if (fonts.has(block)) return fonts.get(block);
    const labels = Array.from(block.querySelectorAll("h1, h2, h3, .part-links button"), heading => heading.textContent).join(" ");
    const jobs = [document.fonts.load('330 16px "Work MiSans"', block.textContent)];
    if (labels) jobs.push(document.fonts.load('450 20px "Work MiSans"', labels));
    const ready = Promise.all(jobs).then(results => results.every(faces => faces.length), () => false);
    fonts.set(block, ready);
    return ready;
  }

  // Choose the exact same crop when warming a hidden cover and when displaying it.
  function preparePhoto(view, lowPriority = false) {
    const { cover, artwork } = view;
    if (artwork) {
      // Keep responsive sources live across resizes and reveal all layers together.
      const images = cover.querySelectorAll("img[data-srcset]");
      if (!images.length) return;
      prepareMedia(artwork);
      Promise.allSettled(Array.from(images, img => img.decode()))
        .then(() => artwork.classList.add("is-ready"));
      return;
    }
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

  const lazySource = "[data-srcset], [data-poster], [data-src]";
  function prepareMedia(element) {
    // Load the sources of a picture or video together with its visible element.
    for (const media of [element, ...element.querySelectorAll(lazySource)]) {
      for (const key of ["srcset", "poster", "src"]) {
        if (!media.dataset[key]) continue;
        media.setAttribute(key, media.dataset[key]);
        delete media.dataset[key];
      }
    }
    if (element.matches("video") && !element.currentSrc && element.querySelector("source[src]")) element.load();
  }

  function prepareSection(section) {
    if (section.dataset.type === "ready") return;
    prepareFonts(section).then(ready => {
      const rect = section.getBoundingClientRect();
      // Never reflow a chapter the visitor has already begun reading.
      section.dataset.type = ready && (rect.top >= innerHeight || rect.bottom <= 0) ? "ready" : "fallback";
    });
  }

  function watchBody(body) {
    if (!body) return null;
    const media = new Set(Array.from(body.querySelectorAll(lazySource), el => el.closest("picture, video") || el));
    if (!window.IntersectionObserver) {
      Array.from(body.children).forEach(prepareSection);
      media.forEach(prepareMedia);
      return null;
    }
    const nearby = new Set();
    function load(element) {
      observer.unobserve(element);
      nearby.delete(element);
      media.delete(element);
      prepareMedia(element);
    }
    function resume() {
      if (!navigation?.jumping) nearby.forEach(load);
    }
    // Scope the preload margin to the work's own viewport. An implicit
    // top-level root clips the margin at the edge of the preview iframe.
    const observer = new IntersectionObserver(entries => {
      if (body.hidden) return;
      for (const entry of entries) {
        const target = entry.target;
        if (target.parentElement === body) {
          if (entry.isIntersecting) {
            observer.unobserve(target);
            prepareSection(target);
          }
        } else if (media.has(target)) {
          if (entry.isIntersecting) nearby.add(target);
          else nearby.delete(target);
        }
      }
      resume();
    }, { root: isIphone ? body : document, rootMargin: "800px 0px" });
    for (const section of body.children) observer.observe(section);
    for (const element of media) observer.observe(element);
    // Skip heavy artwork in chapters traversed only during a menu jump.
    function warmTopic(topic) {
      const limit = topic.getBoundingClientRect().top + innerHeight + 300;
      for (const element of media) {
        if (topic.contains(element) && element.getBoundingClientRect().top < limit) load(element);
      }
    }
    return { disconnect: () => observer.disconnect(), warmTopic, resume };
  }

  // Keep one source of headings, links and IDs for the desktop and phone menus.
  function combineIndexes(parts) {
    const track = document.createElement("div");
    const nav = document.createElement("nav");
    const headings = document.createElement("div");
    const menu = document.createElement("div");
    track.className = "work-index-track";
    nav.className = "part-index";
    nav.setAttribute("aria-label", "作品目录");
    headings.className = "work-headings";
    menu.className = "part-menu";
    nav.append(headings, menu);
    track.append(nav);
    for (const part of parts) {
      part.index.hidden = true;
      headings.append(part.heading);
      menu.append(part.links);
    }
    // The first section supplies the font. The whole work positions the track.
    parts[0].section.prepend(track);
    let current;
    return {
      select(part, button, animate) {
        if (current !== part) {
          headings.classList.toggle("can-slide", Boolean(current) && animate);
          current?.heading.classList.remove("is-current");
          part.heading.classList.add("is-current");
          current = part;
        }
        // On very short windows only the list needs to scroll.
        if (menu.scrollHeight > menu.clientHeight) {
          const row = button.getBoundingClientRect();
          const frame = menu.getBoundingClientRect();
          if (row.top < frame.top) menu.scrollTop += row.top - frame.top;
          else if (row.bottom > frame.bottom) menu.scrollTop += row.bottom - frame.bottom;
        }
      },
      remove() {
        for (const part of parts) {
          part.heading.classList.remove("is-current");
          part.index.prepend(part.heading);
          part.index.querySelector(".part-menu").prepend(part.links);
          part.index.hidden = false;
        }
        track.remove();
      }
    };
  }

  // All gestures, index tracking and chapter jumps use the same scroll area.
  function trackParts(body) {
    const phone = document.documentElement.classList.contains("is-phone");
    const scroller = isIphone ? body : window;
    const position = () => isIphone ? body.scrollTop : window.scrollY;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const marker = body.querySelector(".part-marker");
    const parts = Array.from(body.querySelectorAll(".part-links"), links => {
      const items = Array.from(links.querySelectorAll("button"), button => {
        // The same chapter DOM is reused after returning to the cover.
        button.removeAttribute("aria-current");
        const topic = document.getElementById(button.getAttribute("aria-controls"));
        return { button, topic, rule: topic.previousElementSibling };
      });
      const index = links.closest(".part-index");
      return { links, index, heading: index.querySelector("h2"), section: links.closest(".project-part"), items };
    });
    const lastTopic = parts.at(-1)?.items.at(-1)?.topic;
    const combined = !phone && parts.length ? combineIndexes(parts) : null;
    let activeItem;
    let slide;
    let animation = 0;
    let lastY;
    let atJumpTarget = false;
    let returningToCover = false;

    function readingPart(threshold) {
      // Treat the chapter rule just like every other rule in the right column.
      return parts.findLast(({ section }, i) => {
        if (i === 0) return true;
        const gap = parseFloat(getComputedStyle(section).getPropertyValue("--rule-gap"));
        return section.getBoundingClientRect().top - gap <= threshold;
      });
    }

    function select(part, item, animate) {
      const previous = phone ? part.current : activeItem;
      if (previous === item) {
        if (!animate) combined?.select(part, item.button, false);
        return;
      }
      const from = !phone && previous && animate && !reducedMotion.matches &&
        !body.classList.contains("preview-seek") ? marker.getBoundingClientRect() : null;
      previous?.button.removeAttribute("aria-current");
      item.button.setAttribute("aria-current", "location");
      if (phone) {
        part.current = item;
        part.links.classList.toggle("can-slide", Boolean(previous) && animate);
        return;
      }

      // Reparent the same dot. Animate from its actual on-screen position,
      // so scrolling, reversing or clicking mid-slide keeps it on the new rail.
      activeItem = item;
      slide?.cancel();
      combined?.select(part, item.button, animate);
      item.button.append(marker);
      if (!from) return;
      const to = marker.getBoundingClientRect();
      slide = marker.animate([
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` },
        { transform: "none" }
      ], { duration: part.items.includes(previous) ? 340 : 420, easing: "cubic-bezier(0.22, 0.68, 0.22, 1)" });
    }

    function followScroll(event, clickedPart) {
      // A click selects its destination directly, bypassing intervening rules.
      const y = position();
      if (animation || (event?.type === "scroll" && y === lastY)) return;
      // Drop the temporary scroll room once it is below the viewport again.
      if (lastTopic?.classList.contains("is-jump-target") &&
          lastTopic.lastElementChild.getBoundingClientRect().bottom >= innerHeight) {
        lastTopic.classList.remove("is-jump-target");
      }
      const scrollingUp = event?.type === "scroll" && y < lastY;
      if (event?.type === "scroll") returningToCover = scrollingUp;
      lastY = y;
      atJumpTarget = Boolean(clickedPart);
      const viewportHeight = window.visualViewport?.height || innerHeight;
      // On tall desktops the last divider may never reach the one-third mark.
      // At the end of the work, include all remaining visible topics.
      const atEnd = !phone && !clickedPart && body.getBoundingClientRect().bottom <= viewportHeight + 1;
      const threshold = atEnd ? viewportHeight : viewportHeight / 3;
      const activePart = phone ? null : readingPart(threshold);
      for (const part of parts) {
        if (part === clickedPart || (activePart && part !== activePart)) continue;
        let current = part.items[0];
        for (const item of part.items) {
          if (item.rule && item.rule.getBoundingClientRect().top <= threshold) current = item;
        }
        // On a tall screen the next divider can already be above one third
        // after a jump. Scrolling back must never advance to that next topic.
        const previous = part.items.indexOf(phone ? part.current : activeItem);
        if (scrollingUp && previous >= 0 && part.items.indexOf(current) > previous) continue;
        select(part, current, event?.type !== "resize");
      }
    }

    function goTo(part, item) {
      cancelAnimationFrame(animation);
      if (item.topic === lastTopic) lastTopic.classList.add("is-jump-target");
      prepareSection(part.section);
      sections?.warmTopic(item.topic);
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
          sections?.resume();
          followScroll();
          return;
        }
        const t = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - began) / duration));
        // Fonts in a preceding chapter can finish loading during a long jump.
        const destination = position() + item.topic.getBoundingClientRect().top - inset;
        scroller.scrollTo(0, start + (destination - start) * (1 - Math.pow(1 - t, 3)));
        previous = position();
        if (t < 1) animation = requestAnimationFrame(step);
        // Keep the clicked label selected, but synchronize any other index
        // crossed during the jump before the reader can scroll back.
        else {
          sections?.resume();
          followScroll(null, part);
          // A keyboard jump to the tool should continue inside the editor.
          item.topic.querySelector("iframe")?.focus({ preventScroll: true });
        }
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
    // Releasing the extra space for the last topic can resize a chapter
    // just after a jump. Keep the clicked row until the reader scrolls again.
    const resize = phone ? null : new ResizeObserver(() => {
      if (!atJumpTarget) followScroll();
    });
    followScroll();
    for (const part of parts) {
      resize?.observe(part.section);
      for (const item of part.items) {
        item.button.addEventListener("click", () => goTo(part, item), { signal: events.signal });
      }
    }
    scroller.addEventListener("scroll", followScroll, { passive: true, signal: events.signal });
    window.addEventListener("resize", followScroll, { signal: events.signal });
    function disconnect() {
      events.abort();
      resize?.disconnect();
      lastTopic?.classList.remove("is-jump-target");
      slide?.cancel();
      combined?.remove();
      cancelAnimationFrame(animation);
    }
    return { disconnect, get jumping() { return Boolean(animation); } };
  }

  const sizeObserver = new ResizeObserver(fit);
  function show(route) {
    clearTimeout(fontDeadline);
    navigation?.disconnect();
    navigation = null;
    sections?.disconnect();
    sections = null;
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
      navigation = trackParts(body);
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
      sections = watchBody(body);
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
