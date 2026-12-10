(() => {
  "use strict";

  window.PortfolioContrastInk = function PortfolioContrastInk(artwork) {
    const items = Array.from(document.querySelectorAll(".site-header a, .project-list a"), link => {
      const layer = document.createElement("canvas");
      layer.className = "contrast-ink";
      layer.setAttribute("aria-hidden", "true");
      const images = Array.from(link.querySelectorAll("img.normal"));
      let baseline;
      if (!images.length) {
        baseline = document.createElement("span");
        baseline.className = "ink-baseline";
        baseline.setAttribute("aria-hidden", "true");
        link.append(baseline);
      }
      link.append(layer);
      return { link, layer, images, baseline, mask: document.createElement("canvas") };
    });

    // Pack just the link rectangles into a small strip. Only this strip of
    // artwork is read back. SVG glyph masks never enter the sampled canvas,
    // so local file:// images can be used even if they are not origin-clean.
    const strip = document.createElement("canvas");
    const sample = strip.getContext("2d", { alpha: false, willReadFrequently: true });
    const contrastMode = window.matchMedia("(forced-colors: active)");
    let needsLayout = true;
    let ratio = 1;
    let sourceBox;

    function makeMask(item) {
      const { link, images, mask, baseline, left, top } = item;
      const ctx = mask.getContext("2d");
      ctx.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio);
      if (!images.length) {
        const style = getComputedStyle(link);
        ctx.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
        const x = link.getBoundingClientRect().left;
        const y = baseline.getBoundingClientRect().top;
        if ("letterSpacing" in ctx) {
          ctx.letterSpacing = style.letterSpacing;
          ctx.fillText(link.textContent, x, y);
        } else {
          // Older Safari versions do not apply CSS letter spacing in Canvas.
          let advance = 0;
          for (const glyph of link.textContent) {
            ctx.fillText(glyph, x + advance, y);
            advance += ctx.measureText(glyph).width + (parseFloat(style.letterSpacing) || 0);
          }
        }
        return;
      }

      // The brand window reveals the long prefix up to the travelling z.
      // Clip each original image to its own part so no white backing leaks
      // into the moving artwork. Other navigation marks have a single image.
      const suffix = link.querySelector(".brand-z")?.getBoundingClientRect();
      images.forEach((image, i) => {
        const box = image.getBoundingClientRect();
        ctx.save();
        if (suffix) {
          const start = i === 0 ? box.left : suffix.left;
          const end = i === 0 ? suffix.left : suffix.right;
          ctx.beginPath();
          ctx.rect(start, box.top, Math.max(0, end - start), box.height);
          ctx.clip();
        }
        ctx.drawImage(image, box.left, box.top, box.width, box.height);
        ctx.restore();
      });
    }

    function layout() {
      needsLayout = false;
      sourceBox = artwork.getBoundingClientRect();
      ratio = window.devicePixelRatio || 1;
      // Fractional display scales have a common CSS/device pixel grid, e.g.
      // four CSS pixels equal exactly five device pixels on a 1.25× display.
      let grid = 1;
      for (let step = 1; step <= 32; step++) {
        if (Math.abs(Math.round(step * ratio) - step * ratio) < 0.00001) {
          grid = step;
          break;
        }
      }
      let packedWidth = 0, packedHeight = 0;
      for (const item of items) {
        const { link, layer, mask, images } = item;
        const box = link.getBoundingClientRect();
        item.active = box.width > 0 && sourceBox.width > 0 && sourceBox.height > 0 &&
          !contrastMode.matches && images.every(img => img.complete && img.naturalWidth);
        if (!item.active) {
          link.classList.remove("ink-ready");
          continue;
        }
        // Replaced elements may be snapped to whole CSS pixels when painted.
        // An integral CSS destination prevents the browser from stretching a
        // fractional-width ink layer across neighboring backdrop pixels.
        item.left = Math.floor((box.left - 2) / grid) * grid;
        item.top = Math.floor((box.top - 2) / grid) * grid;
        const cssWidth = Math.ceil((box.right + 2) / grid) * grid - item.left;
        const cssHeight = Math.ceil((box.bottom + 2) / grid) * grid - item.top;
        const width = Math.round((item.left + cssWidth) * ratio) - Math.round(item.left * ratio);
        const height = Math.round((item.top + cssHeight) * ratio) - Math.round(item.top * ratio);
        layer.width = mask.width = width;
        layer.height = mask.height = height;
        layer.style.left = (item.left - box.left) + "px";
        layer.style.top = (item.top - box.top) + "px";
        layer.style.width = cssWidth + "px";
        layer.style.height = cssHeight + "px";
        item.at = packedWidth;
        packedWidth += width;
        packedHeight = Math.max(packedHeight, height);
        makeMask(item);
      }
      strip.width = packedWidth;
      strip.height = packedHeight;
    }

    function drawInk() {
      if (needsLayout || ratio !== (window.devicePixelRatio || 1)) layout();
      if (!strip.width || !strip.height) return;
      const sourceX = Math.round(sourceBox.left * ratio), sourceY = Math.round(sourceBox.top * ratio);
      const sx = artwork.width / (Math.round(sourceBox.right * ratio) - sourceX);
      const sy = artwork.height / (Math.round(sourceBox.bottom * ratio) - sourceY);
      sample.fillStyle = "white";
      sample.fillRect(0, 0, strip.width, strip.height);
      for (const item of items) {
        if (!item.active) continue;
        const { left, top, layer, at } = item;
        sample.drawImage(artwork, (Math.round(left * ratio) - sourceX) * sx,
          (Math.round(top * ratio) - sourceY) * sy,
          layer.width * sx, layer.height * sy, at, 0, layer.width, layer.height);
      }
      const pixels = sample.getImageData(0, 0, strip.width, strip.height);
      const rgb = pixels.data;
      for (let i = 0; i < rgb.length; i += 4) {
        const ink = 0.2126 * rgb[i] + 0.7152 * rgb[i + 1] + 0.0722 * rgb[i + 2] > 127.5 ? 0 : 255;
        rgb[i] = rgb[i + 1] = rgb[i + 2] = ink;
      }
      sample.putImageData(pixels, 0, 0);
      for (const item of items) {
        if (!item.active) continue;
        const { link, layer, mask, at } = item;
        const ctx = layer.getContext("2d");
        ctx.globalCompositeOperation = "copy";
        ctx.drawImage(mask, 0, 0);
        ctx.globalCompositeOperation = "source-in";
        ctx.drawImage(strip, at, 0, layer.width, layer.height, 0, 0, layer.width, layer.height);
        if (link.classList.contains("is-hovered")) {
          // Tint just the glyph: black becomes #808080 and white stays white.
          ctx.globalCompositeOperation = "source-atop";
          ctx.fillStyle = "#ffffff80";
          ctx.fillRect(0, 0, layer.width, layer.height);
        }
        link.classList.add("ink-ready");
      }
    }

    function invalidate() { needsLayout = true; }
    const observer = new ResizeObserver(invalidate);
    observer.observe(artwork);
    for (const { link, images } of items) {
      observer.observe(link);
      for (const image of images) image.addEventListener("load", invalidate);
    }
    document.fonts?.addEventListener("loadingdone", invalidate);
    contrastMode.addEventListener("change", invalidate);
    window.addEventListener("resize", invalidate);
    window.addEventListener("hashchange", () => {
      invalidate();
      requestAnimationFrame(drawInk);
    });
    return drawInk;
  };
})();
