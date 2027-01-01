"use strict";

// Canvas 2D keeps the material controls usable when WebGL is unavailable.
window.createGlassFallback = canvas => {
  const ctx = canvas.getContext("2d", { alpha: false });
  const { sin, cos, PI } = Math;

  return function draw({
    width, height, centerX, centerY, baseHeight, glassWidth, glassHeight, radius, time, hue, lift, rippleHeight,
    background, color, transmission, roughness, thickness, ior, chromaticAberration, anisotropicBlur
  }) {
    const size = baseHeight;
    if (size <= 0 || width <= 0) return;
    const tone = (angle, saturation, lightness) =>
      `hsl(${angle + hue * 180 / PI}, ${saturation}%, ${lightness}%)`;

    // Project the same two wave edges at different magnifications inside and
    // outside the glass so the silhouettes meet when the refractive index is 1.
    function ribbon(zoom) {
      const path = new Path2D();
      const span = Math.ceil(width / size * 64);
      for (const side of [-1, 1]) {
        for (let i = 0; i <= span; i++) {
          const x = width * (side < 0 ? i : span - i) / span;
          const u = (x - centerX) / (size * zoom);
          const y = side * .255 - .045 + .053 * sin(u * 5 + time * .6 + side)
            + .034 * cos(u * 9 - time * .8) + .015 * cos(u * 16 + side * time * .4);
          let offset = 0;
          if (lift) {
            const pos = (centerX + u * size) / width * (lift.length - 1);
            const j = Math.min(Math.floor(pos), lift.length - 2);
            offset = rippleHeight * (lift[j] + (lift[j + 1] - lift[j]) * (pos - j));
          }
          path.lineTo(x, centerY + zoom * (size * y - offset));
        }
      }
      path.closePath();
      return path;
    }

    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    const dark = ctx.createLinearGradient(0, centerY - size * .2, 0, centerY + size * .28);
    dark.addColorStop(0, tone(256, 62, 13));
    dark.addColorStop(.6, tone(257, 55, 6));
    dark.addColorStop(1, tone(258, 62, 12));
    ctx.fillStyle = dark;
    ctx.fill(ribbon(1));

    const lens = new Path2D();
    lens.roundRect(centerX - glassWidth / 2, centerY - glassHeight / 2, glassWidth, glassHeight, radius);
    ctx.save();
    ctx.clip(lens);
    ctx.fillStyle = tone(263, 34, 69);
    ctx.fillRect(0, 0, width, height);

    const bend = 1 - Math.exp(-thickness * (ior - 1) * .55);
    const blur = roughness ** 2 * 2 + anisotropicBlur * .06 * bend;
    const wave = ribbon(1 + .32 * bend + .16 * blur);
    const x = centerX + size * .27 * cos(time * .5);
    const y = centerY + size * .16 * sin(time * .65);
    const lit = ctx.createLinearGradient(x - size * .12, y - size * .35, x + size * .15, y + size * .31);
    lit.addColorStop(0, tone(252, 53, 27));
    lit.addColorStop(.33, tone(259, 47, 46));
    lit.addColorStop(.8, tone(265, 57, 25));
    lit.addColorStop(1, tone(262, 48, 34));
    ctx.save();
    if (blur) ctx.filter = `blur(${size * blur * .12}px)`;
    const fringe = size * bend * .12 * Math.log1p(chromaticAberration);
    if (fringe > .1) {
      ctx.translate(0, -fringe);
      ctx.fillStyle = "#564dc6";
      ctx.fill(wave);
      ctx.translate(0, 2 * fringe);
      ctx.fillStyle = "#a64979";
      ctx.fill(wave);
      ctx.translate(0, -fringe);
    }
    ctx.fillStyle = lit;
    ctx.fill(wave);
    ctx.restore();

    ctx.fillStyle = color;
    ctx.globalCompositeOperation = "multiply";
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1 - transmission * (1 - blur * .35);
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    const rim = ctx.createLinearGradient(centerX - glassWidth / 2, centerY + glassHeight / 2,
      centerX + glassWidth / 2, centerY - glassHeight / 2);
    const peak = .085 + .01 * sin(time * .5);
    for (const stop of [peak, 1 - peak]) {
      rim.addColorStop(stop - .04, "#ffffff09");
      rim.addColorStop(stop, "#ffffffee");
      rim.addColorStop(stop + .04, "#ffffff09");
    }
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(2, size * .007);
    ctx.stroke(lens);
    ctx.restore();
  };
};
