(() => {
  "use strict";

  // A single clock per cover keeps sheets, cards and controls in sync, even
  // when changing the viewport or scrubbing through the end of a loop.
  const origin = location.protocol === "file:" ? "*" : location.origin;
  const preview = document.documentElement.dataset.coverPreview === "true";
  const travel = [.38, .32];
  const easingCSS = curve => curve ? `cubic-bezier(${curve[0]}, 0, ${curve[1]}, 1)` : "linear";
  const glide = easingCSS(travel);

  function element(parent, className, tag = "div") {
    const node = document.createElement(tag);
    node.className = className;
    if (tag === "img") {
      node.alt = "";
      node.fetchPriority = "high";
    }
    node.setAttribute("aria-hidden", "true");
    parent.append(node);
    return node;
  }

  function place(node, x, y, width, height, baseWidth, baseHeight) {
    Object.assign(node.style, {
      left: x / baseWidth * 100 + "%", top: y / baseHeight * 100 + "%",
      width: width / baseWidth * 100 + "%", height: height / baseHeight * 100 + "%"
    });
  }

  // Projected centers and print sizes on the 1920 × 984 board.
  const planeSources = {
    components: ["assets/insta360/cover-layers/components.avif?v=de4a3e3f",
      "assets/insta360/cover-layers/components.webp?v=5c390573"],
    connect: ["assets/insta360/cover-layers/connect.avif?v=a6549368",
      "assets/insta360/cover-layers/connect.webp?v=6967d2af"],
    controls: ["assets/insta360/cover-layers/controls.avif?v=af32e62c",
      "assets/insta360/cover-layers/controls.webp?v=015a6c9c"],
    devices: ["assets/insta360/cover-layers/devices.avif?v=83d9ed51",
      "assets/insta360/cover-layers/devices.webp?v=bd24016e"],
    icons: ["assets/insta360/cover-layers/icons.avif?v=87aea27d",
      "assets/insta360/cover-layers/icons.webp?v=84766ffa"],
    remote: ["assets/insta360/cover-layers/remote.avif?v=6fe81ede",
      "assets/insta360/cover-layers/remote.webp?v=85904d3e"],
    requests: ["assets/insta360/cover-layers/requests.avif?v=e48bb52a",
      "assets/insta360/cover-layers/requests.webp?v=b02355c9"],
    settings: ["assets/insta360/cover-layers/settings.avif?v=eb905a4f",
      "assets/insta360/cover-layers/settings.webp?v=cd37f9e0"]
  };
  const planes = [
    ["controls", 135.25, 808.53, 423.484],
    ["settings", 898.86, 27.51, 423.484],
    ["controls", -16.79, 37.58, 211.742],
    ["remote", 1426.25, 262.22, 317.613],
    ["devices", 1136.17, 1015.36, 317.613],
    ["requests", 916.38, 436.1, 1609.24],
    ["icons", 350.17, 347.3, 529.355],
    ["connect", 1423.78, 480.58, 741.097],
    ["components", 1106.97, 686, 423.484]
  ];

  // The camera's CSS curves all have horizontal tangents at both ends.
  // Invert the time coordinate to evaluate the same curve on a canvas.
  function cameraProgress(x, curve) {
    if (!curve || x <= 0 || x >= 1) return x;
    const [x1, x2] = curve;
    let lo = 0, hi = 1;
    for (let i = 0; i < 18; i++) {
      const t = (lo + hi) / 2, u = 1 - t;
      if (t * (3 * u * (u * x1 + t * x2) + t * t) < x) lo = t;
      else hi = t;
    }
    const t = (lo + hi) / 2;
    return t * t * (3 - 2 * t);
  }

  // Safari can expose a strip of the static poster when a moving, tiled
  // image crosses the screen edge. Keep the surface stationary and opaque,
  // and draw the entire visible crop in one pass, without clearing it first.
  function phoneBoard(scene, canvas, path) {
    const context = canvas.getContext("2d", {alpha: false});
    if (!context) throw new Error("No canvas for the Insta360 cover");
    const poster = scene.cover.querySelector("img.cover-photo");
    let image = poster;
    // Motion may be enabled after the portrait-only static image loaded.
    if (image?.src !== new URL(scene.cover.dataset.full, document.baseURI).href) {
      image = new Image();
      image.fetchPriority = "high";
      image.srcset = scene.cover.dataset.board;
      image.src = scene.cover.dataset.full;
    }
    scene.images = [image];
    scene.poster = poster;
    scene.tracks.push([canvas, []]);
    let frames, cropWidth, cropHeight, hold, request, lost = false;

    function paint() {
      if (scene !== active || lost) return;
      const time = scene.animations[0].currentTime % scene.duration / scene.duration;
      const i = frames.findIndex(frame => frame.offset > time);
      const a = frames[i - 1], b = frames[i];
      // The short hold before each push needs only one draw.
      if (a !== hold) {
        const t = cameraProgress((time - a.offset) / (b.offset - a.offset), a.curve);
        const zoom = a.zoom + (b.zoom - a.zoom) * t;
        const w = cropWidth / zoom, h = cropHeight / zoom;
        const x = image.naturalWidth * (.5 - (a.x + (b.x - a.x) * t) / zoom) - w / 2;
        const y = image.naturalHeight * (.5 - (a.y + (b.y - a.y) * t) / zoom) - h / 2;
        context.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
        hold = a.x === b.x && a.y === b.y && a.zoom === b.zoom ? a : null;
      }
      if (scene.playing && !document.hidden) request = requestAnimationFrame(paint);
    }

    function resize() {
      cancelAnimationFrame(request);
      if (scene !== active || !scene.duration || lost) return;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      // Keep the full 3× phone image and bound the backing store on larger screens.
      const density = Math.min(devicePixelRatio, Math.sqrt(3600000 / (width * height)));
      const w = Math.round(width * density), h = Math.round(height * density);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      cropWidth = width / scale;
      cropHeight = height / scale;
      frames = path();
      paint();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    scene.sync = scene.reframe = resize;
    canvas.addEventListener("contextlost", () => {
      if (scene !== active) return;
      lost = true;
      cancelAnimationFrame(request);
      canvas.style.visibility = "hidden";
      if (poster) poster.style.visibility = "";
    });
    canvas.addEventListener("contextrestored", () => {
      if (scene !== active) return;
      lost = false;
      resize();
      canvas.style.visibility = "";
      if (poster) poster.style.visibility = "hidden";
    });
    scene.dispose = () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      canvas.width = 0;
    };
  }

  function focusBoard(scene, sheet, phone) {
    // Aim at the detail within each print. In portrait the long board is
    // already tightly cropped. Pan further and zoom less to keep the subject.
    // Conference screen, component library, camera icons.
    const wide = [[1312, 382, 1.93], [974, 682, 2.05], [411, 343, 2.06]];
    const tall = [[1345, 468, 1.32], [958, 724, 1.56], [381, 428, 1.39]];
    scene.steps = wide.length;
    scene.interval = 3100;
    const push = [.6, .19], pull = [.65, .24];
    const stage = sheet.parentElement;
    function path() {
      const [shots, pan] = portrait.matches ? [tall, .85] : [wide, .48];
      const frames = [];
      // The mobile print has no artwork outside its edges. Constrain the
      // endpoints in board space so interpolated shots also cover the stage.
      const width = stage.clientWidth, height = stage.clientHeight;
      const scale = Math.max(width / 1920, height / 984);
      function offset(delta, zoom, span, viewport) {
        const target = delta * zoom;
        if (!phone || !scale) return target / span;
        const limit = Math.max(0, (span * zoom - (viewport + 2) / scale) / 2);
        return Math.max(-limit, Math.min(limit, target)) / span;
      }
      function camera(beat, x, y, zoom, curve = travel) {
        const tx = offset(960 - x, zoom, 1920, width);
        const ty = offset(492 - y, zoom, 984, height);
        const at = beat / scene.steps;
        frames.push(phone ? {offset: at, x: tx, y: ty, zoom, curve} :
          {offset: at, easing: easingCSS(curve),
            transform: `translate3d(${tx * 100}%, ${ty * 100}%, 0) scale(${zoom})`});
      }
      camera(0, 960, 492, 1);
      shots.forEach(([x, y, zoom], i) => {
        const wideX = 960 + (x - 960) * pan;
        const wideY = 492 + (y - 492) * .37;
        // Pan in the wide shot, push in, coast, then pull back before moving on.
        camera(i + .19, wideX, wideY, 1.08);
        camera(i + .24, wideX, wideY, 1.08, push);
        camera(i + .38, x, y, zoom, null);
        camera(i + .72, x, y, zoom * 1.035, pull);
        camera(i + .86, wideX, wideY, 1.08);
      });
      camera(scene.steps, 960, 492, 1);
      return frames;
    }
    if (phone) return phoneBoard(scene, sheet, path);
    scene.tracks.push([sheet, path]);
    // A single lens falloff can move the eye to the subject without a
    // second full-size composited layer on every print.
    const focus = element(sheet.parentNode, "focus-falloff");
    const tones = [{opacity: 0, offset: 0}];
    for (let i = 0; i < scene.steps; i++) {
      const at = t => (i + t) / scene.steps;
      tones.push({offset: at(.24), opacity: 0, easing: easingCSS(push)},
        {offset: at(.38), opacity: 1}, {offset: at(.72), opacity: 1, easing: easingCSS(pull)},
        {offset: at(.86), opacity: 0});
    }
    // Hold the wide shot clear. An implicit last keyframe would fade back
    // to the element's default opacity of 1 just before the loop restarts.
    tones.push({offset: 1, opacity: 0});
    scene.tracks.push([focus, tones]);
  }

  function insta360(scene) {
    const stage = scene.layer(scene.cover, "motion-art motion-planes");
    const phone = document.documentElement.classList.contains("is-phone");
    const sheet = phone ? element(stage, "board-frame", "canvas") : element(stage, "sheet");
    if (!phone) {
      for (const [name, x, y, w] of planes) {
        const h = name === "requests" ? 586.571 : w;
        const panel = element(sheet, "panel " + name);
        place(panel, x - w / 2, y - h / 2, w, h, 1920, 984);
        const print = element(panel, "print");
        const image = element(print, "", "img");
        [image.srcset, image.src] = planeSources[name];
      }
    }
    focusBoard(scene, sheet, phone);
  }

  // Preserve the opening frame and both rear cards from Figma 207:5748.
  // Each handoff leaves four distinct portraits on screen.
  const swipeSources = {
    beach: ["assets/match/swipe/beach-480.avif?v=b200fcae 480w, assets/match/swipe/beach.avif?v=a573a01d 640w",
      "assets/match/swipe/beach.webp?v=cac6ba19"],
    cap: ["assets/match/swipe/cap-480.avif?v=9479dae0 480w, assets/match/swipe/cap.avif?v=daf2973e 610w",
      "assets/match/swipe/cap.webp?v=4df31aac"],
    glasses: ["assets/match/swipe/glasses-600.avif?v=2eff28cd 600w, assets/match/swipe/glasses.avif?v=e124e1b2 720w",
      "assets/match/swipe/glasses.webp?v=787106d2"],
    headphones: ["assets/match/swipe/headphones-480.avif?v=25307da1 480w, assets/match/swipe/headphones.avif?v=d61c45a7 640w",
      "assets/match/swipe/headphones.webp?v=e4626e79"],
    pink: ["assets/match/swipe/pink-600.avif?v=8e80eb6b 600w, assets/match/swipe/pink.avif?v=47b08187 720w",
      "assets/match/swipe/pink.webp?v=f069731d"],
    street: ["assets/match/swipe/street-480.avif?v=44f5bf80 480w, assets/match/swipe/street.avif?v=56d011d3 640w",
      "assets/match/swipe/street.webp?v=0971460c"]
  };
  const decks = [
    ["headphones", "beach", "cap"], ["cap", "glasses", "pink"],
    ["beach", "headphones", "street"], ["street", "pink", "glasses"]
  ];

  // One centered SVG inside each disc. Only the parent is animated.
  function swipeAction(screen, vertical, like) {
    const button = element(screen, "swipe-action");
    const cx = vertical ? 215 : like ? 257 : 173;
    const cy = vertical && !like ? 108 : 800.5;
    button.style.left = cx / 430 * 100 + "%";
    button.style.top = cy / 932 * 100 + "%";
    // Grow outward by 6 design pixels at full scale so adjacent discs stay distinct.
    if (!vertical) button.style.transformOrigin = like ? "36% center" : "64% center";
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "4 4 56 56");
    icon.innerHTML = like
      ? '<path fill="#f33c90" d="M32 22.8C29.8 20.6 27.9 19.5 25.5 19.5C20.7 19.5 17 23.3 17 28.1C17 32.2 19.3 34.6 22.3 37.2L29.5 43.4Q30.8 44.5 32 44.5T34.5 43.4L41.7 37.2C44.7 34.6 47 32.2 47 28.1C47 23.3 43.3 19.5 38.5 19.5C36.1 19.5 34.2 20.6 32 22.8Z"/>'
      : '<path stroke="#aab5cc" stroke-width="7.6" stroke-linecap="round" d="M24 24l16 16M40 24L24 40"/>';
    button.append(icon);
    return button;
  }

  function swipePhone(scene, strip, index) {
    const pair = index % 2;
    const vertical = index >= 2, stacked = pair === 1;
    const screen = element(strip, "swipe-screen");
    place(screen, index * 520 + 25, 22, 430, 932, 2040, 976);
    const lane = element(screen, vertical ? "swipe-window vertical" : "swipe-window");
    const top = stacked ? 148 : 108, height = 800.5 - top;
    const cards = decks[index].map(asset => {
      const card = element(lane, "swipe-card");
      const image = element(card, "", "img");
      const widePhoto = asset === "pink" || asset === "glasses";
      if (widePhoto) image.style.objectPosition = "center top";
      image.sizes = widePhoto ? "(max-width: 540px) min(24vmax, 200px), 24vw"
        : "(max-width: 540px) min(18vmax, 160px), 18vw";
      [image.srcset, image.src] = swipeSources[asset];
      if (stacked) element(card, "swipe-shade");
      place(card, 8, top, 414, height, 430, 932);
      return card;
    });
    const buttons = [false, true].map(like => swipeAction(screen, vertical, like));

    const front = {transform: "none", zIndex: 3, opacity: 1};
    const rear = {transform: `translateY(${-4000 / height}%)`, zIndex: 2, opacity: 1};
    const parked = {transform: "none", zIndex: 1, opacity: 0};
    const states = [front, stacked ? rear : parked, parked];
    const frames = new Map();
    function key(target, offset, state, easing = "linear") {
      if (!frames.has(target)) frames.set(target, []);
      frames.get(target).push({offset, ...state, easing});
    }
    cards.forEach((card, i) => {
      key(card, 0, states[i]);
      if (stacked) key(card.lastElementChild, 0, {opacity: i === 1 ? 1 : 0});
    });
    for (const button of buttons) key(button, 0, {transform: "none"});

    // Phones 1 + 3 go first, then 2 + 4. The pair shares both the
    // gesture and its button. Each pair reverses on its next turn.
    for (let turn = 0; turn < scene.steps / 2; turn++) {
      const at = t => (turn * 2 + pair + t) / scene.steps;
      const sign = turn % 2 === pair ? -1 : 1;
      const move = (distance, tilt) => vertical
        ? `translate(${tilt * .45}%, ${sign * distance}%) rotate(${sign * tilt * .42}deg)`
        : `translate(${sign * distance}%, ${-tilt * .48}%) rotate(${-sign * tilt}deg)`;
      const out = cards[turn % 3], next = cards[(turn + 1) % 3], last = cards[(turn + 2) % 3];

      // The finger pulls, hesitates briefly, then releases. Finish outside
      // the screen before moving the discarded card to the back of the deck.
      key(out, at(.13), front, "cubic-bezier(.38,0,.23,1)");
      key(out, at(.39), {...front, transform: move(30, 6.5)}, "ease-in");
      key(out, at(.46), {...front, transform: move(34, 7.5)}, "cubic-bezier(.36,.06,.62,.94)");
      key(out, at(.69), {...front, transform: move(137, 13)}, "step-end");
      key(out, at(.7), parked);

      if (stacked) {
        // Attach the translucent lip to its card, including its corners.
        key(next.lastElementChild, at(.13), {opacity: 1}, glide);
        key(next.lastElementChild, at(.34), {opacity: 0});
        key(last.lastElementChild, at(.45), {opacity: 0}, glide);
        key(last.lastElementChild, at(.72), {opacity: 1});
        key(next, at(.4), rear, glide);
        key(next, at(.75), {...front, zIndex: 2}, "step-end");
        key(next, at(.76), front);
        key(last, at(.45), parked, glide);
        key(last, at(.75), {...rear, zIndex: 1}, "step-end");
        key(last, at(.76), rear);
      } else {
        // Flat layout: draw the incoming card from the opposite edge,
        // leaving the white screen visible between adjacent cards.
        const enter = distance => ({...front, zIndex: 2, transform: move(distance, 0)});
        key(next, at(.13), parked, "step-end");
        key(next, at(.14), enter(-110), "cubic-bezier(.38,0,.23,1)");
        key(next, at(.39), enter(-80), "ease-in");
        key(next, at(.46), enter(-76), "cubic-bezier(.38,.05,.3,1)");
        key(next, at(.73), enter(0), "step-end");
        key(next, at(.74), front);
      }

      // Follow the pull, then settle as the card flies out.
      const button = buttons[sign > 0 ? 1 : 0];
      key(button, at(.13), {transform: "none"}, glide);
      key(button, at(.39), {transform: "scale(1.7)"}, "ease-out");
      key(button, at(.51), {transform: "scale(1.65)"}, glide);
      key(button, at(.78), {transform: "none"});
    }
    for (const [node, keys] of frames) {
      keys.push({...keys[0], offset: 1});
      scene.tracks.push([node, keys]);
    }
  }

  function match(scene) {
    const frame = scene.cover.querySelector(".cover-frame");
    scene.images = [frame.querySelector(".cover-photo")];
    const stage = scene.layer(frame, "motion-art motion-phones");
    const strip = element(element(stage, "sheet"), "strip");
    place(strip, 149, 127, 1525.82, 730, 1824, 984);
    // Six swipes per pair return the three-card decks and gestures to start.
    scene.steps = 12;
    scene.interval = 1550;
    for (let i = 0; i < decks.length; i++) swipePhone(scene, strip, i);
  }

  // Share the editor's source pixels. A cover does not need the editor or
  // its 3D renderer to show the flat reverse side of a card.
  let pixelSource;
  function loadPixels(src) {
    if (window.PixelArtworks) return window.PixelArtworks;
    return pixelSource ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.fetchPriority = "high";
      script.src = src;
      script.onload = () => resolve(window.PixelArtworks);
      script.onerror = () => { pixelSource = null; reject(new Error("Pixel artwork unavailable")); };
      document.head.append(script);
    });
  }

  function pixelPrint(face, {size, pixels}) {
    const canvas = element(face, "", "canvas");
    const unit = 32;
    canvas.width = canvas.height = size * unit;
    const ctx = canvas.getContext("2d");
    pixels.forEach((color, i) => {
      if (!color) return;
      ctx.fillStyle = color;
      ctx.fillRect(i % size * unit, Math.floor(i / size) * unit, unit, unit);
    });
  }

  // Closed-form angular spring response. Sample once, then let the browser
  // interpolate on the compositor, including on 120 Hz displays and seeks.
  function springTurn(t) {
    const omega = 13, damping = .69;
    const decay = omega * damping;
    const frequency = omega * Math.sqrt(1 - damping ** 2);
    return 1 - Math.exp(-decay * t) * (Math.cos(frequency * t)
      + decay / frequency * Math.sin(frequency * t));
  }

  function turnFrames(scene, column) {
    // Time offsets in screen order. Sweep across the deck, then fan out
    // from the dinosaur and collect the cards back towards the center.
    const ranks = [[4, 3, 2, 1, 0], [0, 1, 2, 3, 4], [2, 1, 0, 1, 2], [0, 1, 2, 1, 0]];
    const frames = [];
    ranks.forEach((rank, beat) => {
      const horizontal = beat >= 2;
      const returning = beat % 2 === 1;
      const delay = 800 + rank[column] * (horizontal ? 205 : 140);
      const pose = (ms, progress, easing = "linear") => {
        const offset = (beat + ms / scene.interval) / scene.steps;
        const angle = (returning ? 1 - progress : progress) * 180;
        const bank = (column - 2) * 3 * Math.sin(Math.PI * progress);
        const x = horizontal ? bank : angle, y = horizontal ? -angle : bank;
        frames.push({offset, easing, transform: `rotateX(${x.toFixed(3)}deg) rotateY(${y.toFixed(3)}deg)`});
      };
      pose(0, 0);
      pose(delay, 0, glide);
      for (let i = 0; i < 45; i++) {
        pose(delay + 130 + i * 1000 / 60, 1.035 * springTurn(i / 60) - .035);
      }
      pose(delay + 880, 1);
    });
    frames.push({...frames[0], offset: 1});
    return frames;
  }

  async function tools(scene) {
    const art = scene.cover.querySelector(".pixel-cards");
    const sources = Array.from(art.children);
    // Reuse the decoded poster. Starting five more image requests while
    // the originals are in flight can queue the flip behind all the fonts.
    const [prints] = await Promise.all([
      loadPixels(scene.cover.dataset.motionPreload),
      ...sources.map(projects.decodeImage)
    ]);
    if (scene !== active) return;
    // The CSS stacking order is different from the order across the screen.
    const row = ["burger", "earth", "dino", "alien", "jelly"]
      .map(name => art.querySelector(".pixel-" + name));
    scene.steps = 4;
    scene.interval = 2800;
    scene.poster = art;
    scene.dispose = () => art.append(...sources);
    const deck = scene.layer(scene.cover, "cover-photo pixel-cards pixel-flips is-ready");
    for (const source of sources) {
      const slot = element(deck, source.className + " pixel-slot");
      const rotor = element(slot, "flip-rotor");
      element(rotor, "flip-face").append(source);
      const back = element(rotor, "flip-face flip-back");
      pixelPrint(back, prints.find(item => source.classList.contains("pixel-" + item.id)));
      scene.tracks.push([rotor, turnFrames(scene, row.indexOf(source))]);
      // Switch the reverse print's axis only when it faces away from us.
      scene.tracks.push([back, [
        {offset: 0, transform: "rotateX(180deg)", easing: "step-end"},
        {offset: .5, transform: "rotateY(180deg)", easing: "step-end"},
        {offset: 1, transform: "rotateX(180deg)"}
      ]]);
    }
  }

  // Lazy renderers share the same clock, preview controls and lifetime.
  function renderer(name) {
    let ready;
    return async scene => {
      ready ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.fetchPriority = "high";
        script.src = scene.cover.dataset.motionScript;
        script.onload = resolve;
        script.onerror = () => { ready = null; reject(new Error(name + " unavailable")); };
        document.head.append(script);
      });
      await ready;
      if (active === scene) return window[name](scene);
    };
  }

  const build = {
    insta360, "liquid-glass": renderer("buildGlassCover"), match, tools,
    kuaishou: renderer("buildKuaishouCover")
  };
  const portrait = matchMedia("(max-width: 540px) and (max-aspect-ratio: 3/4)");
  let active;
  let timer;

  function send(error = false) {
    if (!preview || !active) return;
    const {project, variant, duration, animations} = active;
    const elapsed = duration ? animations[0].currentTime % duration : 0;
    window.parent.postMessage({type: "cover-status", project, variant, elapsed, duration, error}, origin);
  }

  function sync(position) {
    clearInterval(timer);
    if (!active?.duration) return;
    const run = active.playing && !document.hidden;
    // Independent play() calls can start composited and painted layers a frame
    // apart. Anchor the entire cover to one instant, including after a seek.
    const now = document.timeline.currentTime;
    const time = position ?? active.animations[0].currentTime ?? 0;
    for (const track of active.animations) {
      if (run && now != null) {
        track.startTime = now - time;
      } else {
        track.pause();
        track.currentTime = time;
        if (run) track.play();
      }
    }
    active.sync?.();
    send();
    if (preview && run) timer = setInterval(send, 80);
  }

  function dispose() {
    clearInterval(timer);
    if (!active) return;
    active.dispose?.();
    for (const track of active.animations) track.cancel();
    for (const layer of active.layers) layer.remove();
    if (active.poster) active.poster.style.visibility = "";
    active = null;
  }

  async function start({project, variant, playing}) {
    dispose();
    const cover = document.querySelector(".project-cover:not([hidden])");
    if (!cover || cover.dataset.route !== "#work/" + project) return;
    const scene = active = {
      project, cover, variant, playing,
      layers: [], tracks: [], animations: [], duration: 0,
      layer(parent, name) {
        const layer = element(parent, name);
        layer.style.visibility = "hidden";
        this.layers.push(layer);
        return layer;
      }
    };
    if (variant === "still") return send();
    try {
      await build[project](scene);
      if (scene !== active) return;
      const images = scene.layers.flatMap(layer => Array.from(layer.querySelectorAll("img")));
      if (scene.images) images.push(...scene.images);
      await Promise.all(images.map(projects.decodeImage));
      if (scene !== active) return;
      const duration = scene.steps * scene.interval;
      for (const [node, frames] of scene.tracks) {
        const responsive = typeof frames === "function";
        const track = node.animate(responsive ? frames() : frames, {duration, iterations: Infinity});
        // Reframe in place if browser chrome or rotation changes the aspect ratio.
        if (responsive) scene.reframe = () => track.effect.setKeyframes(frames());
        track.pause();
        track.currentTime = 0;
        scene.animations.push(track);
      }
      scene.tracks.length = 0;
      scene.duration = duration;
      if (scene.poster) scene.poster.style.visibility = "hidden";
      // Reveal the decoded first frame at full opacity before the camera moves.
      // A crossfade here leaves the stationary poster behind the moving board.
      for (const layer of scene.layers) layer.style.visibility = "";
      sync();
    } catch (error) {
      if (scene !== active) return;
      console.error(error);
      send(true);
      dispose();
      return false;
    }
  }

  // The content scrolls over a live cover, including in the iPhone scroll pane.
  document.addEventListener("visibilitychange", () => sync());
  portrait.addEventListener("change", () => active?.reframe?.());

  if (!preview) {
    window.showCoverMotion = route => {
      const project = route?.split("/")[1];
      if (!Object.hasOwn(build, project) || !playCovers()) return dispose();
      if (active?.project !== project) {
        return start({project, playing: true});
      }
    };
    return;
  }

  window.addEventListener("message", event => {
    if (event.source !== window.parent || (origin !== "*" && event.origin !== origin)) return;
    const data = event.data;
    if (data?.type !== "cover-command" || !Object.hasOwn(build, data.project) ||
        !["still", "a", "b"].includes(data.variant)) return;
    // Use the site's own router, which notifies the parent once the new
    // cover is ready. This also returns from a visit to Work or About.
    const route = "#work/" + data.project;
    if (location.hash !== route) {
      location.replace(route);
      return;
    }
    if (data.restart || active?.project !== data.project || active.variant !== data.variant) {
      if (data.restart && window.scrollY) window.scrollTo(0, 0);
      start(data);
      return;
    }
    active.playing = data.playing;
    if (!active.duration) return;
    const {duration, interval, animations} = active;
    if (data.next || Number.isFinite(data.position)) {
      const stop = active.stop ?? (active.project === "tools" ? .47 : active.project === "match" ? .44 : .52);
      const t = data.next ? (Math.floor(animations[0].currentTime / interval + 1.001 - stop) + stop) * interval
        : Math.min(duration - 1, Math.max(0, data.position * duration));
      return sync(t % duration);
    }
    sync();
  });
  window.addEventListener("hashchange", dispose);
})();
