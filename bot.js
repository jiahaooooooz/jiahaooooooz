/* Adapted from Bencho Eye tracker · https://bencho.dev/blocks/eye-tracker

MIT License

Copyright (c) 2026 Lorenzo Cabra

Permission is hereby granted, free of charge, to any person obtaining a copy of this
software and associated documentation files (the “Software”), to deal in the Software
without restriction, including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons
to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
*/
(() => {
  "use strict";

  const stage = document.querySelector("#other-prototypes .bot-stage");
  const bot = stage.querySelector(".bot");
  const face = bot.querySelector("#bot-body");
  const eyes = bot.querySelectorAll(".bot-eyes rect");
  const lids = bot.querySelector("#bot-lids rect");
  const bubble = stage.querySelector(".bot-bubble");
  const status = stage.querySelector(".sr-only");
  const hint = stage.querySelector(".action-toast");
  const lines = ["嘿，我看到你啦～", "啵！", "好痒呀！", "你好呀！",
    "别戳我啦～", "我可看着你呢～", "还来？好吧～", "被你发现啦！"];
  const colors = ["blue", "green", "red", "yellow"];
  const pick = list => list[Math.floor(Math.random() * list.length)];
  let lastLine, speechTimer;

  function quiet() {
    clearTimeout(speechTimer);
    bubble.classList.remove("is-talking");
    status.textContent = "";
  }

  function speak() {
    clearTimeout(speechTimer);
    const line = pick(lines.filter(text => text !== lastLine));
    lastLine = line;
    status.textContent = line;
    bubble.dataset.tint = pick(colors);
    bubble.classList.add("is-talking");
    function type(length) {
      bubble.textContent = line.slice(0, length);
      speechTimer = length < line.length
        ? setTimeout(() => type(length + 1), 38 + Math.random() * 30)
        : setTimeout(quiet, 1500);
    }
    type(reducedMotion.matches ? line.length : 0);
  }

  const horizontal = { value: 0, speed: 0, target: 0 };
  const vertical = { value: 0, speed: 0, target: 0 };
  const depth = Math.sqrt(1 - .19 ** 2);
  const eyeHeight = eyes[0].height.baseVal.value;
  let lastOpen = 1;

  function drawEyes(open) {
    // Blink through a shared aperture. Both eyes keep their 12:20 geometry.
    if (open !== lastOpen) {
      const h = eyeHeight * open;
      lids.setAttribute("y", -h / 2);
      lids.setAttribute("height", h);
      lids.setAttribute("rx", Math.min(5, h / 2));
      lastOpen = open;
    }

    // Limit the total spring overshoot, including diagonal changes of direction.
    const reach = Math.max(1, Math.hypot(horizontal.value, vertical.value) / .92);
    const x = horizontal.value / reach, y = vertical.value / reach;
    const cosX = Math.sqrt(1 - x * x), cosY = Math.sqrt(1 - y * y);
    const angle = 64 * x * y;
    const halfHeight = morph?.current[rays.length / 4] ?? (shapes[shape] === pill ? pillRadius : 50);
    // Leave room for the larger far eye, even on the shorter pill.
    const travel = .88;
    eyes.forEach((eye, i) => {
      const side = i ? .19 : -.19;
      const z = depth * cosX - side * x;
      const cx = 50 + 50 * (side * cosX + travel * depth * x);
      const cy = 50 + Math.min(50, halfHeight) * travel * z * y;
      const scale = .6 + .4 * Math.min(1, z * cosY / depth);
      eye.setAttribute("transform", `translate(${cx.toFixed(2)} ${cy.toFixed(2)}) rotate(${angle.toFixed(2)}) scale(${scale.toFixed(4)})`);
    });
  }

  // Bencho's default follow 60 and bounce 30, in 60 Hz steps.
  function advance(axis, dt) {
    const delta = axis.target - axis.value;
    if (reducedMotion.matches || (Math.abs(delta) < .0001 && Math.abs(axis.speed) < .0001)) {
      axis.value = axis.target;
      axis.speed = 0;
      return false;
    }
    axis.speed += (.06 * delta - .274 * axis.speed) * dt;
    axis.value += axis.speed * dt;
    return true;
  }

  function look(x = 0, y = 0) {
    horizontal.target = x;
    vertical.target = y;
    requestFrame();
  }

  function aim(event) {
    const box = stage.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const distance = Math.hypot(x, y);
    const reach = Math.max(60, Math.min(box.width, box.height) * .28);
    const turn = Math.min(.85, .9 * Math.tanh(distance / reach)) / (distance || 1);
    look(x * turn, y * turn);
  }

  // The 120px face spans 100 SVG units. Use circular corners, R32 in CSS pixels.
  const radius = 32 * 100 / 120;
  const end = 100 - radius;
  const arc = `A${radius} ${radius} 0 0 1 `;
  const square = `M${radius} 0H${end}${arc}100 ${radius}V${end}${arc}${end} 100` +
    `H${radius}${arc}0 ${end}V${radius}${arc}${radius} 0Z`;

  // Bencho's hexagon is 81.4 × 88.5 before fitting its width to 100.
  // Use its height for the horizontal pill, whose original bounds are 98 × 66.
  const pillWidth = 100 * 88.5 / 81.4;
  const pillRadius = pillWidth * 33 / 98;
  const straight = pillWidth - 2 * pillRadius;
  const cap = `a${pillRadius} ${pillRadius} 0 0 1 0`;
  const pill = `M${50 - straight / 2} ${50 - pillRadius}h${straight}${cap} ${2 * pillRadius}` +
    `h${-straight}${cap} ${-2 * pillRadius}Z`;
  const shapes = [
    face.getAttribute("d"),
    "M50 -4.3612Q55.8538 -4.3612 61.7076 -.9828L88.3047 14.3735Q100 21.1302 100 34.6437V65.3563" +
      "Q100 78.8698 88.3047 85.6265L61.7076 100.9828Q55.8538 104.3612 50 104.3612Q44.1462 104.3612 38.2924 100.9828" +
      "L11.6953 85.6265Q0 78.8698 0 65.3563V34.6437Q0 21.1302 11.6953 14.3735L38.2924 -.9828Q44.1462 -4.3612 50 -4.3612Z",
    square,
    pill
  ];
  const rays = Array.from({ length: 120 }, (_, i) => {
    const angle = i * Math.PI / 60;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const contours = [rays.map(() => 50)];
  let shape = 0, morph;

  // Sample only one quadrant of each symmetric outline, once. The visible
  // path and its <use> clip always share the exact same intermediate shape.
  function contour(index) {
    if (contours[index]) return contours[index];
    const point = bot.createSVGPoint();
    const old = face.getAttribute("d");
    face.setAttribute("d", shapes[index]);
    const quadrant = rays.slice(0, 31).map(([x, y]) => {
      let low = 0, high = Math.hypot(50, 50);
      for (let step = 0; step < 14; step++) {
        const r = (low + high) / 2;
        point.x = 50 + r * x;
        point.y = 50 + r * y;
        if (face.isPointInFill(point)) low = r;
        else high = r;
      }
      return low;
    });
    face.setAttribute("d", old);
    contours[index] = rays.map((_, i) => quadrant[30 - Math.abs(i % 60 - 30)]);
    return contours[index];
  }

  // Keep a single opaque texel beneath the whole prototype, including at rest.
  // Switching themes never replaces this surface or repaints separate tiles.
  const paint = stage.querySelector(".bot-paper").getContext("2d", { alpha: false });
  const palette = getComputedStyle(stage);
  const dark = palette.getPropertyValue("--bot-dark");
  const light = palette.getPropertyValue("--bot-light");
  let mix;

  function setPaper(value) {
    if (value === mix) return;
    mix = value;
    stage.classList.toggle("is-light", mix >= .5);
    if (!paint) return;
    paint.globalAlpha = 1;
    paint.fillStyle = dark;
    paint.fillRect(0, 0, 1, 1);
    paint.globalAlpha = mix;
    paint.fillStyle = light;
    paint.fillRect(0, 0, 1, 1);
  }
  setPaper(0);

  function settle() {
    setPaper(shape % 2);
    face.setAttribute("d", shapes[shape]);
    morph = null;
  }

  function transform(now) {
    const elapsed = Math.max(0, now - morph.start);
    const t = elapsed / 520;
    if (t >= 1) return settle();
    const u = Math.min(1, elapsed / 300);
    setPaper(morph.mix + (shape % 2 - morph.mix) * u * u * (3 - 2 * u));
    const progress = 1 + 2.3 * (t - 1) ** 3 + 1.3 * (t - 1) ** 2;
    const path = rays.map(([x, y], i) => {
      const r = morph.from[i] + (morph.to[i] - morph.from[i]) * progress;
      morph.current[i] = r;
      return (50 + r * x).toFixed(2) + " " + (50 + r * y).toFixed(2);
    });
    face.setAttribute("d", "M" + path.join("L") + "Z");
  }

  function changeShape() {
    quiet();
    const previous = shape;
    shape = (shape + 1) % shapes.length;
    if (!active || reducedMotion.matches || !face.isPointInFill) return settle();
    const from = morph?.current || contour(previous);
    morph = { start: performance.now(), mix, from, to: contour(shape), current: from.slice() };
    requestFrame();
  }

  // A double tap must not start a sentence, even on touch browsers that
  // send two separate clicks without a dblclick event.
  let tap, tapTimer;
  function activate(event) {
    const x = event.clientX || 0, y = event.clientY || 0;
    const onBot = bot.contains(event.target);
    const doubleTap = tap && Math.hypot(x - tap.x, y - tap.y) <= 24;
    clearTimeout(tapTimer);
    if ((onBot || doubleTap) && !hint.hasAttribute("data-completed")) {
      hint.setAttribute("data-completed", "");
      projects.hideToast(hint);
    }
    if (doubleTap) {
      tap = null;
      changeShape();
      return;
    }
    tap = { x, y };
    tapTimer = setTimeout(() => {
      tap = null;
      if (onBot) speak();
    }, 300);
  }

  // Park the frame loop between glances and blinks, and suspend the whole
  // interaction when another work or another tab is in front.
  let seen = false, active = false, frame = 0, previousTime = 0;
  let blinkTimer, blinkStart = -Infinity;
  function requestFrame() {
    if (active && !frame) frame = requestAnimationFrame(render);
  }
  function blink() {
    blinkStart = performance.now();
    requestFrame();
    blinkTimer = setTimeout(blink, 2600 + Math.random() * 3200);
  }
  function render(now) {
    frame = 0;
    const dt = previousTime ? Math.min(2.5, (now - previousTime) / 16.67) : 1;
    const movingX = advance(horizontal, dt), movingY = advance(vertical, dt);
    const elapsed = Math.max(0, now - blinkStart);
    if (morph) transform(now);
    drawEyes(elapsed < 160 ? 1 - .9 * Math.sin(Math.PI * elapsed / 160) : 1);
    if (movingX || movingY || elapsed < 160 || morph) requestFrame();
    previousTime = frame ? now : 0;
  }
  function sync() {
    active = seen && !document.hidden;
    if (active) projects.showToast(hint);
    else projects.hideToast(hint);
    clearTimeout(blinkTimer);
    blinkStart = -Infinity;
    if (!active) {
      cancelAnimationFrame(frame);
      frame = previousTime = 0;
      clearTimeout(tapTimer);
      tap = null;
      quiet();
      for (const axis of [horizontal, vertical]) axis.target = axis.speed = axis.value = 0;
    }
    if (morph) settle();
    if (active && !reducedMotion.matches) blinkTimer = setTimeout(blink, 2200);
    drawEyes(1);
  }

  stage.addEventListener("pointermove", aim, { passive: true });
  stage.addEventListener("pointerleave", () => look());
  stage.addEventListener("pointercancel", () => look());
  stage.addEventListener("click", activate);
  bot.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) activate(event);
  });
  document.addEventListener("visibilitychange", sync);
  reducedMotion.addEventListener("change", sync);
  new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    sync();
  }).observe(bot);
})();

