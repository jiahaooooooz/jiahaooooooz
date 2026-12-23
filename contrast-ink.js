(() => {
  "use strict";

  // Only copy the three small areas behind the fixed links. The CSS threshold
  // operates on those pixels without reading back the full canvas or photo.
  function navigationInk(artwork, forcedColors) {
    if (document.documentElement.classList.contains("is-phone")) return;
    const home = artwork.closest(".stage");
    const previews = new WeakMap();
    const surfaces = new WeakMap();
    const links = Array.from(document.querySelectorAll(".site-header .nav-link"), link => {
      const layer = document.createElement("canvas");
      layer.className = "nav-ink";
      layer.setAttribute("aria-hidden", "true");
      link.append(layer);
      return { link, layer, ctx: layer.getContext("2d"), mask: document.createElement("canvas"),
        images: Array.from(link.querySelectorAll(".normal")) };
    });
    let dirty = true, scheduled = 0, artworkBox;
    let dotLayers = [];

    function measure() {
      dirty = false;
      const ratio = (devicePixelRatio || 1) * (window.visualViewport?.scale || 1);
      artworkBox = artwork.getBoundingClientRect();
      for (const item of links) {
        const { link, images, layer, mask, ctx } = item;
        const box = link.getBoundingClientRect();
        const x = Math.floor(box.left) - 1, y = Math.floor(box.top) - 1;
        const w = Math.ceil(box.right) + 1 - x, h = Math.ceil(box.bottom) + 1 - y;
        Object.assign(item, { x, y, w, h, ready: images.every(img => img.naturalWidth) });
        Object.assign(layer.style, { left: x - box.left + "px", top: y - box.top + "px",
          width: w + "px", height: h + "px" });
        layer.width = mask.width = Math.ceil(w * ratio);
        layer.height = mask.height = Math.ceil(h * ratio);
        ctx.scale(layer.width / w, layer.height / h);
        const stencil = mask.getContext("2d");
        stencil.scale(mask.width / w, mask.height / h);
        stencil.translate(-x, -y);
        if (!item.ready) continue;
        for (const img of images) {
          const r = img.getBoundingClientRect();
          stencil.save();
          if (img.parentElement !== link) {
            // The wordmark clips its stem and its final z separately as it contracts.
            const clip = img.parentElement.getBoundingClientRect();
            stencil.beginPath();
            stencil.rect(clip.left, clip.top, clip.width, clip.height);
            stencil.clip();
          }
          stencil.drawImage(img, r.left, r.top, r.width, r.height);
          stencil.restore();
        }
      }
    }

    function previewFor(cover) {
      if (!previews.has(cover)) {
        const url = getComputedStyle(cover).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
        const preview = url && new Image();
        if (preview) {
          preview.onload = schedule;
          preview.src = url[1];
        }
        previews.set(cover, preview);
      }
      return previews.get(cover);
    }

    function drawCover(ctx, img, box) {
      if (!img?.naturalWidth) return;
      const scale = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
      const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
      ctx.drawImage(img, box.left + (box.width - w) / 2, box.top + (box.height - h) / 2, w, h);
    }

    // Most of the chapter is white. Sample just the photos and dark labels
    // that actually pass under a link, respecting the crop of each photo.
    function drawSurface(ctx, { frame, image, rect }) {
      const { left, top, width, height } = rect;
      if (image) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, width, height);
        ctx.clip();
        const style = getComputedStyle(image);
        ctx.globalAlpha = Number(style.opacity);
        if (style.objectFit === "fill" && image.naturalWidth) ctx.drawImage(image, left, top, width, height);
        else drawCover(ctx, image, frame === image ? rect : image.getBoundingClientRect());
        ctx.restore();
      } else {
        const style = getComputedStyle(frame);
        ctx.fillStyle = style.backgroundColor;
        ctx.beginPath();
        ctx.roundRect(left, top, width, height, parseFloat(style.borderTopLeftRadius));
        ctx.fill();
      }
    }

    function paint() {
      if (dirty) measure();
      const cover = home.hidden && document.querySelector(".project-cover:not([hidden])");
      const box = cover && cover.getBoundingClientRect();
      const body = cover && cover.nextElementSibling;
      const paperTop = body && body.matches(".project-body:not([hidden])")
        ? body.getBoundingClientRect().top : Infinity;
      const panels = paperTop <= 0 && surfaces.get(body);
      if (panels) {
        for (const panel of panels) panel.rect = panel.frame.getBoundingClientRect();
      }
      const photo = cover && cover.querySelector(".cover-photo.is-ready");
      const opacity = photo ? Number(getComputedStyle(photo).opacity) : 0;
      const preview = cover && opacity < 1 && previewFor(cover);
      const tint = cover && getComputedStyle(cover, "::before").backgroundColor;
      const show = !forcedColors.matches && (home.hidden ? cover && box.bottom > 0 : artworkBox.width > 0);
      for (const { link, ctx, mask, ready, x, y, w, h } of links) {
        const active = Boolean(show && ready);
        link.classList.toggle("has-ink", active);
        if (!active) continue;
        ctx.save();
        ctx.translate(-x, -y);
        ctx.fillStyle = "white";
        ctx.fillRect(x, y, w, h);
        if (cover && paperTop > y) {
          ctx.fillStyle = getComputedStyle(cover).backgroundColor;
          ctx.fillRect(box.left, box.top, box.width, box.height);
          drawCover(ctx, preview, box);
          ctx.globalAlpha = opacity;
          drawCover(ctx, photo, box);
          ctx.globalAlpha = 1;
          ctx.fillStyle = tint;
          ctx.fillRect(box.left, box.top, box.width, box.height);
          // The white page rises through the letters before covering the photo.
          if (paperTop < y + h) {
            ctx.fillStyle = "white";
            ctx.fillRect(x, paperTop, w, y + h - paperTop);
          }
        } else if (panels) {
          for (const panel of panels) {
            const r = panel.rect;
            if (r.bottom <= y || r.top >= y + h || r.right <= x || r.left >= x + w) continue;
            drawSurface(ctx, panel);
          }
        } else if (!cover) {
          // Only dots affect home navigation. Even overlapping lines stay out
          // of the contrast calculation, including at antialiased dot edges.
          ctx.save();
          ctx.translate(artworkBox.left, artworkBox.top);
          for (const layer of dotLayers) {
            ctx.fillStyle = layer.color;
            ctx.fill(layer.path);
          }
          ctx.restore();
        }
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(mask, x, y, w, h);
        ctx.restore();
      }
      if (photo && opacity < 1 && photo.getAnimations().length) schedule();
    }

    function schedule() {
      if (scheduled) return;
      scheduled = requestAnimationFrame(() => { scheduled = 0; paint(); });
    }
    function invalidate() { dirty = true; schedule(); }
    const observer = new ResizeObserver(invalidate);
    observer.observe(artwork);
    for (const { link, images } of links) {
      observer.observe(link);
      for (const img of images) img.addEventListener("load", invalidate);
    }
    for (const body of document.querySelectorAll(".project-body")) {
      // A long case study can contain dozens of screens. Only measure surfaces
      // near the viewport when the transparent navigation needs repainting.
      const visible = new Set();
      const entries = new Map();
      const inView = window.IntersectionObserver && new IntersectionObserver(changes => {
        for (const { target, isIntersecting } of changes) {
          if (isIntersecting) visible.add(entries.get(target));
          else visible.delete(entries.get(target));
        }
        schedule();
      }, { rootMargin: "160px 0px" });
      surfaces.set(body, visible);
      const selector = ".connect-photos img, .strategy, .story-shot, .icon-options > div:first-child, .icon-wall";
      for (const element of body.querySelectorAll(selector)) {
        const image = element instanceof HTMLImageElement ? element : null;
        image?.addEventListener("load", schedule);
        const frame = element.matches(".connect-photos img") ? element.parentElement : element;
        const panel = { frame, image };
        if (inView) {
          entries.set(frame, panel);
          inView.observe(frame);
        } else visible.add(panel);
      }
    }
    for (const cover of document.querySelectorAll(".project-cover")) {
      observer.observe(cover);
      new MutationObserver(schedule).observe(cover, {
        childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"]
      });
    }
    window.addEventListener("hashchange", invalidate);
    window.addEventListener("resize", invalidate);
    window.addEventListener("scroll", schedule, { passive: true });
    window.visualViewport?.addEventListener("resize", invalidate);
    window.visualViewport?.addEventListener("scroll", invalidate);
    forcedColors.addEventListener("change", invalidate);
    schedule();
    return layers => {
      dotLayers = layers;
      paint();
    };
  }

  // Directory lettering changes only where a moving dot overlaps the SVG.
  window.PortfolioContrastInk = function PortfolioContrastInk(artwork) {
    const menu = artwork.parentElement.querySelector(".project-list");
    const titles = Array.from(menu.querySelectorAll(".project-title"));
    const layer = document.createElement("canvas");
    layer.className = "contrast-ink";
    layer.setAttribute("aria-hidden", "true");
    menu.append(layer);
    const ctx = layer.getContext("2d");
    const forcedColors = window.matchMedia("(forced-colors: active)");
    const paintNavigation = navigationInk(artwork, forcedColors);
    let needsLayout = true;
    let ratio, lettering;

    function layout(resolution) {
      needsLayout = false;
      ratio = resolution;
      const source = artwork.getBoundingClientRect();
      const box = menu.getBoundingClientRect();
      if (!source.width || !source.height || !box.height) {
        lettering = null;
        return;
      }

      // Use artwork coordinates for both the letters and the dot path.
      lettering = new Path2D();
      let right = box.left;
      for (const title of titles) {
        right = Math.max(right, title.getBoundingClientRect().right);
        for (const path of title.querySelectorAll("path")) {
          const m = path.getScreenCTM();
          if (m) lettering.addPath(new Path2D(path.getAttribute("d")),
            new DOMMatrix([m.a, m.b, m.c, m.d, m.e - source.left, m.f - source.top]));
        }
      }
      const width = Math.ceil(right - box.left) + 2;
      const height = Math.ceil(box.height) + 2;
      layer.style.width = width + "px";
      layer.style.height = height + "px";
      layer.width = Math.ceil(width * ratio);
      layer.height = Math.ceil(height * ratio);
      ctx.scale(layer.width / width, layer.height / height);
      ctx.translate(source.left - box.left + 1, source.top - box.top + 1);
      ctx.fillStyle = "#fff";
    }

    function invalidate() { needsLayout = true; }
    const observer = new ResizeObserver(invalidate);
    for (const element of [artwork, menu, ...titles]) observer.observe(element);
    window.addEventListener("resize", invalidate);
    window.addEventListener("hashchange", invalidate);

    return (dots, layers) => {
      paintNavigation?.(layers);
      // Pinch zoom changes the visual viewport scale without changing the DPR.
      const resolution = (window.devicePixelRatio || 1) * (window.visualViewport?.scale || 1);
      if (needsLayout || resolution !== ratio) layout(resolution);
      if (!lettering) return;
      ctx.save();
      ctx.resetTransform();
      ctx.clearRect(0, 0, layer.width, layer.height);
      ctx.restore();
      if (forcedColors.matches) return;
      ctx.save();
      ctx.clip(dots);
      ctx.fill(lettering);
      ctx.restore();
    };
  };
})();
