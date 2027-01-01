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
    views.set(workPath(cover.dataset.route), {
      cover,
      artwork: cover.querySelector(".cover-photo"),
      content: cover.querySelector(".project-content"),
      body: next?.matches(".project-body:not([data-route])") ? next : null
    });
  }
  // A standalone prototype opens directly on its first chapter.
  for (const body of document.querySelectorAll(".project-body[data-route]")) {
    views.set(workPath(body.dataset.route), { body, content: body.firstElementChild });
  }

  function prepareFonts(block) {
    if (!document.fonts?.load) return Promise.resolve(false);
    if (fonts.has(block)) return fonts.get(block);
    const labels = Array.from(block.querySelectorAll("h1, h2, h3, strong, button, .next-work"), heading => heading.textContent).join(" ");
    const columns = Array.from(block.querySelectorAll("[data-label]"), cell => cell.dataset.label).join("");
    const jobs = [document.fonts.load('330 16px "Work MiSans"', block.textContent + columns)];
    if (labels) jobs.push(document.fonts.load('450 20px "Work MiSans"', labels));
    // A missing shard only needs system glyphs for that range. Keep all
    // successfully loaded ranges in MiSans, including after a slow connection.
    const ready = Promise.allSettled(jobs).then(() => true);
    fonts.set(block, ready);
    return ready;
  }

  // Try another size of the same artwork (including the original for a
  // browser without AVIF). A single-source image gets one network retry.
  function retryImage(img) {
    if (img.dataset.fallback) {
      // Keep the measured width and pixel density when reverting to WebP.
      // If this candidate also fails, fall back to the original JPG once.
      img.addEventListener("error", () => retryImage(img), { once: true });
      img.srcset = img.dataset.fallback;
      delete img.dataset.fallback;
      return true;
    }
    const current = img.currentSrc || img.src;
    if (!current || current.startsWith("data:")) return false;
    // Some browsers return the relative candidate URL on a failed request.
    const failed = new URL(current, document.baseURI).href;
    const choices = img.srcset.split(",").map(part => part.trim().split(/\s+/)[0]);
    const next = [img.src, ...choices].find(url => url && new URL(url, document.baseURI).href !== failed);
    img.removeAttribute("srcset");
    img.removeAttribute("sizes");
    img.src = next || failed;
    return true;
  }

  // Static covers and their players may both be waiting for the same image.
  const decoding = new WeakMap();
  function decodeImage(img) {
    if (decoding.has(img)) return decoding.get(img);
    const job = img.decode().catch(async error => {
      if (img.naturalWidth) return;
      // A resize may already have started a different candidate.
      if (img.complete && !retryImage(img)) throw error;
      await img.decode();
    }).finally(() => decoding.delete(img));
    decoding.set(img, job);
    return job;
  }

  // Keep the real frame's crop, filters and card borders on slow phones.
  // These small prints are never used by the player or downloaded at home.
  function firstFrame(view) {
    const { cover, artwork } = view;
    if (!root.classList.contains("is-phone") || !artwork.querySelector("[data-thumb]")) return;
    const sources = firstPrints.get(workPath(cover.dataset.route));
    const frame = artwork.cloneNode(true);
    // Share the original clip paths, never duplicate SVG ids.
    frame.querySelector(":scope > svg")?.remove();
    frame.classList.add("first-frame");
    const prints = Array.from(frame.querySelectorAll("img[data-thumb]"), img => {
      img.removeAttribute("data-src");
      img.removeAttribute("data-srcset");
      img.removeAttribute("sizes");
      img.fetchPriority = "high";
      img.src = sources[img.dataset.thumb];
      return img.decode();
    });
    const shown = Promise.all(prints).then(() => {
      if (!artwork.classList.contains("is-ready")) artwork.after(frame);
    }, () => {});
    // On a tap, give the opening images a short head start before the browser
    // prioritises all the CJK font files. A stalled image must not block text.
    view.prints = Promise.race([shown, new Promise(resolve => setTimeout(resolve, 240))]);
    return frame;
  }

  function coverFonts(view) {
    return view.prints ? view.prints.then(() => prepareFonts(view.content)) : prepareFonts(view.content);
  }

  // Choose the exact same crop when warming a hidden cover and when displaying it.
  function preparePhoto(view) {
    const { cover, artwork } = view;
    if (artwork) {
      // Keep responsive sources live across resizes and reveal all layers together.
      const images = cover.querySelectorAll("img[data-srcset]");
      if (!images.length) return;
      const frame = firstFrame(view);
      prepareMedia(artwork);
      // The Kuaishou sheet starts below the fold. Show the complete device and
      // product as soon as they decode. The clock still waits for every layer.
      const opening = cover.hasAttribute("data-starting") ?
        Array.from(images).filter(img => !img.closest(".ks-scroll")) : images;
      Promise.all(Array.from(opening, decodeImage)).then(() => {
        if (frame?.isConnected) {
          artwork.style.transition = "none";
          frame.remove();
        }
        artwork.classList.add("is-ready");
      }, () => {}); // Keep the intact smaller frame if full resolution fails.
      return;
    }
    const header = document.documentElement.classList.contains("is-phone") ? document.querySelector(".site-header").offsetHeight : 0;
    const height = cover.clientHeight || ((isIphone ? Math.max(innerHeight, screen.height) : innerHeight) - header);
    const portrait = cover.dataset.portrait && (cover.clientWidth || innerWidth) <= height * 0.75;
    const src = portrait && !view.useBoard ? cover.dataset.portrait : cover.dataset.full;
    if (!src) return;
    const board = view.useBoard && cover.dataset.board;
    if (view.photo && view.photoSrc === (board || src)) return;

    const photo = new Image();
    photo.className = "cover-photo";
    photo.alt = "";
    photo.decoding = "async";
    photo.fetchPriority = "high";
    view.photo?.remove();
    view.photo = photo;
    view.photoSrc = board || src;
    cover.prepend(photo);
    if (board) photo.srcset = board;
    photo.src = src;
    decodeImage(photo).then(() => {
      if (view.photo === photo) photo.classList.add("is-ready");
    }, () => photo.remove());
  }

  function prepareCover(view) {
    const { cover } = view;
    if (!cover) return;
    const motion = root.dataset.coverPreview || (!root.dataset.preview &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches && !navigator.connection?.saveData &&
      !/2g/.test(navigator.connection?.effectiveType) && Element.prototype.animate);
    view.useBoard = motion && root.classList.contains("is-phone");
    if (motion) {
      loadCoverMotion();
      const src = cover.dataset.motionScript || cover.dataset.motionPreload;
      if (src) preloadAsset(src, "script");
      if (!root.dataset.coverPreview && cover.dataset.motionScript) cover.setAttribute("data-starting", "");
    }
    preparePhoto(view);
  }

  function fit() {
    if (!active?.cover) return;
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
  // Story grids switch column counts at container breakpoints. Measure the
  // actual slot before setting srcset so the browser can account for DPR.
  function sizeShot(img, width) {
    const size = Math.ceil(width) + "px";
    if (width > 0 && img.sizes !== size) img.sizes = size;
  }
  const shotSizes = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) sizeShot(target, contentRect.width);
  });

  // Pinching does not change the layout width. Once the gesture settles,
  // upgrade only the screenshots the reader has zoomed in on.
  function watchShotZoom(body, scroller, signal) {
    const viewport = window.visualViewport;
    if (!viewport || !body.querySelector("img.story-shot:is([data-srcset], [srcset])")) return;
    let pending;
    function update() {
      if (viewport.scale <= 1) return;
      clearTimeout(pending);
      pending = setTimeout(() => {
        const { scale, offsetLeft: x, offsetTop: y, width, height } = viewport;
        if (scale <= 1) return;
        for (const img of body.querySelectorAll("img.story-shot[srcset]")) {
          const r = img.getBoundingClientRect();
          if (r.bottom <= y || r.top >= y + height || r.right <= x || r.left >= x + width) continue;
          if (r.width * scale > parseFloat(img.sizes)) sizeShot(img, r.width * scale);
        }
      }, 180);
    }
    viewport.addEventListener("resize", update, { signal });
    viewport.addEventListener("scroll", update, { signal });
    scroller.addEventListener("scroll", update, { signal, passive: true });
    signal.addEventListener("abort", () => clearTimeout(pending));
  }

  function prepareMedia(element) {
    // Load the sources of a picture or video together with its visible element.
    for (const media of [element, ...element.querySelectorAll(lazySource)]) {
      if (media.matches("img") && !media.closest(".project-cover")) {
        media.addEventListener("error", () => retryImage(media), { once: true });
      }
      if (media.matches("img.story-shot[data-srcset]") && /\d+w\s*(,|$)/.test(media.dataset.srcset)) {
        sizeShot(media, media.getBoundingClientRect().width);
        shotSizes.observe(media);
      }
      for (const key of ["srcset", "poster", "src"]) {
        if (!media.dataset[key]) continue;
        media.setAttribute(key, media.dataset[key]);
        delete media.dataset[key];
      }
    }
    if (element.matches("video") && !element.currentSrc && element.querySelector("source[src]")) element.load();
  }

  function prepareSection(section) {
    const body = section.parentElement;
    if (body.dataset.chapterScript) {
      body.dataset.script = body.dataset.chapterScript;
      delete body.dataset.chapterScript;
      loadScript(body);
    }
    if (section.dataset.type === "ready") return;
    prepareFonts(section).then(ready => {
      section.dataset.type = ready ? "ready" : "fallback";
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
    }, { root: isIphone ? body : document, rootMargin: Math.min(800, Math.round(innerHeight * .8)) + "px 0px" });
    // Keep the next screen's media and fonts out of the cover's critical path.
    // An early scroll or a chapter jump always takes priority over the cover.
    const scroller = isIphone ? body : window;
    let started = false;
    function start() {
      if (started) return;
      started = true;
      scroller.removeEventListener("scroll", start);
      for (const section of body.children) observer.observe(section);
      for (const element of media) observer.observe(element);
    }
    if (body.hasAttribute("data-route")) start();
    else scroller.addEventListener("scroll", start, { once: true, passive: true });
    // Skip heavy artwork in chapters traversed only during a menu jump.
    function warmTopic(topic) {
      start();
      const limit = topic.getBoundingClientRect().top + innerHeight + 300;
      for (const element of media) {
        if (topic.contains(element) && element.getBoundingClientRect().top < limit) load(element);
      }
    }
    function disconnect() {
      scroller.removeEventListener("scroll", start);
      observer.disconnect();
    }
    return { start, disconnect, warmTopic, resume };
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
          const below = button.nextElementSibling;
          const bottom = below?.matches(".next-work") ? below.getBoundingClientRect().bottom : row.bottom;
          const frame = menu.getBoundingClientRect();
          if (row.top < frame.top) menu.scrollTop += row.top - frame.top;
          else if (bottom > frame.bottom) menu.scrollTop += bottom - frame.bottom;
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
  function trackParts(body, nextLink) {
    const phone = document.documentElement.classList.contains("is-phone");
    const scroller = isIphone ? body : window;
    const port = isIphone ? body : document.scrollingElement;
    // A cover can still have zero height while its route is mounting. Only
    // standalone prototypes can be at the end before the first scroll.
    const standalone = body.hasAttribute("data-route");
    const atBottom = () => (standalone || port.scrollTop > 0) &&
      port.scrollHeight - port.scrollTop - port.clientHeight <= 1;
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

    // The last step into the next project travels on the same rail as a topic change.
    function moveMarker(target, from, duration = 340) {
      slide?.cancel();
      target.append(marker);
      if (!from || reducedMotion.matches) return;
      const to = marker.getBoundingClientRect();
      const x = (from.left + from.right - to.left - to.right) / 2;
      const y = (from.top + from.bottom - to.top - to.bottom) / 2;
      slide = marker.animate([
        { transform: `translate(${x}px, ${y}px)` },
        { transform: "none" }
      ], { duration, easing: "cubic-bezier(0.22, 0.68, 0.22, 1)" });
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

      activeItem = item;
      combined?.select(part, item.button, animate);
      moveMarker(item.button, from, part.items.includes(previous) ? 340 : 420);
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
      const atEnd = !clickedPart && (nextLink ? atBottom() :
        !phone && body.getBoundingClientRect().bottom <= viewportHeight + 1);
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
      const last = item.topic === lastTopic;
      if (phone && last) lastTopic.classList.add("is-jump-target");
      prepareSection(part.section);
      sections?.warmTopic(item.topic);
      select(part, item, true);

      function finish() {
        animation = 0;
        sections?.resume();
        // Keep the clicked row selected while synchronizing the other indexes.
        followScroll(null, part);
        item.topic.querySelector("iframe")?.focus({ preventScroll: true });
      }

      // At the desktop footer only the marker needs to move back up one row.
      if (!phone && last && atBottom()) {
        nextWork?.restart(true);
        finish();
        return;
      }
      const start = position();
      const inset = parseFloat(getComputedStyle(item.topic).scrollMarginTop);
      // A short final topic stops at the natural 16px page margin. Recalculate
      // during the jump in case fonts finish loading in an earlier chapter.
      function destination() {
        const top = position() + item.topic.getBoundingClientRect().top - inset;
        return !phone && last ? Math.min(top, port.scrollHeight - port.clientHeight) : top;
      }
      const distance = destination() - start;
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
        scroller.scrollTo(0, start + (destination() - start) * (1 - Math.pow(1 - t, 3)));
        previous = position();
        if (t < 1) animation = requestAnimationFrame(step);
        else finish();
      }
      animation = requestAnimationFrame(step);
    }

    const events = new AbortController();
    watchShotZoom(body, scroller, events.signal);
    if (isIphone && !body.hasAttribute("data-route")) {
      // A downward swipe can finish with a sliver of white paper visible only
      // through the toolbar. Finish that last bit after the gesture ends.
      body.addEventListener("scrollend", () => {
        if (!returningToCover || animation || body.scrollTop <= 0) return;
        if (body.scrollTop <= body.clientHeight - innerHeight) {
          body.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
        }
      }, { signal: events.signal });
    }
    // Keep the clicked row through layout changes until the reader scrolls again.
    const resize = phone ? null : new ResizeObserver(() => {
      if (!atJumpTarget) followScroll();
    });
    for (const part of parts) {
      resize?.observe(part.section);
      for (const item of part.items) {
        item.button.addEventListener("click", () => goTo(part, item), { signal: events.signal });
      }
    }
    scroller.addEventListener("scroll", followScroll, { passive: true, signal: events.signal });
    window.addEventListener("resize", followScroll, { signal: events.signal });
    const nextWork = nextLink && trackNextWork({
      link: nextLink, button: parts.at(-1).items.at(-1).button, marker, moveMarker, phone,
      scroller, atBottom, reducedMotion, signal: events.signal
    });
    followScroll();
    function disconnect() {
      events.abort();
      nextWork?.disconnect();
      resize?.disconnect();
      lastTopic?.classList.remove("is-jump-target");
      slide?.cancel();
      combined?.remove();
      cancelAnimationFrame(animation);
    }
    return { disconnect, get jumping() { return Boolean(animation); } };
  }

  const sizeObserver = new ResizeObserver(fit);
  function prepareStyles(body) {
    if (!body?.dataset.stylesheet) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = body.dataset.stylesheet;
    link.onerror = () => {
      body.dataset.stylesheet = link.href;
      link.remove();
    };
    delete body.dataset.stylesheet;
    document.head.append(link);
  }

  // Compose repeated specimens once, before observing their fonts and images.
  function composeVariants(body) {
    for (const template of body.querySelectorAll("template[data-variants]")) {
      const grid = body.querySelector(template.dataset.variants);
      for (const variant of grid.querySelectorAll("[data-parts]")) {
        for (const name of variant.dataset.parts.split(" ")) {
          variant.append(template.content.querySelector("." + name).cloneNode(true));
        }
      }
      template.remove();
    }
  }

  function loadScript(element) {
    if (!element?.dataset.script) return;
    const script = document.createElement("script");
    script.src = element.dataset.script;
    script.onerror = () => { element.dataset.script = script.src; };
    delete element.dataset.script;
    document.head.append(script);
  }

  function show(route) {
    clearTimeout(fontDeadline);
    navigation?.disconnect();
    navigation = null;
    sections?.disconnect();
    sections = null;
    sizeObserver.disconnect();
    if (active) {
      if (active.cover) active.cover.hidden = true;
      if (active.body) active.body.hidden = true;
    }
    active = views.get(route);
    document.documentElement.classList.toggle("is-long-work", Boolean(active?.cover && active.body));
    if (!active) return;
    const { cover, content, body } = active;
    if (active.photo && !active.photo.isConnected) active.photo = null;
    if (cover) {
      cover.hidden = false;
      prepareCover(active);
    }
    if (body) {
      prepareStyles(body);
      composeVariants(body);
      loadScript(body);
      body.hidden = false;
      if (isIphone) body.scrollTop = 0;
      navigation = trackParts(body, active.nextLink);
    }
    sections = watchBody(body);
    content.dataset.type = "pending";
    const reveal = ready => {
      if (content !== active?.content) return;
      clearTimeout(fontDeadline);
      content.dataset.type = ready ? "ready" : "fallback";
      fit();
    };
    // Keep unusually slow or failed font requests readable. A late success
    // can still apply the same face as the rest of the project.
    fontDeadline = setTimeout(() => reveal(false), 2500);
    coverFonts(active).then(reveal);
    if (cover) sizeObserver.observe(content);
    return content.querySelector("h1, h2");
  }

  function warmOnIntent(link, view) {
    function warm() {
      if (view === active) return;
      prepareCover(view);
      prepareStyles(view.body);
      coverFonts(view);
    }
    for (const type of ["pointerenter", "pointerdown", "focus"]) {
      link.addEventListener(type, warm, { passive: true });
    }
  }

  // Follow the directory order, skipping placeholders and wrapping at the end.
  function connectNextWorks(works) {
    if (works.length < 2) return;
    const template = document.getElementById("next-work-link");
    works.forEach((work, index) => {
      if (!work.body) return; // A cover alone is a destination, but has no chapter rail.
      const next = works[(index + 1) % works.length];
      const link = template.content.firstElementChild.cloneNode(true);
      link.href = next.directoryLink.hash;
      const title = next.content.querySelector("h1") || next.directoryLink;
      link.setAttribute("aria-label", "下一个项目，" + title.textContent.trim());
      work.nextLink = link;
      warmOnIntent(link, next);
    });
  }

  // Desktop has its own permanent row. Phones reuse the current title's slot.
  function trackNextWork({ link, button, marker, moveMarker, phone, scroller, atBottom, reducedMotion, signal }) {
    const arrow = link.querySelector(".next-arrow");
    let timer;
    if (!phone) button.after(link);

    function clearCue(animate) {
      clearTimeout(timer);
      timer = null;
      if (phone) {
        const focused = document.activeElement === link;
        link.remove();
        button.classList.remove("is-replaced");
        button.inert = false;
        if (focused && !signal.aborted) button.focus({ preventScroll: true });
      } else {
        if (arrow.contains(marker)) moveMarker(button, animate ? marker.getBoundingClientRect() : null);
        link.classList.remove("is-guiding");
      }
    }

    function showCue() {
      timer = null;
      if (!atBottom() || document.hidden || !button.hasAttribute("aria-current")) return;
      if (!phone) {
        if (!button.contains(marker)) return;
        moveMarker(arrow, marker.getBoundingClientRect());
        link.classList.add("is-guiding");
        return;
      }
      const focused = document.activeElement === button;
      button.after(link);
      button.classList.add("is-replaced");
      button.inert = true;
      if (focused) link.focus({ preventScroll: true });
    }

    function update() {
      const showing = phone ? link.isConnected : link.classList.contains("is-guiding");
      if (!atBottom() || document.hidden) {
        if (timer || showing) clearCue(!document.hidden);
      } else if (!timer && !showing) {
        timer = setTimeout(showCue, 3000);
      }
    }

    function restart(animate) {
      clearCue(animate);
      update();
    }

    scroller.addEventListener("scroll", update, { passive: true, signal });
    window.addEventListener("resize", update, { signal });
    document.addEventListener("visibilitychange", update, { signal });
    reducedMotion.addEventListener("change", update, { signal });
    if (document.documentElement.dataset.preview) {
      document.addEventListener("preview-next", () => restart(false), { signal });
    }
    update();
    return {
      restart,
      disconnect() {
        clearCue(false);
        link.remove();
      }
    };
  }

  function connect(links) {
    const candidates = [];
    for (const link of links) {
      const view = views.get(link.hash);
      if (!view) continue;
      view.directoryLink = link;
      candidates.push(view);
      warmOnIntent(link, view);
    }
    connectNextWorks(candidates);
  }

  function coverReady(cover) {
    if (cover === active?.cover) sections?.start();
  }

  return { show, fit, connect, coverReady, decodeImage };
})();