// Native clicks cover pointer, touch and keyboard activation.
(() => {
  const key = document.querySelector("#other-prototypes .decimal-key");
  const digit = key.querySelector("span");
  const hint = key.parentElement.querySelector(".action-toast");
  let inView = false;
  function updateHint() {
    if (inView && !document.hidden) projects.showToast(hint);
    else projects.hideToast(hint);
  }
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updateHint();
  });
  observer.observe(key);
  document.addEventListener("visibilitychange", updateHint);
  key.addEventListener("click", () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange", updateHint);
    hint.setAttribute("data-completed", "");
    projects.hideToast(hint);
  }, { once: true });
  // Bencho Sounds: soft inner colour, primary (+2 HSL saturation points), light rim.
  const swatch = (inner, primary, rim) =>
    `49%, ${inner}bd 70%, ${primary} 75% 85%, ${rim} 94%`;
  const originalWave = "#9baeff55 49%, #927cffbd 67%, #ba78f9 74%, #ff80a3 82%, #ffa758 89%, #ffbf59 94%";
  const palettes = [
    swatch("#5fd6c6", "#0ebb82", "#9eeaf0"),
    originalWave,
    swatch("#5fb0f2", "#3a5cf2", "#7fe0f0"),
    swatch("#7bd88a", "#10b7a1", "#c8ec7a"),
    swatch("#e690c9", "#ea3f79", "#d9b8f2"),
    swatch("#f7948a", "#f2591a", "#f9c2c8"),
    swatch("#f07f96", "#d73af2", "#fbb46e"),
    swatch("#7fd0d8", "#2d9bf2", "#b4f0c8"),
    swatch("#a874d8", "#483af2", "#f0a2c8"),
    swatch("#9b84ea", "#c224d5", "#b9c4f6")
  ];
  let lastPalette;
  let wave;
  // Touch browsers can delay :active until release. A scroll cancels the
  // press and releases implicit pointer capture without generating a click.
  key.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch" && event.isPrimary) key.classList.add("is-pressed");
  });
  key.addEventListener("lostpointercapture", event => {
    if (event.isPrimary) key.classList.remove("is-pressed");
  });
  key.addEventListener("click", event => {
    digit.textContent = (Number(digit.textContent) + 1) % 10;
    wave?.cancel();
    if (reducedMotion.matches || !key.animate) return;

    // Keep the wave under the pointer even in the scaled device previews.
    // Keyboard and assistive activations start at the centre.
    const box = key.getBoundingClientRect();
    const x = event.detail ? (event.clientX - box.left) / box.width : .5;
    const y = event.detail ? (event.clientY - box.top) / box.height : .5;
    key.style.setProperty("--origin", `${100 * x}% ${100 * y}%`);
    const choices = palettes.filter(color => color !== lastPalette);
    lastPalette = choices[Math.floor(Math.random() * choices.length)];
    key.style.setProperty("--wave-colors", lastPalette);
    // Let the bright rim pass just beyond the farthest rounded corner.
    const corner = parseFloat(getComputedStyle(key).borderTopLeftRadius) / box.width;
    const dx = Math.max(x, 1 - x) - corner;
    const dy = Math.max(y, 1 - y) - corner;
    const radius = (Math.hypot(dx, dy) + corner) / .92;
    wave = key.animate([
      { "--decimal-radius": 0, easing: "cubic-bezier(.18,.68,.32,1)" },
      { "--decimal-radius": radius, offset: .68 },
      { "--decimal-radius": radius, offset: .76, easing: "cubic-bezier(.52,0,.78,.26)" },
      { "--decimal-radius": 0 }
    ], 1300);
  });
  reducedMotion.addEventListener("change", () => wave?.cancel());
})();

