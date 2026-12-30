"use strict";

(() => {
  const cover = document.getElementById("glass-cover");
  const art = cover.querySelector(".glass-art");
  const title = art.querySelector("img");
  const picture = art.querySelector("picture");
  const mix = (a, b, t) => a + (b - a) * t;
  const easeToEdges = (offset, room, softness) =>
    .5 * (Math.hypot(room + offset, softness) - Math.hypot(room - offset, softness));
  let canvas = art.querySelector("canvas");
  let layout, renderer, request, clock;

  // Width is foreshortened as a pane turns between its four slots.
  const panes = [
    { w: .395, h: .395, radius: .395, angle: .46, yaw: .87, tint: [ .95, .89, .97 ], frost: .21, prism: .12, depth: .19 },
    { w: .14, h: .14, radius: .14, angle: -.62, yaw: -.98, tint: [ .89, .92, .91 ], frost: 0, prism: .10, depth: .32 },
    { w: .306, h: .696, radius: .306, angle: .09, yaw: -.71, tint: [ .90, .92, .91 ], frost: .16, prism: .09, depth: .235 },
    { w: .28, h: .23, radius: .19, angle: .31, yaw: .57, tint: [ .93, .90, .94 ], frost: .014, prism: .14, depth: .25 }
  ];
  const clear = { tint: [ .941, .941, .941 ], frost: 0, prism: .0065 };

  // A single Web Animations clock controls all six panes. Page scrolling,
  // tapping and mouse position never change the phase of the loop.
  const interval = 4000;
  const breathAmount = .06;
  // Offsets in ms from the shared beat, in pane order. Lighter pieces
  // lead, the capsule follows; all four take the same time to travel.
  const stagger = [80, -240, 240, -80];
  let lap, passes;

  // Visit all four edges in a different order each lap. Any pane left
  // out gets a second spot on a separate beat. At most two cross at once.
  function planPasses() {
    const pick = list => list.splice(Math.floor(Math.random() * list.length), 1)[0];
    const edges = [0, 1, 2, 3];
    const beats = edges.slice();
    const order = beats.map(() => pick(edges));
    // A clockwise order would send the same pane out on all four beats.
    if (order.every((edge, i) => edge === (order[0] + i) % 4)) {
      [order[1], order[2]] = [order[2], order[1]];
    }
    const exits = order.map((edge, beat) => [(edge - beat + 4) % 4]);
    for (let i = 0; i < panes.length; i++) {
      if (!exits.some(pair => pair.includes(i))) exits[pick(beats)].push(i);
    }
    // Rotating the beats preserves coverage and varies the opening group.
    if (passes) {
      const first = exits.findIndex(pair => pair.some(i => !passes[0][i].outside));
      exits.push(...exits.splice(0, first));
    }
    return exits.map(pair => panes.map((_, i) => ({
      outside: pair.includes(i),
      amount: Math.random(),
      bias: (Math.random() - .5) * .24
    })));
  }

  const observer = new ResizeObserver(resize);
  window.buildGlassCover = scene => {
    scene.steps = panes.length;
    scene.interval = interval;
    scene.tracks.push([art, []]);
    scene.sync = () => {
      clock = scene.animations[0];
      schedule();
    };
    scene.dispose = () => {
      cancelAnimationFrame(request);
      request = clock = layout = null;
      observer.disconnect();
      title.removeEventListener("load", resize);
      canvas.hidden = true;
    };
    title.addEventListener("load", resize);
    observer.observe(art);
    observer.observe(title);
    resize();
  };

  function schedule() {
    if (!request && clock && layout && !document.hidden && !cover.hidden) {
      request = requestAnimationFrame(paint);
    }
  }

  function resize() {
    const rect = art.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      layout = null;
      return;
    }
    if (!title.complete || !title.naturalWidth) return;
    const wide = title.naturalWidth > title.naturalHeight;
    const inset = picture.offsetTop;
    const w = rect.width, h = rect.height - inset;
    const word = title.getBoundingClientRect();
    // Glass can pass behind the navigation and Safari's floating toolbar.
    // Only the visible viewport sets the lens centre and scale.
    const paintHeight = inset + picture.getBoundingClientRect().height;
    const scale = Math.min(devicePixelRatio, 2.5, Math.sqrt(3500000 / (w * paintHeight)));
    const width = Math.round(w * scale), height = Math.round(paintHeight * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const y = rect.height / 2;
    const r = wide ? Math.min(w * .149, h * .286) : Math.min(w * .309, h * .174);
    const radius = .91 * r; // 70% of the original 1.3r, before breathing.
    const phone = !wide && (w <= 540 || document.documentElement.classList.contains("is-phone"));
    const above = y - inset - radius, below = y - radius;
    // The turning capsule sweeps 70% of the lens's mean footprint.
    // Size it on resize so it doesn't pulse in sync with the lens.
    const capsuleReach = radius * (1 + breathAmount / 2) * Math.sqrt(.70);
    layout = {
      w, h, paintHeight, wide, phone, scale, capsuleReach,
      x: w / 2, y, r, radius,
      word: [word.left - rect.left, word.top - rect.top, word.width, word.height],
      slots: phone ? [[.30*w, inset + .675*above], [w - .87*r, inset + .49*above],
        [.88*w, rect.height - .455*below], [.13*w, rect.height - .45*below]]
        : [[Math.min(.30*w, Math.max(.2*w, 126 + .57*r)), inset + .237*h], [.806*w, inset + .203*h],
          [.855*w, inset + .804*h], [.207*w, inset + .745*h]]
    };
    if (!renderer) renderer = start();
    try {
      renderer.prepare(layout);
    } catch {
      // Keep the loop running even if the browser rejects the SVG texture.
      renderer = fallback();
    }
    schedule();
  }

  // Orbit counterclockwise against the four outer panes. Keep the same
  // ±12% speed variation and continuous motion through their pauses.
  function satellite(phase, pulse, size) {
    const { x, y, r, phone } = layout;
    const disc = panes[1];
    const rx = disc.w * (size * 1.44);
    const orbit = -Math.PI / 4 - phase + .03 * Math.sin(pulse);
    const bank = phone ? -.68 : -.42;
    const c = Math.cos(bank), s = Math.sin(bank);
    const z = Math.sin(orbit);
    const along = 1.63 * r * Math.cos(orbit), across = .59 * r * z;
    const wobble = 3 * phase + 1.52;
    const yaw = Math.abs(disc.yaw + .18 * Math.cos(wobble));
    const depth = disc.depth * rx;
    return {
      ...disc, rx, ry: rx, round: rx, behind: z < 0,
      x: x + along*c - across*s, y: y + along*s + across*c,
      angle: disc.angle + orbit + .085 * Math.sin(wobble),
      depth, wall: depth * Math.tan(yaw), squeeze: Math.cos(yaw),
      tilt: [Math.sin(yaw), .16 * Math.cos(wobble)]
    };
  }

  function paint() {
    request = null;
    if (!clock || !layout || document.hidden || cover.hidden) return;
    // Four evenly spaced exchanges per cycle. All idle rotations use whole
    // frequencies so that the last frame leads into the first without a jump.
    const elapsed = clock.currentTime || 0;
    const step = elapsed / interval;
    const quarter = Math.floor(step);
    const cycle = Math.floor(quarter / 4);
    if (cycle !== lap) {
      lap = cycle;
      passes = planPasses();
    }
    const pass = passes[quarter % 4];
    const beat = elapsed % interval;
    const phase = step * Math.PI / 2;
    const { w, h, paintHeight, x, y, r, slots, wide, phone, word } = layout;
    // One relaxed breath per turn, smallest as the glass passes overhead.
    const pulse = 4 * phase - .32;
    const breath = .5 + .5 * Math.cos(pulse);
    const radius = layout.radius * (1 + breathAmount * breath);
    renderer.begin(layout, word);
    const size = r * (wide ? 1 : .84);
    function drawPane(pane, i) {
      const t = Math.min(1, Math.max(0, (beat - 1120 - stagger[i]) / 1920));
      const fraction = t * t * (3 - 2 * t);
      const bow = 4 * fraction * (1 - fraction);
      const a = (i + quarter) % 4, b = (a + 1) % 4;
      const wobble = phase * (2 + i % 2) + i * 1.52;
      const sway = Math.sin(wobble);
      const vertical = a % 2 === 1;
      const side = mix(a === 0 || a === 3 ? 1 : -1, b === 0 || b === 3 ? 1 : -1, fraction);
      const capsule = i === 2;
      const unit = capsule ? layout.capsuleReach / pane.h : size * 1.44;
      const rx = pane.w * unit, ry = pane.h * unit, round = pane.radius * unit;
      const crossing = vertical ? 0 : bow*bow;
      const yaw = mix(Math.abs(pane.yaw + .18 * Math.cos(wobble)), 1.24, crossing);
      const squeeze = Math.cos(yaw);
      const depth = pane.depth * Math.min(rx, ry), wall = depth * Math.tan(yaw);
      const turn = Math.floor((a + 1) / 2) + (vertical ? 0 : fraction);
      let angle = Math.PI * turn + pane.angle * (i === 1 || capsule ? -side : side)
        + .085 * sway * (1 - crossing);

      let dx = mix(slots[a][0], slots[b][0], fraction) - x + size * .093 * sway;
      let dy = mix(slots[a][1], slots[b][1], fraction) - y + size * .11 * Math.cos(3 * phase + i * 1.85);
      if (!phone && pane.h < .3) {
        const push = Math.max(0, r - .244*h) * 2.2;
        dy += push * mix(a < 2 ? -1 : 1, b < 2 ? -1 : 1, fraction);
      }
      if (phone && pane.h > .3) {
        // Give the longer panes a broad lower sweep between the two
        // side passes. Only the viewport clips their outer arcs.
        const lowerLeft = mix(a === 3 ? 1 : 0, b === 3 ? 1 : 0, fraction);
        const lowerRight = mix(a === 2 ? 1 : 0, b === 2 ? 1 : 0, fraction);
        dx += .16 * w * (lowerLeft - lowerRight);
      }

      // Project the rounded silhouette, including its visible side wall.
      const reach = (nx, ny, softness = .06) => {
        const c = Math.cos(angle), s = Math.sin(angle);
        const u = Math.hypot(nx*c + ny*s, .06) * squeeze, v = Math.hypot(ny*c - nx*s, softness);
        return (rx - round + Math.abs(wall)/2)*u + (ry - round)*v + round*Math.hypot(u, v);
      };
      // Leave room at rest. Only the moving arc reaches beyond the frame.
      if (wide) {
        const slack = h/2 - reach(0, 1) - .023*h;
        const mid = y - h/2;
        dy = mid + easeToEdges(dy - mid, slack, .16*r);
      } else if (!phone) {
        dx = easeToEdges(dx, x - ry, .16*r);
      }

      // A pane's arc and its timing stay fixed for the whole pass.
      const { outside, amount, bias } = pass[i];
      const progress = fraction + bias * bow;
      const arch = 4 * progress * (1 - progress);
      const tangent = !wide && capsule;
      const edge = rim => vertical ? (a === 1 ? 1 : -1) * (x - rim)
        : (a === 2 ? paintHeight - rim : rim) - y;
      // Set the capsule's angle from the guide arc before projecting its
      // footprint. This keeps it from swerving as it turns broadside.
      if (tangent) {
        const normal = mix(vertical ? dx : dy, edge(rx), arch);
        angle = Math.PI + Math.atan2(vertical ? dy : normal, vertical ? normal : dx) + .075 * sway;
      }
      const softness = tangent ? .115 : .06;
      const span = vertical ? reach(1, 0, softness) : reach(0, 1, softness);
      const rim = outside ? span * (tangent ? .56 + .08 * amount : .62 + .18 * amount)
        : span + (vertical ? w : h) * (.07 + .10 * amount);
      if (vertical) dx = mix(dx, edge(rim), arch);
      else dy = mix(dy, edge(rim), arch);

      const distance = Math.hypot(dx, dy);
      const clearance = radius + r * (wide ? .16 - .052*crossing : -.11) + reach(dx/distance, dy/distance);
      const shift = clearance - distance;
      const expand = 1 + .5 * (shift + Math.hypot(shift, .08*r)) / distance;
      renderer.draw({
        ...pane, depth, wall, rx, ry, round, angle, squeeze,
        x: x + dx*expand, y: y + dy*expand,
        tilt: [Math.sin(yaw), .16 * Math.cos(wobble)]
      });
    }
    drawPane(panes[0], 0);
    drawPane(panes[1], 1);
    const moon = satellite(phase, pulse, size);
    // Swap depth at the ends of the ellipse, clear of the main lens.
    // The nearer glass refracts the farther one in both directions.
    if (moon.behind) renderer.draw(moon);
    renderer.draw({ ...clear, x, y, breath, rx: radius, ry: radius, round: radius,
      squeeze: 1, angle: 0, tilt: [.05 * Math.sin(phase), .036 * Math.cos(2 * phase)] },
      moon.behind ? moon : null);
    if (!moon.behind) renderer.draw(moon, moon);
    drawPane(panes[2], 2);
    drawPane(panes[3], 3);
    canvas.hidden = false;
    if (clock.playState === "running") schedule();
  }

  function start() {
    const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
    if (gl) {
      try {
        const draw = optics(gl);
        canvas.addEventListener("webglcontextlost", event => {
          event.preventDefault();
          canvas.hidden = true;
          cancelAnimationFrame(request);
          request = layout = null;
        });
        canvas.addEventListener("webglcontextrestored", () => {
          renderer = optics(gl);
          if (clock) resize();
        });
        return draw;
      } catch (error) {
        console.warn("Glass cover:", error);
      }
    }
    return fallback();
  }

  // Sample the same outlined SVG the browser paints beneath the glass.
  // Each pane draws just its own oriented quad, not a full-screen filter.
  function optics(gl) {
    const program = gl.createProgram();
    function attach(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, "#version 300 es\nprecision highp float;\n" + source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, `
      uniform vec2 viewport, center, extent;
      uniform float wall;
      uniform mat2 projection;
      out vec2 local, pixel;
      void main() {
        vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
        local = corner * (extent + vec2(.5*abs(wall), 0.) + 3.);
        pixel = center + projection * local;
        gl_Position = vec4((pixel / viewport * 2. - 1.) * vec2(1., -1.), 0., 1.);
      }`);
    attach(gl.FRAGMENT_SHADER, `
      uniform sampler2D letters, backdrop;
      uniform vec4 word, backdropUV;
      uniform mat2 projection;
      uniform vec2 center, extent, tilt;
      uniform float radius, frost, dispersion, density, depth, wall, breath;
      uniform vec3 tint;
      in vec2 local, pixel;
      out vec4 result;

      float paper(vec2 point, float blur) {
        vec2 uv = (point - word.xy) / word.zw;
        vec2 margin = min(uv, 1. - uv) * word.zw;
        float inside = smoothstep(-.6, .6, min(margin.x, margin.y) * density * exp2(-blur));
        return 1. - textureLod(letters, uv, blur).a * inside;
      }

      // Intersect the two end caps and the connecting wall separately.
      // In the unprojected frame a tilted solid sweeps along the local x axis.
      float rounded(vec2 p, vec2 halfSize) {
        vec2 q = abs(p) - halfSize + radius;
        return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
      }

      float band(float x) { return exp(-x*x); }

      // Sample the glass below only inside the captured footprint. The
      // rest of the scene is the unaltered lettering, even on the far pass.
      vec3 transmitted(vec2 point, float lod) {
        vec3 light = vec3(paper(point, lod));
        if (backdropUV.x <= 0.) return light;
        // On the far half of the orbit the disc is closer to the lens
        // than the lettering, so its image bends less at the rim.
        vec2 at = depth > 0. ? point : mix(pixel, point, .38);
        vec2 uv = at * backdropUV.xy + backdropUV.zw;
        if (all(lessThan(abs(uv - .5), vec2(.5)))) {
          vec4 glass = textureLod(backdrop, uv, max(0., lod - .48));
          light = glass.rgb + (1. - glass.a) * light;
        }
        return light;
      }

      // Return only light from within this pane's footprint. Even the rays
      // split by the bevel cannot pick up an unrelated stroke outside it.
      vec3 underGlass(vec2 p, float lod) {
        vec2 core = clamp(p, radius - extent, extent - radius);
        vec2 delta = p - core;
        vec2 at = core + delta * min(1., radius * .96 / max(.001, length(delta)));
        vec2 point = center + projection * (at - vec2(.5 * wall, 0.));
        return transmitted(point, lod);
      }

      vec3 pane(vec2 p, float span, float face, float dist, float aa) {
        float cosine = length(projection[0]);
        mat2 turn = mat2(projection[0] / cosine, projection[1]);
        vec2 uv = p / extent;
        vec2 edge = p - clamp(p, radius - extent, extent - radius);
        vec2 outward = edge / max(.0001, length(edge));
        float bevel = smoothstep(-.084 * span, .0, face);
        vec3 noise = fract(gl_FragCoord.xyx * .1031);
        noise += dot(noise, noise.yzx + 33.33);
        float grain = fract((noise.x + noise.y) * noise.z) - .5;

        // Inclined front normal and shallow curvature. Trace the internal
        // segment to the back plane, then continue towards the lettering.
        vec3 base = vec3(-tilt.x, 0., cosine);
        vec3 tangent = vec3(cosine, 0., tilt.x);
        vec2 slope = .28 * uv + .52 * bevel * outward;
        vec3 normal = normalize(base + slope.x * tangent + vec3(0., slope.y + tilt.y, 0.));
        vec2 eye = .31 * uv;
        vec3 ray = refract(normalize(vec3(eye, -1.)), normal, 1. / 1.57);
        float travel = depth / max(.18, -dot(ray, base));
        vec2 pass = ray.xy / max(.18, -ray.z) - eye;
        float lod = log2(max(1., density * span * max(.092, frost * 1.9)));
        vec3 color;
        if (frost > .08) {
          // Scattering through the two satin pieces.
          vec2 bend = ray.xy * travel + pass * (span * 1.32);
          vec2 source = pixel + turn * bend + grain * frost * span * .31;
          vec2 fringe = turn * (pass * span * dispersion * 2.);
          vec3 light = vec3(paper(source - fringe, lod), paper(source, lod), paper(source + fringe, lod));
          bool lilac = tint.b > tint.g;
          float ink = 1. - dot(light, vec3(.26, .56, .18));
          float curve = lilac ? .86*uv.x + .51*uv.y + .12*uv.y*uv.y
                              : -.97*uv.x + .15*uv.y*uv.y;
          float lightPath = curve + .28*ink + .11*tilt.y + grain * .073;
          float focus = band((lightPath - 1.02) * 3.6);
          float bloom = band((lightPath - .95) * 2.1);
          vec3 absorption = lilac ? vec3(.26, .37, .15) : vec3(.34, .31, .305);
          color = tint - absorption * (.54 + .42*ink) * (.56*focus + .44*bloom);
          color += (lilac ? vec3(-.094, .058, .116) : vec3(-.105, .036, .068))
                   * band((lightPath - 1.22) * 6.);
          color += (light - light.g) * .095 + grain * bloom * .097;
        } else {
          // The clear discs and tile refract the actual strokes. All three
          // wavelengths return the same light wherever the paper is white.
          vec2 direction = normalize(vec2(.68, -.74) + .36 * uv + .3 * tilt);
          vec2 spread = span * dispersion * (1.5 + .7*tilt.x) * direction;
          vec2 hit = p * (.82 + .16 * dot(uv, uv)) + travel * vec2(dot(ray, tangent), ray.y);
          hit += span * (.27*pass + grain * .029 * direction);
          float red = underGlass(hit - .78 * spread, lod).r;
          float green = underGlass(hit, lod).g;
          float blue = underGlass(hit + 1.13 * spread, lod).b;
          vec3 light = vec3(red, green, blue);
          vec3 scatter = vec3(underGlass(hit - .42 * spread, lod + .65).r,
            underGlass(hit, lod + .55).g, underGlass(hit + .72 * spread, lod + .68).b);
          light = mix(light, scatter, .38);
          // Blend neighbouring wavelengths at warm edges without tinting
          // neutral surfaces or introducing a green seam on thin strokes.
          light.g = mix(min(light.g, max(light.r, light.b)), light.b,
                        .61 * smoothstep(.015, .40, light.r - light.b));
          color = tint * light;
        }

        // The exposed wall widens as the front turns away. Each point on
        // the wall sees a different strip of the word via internal reflection.
        float dy = max(0., abs(p.y) - extent.y + radius);
        float edgeX = extent.x - radius + sqrt(max(0., radius*radius - dy*dy));
        float z = clamp((p.x * sign(wall) - edgeX) / max(abs(wall), .001), 0., 1.);
        vec2 bounce = vec2(1. - 2.*z, uv.y) * span;
        float reflected = 1. - (frost > .08 ? paper(pixel + turn * bounce, lod * .48)
                                             : underGlass(vec2((1. - 2.*z)*p.x, p.y), lod * .48).g);
        vec3 sideInk = frost > .18 ? vec3(.47,.335,.595) : vec3(.30,.37,.40);
        float flash = band((z - .34) * 15.) + .65 * band((z - .925) * 28.);
        vec3 wallColor = mix(tint, sideInk, (.035 + .68*flash) * reflected);
        wallColor += .046 * band((z - .61) * 5.) - .044 * z*z;
        float seam = max(.013*span, aa*.96);
        float lip = band((face + 1.6*seam)/(1.48*seam));
        float gloss = max(0., dot(turn * outward, normalize(vec2(.73, -.64))));
        color = mix(color, frost > .08 ? sideInk : vec3(.015), lip * (.085 + .85*reflected));
        color += (.027 + .62*pow(gloss, 37.)) * band((face + 3.1*seam) / (1.05*seam));
        color = mix(color, wallColor, smoothstep(-.6*aa, .6*aa, face));
        color = mix(color, tint * .81, .37 * band((dist+.7*aa) / aa));
        return color;
      }

      void main() {
        float span = min(extent.x, extent.y);
        if (depth > 0.) {
          vec2 front = local + vec2(.5 * wall, 0.);
          float dist = rounded(local, extent + vec2(.5*abs(wall), 0.));
          float aa = max(.001, fwidth(dist)*.55);
          if (dist >= aa) discard;
          float alpha = 1. - smoothstep(-aa, aa, dist);
          vec3 color = pane(front, span, rounded(front, extent), dist, aa);
          result = vec4(clamp(color, 0., 1.) * alpha, alpha);
          return;
        }
        vec2 q = abs(local) - extent + radius;
        vec2 corner = max(q, 0.);
        float dist = length(corner) + min(max(q.x, q.y), 0.) - radius;
        float aa = max(.001, fwidth(dist)*.55);
        if (dist >= aa) discard;
        float alpha = 1. - smoothstep(-aa, aa, dist);
        vec2 outward = length(corner) > 0. ? normalize(corner) :
            (q.x > q.y ? vec2(1., 0.) : vec2(0., 1.));
        float bevel = max(1.5, span * mix(.129, .154, breath));
        float t = clamp(1. + dist / bevel, 0., .99999);
        float slope = t * inversesqrt(1. - t*t);
        vec2 edge = projection * (outward * sign(local));
        vec2 lean = projection * tilt;
        vec3 n = normalize(vec3(lean +  .17 * slope * edge, 1.));
        // Project each ray back onto the word plane after crossing the pane.
        // A shallow front face keeps the middle sharp, the bevel folds the rim.
        vec2 eye = (pixel - center) * (.42 / span);
        vec3 incident = normalize(vec3(eye, -1.));
        vec3 ray = refract(incident, n, 1./1.68);
        vec2 offset = span * mix(.73, .94, breath) * (ray.xy / -ray.z - eye);
        vec2 source = pixel + offset;
        // Only an actual change of ink can split the wavelengths. Keep
        // dispersion fine, even where the breathing bevel bends a stroke.
        vec2 fringe = offset * dispersion * mix(.58, .92, t);
        // Match the filtering footprint to the local bend, in particular at
        // grazing incidence where a pixel can straddle a whole black stroke.
        float footprint = max(length(dFdx(source)), length(dFdy(source)));
        float lod = log2(max(1., density * max(footprint * .79, length(fringe) * 1.12)));
        vec3 light = vec3(transmitted(source - fringe, lod).r, transmitted(source, lod).g,
                          transmitted(source + fringe, lod).b);
        light.g = mix(light.g, min(light.g, light.b), .54 * smoothstep(.01, .58, light.r - light.b));
        vec3 color = tint * light;
        // A narrow softbox reflection, just inside the upper-right rim.
        float shine = max(0., dot(edge, normalize(vec2(.98, -1.))));
        color += vec3(.095 * pow(shine, 148.) * band((t - .45) * 8.3));
        float reflectance = pow(1. - clamp(dot(n, -incident), 0., 1.), 4.);
        color += vec3(.48 * reflectance);
        result = vec4(clamp(color, 0., 1.) * alpha, alpha);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(program, i);
      u[name] = gl.getUniformLocation(program, name);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const unit of [gl.TEXTURE1, gl.TEXTURE0]) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.uniform1i(u.backdrop, 1);
    let source, side, sx, sy;
    // Copy only the small disc's footprint, in bottom-up framebuffer pixels.
    // Reuse the texture and keep both layers on the GPU.
    function capture(x, y) {
      const left = Math.min(canvas.width - side, Math.max(0, Math.round(x * sx - side / 2)));
      const bottom = Math.min(canvas.height - side, Math.max(0, Math.round(canvas.height - y * sy - side / 2)));
      gl.activeTexture(gl.TEXTURE1);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, left, bottom, side, side);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(u.backdropUV, sx / side, -sy / side, -left / side, (canvas.height - bottom) / side);
    }
    return {
      prepare({word, scale, r, w, paintHeight}) {
        sx = canvas.width / w;
        sy = canvas.height / paintHeight;
        const patchSize = Math.min(canvas.width, canvas.height, Math.ceil(.5 * r * scale) + 4);
        if (side !== patchSize) {
          side = patchSize;
          gl.activeTexture(gl.TEXTURE1);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.activeTexture(gl.TEXTURE0);
        }
        const density = Math.min(scale * 1.4, 4096 / Math.max(word[2], word[3]));
        const width = Math.ceil(word[2] * density), height = Math.ceil(word[3] * density);
        const key = title.currentSrc + "/" + width + "/" + height;
        if (key === source) return;
        const surface = document.createElement("canvas");
        surface.width = width;
        surface.height = height;
        surface.getContext("2d").drawImage(title, 0, 0, width, height);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, surface);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.uniform1f(u.density, density);
        source = key;
      },
      begin({w, paintHeight}, word) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(u.viewport, w, paintHeight);
        gl.uniform4fv(u.word, word);
      },
      draw({x,y,rx,ry,round,angle,squeeze,tilt,tint,frost,prism,depth=0,wall=0,breath=0}, patch) {
        if (patch) capture(patch.x, patch.y);
        const c = Math.cos(angle), s = Math.sin(angle);
        gl.uniformMatrix2fv(u.projection, false, [c*squeeze, s*squeeze, -s, c]);
        gl.uniform2f(u.center, x, y);
        gl.uniform2f(u.extent, rx, ry);
        gl.uniform1f(u.radius, round);
        gl.uniform2fv(u.tilt, tilt);
        gl.uniform3fv(u.tint, tint);
        gl.uniform1f(u.frost, frost);
        gl.uniform1f(u.depth, depth);
        gl.uniform1f(u.breath, breath);
        gl.uniform1f(u.wall, wall);
        gl.uniform1f(u.dispersion, prism);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (patch) gl.uniform4f(u.backdropUV, 0, 0, 0, 0);
      }
    };
  }
  // A 2D canvas can composite local files without reading their pixels.
  // A second projection forms a narrow bevel without a stepped outline.
  function fallback() {
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    canvas = fresh;
    const ctx = canvas.getContext("2d");
    const patch = document.createElement("canvas");
    const copy = patch.getContext("2d");
    let word;
    return {
      prepare() {},
      begin({w, paintHeight}, bounds) {
        word = bounds;
        ctx.setTransform(canvas.width/w, 0, 0, canvas.height/paintHeight, 0, 0);
        ctx.clearRect(0, 0, w, paintHeight);
      },
      draw({x,y,rx,ry,round,angle,squeeze,tilt,tint,frost,depth=0}, disc) {
        if (disc) {
          const { a, d } = ctx.getTransform();
          const side = Math.ceil(2 * disc.rx * Math.max(a, d));
          if (side !== patch.width || side !== patch.height) patch.width = patch.height = side;
          copy.clearRect(0, 0, side, side);
          copy.drawImage(canvas, (disc.x-disc.rx)*a, (disc.y-disc.ry)*d,
            2*disc.rx*a, 2*disc.ry*d, 0, 0, side, side);
        }
        const pale = "rgb(" + tint.map(n => Math.round(n * 255)).join(" ") + ")";
        // For clear satellites, zoom about the centre of the clip.
        // A lateral offset would pull black strokes in from beyond the rim.
        const shift = depth && frost <= .08 ? 0 : .52;
        for (let i = 1; i >= 0; i--) {
          ctx.save();
          const rim = i ? 0 : Math.max(1, Math.min(rx, ry) * .038);
          ctx.translate(x, y);
          ctx.rotate(angle);
          ctx.scale(squeeze, 1);
          ctx.beginPath();
          ctx.roundRect(-rx+rim, -ry+rim, 2*(rx-rim), 2*(ry-rim), Math.max(0, round-rim));
          ctx.fillStyle = pale;
          ctx.fill();
          ctx.clip();
          ctx.scale(1/squeeze,1);
          ctx.rotate(-angle);
          const zoom = i ? 1.36 : 1.13;
          ctx.scale(zoom,zoom);
          ctx.globalAlpha = frost > .08 ? .25 : .965;
          ctx.translate(tilt[0]*rx*shift-x, tilt[1]*ry*shift-y);
          ctx.drawImage(title, ...word);
          if (disc) ctx.drawImage(patch, disc.x-disc.rx, disc.y-disc.ry, 2*disc.rx, 2*disc.ry);
          ctx.restore();
        }
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(angle);
        ctx.scale(squeeze,1);
        ctx.beginPath();
        ctx.roundRect(-rx, -ry, rx*2, ry*2, round);
        if (frost > .08) {
          const veil = ctx.createLinearGradient(-rx, -ry, rx, ry);
          veil.addColorStop(0, pale);
          veil.addColorStop(.6, frost > .18 ? "#fceaff70" : "#e8f6f080");
          veil.addColorStop(.83, frost > .18 ? "#986cc75c" : "#4a90a14a");
          veil.addColorStop(1, pale);
          ctx.fillStyle = veil;
          ctx.fill();
        }
        const gloss = ctx.createLinearGradient(-rx,-ry,rx,ry);
        gloss.addColorStop(0, "#ffffffe0");
        gloss.addColorStop(.27, "#ffffff10");
        gloss.addColorStop(.7, "#ffffffcb");
        gloss.addColorStop(1, "#1a1a1a66");
        ctx.strokeStyle = gloss;
        ctx.stroke();
        ctx.restore();
      }
    };
  }
})();
