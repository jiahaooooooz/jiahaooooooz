"use strict";

(() => {
  const experiment = document.getElementById("glass-experiment");
  const stage = experiment.querySelector(".glass-stage");
  const bounds = experiment.querySelector(".glass-bounds");
  const panel = experiment.querySelector("form");
  const controls = panel.querySelector(".glass-controls");
  const scrollThumb = controls.querySelector(".glass-scroll-thumb");
  const inputs = [...panel.querySelectorAll("input")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let canvas = experiment.querySelector("canvas");
  let draw, layout, animation, lastTime;
  let inView = !window.IntersectionObserver;
  let elapsed = 0;
  // Six 60° hue transitions, independent of the ribbon's physics timestep.
  const hueCycle = 6 * 8000;
  let hueTime = 0;
  const shape = { width: 1, height: 1.8, borderRadius: .35 };
  const targetShape = { ...shape };
  const material = {};
  const velocity = { width: 0, height: 0, borderRadius: 0 };
  const hover = { x: 0, y: 0 };

  // A single damped string drives the ribbon in both renderers. Positions
  // span the canvas, including the part that continues behind the inspector.
  const segments = 64;
  const lift = new Float32Array(segments + 1);
  const speed = new Float32Array(segments + 1);
  let rippleLeft = 0;

  function settleRibbon() {
    rippleLeft = 0;
    lift.fill(0);
    speed.fill(0);
  }

  function pluck(event) {
    if (!layout) return;
    const rect = stage.getBoundingClientRect();
    const x = event.detail ? (event.clientX - rect.left) / rect.width : .5;
    const direction = event.detail && event.clientY < rect.top + rect.height / 2 ? 1 : -1;
    const kick = direction * (reduced.matches ? 5 : 12);
    const limit = reduced.matches ? .24 : 1;
    for (let i = 0; i <= segments; i++) {
      const d = (i / (segments * layout.stageFraction) - x) / .082;
      // A repeated tap only pulls through the remaining travel. Waves
      // already moving away from the contact keep their momentum.
      const target = kick * (1 - Math.max(0, direction * lift[i]) / limit);
      speed[i] += (target - speed[i]) * Math.exp(-.5 * d * d);
    }
    rippleLeft = reduced.matches ? .6 : 2;
    requestFrame();
  }

  function advanceRibbon(dt) {
    if (!rippleLeft) return;
    rippleLeft -= dt;
    if (rippleLeft <= 0) return settleRibbon();
    // Short substeps keep the wave stable even if rendering skips a frame.
    const steps = Math.max(1, Math.ceil(dt * 120));
    const step = dt / steps;
    const tension = (.74 * segments * layout.stageFraction) ** 2;
    const decay = Math.exp(-(reduced.matches ? 25 : 5.7) * step);
    const spring = reduced.matches ? 220 : 52;
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i <= segments; i++) {
        const left = lift[i - 1] ?? lift[i];
        const right = lift[i + 1] ?? lift[i];
        const force = tension * (left + right - 2 * lift[i]) - spring * lift[i];
        speed[i] = (speed[i] + force * step) * decay;
      }
      for (let i = 0; i <= segments; i++) lift[i] += speed[i] * step;
    }
  }

  function requestFrame() {
    if (draw && layout && !document.hidden && !animation) animation = requestAnimationFrame(render);
  }

  function readControls() {
    for (const input of inputs) {
      if (input.type === "color") material.color = input.value;
      else {
        const target = input.name in shape ? targetShape : material;
        target[input.name] = input.valueAsNumber;
        const position = (input.valueAsNumber - input.min) / (input.max - input.min);
        input.style.setProperty("--position", position);
        input.previousElementSibling.textContent = input.valueAsNumber.toFixed(2);
      }
    }
    requestFrame();
  }

  // The CSS box is the rest position, including in the scaled preview iframe.
  // Never use the window aspect ratio to infer either margin.
  function fit() {
    const area = experiment.getBoundingClientRect();
    if (!area.width || !area.height) {
      layout = lastTime = null;
      settleRibbon();
      return;
    }
    const preview = stage.getBoundingClientRect();
    const box = bounds.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio, 2, Math.sqrt(2600000 / (area.width * area.height)));
    const width = Math.round(area.width * scale);
    const height = Math.round(area.height * scale);
    layout = {
      width, height,
      stageFraction: preview.width / area.width,
      rippleHeight: Math.min(30, preview.width * .042, preview.height * .06) * scale,
      centerX: (box.x + box.width / 2 - area.x) * scale,
      centerY: (box.y + box.height / 2 - area.y) * scale,
      baseWidth: box.width * scale,
      baseHeight: box.height * scale,
      baseRadius: parseFloat(getComputedStyle(bounds).borderRadius) * scale
    };
    requestFrame();
  }

  // The backdrop follows the same slow hue cycle as the moving ribbon.
  function backdrop(hue) {
    const phase = (4.27 + hue * 3 / Math.PI) % 6;
    const rgb = [0, 4, 2].map(offset => {
      const distance = Math.abs((phase + offset) % 6 - 3);
      return 102 + Math.round(52 * Math.min(1, Math.max(0, distance - 1)));
    });
    return "#" + rgb.map(n => n.toString(16).padStart(2, "0")).join("");
  }

  function render(now) {
    animation = null;
    if (!layout || document.hidden) return;
    // Resize just before drawing. Resizing in the observer clears the last
    // frame after every paint while the user is dragging a window edge.
    if (canvas.width !== layout.width || canvas.height !== layout.height) {
      canvas.width = layout.width;
      canvas.height = layout.height;
    }
    const delta = lastTime ? now - lastTime : 0;
    const dt = Math.min(delta / 1000, .04);
    lastTime = now;
    if (!reduced.matches) {
      elapsed += dt;
      if (inView) hueTime = (hueTime + delta) % hueCycle;
    }
    advanceRibbon(dt);

    // Ease geometry changes with a damped spring. Lighting responds immediately.
    for (const key of Object.keys(shape)) {
      const delta = targetShape[key] - shape[key];
      velocity[key] = (velocity[key] + delta * 150 * dt) * Math.exp(-13 * dt);
      shape[key] += velocity[key] * dt;
      if (reduced.matches || (Math.abs(delta) < .0001 && Math.abs(velocity[key]) < .001)) {
        shape[key] = targetShape[key];
        velocity[key] = 0;
      }
    }
    const glassWidth = layout.baseWidth * shape.width;
    const glassHeight = layout.baseHeight * shape.height / 1.8;
    const radius = Math.min(layout.baseRadius * shape.borderRadius / .35, glassWidth / 2, glassHeight / 2);
    const hue = .13 + 2 * Math.PI * hueTime / hueCycle;
    draw({
      ...material, ...layout, glassWidth, glassHeight, radius, time: elapsed,
      hue, background: backdrop(hue), hover, lift: rippleLeft ? lift : null
    });
    if (canvas.hidden) canvas.hidden = false;
    if (inView && (!reduced.matches || rippleLeft)) requestFrame();
  }

  function updateScrollbar() {
    const { scrollTop, scrollHeight, clientHeight } = controls;
    const range = scrollHeight - clientHeight;
    controls.classList.toggle("has-above", scrollTop > 1);
    controls.classList.toggle("has-below", range - scrollTop > 1);
    scrollThumb.hidden = !clientHeight || range <= 1;
    if (scrollThumb.hidden) return;
    const height = Math.max(24, clientHeight * clientHeight / scrollHeight);
    const offset = (clientHeight - height) * Math.min(1, Math.max(0, scrollTop / range));
    scrollThumb.style.height = height + "px";
    scrollThumb.style.transform = "translateY(" + offset + "px)";
  }
  controls.addEventListener("scroll", updateScrollbar, { passive: true });
  new ResizeObserver(updateScrollbar).observe(controls);

  // Keep native wheel, touch and keyboard scrolling. Only the thumb handles drag.
  let drag;
  scrollThumb.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    const travel = controls.clientHeight - scrollThumb.getBoundingClientRect().height;
    if (travel <= 0) return;
    event.preventDefault();
    scrollThumb.setPointerCapture(event.pointerId);
    drag = { y: event.clientY, start: controls.scrollTop,
      scale: (controls.scrollHeight - controls.clientHeight) / travel };
  });
  scrollThumb.addEventListener("pointermove", event => {
    if (!drag || !scrollThumb.hasPointerCapture(event.pointerId)) return;
    controls.scrollTop = drag.start + (event.clientY - drag.y) * drag.scale;
  });
  scrollThumb.addEventListener("lostpointercapture", () => { drag = null; });
  panel.addEventListener("input", readControls);
  panel.addEventListener("reset", () => requestAnimationFrame(readControls));
  // Native button activation handles taps and keyboard input without
  // capturing scroll gestures or clicks on the separate inspector.
  stage.addEventListener("click", pluck);
  // React to the pointer by tilting the surface normal, keeping the silhouette
  // inside its frame. Leave vertical touch gestures to the browser.
  bounds.addEventListener("pointermove", event => {
    if (reduced.matches) return;
    const rect = bounds.getBoundingClientRect();
    hover.x = (event.clientX - rect.x) / rect.width - .5;
    hover.y = .5 - (event.clientY - rect.y) / rect.height;
  });
  bounds.addEventListener("pointerleave", () => { hover.x = hover.y = 0; });
  document.addEventListener("visibilitychange", () => {
    lastTime = null;
    requestFrame();
  });
  reduced.addEventListener("change", () => {
    lastTime = null;
    requestFrame();
  });
  const observer = new ResizeObserver(fit);
  observer.observe(experiment);
  observer.observe(bounds);
  // Paint the first frame in advance. Animate the ribbon once it is in view.
  if (window.IntersectionObserver) new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    lastTime = null;
    if (inView) requestFrame();
  }).observe(experiment);
  window.addEventListener("resize", fit);
  readControls();

  function start() {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    if (gl) {
      try {
        draw = createRenderer(gl);
        fit();
        return;
      } catch (error) {
        console.warn("Glass renderer:", error);
        const fresh = canvas.cloneNode(false);
        canvas.replaceWith(fresh);
        canvas = fresh;
      }
    }
    const script = document.createElement("script");
    script.src = "glass-fallback.js?v=2a3bf797";
    script.onload = () => {
      draw = window.createGlassFallback(canvas);
      fit();
    };
    document.head.append(script);
  }
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    cancelAnimationFrame(animation);
    draw = animation = lastTime = null;
  });
  canvas.addEventListener("webglcontextrestored", start);

  function createRenderer(gl) {
    // First pass: project a displaced, tilted sheet into a texture. Each row
    // of the mesh is one instanced triangle strip, sharing its edge with the next.
    const wave = program(`
      uniform vec2 resolution, center, focal;
      uniform float time, rippleHeight;
      uniform float lift[${segments + 1}];
      out float elevation, across;

      vec2 gradient(vec2 p) {
        float angle = 6.2831853 * fract(52.982 * fract(dot(p, vec2(.06711056, .00583715))));
        return vec2(cos(angle), sin(angle));
      }

      float noise(vec2 p) {
        vec2 cell = floor(p);
        vec2 f = fract(p);
        vec2 s = f * f * (3. - 2. * f);
        vec2 x = vec2(1., 0.);
        vec2 y = x.yx;
        float bottom = mix(dot(gradient(cell), f), dot(gradient(cell+x), f-x), s.x);
        float top = mix(dot(gradient(cell+y), f-y), dot(gradient(cell+1.), f-1.), s.x);
        return 1.65 * mix(bottom, top, s.y);
      }

      void main() {
        float column = float(gl_VertexID / 2) / 192.;
        float row = float(gl_InstanceID + gl_VertexID % 2) / 80.;
        float x = (column * resolution.x - center.x) * 5.4 / focal.x;
        float y = (row - .5) * 1.8;
        across = y;
        vec2 p = vec2(x, y) + vec2(4.3, .7);
        elevation = .7 * noise(p * .58 + time * vec2(.24, .16))
                  + .3 * noise(p * 1.16 + time * vec2(-.12, .28));
        float depth = 3.9 - .5 * y - .866 * elevation;
        vec2 pixel = center + focal * vec2(x, .866 * y - .43 * elevation) / depth;
        // Displace the sheet before the lens samples it, so the same
        // travelling fold is visible through the glass and at its sides.
        if (rippleHeight > 0.) {
          float pos = clamp(pixel.x / resolution.x, 0., 1.) * ${segments}.;
          int i = min(int(pos), ${segments - 1});
          float bend = mix(lift[i], lift[i + 1], pos - float(i));
          pixel.y += bend * rippleHeight * 3.9 / depth;
          elevation -= bend * .09;
        }
        gl_Position = vec4((2. * pixel / resolution - 1.) * depth, 0., depth);
      }`, `
      uniform float hue;
      in float elevation, across;
      out vec4 fragment;
      void main() {
        float h = clamp(.5 + .5 * elevation, 0., 1.);
        vec3 rgb = mix(vec3(.0437,.0252,.1221), vec3(.1413,.0844,.4020), smoothstep(0., .33, h));
        rgb = mix(rgb, vec3(.0578,.0232,.1144), smoothstep(.33, .66, h));
        rgb = mix(rgb, vec3(.1329,.0630,.3050), smoothstep(.66, 1., h));
        vec3 gray = vec3(dot(rgb, vec3(1./3.)));
        rgb = gray + cos(hue) * (rgb - gray) + sin(hue) * cross(vec3(.57735), rgb);
        // Square-root encoding gives the dark folds more precision in RGBA8.
        float edge = max(.0001, fwidth(across));
        float coverage = 1. - smoothstep(.85 - edge, .85 + edge, abs(across));
        fragment = vec4(sqrt(max(rgb, 0.) * (.3 + .7 * h)), 1.) * coverage;
      }`);

    // Second pass: give the rounded face an elliptical bevel and trace
    // transmitted rays back into the first pass for each colour channel.
    const lens = program(`
      void main() {
        vec2 corner = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
        gl_Position = vec4(corner, 0., 1.);
      }`, `
      uniform sampler2D ribbon;
      uniform vec2 resolution, center, halfSize, tilt, focal;
      uniform vec3 background, tint;
      uniform float radius, transmission, roughness, thickness, ior, dispersion, blur;
      out vec4 fragment;

      vec3 scene(vec2 pixel, vec3 base) {
        vec4 wave = texture(ribbon, pixel / resolution);
        return base * (1. - wave.a) + wave.rgb * wave.rgb / max(.001, wave.a);
      }

      vec3 transmitted(vec3 hit, vec3 normal, float index, float depth) {
        vec3 exitPoint = hit + refract(normalize(hit), normal, 1. / index) * depth;
        vec2 pixel = center + vec2(.4 * focal.x, 0.) - focal * exitPoint.xy / exitPoint.z;
        return scene(pixel, pow(background, vec3(2.2)));
      }

      float specular(vec3 n, vec3 view, vec3 light) {
        float gloss = 1. / (.00014 + .25 * roughness * roughness);
        float alignment = max(0., dot(n, normalize(view + normalize(light))));
        return pow(alignment, gloss) * gloss * .00052;
      }

      void main() {
        vec2 pixel = gl_FragCoord.xy;
        vec3 outside = scene(pixel, background);
        vec2 local = pixel - center;
        vec2 q = abs(local) - halfSize + radius;
        vec2 corner = max(q, 0.);
        float distance = length(corner) + min(max(q.x, q.y), 0.) - radius;
        if (distance >= .75) {
          fragment = vec4(outside, 1.);
          return;
        }
        vec2 outward = length(corner) > 0. ? normalize(corner) :
                       (q.x > q.y ? vec2(1., 0.) : vec2(0., 1.));
        float rim = max(2., .114 * min(halfSize.x, halfSize.y));
        float t = clamp(1. + distance / rim, 0., .9999);
        float slope = .15 * t * inversesqrt(1. - t * t);
        vec3 normal = normalize(vec3(tilt + sign(local) * outward * slope, 1.));
        vec3 hit = vec3(local / focal - vec2(.4, 0.), -1.) * 2.7;
        vec3 view = normalize(-hit);

        // Distribute paths across the material for anisotropic scattering.
        // A polished pane only needs one sample per channel.
        float spread = max(pow(roughness, .33), blur);
        int count = (spread > 0. || dispersion > .05) ? 10 : 1;
        float jitter = fract(52.982 * fract(dot(pixel, vec2(.06711, .00584))));
        vec3 light = vec3(0.);
        for (int i = 0; i < 10; i++) {
          if (i >= count) break;
          float fraction = (float(i) + (count == 1 ? .5 : jitter)) / float(count);
          float depth = thickness * (1. + spread * fraction);
          vec3 n = normal;
          if (roughness > 0.) {
            float angle = float(i) * 2.4 + 6.283 * jitter;
            vec2 scatter = 2. * roughness * roughness * sqrt(fraction) * vec2(cos(angle),sin(angle));
            n = normalize(n + vec3(scatter, 0.));
          }
          float shift = ior * dispersion * fraction;
          light.r += transmitted(hit, n, ior, depth).r;
          light.g += transmitted(hit, n, ior + shift, depth).g;
          light.b += transmitted(hit, n, ior + 2. * shift, depth).b;
        }
        float f0 = pow((ior - 1.) / (ior + 1.), 2.);
        float fresnel = f0 + (1. - f0) * pow(clamp(1. - dot(normal, view), 0., 1.), 5.);
        vec3 key = vec3(1., 1., 3.);
        vec3 fill = vec3(-4., -3., 3.);
        float diffuse = .19 + 1.27 * (max(dot(normal, normalize(key)), 0.) + max(dot(normal, normalize(fill)), 0.));
        vec3 linear = mix(vec3(diffuse), (1. - fresnel) * light / float(count), transmission);
        linear *= pow(tint, vec3(2.2)) * 2.;
        linear += f0 * 9. * (specular(normal, view, key) + specular(normal, view, fill));
        // Compress the highlights into the display range without clipping the rim.
        vec3 x = max(linear - .005, 0.);
        vec3 glass = x * inversesqrt(x*x + .15*x + .084);
        fragment = vec4(mix(glass, outside, smoothstep(-.75, .75, distance)), 1.);
      }`);

    function program(vertex, fragment) {
      const handle = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, "#version 300 es\nprecision highp float;\n" + source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(handle, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(handle);
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(handle));
      const uniforms = {};
      for (let i = 0; i < gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS); i++) {
        const { name } = gl.getActiveUniform(handle, i);
        uniforms[name] = gl.getUniformLocation(handle, name);
      }
      return { handle, ...uniforms };
    }

    const sheet = gl.createTexture();
    const target = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, sheet);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet, 0);
    let lastWidth, lastHeight;
    let tiltX = 0, tiltY = 0;

    function rgb(location, hex) {
      const value = parseInt(hex.slice(1), 16);
      gl.uniform3f(location, (value >> 16) / 255, (value >> 8 & 255) / 255, (value & 255) / 255);
    }

    return frame => {
      const { width, height, centerX, centerY, baseHeight, time, hue, hover } = frame;
      // Keep the same field of view across very wide, short previews.
      const focalY = baseHeight * 1.33;
      const focalX = Math.max(focalY, frame.baseWidth * 1.15);
      if (lastWidth !== width || lastHeight !== height) {
        gl.viewport(0, 0, width, height);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        lastWidth = width;
        lastHeight = height;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(wave.handle);
      gl.uniform2f(wave.resolution, width, height);
      gl.uniform2f(wave.center, centerX, height - centerY + baseHeight * .026);
      gl.uniform2f(wave.focal, focalX, focalY);
      gl.uniform1f(wave.time, time);
      gl.uniform1f(wave.rippleHeight, frame.lift ? frame.rippleHeight : 0);
      if (frame.lift) gl.uniform1fv(wave["lift[0]"], frame.lift);
      gl.uniform1f(wave.hue, hue);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 386, 80);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(lens.handle);
      gl.uniform2f(lens.resolution, width, height);
      gl.uniform2f(lens.center, centerX, height - centerY);
      gl.uniform2f(lens.halfSize, frame.glassWidth / 2, frame.glassHeight / 2);
      gl.uniform1f(lens.radius, frame.radius);
      gl.uniform2f(lens.focal, focalX, focalY);
      tiltX += (hover.x * .16 - tiltX) * .13;
      tiltY += (hover.y * .16 - tiltY) * .13;
      gl.uniform2f(lens.tilt, .025 * Math.sin(time / 2) + tiltX, .025 * Math.cos(time / 2) + tiltY);
      rgb(lens.background, frame.background);
      rgb(lens.tint, frame.color);
      gl.uniform1f(lens.transmission, frame.transmission);
      gl.uniform1f(lens.roughness, frame.roughness);
      gl.uniform1f(lens.thickness, frame.thickness);
      gl.uniform1f(lens.ior, frame.ior);
      gl.uniform1f(lens.dispersion, frame.chromaticAberration);
      gl.uniform1f(lens.blur, frame.anisotropicBlur);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }

  start();
})();
