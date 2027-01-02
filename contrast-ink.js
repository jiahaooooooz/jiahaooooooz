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

    function drawCover(ctx, img, box, turned = false) {
      if (!img?.naturalWidth) return;
      const width = turned ? box.height : box.width, height = turned ? box.width : box.height;
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
      ctx.save();
      ctx.translate(box.left + box.width / 2, box.top + box.height / 2);
      if (turned) ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.rect(-width / 2, -height / 2, width, height);
      ctx.clip();
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
    }

    // CSS measures a linear gradient along the projection of the whole cover.
    function coverTint(ctx, box, style) {
      const angle = parseFloat(style.getPropertyValue("--shade-angle")) * Math.PI / 180;
      if (!Number.isFinite(angle)) return style.backgroundColor;
      const inset = parseFloat(style.getPropertyValue("--shade-inset")) / 100;
      const dx = Math.sin(angle), dy = -Math.cos(angle);
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      const r = (Math.abs(dx * box.width) + Math.abs(dy * box.height)) / 2;
      const gradient = ctx.createLinearGradient(x - r * dx, y - r * dy, x + r * dx, y + r * dy);
      gradient.addColorStop(inset, "rgba(26, 26, 26, .5)");
      gradient.addColorStop(1 - inset, "rgba(26, 26, 26, 0)");
      return gradient;
    }

    // Read the final CSS geometry once for all three links. Only the cards
    // reaching the header can change the ink on a tall or very wide window.
    function measureCards(deck) {
      const turn = parseFloat(getComputedStyle(deck).rotate) || 0;
      const bottom = Math.max(...links.map(link => link.y + link.h));
      const cards = [];
      for (const img of deck.children) {
        const rect = img.getBoundingClientRect();
        if (rect.top > bottom) continue;
        const style = getComputedStyle(img);
        const edge = parseFloat(style.borderTopWidth);
        const size = parseFloat(style.height);
        const w = parseFloat(style.width), h = size + 2 * parseFloat(style.paddingTop);
        const angle = turn + (parseFloat(style.rotate) || 0);
        cards.push({ img, rect, style, w, h, edge, angle, size });
      }
      return cards;
    }

    function drawCards(ctx, cards) {
      for (const { img, rect, style, w, h, edge, angle, size } of cards) {
        ctx.save();
        ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
        ctx.rotate(angle * Math.PI / 180);
        ctx.fillStyle = style.borderTopColor;
        ctx.fillRect(-w / 2 - edge, -h / 2 - edge, w + 2 * edge, h + 2 * edge);
        ctx.fillStyle = style.backgroundColor;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        if (img.naturalWidth) ctx.drawImage(img, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
    }

    // On narrow desktops the rotating cards can pass under "work". Project
    // their four corners with the same CSS matrices, leaving the gaps light.
    function drawWheel(ctx, wheel, rect) {
      const rotor = wheel.firstElementChild;
      if (!rotor.style.transform) return;
      const camera = parseFloat(getComputedStyle(wheel).perspective);
      const side = parseFloat(getComputedStyle(rotor).height);
      const spine = new DOMMatrixReadOnly(rotor.style.transform);
      ctx.save();
      ctx.translate(rect.left + rect.width / 2, rect.top + rect.height / 2);
      ctx.fillStyle = "#000";
      for (const card of rotor.children) {
        const face = spine.multiply(new DOMMatrixReadOnly(card.style.transform));
        ctx.beginPath();
        for (const [x, y] of [[0,-.5], [1,-.5], [1,.5], [0,.5]]) {
          const p = face.transformPoint({ x: x * side, y: y * side });
          const scale = camera / (camera - p.z);
          ctx.lineTo(p.x * scale, p.y * scale);
        }
        ctx.fill();
      }
      ctx.restore();
    }

    // Paint backgrounds before their nested artwork. Body text, borders and
    // leaders are deliberately absent from the list of surfaces.
    function drawSurface(ctx, { frame, image, rect }) {
      const { left, top, width, height } = rect;
      if (frame.dataset.navSurface === "wheel") {
        drawWheel(ctx, frame, rect);
      } else if (image) {
        ctx.save();
        ctx.beginPath();
        const radius = frame.hasAttribute("data-nav-clip") ? parseFloat(getComputedStyle(frame).borderTopLeftRadius) : 0;
        ctx.roundRect(left, top, width, height, radius);
        ctx.clip();
        const style = getComputedStyle(image);
        ctx.globalAlpha = Number(style.opacity);
        // A long screen may be shifted inside a shorter, clipped viewport.
        // Draw it at its own offset, never stretch it into the visible slice.
        const source = frame === image ? rect : image.getBoundingClientRect();
        // WebKit can alias small gold lettering into bright patches at fractional scroll offsets.
        if (image.naturalWidth > 2 * source.width && image.matches(".ks-sample"))
          ctx.imageSmoothingQuality = "high";
        if (style.objectFit === "fill" && image.naturalWidth) {
          ctx.drawImage(image, source.left, source.top, source.width, source.height);
        } else drawCover(ctx, image, source);
        ctx.restore();
      } else {
        const style = getComputedStyle(frame);
        ctx.fillStyle = style.backgroundColor;
        ctx.beginPath();
        ctx.roundRect(left, top, width, height, parseFloat(style.borderTopLeftRadius));
        ctx.fill();
      }
    }

    // Smooth the small print inside screenshots, but keep a clean block edge
    // at its actual position. Work in CSS pixels so zoom and DPR agree.
    function smoothPrint(sample, light, luma) {
      const { width, height } = sample.canvas;
      const pixels = sample.getImageData(0, 0, width, height);
      const { data } = pixels;
      // Match #nav-contrast's sRGB coefficients and 70% threshold.
      const threshold = 0.7 * 255000;
      for (let i = 0; i < light.length; i++) {
        const j = 4 * i;
        luma[i] = 213 * data[j] + 715 * data[j+1] + 72 * data[j+2];
        light[i] = luma[i] > threshold;
      }
      for (let row = 2; row < height - 2; row++) {
        for (let col = 2; col < width - 2; col++) {
          const i = row * width + col;
          let count = 0, sum = 0, across = 0, down = 0;
          for (let offset = -2; offset <= 2; offset++) {
            const j = i + offset * width;
            across += light[j+2] - light[j-2];
            down += light[i+offset+2*width] - light[i+offset-2*width];
            count += light[j-2] + light[j-1] + light[j] + light[j+1] + light[j+2];
            sum += luma[j-2] + luma[j-1] + luma[j] + luma[j+1] + luma[j+2];
          }
          // Opposite, uniform sides indicate a boundary. A single 1px line
          // covers at most five samples. Use mean luma for mixed lettering.
          const edge = Math.abs(across) === 5 || Math.abs(down) === 5;
          const bright = edge || count <= 5 || count >= 20 ? count >= 13 : sum > 25 * threshold;
          data[4*i] = data[4*i+1] = data[4*i+2] = bright ? 255 : 0;
        }
      }
      sample.putImageData(pixels, 0, 0);
    }

    function drawPanels(item, panels) {
      const { ctx, x, y, w, h } = item;
      const nearby = panels.filter(({rect: r}) => r.bottom > y && r.top < y+h && r.right > x && r.left < x+w);
      if (location.protocol === "file:" || !nearby.some(panel => panel.image)) {
        for (const panel of nearby) drawSurface(ctx, panel);
        return;
      }
      const sample = item.sample ??= document.createElement("canvas").getContext("2d", {willReadFrequently:true});
      const width = w + 4, height = h + 4;
      if (sample.canvas.width !== width || sample.canvas.height !== height) {
        sample.canvas.width = width;
        sample.canvas.height = height;
        item.light = new Uint8Array(width * height);
        item.luma = new Uint32Array(width * height);
      }
      sample.fillStyle = "white";
      sample.fillRect(0, 0, width, height);
      sample.save();
      sample.translate(2 - x, 2 - y);
      for (const panel of nearby) drawSurface(sample, panel);
      sample.restore();
      smoothPrint(sample, item.light, item.luma);
      ctx.drawImage(sample.canvas, 2, 2, w, h, x, y, w, h);
    }

    function paint() {
      if (dirty) measure();
      const cover = home.hidden && document.querySelector(".project-cover:not([hidden])");
      const box = cover && cover.getBoundingClientRect();
      const body = cover ? cover.nextElementSibling :
        home.hidden && document.querySelector(".project-body[data-route]:not([hidden])");
      const hasBody = body && body.matches(".project-body:not([hidden])");
      // Work variants are composed on first entry, including from the home page.
      if (hasBody && !surfaces.has(body)) observeSurfaces(body);
      const paperTop = hasBody ? body.getBoundingClientRect().top : Infinity;
      const panels = paperTop <= 0 && surfaces.get(body);
      if (panels) {
        for (const panel of panels) panel.rect = panel.frame.getBoundingClientRect();
      }
      const photo = cover && cover.querySelector(".cover-photo.is-ready");
      const opacity = photo ? Number(getComputedStyle(photo).opacity) : 0;
      const cards = photo && paperTop > 0 && photo.matches(".pixel-cards") && measureCards(photo);
      const frame = cover && cover.querySelector(".cover-frame");
      const photoBox = frame ? frame.getBoundingClientRect() : box;
      const turned = frame && getComputedStyle(frame).rotate === "90deg";
      const preview = cover && opacity < 1 && previewFor(frame || cover);
      const tint = cover && getComputedStyle(cover, "::before");
      const show = !forcedColors.matches && (home.hidden ? (cover ? box.bottom > 0 : hasBody) : artworkBox.width > 0);
      for (const item of links) {
        const { link, ctx, mask, ready, x, y, w, h } = item;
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
          if (photoBox.top < y + h && photoBox.bottom > y) {
            drawCover(ctx, preview, photoBox, turned);
            ctx.globalAlpha = opacity;
            if (cards) drawCards(ctx, cards);
            else drawCover(ctx, photo, photoBox, turned);
            ctx.globalAlpha = 1;
          }
          ctx.fillStyle = coverTint(ctx, box, tint);
          ctx.fillRect(box.left, box.top, box.width, box.height);
          // The white page rises through the letters before covering the photo.
          if (paperTop < y + h) {
            ctx.fillStyle = "white";
            ctx.fillRect(x, paperTop, w, y + h - paperTop);
          }
        } else if (panels) {
          drawPanels(item, panels);
        } else if (!home.hidden) {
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
    function observeSurfaces(body) {
      // A long case study can contain dozens of screens. Only measure surfaces
      // near the viewport when the transparent navigation needs repainting.
      const entries = new Map();
      const inView = window.IntersectionObserver && new IntersectionObserver(changes => {
        for (const { target, isIntersecting } of changes) {
          entries.get(target).visible = isIntersecting;
        }
        // Intersection callbacks can arrive in either order when scrolling back.
        surfaces.set(body, Array.from(entries.values()).filter(panel => panel.visible));
        schedule();
      }, { root: document, rootMargin: "160px 0px" });
      const selector = ".connect-photos img, .strategy, .story-shot, .icon-options > div:first-child, .icon-wall, [data-nav-surface]";
      for (const element of body.querySelectorAll(selector)) {
        const image = element instanceof HTMLImageElement ? element : null;
        image?.addEventListener("load", schedule);
        const frame = element.matches(".connect-photos img, [data-nav-clip] > img") ? element.parentElement : element;
        entries.set(frame, { frame, image });
        // Interactive boards can change colour under a stationary header.
        if (element.dataset.navSurface === "dynamic") {
          new MutationObserver(schedule).observe(frame, { attributes: true, attributeFilter: ["class"] });
        }
        if (element.dataset.navSurface === "wheel") {
          const panel = entries.get(frame);
          new MutationObserver(() => {
            const r = panel.rect;
            if (panel.visible && r && links.some(({ x, y, w, h }) =>
              r.left < x+w && r.right > x && r.top < y+h && r.bottom > y)) schedule();
          }).observe(frame.firstElementChild, { attributes: true, attributeFilter: ["style"] });
        }
        inView?.observe(frame);
      }
      surfaces.set(body, inView ? [] : Array.from(entries.values()));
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
