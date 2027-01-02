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
  let viewedDetails = false;

  for (const cover of document.querySelectorAll(".project-cover[data-route]")) {
    const next = cover.nextElementSibling;
    const content = cover.querySelector(".project-content");
    if (!content?.querySelector("h1")) continue;
    views.set(workPath(cover.dataset.route), {
      cover,
      artwork: cover.querySelector(".cover-photo"),
      content,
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
    // A heading does not need a second download of its Regular characters.
    const copy = Array.from(block.querySelectorAll("[data-label]"), cell => cell.dataset.label);
    const headings = [];
    const nodes = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) {
      const { parentElement, data } = nodes.currentNode;
      // Local-first product specimens choose their own font. Let CSS request
      // the fallback only if the system face really lacks these glyphs.
      if (!data.trim() || parentElement.closest("[data-local-type]")) continue;
      const heading = parentElement.closest("h1, h2, h3, strong, button, .next-work");
      (heading ? headings : copy).push(data);
    }
    const labels = headings.join(" ");
    const face = getComputedStyle(block).getPropertyValue("--work-face").trim();
    if (!face) return Promise.resolve(false);
    const jobs = [];
    if (copy.length) jobs.push(document.fonts.load("330 16px " + face, copy.join("")));
    if (labels) jobs.push(document.fonts.load("450 20px " + face, labels));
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

  // A body image can retry on error. A cover must await the final candidate
  // so it only removes the small preview once the replacement is ready.
  function retryOnError({ currentTarget: img }) {
    if (img.dataset.fallback) img.addEventListener("error", retryOnError, { once: true });
    retryImage(img);
  }

  async function decodeCandidates(img) {
    let retries = img.dataset.fallback ? 2 : 1;
    for (;;) {
      try {
        await img.decode();
        return;
      } catch (error) {
        if (img.naturalWidth) return;
        // A resize may already have started a different candidate.
        if (retries === 0 || (img.complete && !retryImage(img))) throw error;
        retries--;
      }
    }
  }

  // Static covers and their players may both be waiting for the same image.
  const decoding = new WeakMap();
  function decodeImage(img) {
    if (decoding.has(img)) return decoding.get(img);
    const job = decodeCandidates(img).finally(() => decoding.delete(img));
    decoding.set(img, job);
    return job;
  }

  // Keep the real frame's crop, filters and card borders on slow connections.
  // These small prints are never used by the player or downloaded at home.
  function firstFrame(view) {
    const { cover, artwork } = view;
    const sources = firstPrints.get(workPath(cover.dataset.route));
    if (!sources) return;
    const frame = artwork.cloneNode(true);
    // Share the original clip paths, never duplicate SVG ids.
    frame.querySelector(":scope > svg")?.remove();
    // The animated opening only shows the product, not the sheet below it.
    if (cover.hasAttribute("data-starting")) {
      frame.querySelector(".ks-panel")?.remove();
      frame.querySelector(".ks-scrim")?.remove();
    }
    frame.classList.add("first-frame");
    const prints = Array.from(frame.querySelectorAll("img[data-thumb]"), img => {
      img.removeAttribute("data-src");
      img.removeAttribute("data-srcset");
      img.removeAttribute("data-fallback");
      img.removeAttribute("srcset");
      img.removeAttribute("sizes");
      img.fetchPriority = "high";
      img.src = sources[img.dataset.thumb];
      return decodeImage(img);
    });
    const shown = Promise.all(prints).then(() => {
      if (!artwork.classList.contains("is-ready")) artwork.after(frame);
    }, () => {});
    return { frame, shown };
  }

  function coverFonts(view) {
    if (!view.opening) return prepareFonts(view.content);
    return view.opening.then(() => {
      if (view !== active && !view.warmLink?.getClientRects().length) return false;
      return prepareFonts(view.content);
    });
  }

  // A cold CJK font request can jump ahead of every image in the player.
  // Release fonts on the first playable frame, with a short limit in case
  // a large image stalls. Cached covers never have to wait for the timer.
  function prioritizeMotion(view) {
    if (view.opening || fonts.has(view.content)) return;
    view.opening = new Promise(resolve => {
      view.releaseFonts = () => {
        clearTimeout(limit);
        view.releaseFonts = null;
        resolve();
      };
      const limit = setTimeout(view.releaseFonts, 1200);
    });
  }

  // Choose the exact same crop when warming a hidden cover and when displaying it.
  function preparePhoto(view) {
    const { cover, artwork } = view;
    if (artwork) {
      // Keep responsive sources live across resizes and reveal all layers together.
      const images = cover.querySelectorAll("img[data-srcset]");
      if (!images.length) return;
      const preview = cover.querySelector(".first-frame") ? null : firstFrame(view);
      // Every card is required before the first flip can run.
      const sources = Array.from(images, img => {
        if (!img.hasAttribute("fetchpriority")) img.fetchPriority = "high";
        return { img, sizes: img.sizes, data: { ...img.dataset } };
      });
      prepareMedia(artwork);
      // Loading consumes data-srcset and may exhaust the WebP alternatives.
      // Restore just the failed layers for reconnect or a later visit.
      const layers = sources.map(({ img, sizes, data }) => decodeImage(img).then(
        () => true,
        () => {
          if (sizes) img.sizes = sizes;
          Object.assign(img.dataset, data);
          return false;
        }
      ));
      // The Kuaishou sheet starts below the fold. Show the complete device and
      // product as soon as they decode. The clock still waits for every layer.
      const opening = cover.hasAttribute("data-starting") ?
        layers.filter((_, i) => !images[i].closest(".ks-scroll")) : layers;
      const ready = Promise.all(opening).then(decoded => {
        if (!decoded.every(Boolean)) return;
        const still = cover.querySelector(".first-frame");
        if (still) {
          artwork.style.transition = "none";
          still.remove();
        }
        artwork.classList.add("is-ready");
      });
      if (preview && !view.opening) {
        // Static covers can start typesetting as soon as their still is visible.
        const first = artwork.classList.contains("pixel-cards") ? ready : preview.shown;
        view.opening = Promise.race([first, new Promise(resolve => setTimeout(resolve, 240))]);
      }
      return;
    }
    // On desktop the first frame is made of the actual motion layers. Keep
    // the small aligned preview underneath until the entire board is ready.
    if (view.layered) return;
    const header = document.documentElement.classList.contains("is-phone") ? document.querySelector(".site-header").offsetHeight : 0;
    const height = cover.clientHeight || ((isIphone ? Math.max(innerHeight, screen.height) : innerHeight) - header);
    const portrait = cover.dataset.portrait && (cover.clientWidth || innerWidth) <= height * 0.75;
    const src = portrait && !view.useBoard ? cover.dataset.portrait : cover.dataset.full;
    if (!src) return;
    const board = view.useBoard && cover.dataset.board;
    if (view.photo?.isConnected && view.photoSrc === (board || src)) return;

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
    const motion = playCovers(cover);
    view.useBoard = motion && root.classList.contains("is-phone");
    view.layered = motion && !!cover.dataset.board && !view.useBoard && !root.dataset.coverPreview;
    if (cover.dataset.motionScript) cover.toggleAttribute("data-starting", motion && !root.dataset.coverPreview);
    if (motion) {
      // The glass renderer has no photo layers competing with the type.
      if (!view.artwork?.classList.contains("glass-art")) prioritizeMotion(view);
      loadCoverMotion();
      // A directory visit can begin the largest desktop layer before the
      // player finishes loading. Mobile already requests its single board.
      if (view.layered) preloadAsset(instaLayer, "image", "image/avif");
      const src = cover.dataset.motionScript || cover.dataset.motionPreload;
      if (src) preloadAsset(src, "script");
    }
    preparePhoto(view);
  }

  function fit() {
    if (!active?.cover) return;
    const { content } = active;
    if (!active.artwork) preparePhoto(active);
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
  function sizeShot(img, width, zoom = 1) {
    // A crop of an already decoded 2x print needn't request a whole 3x
    // sheet at reading size. Pinch zoom still gets the full resolution.
    const density = Number(img.dataset.maxDpr) || devicePixelRatio;
    const scale = zoom > 1 ? zoom : Math.min(1, density / devicePixelRatio);
    const size = Math.ceil(width * scale) + "px";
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
          if (r.width * scale > parseFloat(img.sizes)) sizeShot(img, r.width, scale);
        }
      }, 180);
    }
    viewport.addEventListener("resize", update, { signal });
    viewport.addEventListener("scroll", update, { signal });
    scroller.addEventListener("scroll", update, { signal, passive: true });
    signal.addEventListener("abort", () => clearTimeout(pending));
  }

  // The chapter prefetches only the poster. Keep the film URL out of the
  // media loader until the board is on screen, even on a fast menu jump.
  function watchLoop(video) {
    if (!window.IntersectionObserver) return;
    const startRatio = 0.2;
    let visible = false;
    let pending;
    function sync() {
      clearTimeout(pending);
      if (!visible || document.hidden || reducedMotion.matches || saveBandwidth()) {
        video.pause();
        return;
      }
      // A poster can already be warm when the menu glides past this board.
      // Wait for the destination before committing to the first download.
      if (!video.src && navigation?.jumping) {
        pending = setTimeout(sync, 100);
        return;
      }
      video.muted = true;
      if (!video.src) video.src = video.dataset.loopSrc;
      // Keep the poster if autoplay is blocked. A quick exit can also abort play().
      video.play().catch(() => {});
    }
    new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      // A narrow strip behind the header is not a reason to load the film.
      visible = entry.isIntersecting && (video.hasAttribute("src") || entry.intersectionRatio >= startRatio);
      sync();
    }, { threshold: [0, startRatio] }).observe(video);
    document.addEventListener("visibilitychange", sync);
    reducedMotion.addEventListener("change", sync);
  }

  function prepareMedia(element) {
    // Load the sources of a picture or video together with its visible element.
    for (const media of [element, ...element.querySelectorAll(lazySource)]) {
      if (media.matches("img") && !media.closest(".project-cover")) {
        media.addEventListener("error", retryOnError, { once: true });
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
    if (element.matches("video[data-loop-src]")) watchLoop(element);
    else if (element.matches("video") && !element.currentSrc && element.querySelector("source[src]")) element.load();
  }

  function prepareSection(section) {
    const body = section.parentElement;
    // A chapter may contain more than one interactive board.
    for (const icon of section.querySelectorAll(".action-toast:not([data-completed]) img[data-icon]")) {
      icon.addEventListener("error", retryOnError, { once: true });
      icon.fetchPriority = "high";
      icon.src = icon.dataset.icon;
      delete icon.dataset.icon;
    }
    if (body.dataset.chapterScript) {
      body.dataset.script = body.dataset.chapterScript;
      delete body.dataset.chapterScript;
      loadScript(body);
    }
    typeset(section);
  }

  function typeset(block) {
    if (!block || block.dataset.type === "ready") return;
    prepareFonts(block).then(ready => {
      block.dataset.type = ready ? "ready" : "fallback";
    });
  }

  function watchBody(body) {
    if (!body) return null;
    const media = new Set(Array.from(body.querySelectorAll(lazySource), el => el.closest("picture, video") || el));
    let observer;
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
    function onIntersection(entries) {
      if (body.hidden) return;
      const chapters = [];
      for (const entry of entries) {
        const target = entry.target;
        if (target.parentElement === body) {
          if (entry.isIntersecting) {
            observer.unobserve(target);
            chapters.push(target);
          }
        } else if (media.has(target)) {
          if (entry.isIntersecting) {
            const { top, bottom } = entry.boundingClientRect;
            if (target.matches("img.story-shot") && bottom > 0 && top < innerHeight) {
              target.fetchPriority = "high";
            }
            nearby.add(target);
          } else nearby.delete(target);
        }
      }
      resume();
      chapters.forEach(prepareSection);
    }
    // A cover can loop for a long time without the reader entering the article.
    // Start looking ahead on scroll intent, including keyboard and touch.
    const scroller = isIphone ? body : window;
    const intent = new AbortController();
    const options = { passive: true, signal: intent.signal };
    function start() {
      if (intent.signal.aborted) return;
      intent.abort();
      // Don't set up the chapter observer until the reader actually needs it.
      // Keep the article readable even in browsers without a usable observer.
      try {
        observer = new IntersectionObserver(onIntersection, {
          root: isIphone ? body : document,
          rootMargin: Math.min(800, Math.round(innerHeight * .8)) + "px 0px"
        });
      } catch {
        Array.from(body.children).forEach(prepareSection);
        media.forEach(prepareMedia);
        media.clear();
        return;
      }
      for (const section of body.children) observer.observe(section);
      for (const element of media) observer.observe(element);
    }
    if (body.hasAttribute("data-route") || root.dataset.preview || root.dataset.coverPreview) {
      start();
    } else {
      scroller.addEventListener("scroll", () => {
        if (isIphone ? body.scrollTop > 0 : scrollY > 0) start();
      }, options);
      scroller.addEventListener("wheel", event => {
        if (!event.ctrlKey && event.deltaY > 0) start();
      }, options);
      scroller.addEventListener("touchstart", event => {
        if (event.touches.length === 1 && !event.target.closest("a")) start();
      }, options);
      window.addEventListener("keydown", event => {
        if (["ArrowDown", "PageDown", "End", " "].includes(event.key)) start();
      }, options);
      body.addEventListener("focusin", start, options);
    }
    // Skip heavy artwork in chapters traversed only during a menu jump.
    function warmTopic(topic) {
      start();
      const limit = topic.getBoundingClientRect().top + innerHeight + 300;
      for (const element of media) {
        if (!topic.contains(element)) continue;
        const box = element.getBoundingClientRect();
        if (box.width && box.top < limit) load(element);
      }
    }
    function disconnect() {
      intent.abort();
      observer?.disconnect();
    }
    return { disconnect, warmTopic, resume };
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

  function showToast(toast) {
    if (toast.hasAttribute("data-completed") || toast.getAttribute("aria-hidden") === "false") return;
    toast.style.removeProperty("rotate");
    toast.setAttribute("aria-hidden", "false");
  }

  function hideToast(toast) {
    if (toast.getAttribute("aria-hidden") !== "false") return;
    // Keep the current angle if a gesture interrupts a nudge.
    if (!reducedMotion.matches) {
      toast.style.rotate = getComputedStyle(toast).rotate;
    }
    toast.setAttribute("aria-hidden", "true");
  }

  // All covers share one lesson per page load, even if the reader scrolls
  // before the first hint. A new work gets its own uninterrupted wait.
  function trackCoverToast(cover, signal) {
    if (viewedDetails || root.dataset.coverPreview || root.dataset.preview) return;
    const toast = document.getElementById("cover-toast").content.firstElementChild.cloneNode(true);
    cover.append(toast);
    let timer;
    function schedule() {
      clearTimeout(timer);
      if (document.hidden || toast.getAttribute("aria-hidden") === "false") return;
      timer = setTimeout(() => {
        if (!document.hidden && window.scrollY <= 0) toast.setAttribute("aria-hidden", "false");
      }, 8000);
    }
    function stop() {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", schedule);
    }
    function onScroll() {
      if (window.scrollY <= 0) return;
      viewedDetails = true;
      stop();
      hideToast(toast);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", schedule);
    signal.addEventListener("abort", () => {
      stop();
      toast.remove();
    }, { once: true });
    schedule();
  }

  // The hint stays in the upper-right corner of the interactive screen.
  function trackScrollToast(body, { phone, signal }) {
    const toast = body.querySelector(".action-toast[data-scroll-target]");
    if (!toast || toast.hasAttribute("data-completed")) return;
    const target = document.getElementById(toast.dataset.scrollTarget);
    const index = toast.closest(".project-part")?.querySelector(".part-index");
    if (!target || !index) return;
    const header = document.querySelector(".site-header");

    function update() {
      if (toast.hasAttribute("data-completed")) return;
      const box = toast.getBoundingClientRect();
      const bottom = window.visualViewport?.height || innerHeight;
      if (box.bottom <= 0 || box.top >= bottom || !box.height) return hideToast(toast);
      // Use the unrotated height so the nudge never toggles the fade.
      // Leave room for the exit above the sticky header or viewport edge.
      const top = header.getBoundingClientRect().bottom + (phone ? index.offsetHeight : 0);
      const center = box.top + box.height / 2;
      const inset = toast.offsetHeight / 2 + 16;
      if (center < top + inset || center > bottom - inset) return hideToast(toast);
      showToast(toast);
    }

    target.addEventListener("scroll", () => {
      if (toast.hasAttribute("data-completed") || target.scrollTop <= 0) return;
      toast.setAttribute("data-completed", "");
      hideToast(toast);
    }, { passive: true, signal });
    window.visualViewport?.addEventListener("resize", update, { signal });
    signal.addEventListener("abort", () => hideToast(toast), { once: true });
    return update;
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
        return { button, topic, rule: topic?.previousElementSibling };
      }).filter(item => item.topic);
      const index = links.closest(".part-index");
      return { links, index, heading: index.querySelector("h2"), section: links.closest(".project-part"), items };
    }).filter(part => part.items.length);
    const lastTopic = parts.at(-1)?.items.at(-1)?.topic;
    const events = new AbortController();
    if (!phone && active.cover) trackCoverToast(active.cover, events.signal);
    const updateToast = trackScrollToast(body, { phone, signal: events.signal });
    const combined = !phone && parts.length ? combineIndexes(parts) : null;
    const stops = combined && !standalone && !root.dataset.coverPreview && !root.dataset.preview
      ? parts.flatMap(part => part.items.map(item => ({ part, item }))) : [];
    // Leave the final topic free unless it is also the entrance to the work.
    if (stops.length > 1) stops.pop();
    let activeItem;
    let slide;
    let animation = 0;
    let lastY;
    let atJumpTarget = false;
    let returningToCover = false;
    const gestureGap = 90;
    let restTimer;
    let aligning = false;
    let wheel;
    let pixelScale = 1;
    let tail = 0;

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
      return slide;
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

    // Only aim at headings ahead of the reader. Once past one, never reverse
    // the page to recover it, even if the browser already applied the input.
    function stopAhead(direction, step = 0) {
      const inset = parseFloat(getComputedStyle(stops[0].item.topic).scrollMarginTop);
      for (const stop of stops) {
        const offset = stop.item.topic.getBoundingClientRect().top - inset;
        if (offset > step + 96) break;
        const distance = direction * offset;
        const range = stop === stops[0] ? 96 : 48;
        if (distance < 1 || Math.abs(distance - step) > range) continue;
        if (position() + offset <= port.scrollHeight - port.clientHeight + 1) {
          return { ...stop, distance, range };
        }
      }
    }

    // Let the browser handle the whole swipe except for its last few steps.
    // Ease into a nearby heading at the incoming speed instead of crossing it.
    function approachHeading(event) {
      if (animation && !aligning) return;
      const inner = event.target.closest?.(".part-menu, .ks-flagship, .glass-controls");
      if (!event.cancelable || event.defaultPrevented || reducedMotion.matches ||
          event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
          (inner && inner.scrollHeight > inner.clientHeight)) {
        cancelAlignment();
        return;
      }
      const y = position();
      const elapsed = event.timeStamp - (wheel?.time ?? -Infinity);
      const continuing = elapsed < gestureGap && wheel.delta * event.deltaY > 0;
      // Some scaled viewports report a smaller wheel delta than the actual
      // scroll. Learn the units from a native step, never from our own glide.
      if (continuing && wheel.native && !event.deltaMode && Math.abs(wheel.delta) >= 3) {
        const moved = y - wheel.y;
        if (Math.abs(moved - wheel.delta) < 1) pixelScale = 1;
        else if (Math.abs(moved - wheel.delta * devicePixelRatio) < 1) pixelScale = devicePixelRatio;
      }
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? port.clientHeight : pixelScale;
      const delta = event.deltaY * unit;
      const amount = Math.abs(delta);
      const previous = Math.abs(wheel?.delta ?? 0) * unit;
      const accelerating = continuing && amount > previous + 1;
      wheel = { time: event.timeStamp, y, delta: event.deltaY, native: true };

      // Only absorb the diminishing tail of the same gesture, within the
      // original catch distance. A reversal or renewed push takes over now.
      if (continuing && !accelerating && amount <= tail) {
        tail -= amount;
        wheel.native = false;
        event.preventDefault();
        return;
      }
      const pushingThrough = continuing && (aligning || tail > 0);
      cancelAlignment();
      if (pushingThrough || accelerating) return;
      const stop = stopAhead(Math.sign(delta), amount);
      if (!stop) return;
      const { part, item, distance, range } = stop;
      const notch = event.deltaMode !== 0 || (continuing && amount >= 80 && amount === previous);
      // Project a few more steps of momentum. Skip fast swipes, and avoid
      // pulling a slow reader forward from the far edge of the zone.
      if (!notch && continuing && amount * 3.5 > distance + range) return;
      if (distance * 3 < amount || distance > amount * 6 || (!continuing && amount < distance)) return;
      event.preventDefault();
      wheel.native = false;
      tail = notch ? 0 : distance + range - amount;
      // A cubic ease-out starts at 3 × distance / duration.
      const interval = continuing ? Math.min(34, Math.max(8, elapsed)) : 24;
      const duration = Math.min(270, Math.max(125, distance * .32, 3 * distance * interval / amount));
      goTo(part, item, duration);
    }

    function cancelAlignment() {
      clearTimeout(restTimer);
      tail = 0;
      if (!aligning) return;
      cancelAnimationFrame(animation);
      animation = 0;
      aligning = false;
      sections?.resume();
      followScroll();
    }

    function followScroll(event, clickedPart) {
      updateToast?.();
      // A click selects its destination directly, bypassing intervening rules.
      const y = position();
      if (animation || (event?.type === "scroll" && y === lastY)) return;
      // Drop the temporary scroll room once it is below the viewport again.
      if (lastTopic?.classList.contains("is-jump-target") &&
          lastTopic.lastElementChild.getBoundingClientRect().bottom >= innerHeight) {
        lastTopic.classList.remove("is-jump-target");
      }
      const scrollingUp = event?.type === "scroll" && y < lastY;
      if (event?.type === "scroll") {
        returningToCover = scrollingUp;
        if (stops.length && !reducedMotion.matches) {
          // Keyboard scrolling and non-cancellable gestures can finish a
          // little short. Complete only the remaining forward travel.
          clearTimeout(restTimer);
          restTimer = setTimeout(() => {
            if (animation || reducedMotion.matches || document.hidden || y !== position() || y <= 0 || atBottom()) return;
            const stop = stopAhead(scrollingUp ? -1 : 1);
            if (stop) goTo(stop.part, stop.item, 180);
          }, gestureGap);
        }
      }
      lastY = y;
      atJumpTarget = Boolean(clickedPart);
      // Desktop shares a single marker. A short final chapter can never reach
      // the normal threshold, so keep the selected row until the next scroll.
      if (clickedPart && !phone) return;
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

    function goTo(part, item, glide = 0) {
      clearTimeout(restTimer);
      aligning = Boolean(glide);
      cancelAnimationFrame(animation);
      const last = item.topic === lastTopic;
      if (phone && last) lastTopic.classList.add("is-jump-target");
      if (!glide) {
        tail = 0;
        prepareSection(part.section);
        sections?.warmTopic(item.topic);
      }
      select(part, item, true);

      function finish() {
        animation = 0;
        aligning = false;
        sections?.resume();
        // Keep the destination selected while synchronizing the phone indexes.
        followScroll(null, part);
        if (!glide) item.topic.querySelector("iframe")?.focus({ preventScroll: true });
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
      const duration = glide || Math.min(600, 260 + Math.abs(distance) * 0.16);
      const began = performance.now();
      let previous = start;
      function step(now) {
        animation = 0;
        // Yield immediately if a wheel, touch, keyboard or scrollbar takes over.
        if (Math.abs(position() - previous) > 1) {
          aligning = false;
          sections?.resume();
          followScroll();
          return;
        }
        const t = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - began) / duration));
        const next = start + (destination() - start) * (1 - Math.pow(1 - t, 3));
        // A late font or image can shift a heading behind the moving page.
        if (!glide || (next - previous) * distance >= 0) scroller.scrollTo(0, next);
        previous = position();
        if (t < 1) animation = requestAnimationFrame(step);
        else finish();
      }
      animation = requestAnimationFrame(step);
    }

    watchShotZoom(body, scroller, events.signal);
    if (stops.length) {
      const options = { passive: true, signal: events.signal };
      window.addEventListener("wheel", approachHeading, { passive: false, signal: events.signal });
      for (const type of ["pointerdown", "keydown", "resize", "blur"]) {
        window.addEventListener(type, cancelAlignment, options);
      }
    }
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
    const nextWork = nextLink && lastTopic && trackNextWork({
      link: nextLink, button: parts.at(-1).items.at(-1).button, marker, moveMarker, phone,
      scroller, atBottom, reducedMotion, signal: events.signal
    });
    followScroll();
    function disconnect() {
      clearTimeout(restTimer);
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
  function prepareStyles(route) {
    const href = workStyles.get(route);
    if (!href || document.head.querySelector('link[rel="stylesheet"][href="' + href + '"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onerror = () => link.remove();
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
    if (cover) cover.hidden = false;
    if (body) {
      prepareStyles(route);
      body.hidden = false;
      if (isIphone) body.scrollTop = 0;
    }
    return content.querySelector("h1, h2");
  }

  function prepare() {
    if (!active) return;
    const { cover, content } = active;
    if (cover) prepareCover(active);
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
    if (cover) {
      sizeObserver.observe(content);
      fit();
    }
  }

  // Mount chapters last. A missing topic or a failed enhancement must never
  // prevent the cover, its motion or the next route from starting.
  function connectBody() {
    const body = active?.body;
    if (!body) return;
    composeVariants(body);
    loadScript(body);
    sections = watchBody(body);
    navigation = trackParts(body, active.nextLink);
  }

  function warmOnIntent(link, view) {
    let pending;
    function cancel() {
      clearTimeout(pending);
      if (view.warmLink === link) view.warmLink = null;
    }
    function warm() {
      cancel();
      if (view === active || document.hidden || !link.getClientRects().length) return;
      view.warmLink = link;
      prepareCover(view);
      prepareStyles(link.hash);
      coverFonts(view);
    }
    // Skimming the index should not download a stack of unrelated covers.
    function hover(event) {
      if (event.pointerType === "touch" || saveBandwidth()) return;
      cancel();
      pending = setTimeout(warm, 120);
    }
    link.addEventListener("pointerenter", hover);
    link.addEventListener("pointerleave", cancel);
    link.addEventListener("focus", hover);
    link.addEventListener("blur", cancel);
    link.addEventListener("pointerdown", warm, { passive: true });
    link.addEventListener("pointercancel", cancel, { passive: true });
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
      if (index === works.length - 1 && work.body.dataset.wrapLabel) {
        link.firstElementChild.textContent = work.body.dataset.wrapLabel;
      }
      const title = next.content.querySelector("h1") || next.directoryLink;
      link.setAttribute("aria-label", link.firstElementChild.textContent.trim() + "，" + title.textContent.trim());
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
    if (!cover || cover !== active?.cover) return;
    active.releaseFonts?.();
    // A blocked player, an unavailable layer or a mid-visit preference change
    // must still reveal the full static artwork.
    if (active.layered && !cover.querySelector(".motion-planes")) {
      active.layered = false;
      preparePhoto(active);
    }
    // The first visible heading and paragraph should not wait for the fonts
    // of an entire chapter. Keep later text, images and tools on approach.
    if (!active.body || saveBandwidth()) return;
    coverFonts(active).then(() => {
      if (cover !== active?.cover) return;
      const first = active.body.firstElementChild;
      if (!first || first.dataset.type === "ready") return;
      // Desktop combines the entire menu into the first chapter. Loading
      // that container would include the headings of every later chapter.
      const index = first.querySelector(".part-index:not([hidden])");
      const intro = first.querySelector(".topic-block");
      typeset(index?.querySelector("h2"));
      typeset(intro?.querySelector("h3"));
      typeset(intro?.querySelector("p"));
    });
  }

  function retryCover(cover) {
    if (cover !== active?.cover) return;
    prepareStyles(workPath(cover.dataset.route));
    preparePhoto(active);
  }

  return { show, prepare, connectBody, connect, coverReady, retryCover, decodeImage, showToast, hideToast };
})();