// Twelve square leaves around a shared spine, inspired by abduzeedo.com/about.
(() => {
  const wheel = document.querySelector("#other-prototypes .letter-wheel");
  const rotor = wheel.querySelector(".letter-rotor");
  const hint = wheel.parentElement.querySelector(".action-toast");
  function dismissHint() {
    if (hint.hasAttribute("data-completed")) return;
    hint.setAttribute("data-completed", "");
    projects.hideToast(hint);
  }

  const letters = document.getElementById("letters-title").textContent;
  const step = 360 / letters.length;
  for (const [index, letter] of [...letters].entries()) {
    const card = document.createElement("div");
    card.className = "letter-card";
    card.dataset.letter = letter;
    card.style.color = `hsl(${index * step} 100% 50%)`;
    card.style.transform = `rotateY(${(index + 1) * step}deg)`;
    rotor.append(card);
  }

  // Start with j, i, a, h facing the reader. Tilt the common spine as it turns.
  const port = isIphone ? wheel.closest(".project-body") : document.scrollingElement;
  let angle = -165, remaining = 0, previousY = 0;
  let pitch = 0, returnFrom = 0, elapsed = 0;
  let visible = false, started = false, frame = 0, last = 0, drag;
  function paint() {
    const spin = `rotateY(${angle}deg) rotateX(-10deg)`;
    if (!pitch) {
      rotor.style.transform = spin;
      return;
    }
    // Tilt around the screen's horizontal axis, independent of the spin.
    // Leave up to 4.2% for the projected tips in the same 480px square.
    const fit = 1 - .042 * Math.sin(Math.min(Math.abs(pitch), 45) * Math.PI / 90);
    rotor.style.transform = `rotateX(${pitch}deg) ${spin} scale3d(${fit}, ${fit}, ${fit})`;
  }

  function turn(now) {
    const dt = last ? Math.min((now - last) / 1000, .08) : 0;
    last = now;
    const y = port.scrollTop;
    // At 60 Hz the reference advances .15° per frame and retains 95% of
    // each scroll impulse. Integrate the same distance at any refresh rate.
    remaining = Math.max(-100, Math.min(100, remaining - (y - previousY) * .2));
    previousY = y;
    const advance = remaining * (1 - .95 ** (60 * dt));
    remaining -= advance;
    angle = (angle + advance - 9 * dt) % 360;
    if (pitch) {
      // Ease only the viewing angle home, keeping the letter the user chose.
      elapsed += dt;
      const t = Math.min(1, elapsed / .68);
      pitch = returnFrom * (1 - t) ** 3 * (1 + 3 * t);
    }
    paint();
    frame = requestAnimationFrame(turn);
  }

  function sync() {
    cancelAnimationFrame(frame);
    last = 0;
    previousY = port.scrollTop;
    if (visible && !document.hidden) projects.showToast(hint);
    else projects.hideToast(hint);
    if (!visible || document.hidden || reducedMotion.matches) {
      remaining = 0;
      if (!visible || document.hidden) drag = null;
      if (!drag && pitch) {
        pitch = 0;
        paint();
      }
    } else if (started && !drag) frame = requestAnimationFrame(turn);
  }

  wheel.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    wheel.setPointerCapture(event.pointerId);
    started = true;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp,
      scale: 180 / wheel.getBoundingClientRect().width, speed: 0, moving: false };
    remaining = 0;
    sync();
  });
  wheel.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moving) {
      if (!dx && !dy) return;
      if (event.pointerType === "touch" && (Math.abs(dx) < 5 || Math.abs(dx) < Math.abs(dy))) return;
      dismissHint();
    }
    const delta = dx * drag.scale;
    const interval = Math.max(4, event.timeStamp - drag.time);
    drag.speed += (delta * 1000 / interval - drag.speed) * (1 - Math.exp(-interval / 45));
    drag.moving = true;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.time = event.timeStamp;
    angle += delta;
    if (event.pointerType !== "touch") {
      pitch = Math.max(-70, Math.min(70, pitch - dy * drag.scale * .8));
    }
    paint();
  });
  function release(event) {
    if (!drag || (event.type !== "blur" && event.pointerId !== drag.id)) return;
    // A flick carries on, while a deliberate stop holds the chosen letter.
    if (event.type === "pointerup" && !reducedMotion.matches) {
      const speed = drag.speed * Math.exp(-(event.timeStamp - drag.time) / 55);
      remaining = Math.max(-75, Math.min(75, speed * .25));
    }
    returnFrom = pitch;
    elapsed = 0;
    drag = null;
    sync();
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) wheel.addEventListener(type, release);
  window.addEventListener("blur", release);
  wheel.addEventListener("keydown", event => {
    if (drag || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    dismissHint();
    const delta = event.key === "ArrowLeft" ? -step : step;
    if (reducedMotion.matches || !started) {
      angle += delta;
      paint();
    } else remaining += delta;
  });

  paint();
  document.addEventListener("visibilitychange", sync);
  reducedMotion.addEventListener("change", sync);
  new IntersectionObserver(([entry]) => {
    // Keep the opening letters in place until the first scroll reveals them.
    if (started && visible === entry.isIntersecting) return;
    visible = entry.isIntersecting;
    if (entry.intersectionRatio >= .95 || entry.boundingClientRect.height > innerHeight) started = true;
    sync();
  }, { threshold: [0, .95] }).observe(wheel);
})();
