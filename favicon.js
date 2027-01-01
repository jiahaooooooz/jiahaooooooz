(() => {
  // Only the outer page owns a browser tab. The device preview embeds index.html.
  if (window !== window.top) return;

  const icon = document.getElementById("favicon");
  const still = icon.href;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const strip = new Image();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const size = 64;
  const diameter = 40; // 10 px inside the browser's 16 px icon slot.
  const inset = (size - diameter) / 2;
  const stepMs = 50;
  const steps = 1500 / stepMs;
  const frames = [];
  let interval, position = 0;
  canvas.width = canvas.height = size;
  ctx.globalCompositeOperation = "lighter";

  // Blend neighboring circles from the Figma strip with complementary weights.
  // Adding premultiplied colors keeps the antialiased edge at constant opacity.
  function frame(index) {
    const left = Math.floor(index / steps);
    const mix = (1 - Math.cos(Math.PI * (index % steps) / steps)) / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.globalAlpha = 1 - mix;
    ctx.drawImage(strip, left * size, 0, size, size, inset, inset, diameter, diameter);
    if (mix) {
      ctx.globalAlpha = mix;
      ctx.drawImage(strip, (left + 1) * size, 0, size, size, inset, inset, diameter, diameter);
    }
    return canvas.toDataURL();
  }

  function sync() {
    clearInterval(interval);
    if (reduced.matches) {
      position = 0;
      icon.href = still;
      return;
    }
    if (document.hidden) return;
    if (!strip.src) {
      strip.src = "assets/favicon-colors.svg?v=7dc31763";
      return;
    }
    if (!frames.length) return;

    const end = (strip.naturalWidth / size - 1) * steps;
    const start = performance.now() - position * stepMs;
    interval = setInterval(() => {
      const next = Math.round((performance.now() - start) / stepMs) % (2 * end);
      if (next === position) return;
      position = next;
      const index = Math.min(position, 2 * end - position);
      // Reuse the same 121 PNGs for the return trip and subsequent loops.
      icon.href = frames[index] ||= frame(index);
    }, stepMs);
  }

  strip.onload = () => {
    // Warm up SVG rasterization before starting the clock. Keep the static
    // icon if canvas export is unavailable (e.g. under file:// restrictions).
    try {
      frames[0] = frame(0);
    } catch {
      return;
    }
    sync();
  };
  reduced.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  sync();
})();
