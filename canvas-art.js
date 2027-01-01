(() => {
  "use strict";

  const artWidth = 600;
  const artHeight = 900;
  const sweepCoastSeconds = 1;
  const mobile = window.matchMedia("(max-width: 767px)");
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  function dotRadiusAt(zoom) {
    const fraction = clamp((window.innerWidth - 440) / (1080 - 440), 0, 1);
    const diameter = 4 + (20 - 4) * fraction;
    return diameter * zoom / 2;
  }

  // A position in the world always has the same strand and particle seeds.
  function noise(seed, index) {
    let value = seed ^ Math.imul(index | 0, 0x9e3779b1) ^ (Math.floor(index / 4294967296) | 0);
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
  }

  // Restore individual source paths where the three marked bundles converge.
  const restoredReferenceStrands = new Set([
    20, 29, 31, 69, 74, // Shallow fan across the middle.
    126, 168, 181,      // Descending diagonal.
    224, 9,             // Lower rising strand and its shallow crossing.
    351, 352, 353       // Additional paths fitted to the lower source bundle.
  ]);
  const peripheralStrands = new Set([202, 211, 226, 254, 303, 307, 321, 332]);
  // Crossing strands in the three circled clearings, outside the marked bundles.
  const clearingStrands = new Set([330, 228, 164, 173, 229, 305]);

  // Thin the remaining source paths consistently across visits and screen sizes.
  function keepReferenceStrand({ index }) {
    if (peripheralStrands.has(index) || clearingStrands.has(index)) return false;
    const group = Math.floor(index / 5);
    const omitted = Math.floor(noise(6522, group) * 5);
    return index % 5 !== omitted || restoredReferenceStrands.has(index);
  }

  // At distant zooms keep a nested, power-of-two subset of the same lattice.
  // The finite count also avoids incrementing huge indices past JS precision.
  function visitLattice(center, extent, pitch, budget, seed, visit, densityExtent = extent) {
    const count = 2 * (densityExtent / pitch);
    const step = 2 ** Math.max(0, Math.floor(Math.log2(count / budget)));
    const cell = pitch * step;
    const oddRetention = Math.min(1, 2 * budget * step / count - 1);
    const first = Math.floor(center / cell - extent / cell) - 1;
    const length = Math.ceil(2 * (extent / cell)) + 4;
    if (!Number.isFinite(first) || !Number.isFinite(length)) return;
    let previous;
    for (let i = 0; i < length; i++) {
      const slot = first + i;
      const index = slot * step;
      // Odd cells retire at independent, stable thresholds through a level.
      // At its boundary the survivors already form the next coarser lattice.
      if (oddRetention < 1 && slot % 2 !== 0 && noise(seed, index) > oddRetention) continue;
      if (Number.isFinite(index) && index !== previous) visit(index);
      previous = index;
    }
  }

  function chord(x, y, ux, uy, left, top, right, bottom) {
    let start = -Infinity, end = Infinity;
    if (ux) {
      const a = (left - x) / ux, b = (right - x) / ux;
      start = Math.min(a, b);
      end = Math.max(a, b);
    } else if (x < left || x > right) return null;
    if (uy) {
      const a = (top - y) / uy, b = (bottom - y) / uy;
      start = Math.max(start, Math.min(a, b));
      end = Math.min(end, Math.max(a, b));
    } else if (y < top || y > bottom) return null;
    return start < end ? [start, end] : null;
  }

  window.PortfolioArtwork = function PortfolioArtwork(canvas, afterPaint) {
    const artworkFrame = canvas.parentElement;
    const menu = artworkFrame.parentElement.querySelector(".project-list");
    const viewport = window.visualViewport;
    const crop = { x: 0, y: 0, width: 0, height: 0 };
    const ctx = canvas.getContext("2d", { alpha: false });
    const backing = document.createElement("canvas");
    const background = backing.getContext("2d", { alpha: false });
    const defaultDotColor = "#1A1A1A";
    const hoverDotColors = ["#01AE4E", "#FD5A41", "#007CFF", "#FEE214"];
    const channels = hex => hex.slice(1).match(/../g).map(value => parseInt(value, 16));
    const baseRGB = channels(defaultDotColor);
    const hoverRGB = hoverDotColors.map(channels);
    // The palette belongs to the particles, independently of the active button.
    const dotColors = new Map();
    let tintFrom = 0, tintTarget = 0, tintStart = 0;
    const view = { left: 0, top: 0, right: 0, bottom: 0 };
    const camera = { x: 0, y: 0, zoom: 1 };
    // The zero-index copy of each strand uses its measured endpoints. Other
    // copies start beyond the source portrait and continue the world on pan.
    const families = strandData.map(([x, y, x2, y2], index) => {
      const length = Math.hypot(x2 - x, y2 - y);
      const ux = (x2 - x) / length, uy = (y2 - y) / length;
      const nx = -uy, ny = ux;
      const normal = (x - artWidth / 2) * nx + (y - artHeight / 2) * ny;
      const extent = (Math.abs(nx) * artWidth + Math.abs(ny) * artHeight) / 2;
      const seed = Math.imul(index + 81, 0x27d4eb2d);
      const angle = (Math.atan2(uy, ux) + Math.PI) % Math.PI;
      const band = Math.floor(angle * 18 / Math.PI) * 16 + Math.floor((normal + 650) / 95);
      const groupSeed = Math.imul(band + 19, 0x27d4eb2d);
      const spacing = 4100 + 1630 * noise(seed, 31);
      return { index, seed, groupSeed, ux, uy, nx, ny, normal, spacing,
        // The neighbor jitter is at most 0.145 periods toward the portrait.
        period: (extent + Math.abs(normal) + 15 + 55 * noise(groupSeed, 11)) / 0.855,
        streamOffset: (noise(seed, 107) - 0.5) * spacing };
    }).filter(keepReferenceStrand);

    // Each marked line crosses the menu's left edge at a measured offset
    // below the top of the first title, in CSS pixels at the initial zoom.
    const menuStrands = [
      { slope: -0.07, offsetY: 25 },
      { slope: -0.34, offsetY: 38, pass: { first: 9, every: 19, sign: 1 } },
      { slope: -3.9, offsetY: 122, pass: { first: 21, every: 28, sign: -1 } }
    ].map(({ slope, offsetY, pass }, i) => {
      const ux = 1 / Math.hypot(1, slope), uy = slope * ux;
      const index = strandData.length + i;
      return { index, seed: Math.imul(index + 81, 0x27d4eb2d), offsetY, pass,
        ux, uy, nx: -uy, ny: ux, normal: 0, period: 0, spacing: 4800 };
    });

    // Only interacted-with strands need stored state. Their IDs survive camera
    // movement, zoom changes, and trips between the homepage and project menu.
    const edits = new Map();
    const visible = [];
    const interactive = [];
    const homeRuns = new Map();
    const homeSeed = Math.floor(Math.random() * 4294967296);
    let width = 0, height = 0, pixelRatio = 0, fit = 1, scale = 1, dotRadius = 0;
    let dirty = true, movingLines = false, travel = 0;
    let frame = 0, previousTime = null, destroyed = false;

    function positionMenuStrands(rect) {
      const first = menu.querySelector(".project-title")?.getBoundingClientRect();
      if (!first) return;
      const x = first.left - rect.left - width / 2;
      for (const strand of menuStrands) {
        // Once swept, the line and its particle phase both live in world space.
        if (edits.has(strand.index + "/0")) continue;
        const y = first.top - rect.top + strand.offsetY - height / 2;
        strand.normal = (x * strand.nx + y * strand.ny) / fit;
        if (strand.pass) {
          const pass = strand.pass;
          // Keep the original pitch and travel phase throughout a window resize.
          const speed = pass.worldSpeed ??= (mobile.matches ? 12 : 28) / fit;
          const anchor = (x * strand.ux + y * strand.uy) / fit;
          homeRuns.set(strand.index, { origin: anchor - pass.sign * pass.first * speed,
            pitch: pass.every * speed, sign: pass.sign });
        }
      }
    }

    function seedHomeRuns(rect) {
      const titles = Array.from(menu.querySelectorAll(".project-title"), title => {
        const box = title.getBoundingClientRect(), glyphs = new Path2D();
        for (const path of title.querySelectorAll("path")) {
          const m = path.getScreenCTM();
          if (m) glyphs.addPath(new Path2D(path.getAttribute("d")),
            new DOMMatrix([m.a, m.b, m.c, m.d, m.e - rect.left, m.f - rect.top]));
        }
        return { glyphs, left: box.left - rect.left, top: box.top - rect.top,
          right: box.right - rect.left, bottom: box.bottom - rect.top };
      });
      const radius = dotRadiusAt(1);
      const tracks = families.map(family => {
        const x = width / 2 + family.nx * family.normal * fit;
        const y = height / 2 + family.ny * family.normal * fit;
        const span = chord(x, y, family.ux, family.uy, radius, radius, width - radius, height - radius);
        // Project the left-hand clearing onto each strand's normal at startup.
        // A path through its center gets more space than one grazing its rim.
        const offset = (x - width * 0.205) * family.nx + (y - height * 0.56) * family.ny;
        const extent = Math.hypot(width * 0.112 * family.nx, height * 0.13 * family.ny);
        family.clearingOverlap = Math.max(0, 1 - (offset / extent) ** 2);
        return { family, x, y, span };
      }).filter(track => track.span);

      function place(track, at, sign) {
        const { x, y, family, span } = track;
        const first = clamp(at, span[0], span[1]);
        const edge = chord(x, y, family.ux, family.uy, -radius, -radius, width + radius, height + radius);
        const pitch = (edge[1] - edge[0] + 24) / fit;
        homeRuns.set(family.index, { origin: first / fit, pitch, sign });
      }

      // Sample the actual vector lettering at layout time. A sweep through the
      // empty space between characters is not counted as a crossing.
      const crossings = [];
      ctx.save();
      ctx.resetTransform();
      for (const track of tracks) {
        const { x, y, family: { ux, uy } } = track;
        for (const title of titles) {
          const span = chord(x, y, ux, uy, title.left, title.top, title.right, title.bottom);
          if (!span) continue;
          const hits = [];
          for (let t = span[0]; t <= span[1]; t += 1.5) {
            if (ctx.isPointInPath(title.glyphs, x + ux * t, y + uy * t)) hits.push(t);
          }
          if (hits.length) {
            track.family.clearingOverlap = 0;
            crossings.push({ track, title, at: hits[Math.floor(hits.length / 2)], n: hits.length });
          }
        }
      }
      ctx.restore();
      const selectedTitles = new Set();
      // Downward, up/right and up/left: choose the closest available travel
      // directions, favoring different words and longer crossings.
      for (const [i, angle] of [85, -30, -155].entries()) {
        const radians = angle * Math.PI / 180;
        const dx = Math.cos(radians), dy = Math.sin(radians);
        let best, bestScore = -Infinity, sign = 1;
        for (const cross of crossings) {
          const f = cross.track.family;
          if (homeRuns.has(f.index)) continue;
          const alignment = f.ux * dx + f.uy * dy;
          const score = Math.abs(alignment) + 0.1 * Math.min(1, cross.n / 10) -
            (selectedTitles.has(cross.title) ? 0.15 : 0);
          if (score > bestScore) { bestScore = score; best = cross; sign = Math.sign(alignment) || 1; }
        }
        if (!best) break;
        selectedTitles.add(best.title);
        const lead = [0, 1.1, 2.3][i] * (mobile.matches ? 12 : 28);
        place(best.track, best.at - sign * lead, sign);
      }

      function placeNear(x, y, sign) {
        for (const title of titles) {
          if (y >= title.top - radius && y <= title.bottom + radius &&
            x >= title.left - radius && x <= title.right + radius) x = title.right + 2 * radius;
        }
        let best, nearest = Infinity, at = 0;
        for (const track of tracks) {
          const f = track.family;
          if (homeRuns.has(f.index)) continue;
          const t = clamp((x - track.x) * f.ux + (y - track.y) * f.uy, track.span[0], track.span[1]);
          // Prefer a nearby alternate strand for the eight repeating cluster runs.
          const distance = Math.hypot(track.x + t * f.ux - x, track.y + t * f.uy - y) + 4 * f.clearingOverlap;
          if (distance < nearest) { best = track; nearest = distance; at = t; }
        }
        if (best) place(best, at, sign);
      }

      // Redistribute the eight free starts among the marked areas of the canvas.
      // Each starts on a real strand and then follows its ordinary motion.
      const clusters = [
        { x: 0.47, y: 0.42, rx: 0.084, ry: 0.125, count: 3 },
        { x: 0.81, y: 0.26, rx: 0.055, ry: 0.143, count: 2 },
        { x: 0.70, y: 0.83, rx: 0.071, ry: 0.102, count: 3 }
      ];
      let slot = 0;
      for (const cluster of clusters) {
        for (let i = 0; i < cluster.count; i++) {
          const angle = 2 * Math.PI * noise(homeSeed ^ 741, slot);
          const reach = Math.sqrt(noise(homeSeed ^ 985, slot));
          const x = width * (cluster.x + Math.cos(angle) * reach * cluster.rx);
          const y = height * (cluster.y + Math.sin(angle) * reach * cluster.ry);
          placeNear(x, y, noise(homeSeed ^ 314, slot) < 0.5 ? -1 : 1);
          slot++;
        }
      }
    }

    function pivotPose(family, angle, material, x, y) {
      const cosine = Math.cos(angle), sine = Math.sin(angle);
      const ux = family.ux * cosine + family.nx * sine;
      const uy = family.uy * cosine + family.ny * sine;
      return { angle, ux, uy, nx: -uy, ny: ux,
        normal: -uy * x + ux * y, phase: ux * x + uy * y - material };
    }

    function pointOn(pose, material) {
      return {
        x: pose.nx * pose.normal + pose.ux * (material + pose.phase),
        y: pose.ny * pose.normal + pose.uy * (material + pose.phase)
      };
    }

    // A sweep advances both ends of any unfinished click, preserving its
    // original finish time. A click eases to its destination from the visible pose.
    function moveStrand(edit, material, turn, dx, dy, time, duration = 0) {
      const end = pointOn(edit.destination, material);
      end.x += dx;
      end.y += dy;
      const angle = edit.destination.angle + turn;
      edit.destination = pivotPose(edit.family, angle, material, end.x, end.y);
      if (!duration && !edit.motion) {
        edit.pose = edit.destination;
        return;
      }
      const start = pointOn(edit.pose, material);
      if (!duration) {
        start.x += dx;
        start.y += dy;
        edit.pose = pivotPose(edit.family, edit.pose.angle + turn, material, start.x, start.y);
        duration = edit.motion.at + edit.motion.duration - time;
        if (duration <= 0) {
          edit.pose = edit.destination;
          edit.motion = null;
          return;
        }
      }
      edit.motion = { at: time, duration, material, startAngle: edit.pose.angle,
        turn: angle - edit.pose.angle, x: start.x, y: start.y, dx: end.x - start.x, dy: end.y - start.y };
    }

    function sampleEdit(edit, time) {
      const motion = edit.motion;
      if (motion) {
        const age = clamp((time - motion.at) / motion.duration, 0, 1);
        const ease = 1 - (1 - age) ** 3;
        edit.pose = age === 1 ? edit.destination :
          pivotPose(edit.family, motion.startAngle + motion.turn * ease, motion.material,
            motion.x + motion.dx * ease, motion.y + motion.dy * ease);
        if (age === 1) edit.motion = null;
      }
      const coast = edit.coast;
      if (coast) {
        // Linear deceleration integrates to a quadratic distance curve. Apply
        // just the distance since the last sample, independent of frame rate.
        const age = clamp((time - coast.at) / sweepCoastSeconds, 0, 1);
        const progress = Math.max(coast.progress, 1 - (1 - age) ** 2);
        const delta = progress - coast.progress;
        if (delta > 0) moveStrand(edit, coast.material, coast.turn * delta,
          coast.dx * delta, coast.dy * delta, time);
        coast.progress = progress;
        if (age === 1) edit.coast = null;
      }
      return Boolean(edit.motion || edit.coast);
    }

    function rebuild(time) {
      visible.length = 0;
      interactive.length = 0;
      movingLines = false;
      for (const edit of edits.values()) {
        if (sampleEdit(edit, time)) movingLines = true;
      }
      background.fillStyle = "white";
      background.fillRect(0, 0, width, height);
      background.strokeStyle = "rgba(26, 26, 26, 0.2)";
      background.lineWidth = 0.5;
      const visited = new Set();

      function addStripe(family, index) {
        const id = family.index + "/" + index;
        if (visited.has(id)) return;
        visited.add(id);
        const { seed, period } = family;
        const edit = edits.get(id);
        const { ux, uy, nx, ny } = edit ? edit.pose : family;
        const jitter = index === 0 ? 0 : (noise(family.groupSeed, index) - 0.5) * 0.29;
        const restingNormal = family.normal + (index + jitter) * period;
        const normal = edit ? edit.pose.normal : restingNormal;
        const fromCenter = normal - (camera.x * nx + camera.y * ny);
        const distance = fromCenter * scale;
        const extent = (Math.abs(nx) * width + Math.abs(ny) * height) / 2;
        const pad = dotRadius + 2;
        if (!Number.isFinite(distance) || Math.abs(distance) > extent + Math.max(pad, 205)) return;

        // Draw from the perpendicular projection of the view center. Even at
        // deep zoom no remote world endpoint is submitted to the canvas.
        const x = width / 2 + nx * distance;
        const y = height / 2 + ny * distance;
        const stroke = chord(x, y, ux, uy, -1, -1, width + 1, height + 1);
        if (stroke) {
          background.beginPath();
          background.moveTo(x + ux * stroke[0], y + uy * stroke[0]);
          background.lineTo(x + ux * stroke[1], y + uy * stroke[1]);
          background.stroke();
        }
        const span = chord(x, y, ux, uy, -pad, -pad, width + pad, height + pad);
        const line = {
          id, family, index, ux, uy, nx, ny, restingNormal, distance, x, y, span,
          centerT: camera.x * ux + camera.y * uy, phase: edit ? edit.pose.phase : 0,
          skipRate: index === 0 ? 0.3 * (family.clearingOverlap || 0) : 0,
          seed: (noise(seed ^ 0x5bd1e995, index) * 4294967296) | 0,
          sign: noise(seed ^ 0x2c1b3c6d, index) < 0.5 ? -1 : 1
        };
        interactive.push(line);
        if (span && (family.streamOffset !== undefined || family.pass)) visible.push(line);
      }

      for (const family of families) {
        const center = camera.x * family.nx + camera.y * family.ny - family.normal;
        const extent = ((Math.abs(family.nx) * width + Math.abs(family.ny) * height) / 2 +
          Math.max(dotRadius + 2, 205)) / scale;
        const first = Math.floor(center / family.period - extent / family.period) - 1;
        const count = Math.ceil(2 * (extent / family.period)) + 4;
        if (!Number.isFinite(first) || !Number.isFinite(count)) continue;
        for (let i = 0; i < count; i++) {
          const index = first + i;
          if (Number.isFinite(index)) addStripe(family, index);
        }
      }
      // The three menu lines occur once in the world.
      for (const strand of menuStrands) addStripe(strand, 0);
      // A moved strand may now be visible far from its original grid cell.
      for (const edit of edits.values()) addStripe(edit.family, edit.index);
      dirty = false;
    }

    function addLargeDisk(path, x, y, radius) {
      const dx = x - width / 2, dy = y - height / 2;
      const distance = Math.hypot(dx, dy);
      const halfDiagonal = Math.hypot(width, height) / 2;
      if (distance - radius > halfDiagonal) return;
      if (radius - distance > halfDiagonal) {
        path.rect(0, 0, width, height);
        return;
      }
      // Clip the visible edge of a very large circle to the viewport. Choose
      // the axis with the shallower slope to keep the short chords smooth.
      const horizontal = Math.abs(dx) >= Math.abs(dy);
      const major = horizontal ? width : height, minor = horizontal ? height : width;
      const center = horizontal ? x : y, cross = horizontal ? y : x;
      const side = center >= major / 2 ? 1 : -1;
      const edge = side > 0 ? major : 0;
      // Use clockwise subpaths throughout so overlapping particles form a union.
      const ascending = horizontal ? side < 0 : side > 0;
      const start = ascending ? 0 : minor, end = ascending ? minor : 0;
      const put = (a, b) => { if (horizontal) path.lineTo(a, b); else path.lineTo(b, a); };
      if (horizontal) path.moveTo(edge, start); else path.moveTo(start, edge);
      for (let step = 0; ; step = Math.min(minor, step + 8)) {
        const pos = ascending ? step : minor - step;
        const relative = (pos - cross) / radius;
        const boundary = center - side * radius * Math.sqrt(Math.max(0, 1 - relative ** 2));
        put(clamp(boundary, 0, major), pos);
        if (step === minor) break;
      }
      put(edge, end);
      path.closePath();
    }

    function addDisk(path, x, y) {
      if (dotRadius > 16384) return addLargeDisk(path, x, y, dotRadius);
      path.moveTo(x + dotRadius, y);
      path.arc(x, y, dotRadius, 0, Math.PI * 2);
    }

    function tintAt(ms) {
      if (tintFrom === tintTarget) return tintTarget;
      const t = clamp((ms - tintStart) / (tintTarget ? 150 : 210), 0, 1);
      if (t === 1) return tintTarget;
      return tintFrom + (tintTarget - tintFrom) * t * t * (3 - 2 * t);
    }

    function setButtonHovered(hovered, fade = false) {
      const target = Number(hovered);
      if (fade && target === tintTarget) return;
      const now = performance.now();
      // Reverse a fade from its current color without restarting the particles.
      tintFrom = fade ? tintAt(now) : target;
      tintTarget = target;
      tintStart = now;
    }

    function hoverDotLayers(path, dots, tint) {
      const groups = hoverDotColors.map(() => []);
      const incoming = [], outside = [];
      for (const dot of dots) {
        // Don't count the canvas margin or the area behind Safari's toolbar.
        if (dot.x < view.left || dot.x >= view.right || dot.y < view.top || dot.y >= view.bottom) {
          outside.push(dot);
        } else {
          const color = dotColors.get(dot.id);
          if (color === undefined) incoming.push(dot);
          else groups[color].push(dot);
        }
      }

      // Balance new dots in the visible area first. Once assigned, a color
      // stays with the particle even if it leaves the view and comes back.
      incoming.push(...outside);
      for (const dot of incoming) {
        let color = dotColors.get(dot.id);
        if (color === undefined) {
          const min = Math.min(...groups.map(group => group.length));
          const choices = groups.flatMap((group, i) => group.length === min ? [i] : []);
          color = choices[Math.floor(Math.random() * choices.length)];
          dotColors.set(dot.id, color);
        }
        groups[color].push(dot);
      }

      return groups.map((group, color) => {
        const layer = new Path2D();
        for (const dot of group) {
          addDisk(layer, dot.x, dot.y);
        }
        path.addPath(layer); // All four colors still share one lettering mask.
        if (tint === 1) return { path: layer, color: hoverDotColors[color] };
        const rgb = hoverRGB[color].map((value, i) => Math.round(baseRGB[i] + (value - baseRGB[i]) * tint));
        return { path: layer, color: "rgb(" + rgb.join(",") + ")" };
      });
    }

    function paintDots(tint) {
      const path = new Path2D();
      if (dotRadius * pixelRatio < 0.0125) return { path, layers: [] };
      const dots = tint ? [] : null;
      const budget = clamp(camera.zoom * 70 + width * height / 1800000, 0.7, 12);
      const densityExtent = (Math.hypot(width, height) / 2 + Math.SQRT2 * (dotRadius + 2)) / scale;
      for (const line of visible) {
        const { family, span, seed, centerT } = line;
        const extent = (span[1] - span[0]) / (2 * scale);
        function addDot(along, index, stream) {
          if (!Number.isFinite(along) || along < span[0] || along > span[1]) return;
          const x = line.x + line.ux * along, y = line.y + line.uy * along;
          if (dots) dots.push({ id: line.id + stream + index, x, y });
          else addDisk(path, x, y);
        }
        if (family.streamOffset !== undefined) {
          const motion = family.streamOffset + travel * line.sign + line.phase;
          const midpoint = centerT + (span[0] + span[1]) / (2 * scale) - motion;
          visitLattice(midpoint, extent + family.spacing / 2, family.spacing, budget, seed, index => {
            // Thin whole trips by stable particle ID so nothing vanishes mid-flight.
            if (line.skipRate && noise(seed ^ 0x2c1b3c6d, index) < line.skipRate) return;
            const position = (index + 0.08 + 0.84 * noise(seed ^ 0x52e30e61, index)) * family.spacing;
            addDot((position - centerT + motion) * scale, index, "/stream/");
          }, densityExtent + family.spacing / 2);
        }
        const run = line.index === 0 && homeRuns.get(family.index);
        if (run) {
          const origin = run.origin + travel * run.sign + line.phase;
          const middle = centerT + (span[0] + span[1]) / (2 * scale) - origin;
          visitLattice(middle, extent, run.pitch, budget, seed, index => {
            addDot((index * run.pitch - centerT + origin) * scale, index, "/run/");
          });
        }
      }
      const layers = dots ? hoverDotLayers(path, dots, tint) : [{ path, color: defaultDotColor }];
      for (const layer of layers) {
        ctx.fillStyle = layer.color;
        ctx.fill(layer.path);
      }
      return { path, layers };
    }

    function render(time, dt) {
      travel += dt * (mobile.matches ? 12 : 28) / fit;
      if (dirty || movingLines) rebuild(time);
      ctx.drawImage(backing, crop.x, crop.y, crop.width, crop.height);
      const { path, layers } = paintDots(tintAt(time * 1000));
      afterPaint?.(path, layers);
    }

    function animate(ms) {
      frame = 0;
      if (!width || !height || document.hidden || destroyed) return;
      const time = ms / 1000;
      render(time, previousTime === null ? 0 : Math.min(0.055, time - previousTime));
      previousTime = time;
      frame = requestAnimationFrame(animate);
    }

    function updatePlayback() {
      if (frame) cancelAnimationFrame(frame);
      previousTime = null;
      frame = width && height && !document.hidden && !destroyed ? requestAnimationFrame(animate) : 0;
    }

    function resize() {
      const rect = artworkFrame.getBoundingClientRect();
      view.left = (viewport?.offsetLeft || 0) - rect.left;
      view.top = (viewport?.offsetTop || 0) - rect.top;
      view.right = Math.min(rect.width, view.left + (viewport?.width || window.innerWidth));
      view.bottom = Math.min(rect.height, view.top + (viewport?.height || window.innerHeight));
      view.left = Math.max(0, view.left);
      view.top = Math.max(0, view.top);
      // Browser pinch zoom magnifies the layout without changing the DPR.
      // Keep the scene in full-frame coordinates and rasterize just the visible
      // slice, with a small margin for viewport movement between frames.
      const zoom = viewport?.scale || 1;
      const w = zoom > 1 ? Math.min(rect.width, Math.ceil(viewport.width) + 32) : rect.width;
      const h = zoom > 1 ? Math.min(rect.height, Math.ceil(viewport.height) + 32) : rect.height;
      const x = zoom > 1 ? clamp(Math.floor(viewport.offsetLeft - rect.left) - 16, 0, rect.width - w) : 0;
      const y = zoom > 1 ? clamp(Math.floor(viewport.offsetTop - rect.top) - 16, 0, rect.height - h) : 0;
      const ratio = Math.min((window.devicePixelRatio || 1) * zoom,
        Math.sqrt(9600000 / Math.max(1, w * h)));
      const radius = dotRadiusAt(camera.zoom);
      const layoutChanged = width !== rect.width || height !== rect.height;
      if (!layoutChanged && ratio === pixelRatio && radius === dotRadius &&
        x === crop.x && y === crop.y && w === crop.width && h === crop.height) return;
      Object.assign(crop, { x, y, width: w, height: h });
      width = rect.width;
      height = rect.height;
      pixelRatio = ratio;
      if (width && height) {
        fit = Math.max(width / artWidth, height / artHeight);
        scale = fit * camera.zoom;
        dotRadius = radius;
        canvas.style.left = x + "px";
        canvas.style.top = y + "px";
        canvas.style.width = w + "px";
        canvas.style.height = h + "px";
        const pixelsWide = Math.max(1, Math.round(w * ratio));
        const pixelsHigh = Math.max(1, Math.round(h * ratio));
        const sx = pixelsWide / w, sy = pixelsHigh / h;
        if (canvas.width !== pixelsWide || backing.width !== pixelsWide) canvas.width = backing.width = pixelsWide;
        if (canvas.height !== pixelsHigh || backing.height !== pixelsHigh) canvas.height = backing.height = pixelsHigh;
        for (const context of [ctx, background]) {
          context.setTransform(sx, 0, 0, sy, -x * sx, -y * sy);
        }
        if (layoutChanged) {
          if (!homeRuns.size) seedHomeRuns(rect);
          positionMenuStrands(rect);
        }
        dirty = true;
        render(performance.now() / 1000, 0);
      } else if (layoutChanged) {
        // Keep the zoom, particle positions and clock, but release both
        // full-resolution bitmaps while a project occupies the screen.
        canvas.width = backing.width = 1;
        canvas.height = backing.height = 1;
      }
      if (!width || !height || !frame) updatePlayback();
    }

    function zoomBy(factor, anchorX, anchorY, destX = anchorX, destY = anchorY) {
      if (!(factor > 0) || !width || !height) return;
      const zoom = Math.max(1, camera.zoom * factor);
      if (zoom === camera.zoom) {
        // A pinch can still move its midpoint at the minimum scale.
        if (destX !== anchorX || destY !== anchorY) panBy(destX - anchorX, destY - anchorY);
        return;
      }
      const nextScale = fit * zoom;
      const radius = dotRadiusAt(zoom);
      const x = camera.x + (anchorX - width / 2) / scale - (destX - width / 2) / nextScale;
      const y = camera.y + (anchorY - height / 2) / scale - (destY - height / 2) / nextScale;
      // Guard against arithmetic overflow during very deep zooms.
      if (!(nextScale > 0) || ![x, y, nextScale, radius, Math.hypot(width, height) / nextScale]
        .every(Number.isFinite)) return;
      camera.x = x;
      camera.y = y;
      camera.zoom = zoom;
      scale = nextScale;
      dotRadius = radius;
      dirty = true;
    }

    function panBy(dx, dy) {
      const x = camera.x - dx / scale, y = camera.y - dy / scale;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      camera.x = x;
      camera.y = y;
      dirty = true;
    }

    function addGust(x, y, dx, dy, radial) {
      if (!width || !height) return;
      const time = performance.now() / 1000;
      if (dirty) rebuild(time);
      const clickRadius = clamp(Math.min(width, height) * 0.37, 115, 205);
      const radius = radial ? clickRadius : 75;
      const coastShare = 0.28;
      const travelLength = Math.hypot(dx, dy);
      if (!radial && !(travelLength > 0)) return;
      for (const line of interactive) {
        const { family, index, id } = line;
        const perpendicular = (x - width / 2) * line.nx + (y - height / 2) * line.ny;
        const signed = line.distance - perpendicular;
        const to = signed / radius;
        let contactX = x, contactY = y;
        let sweptTravel = 0, from = to;
        if (radial) {
          if (Math.abs(to) >= 1) continue;
        } else {
          // Integrate the brush across the pointer segment. A single coalesced
          // move and several short moves deliver the same distance-weighted push.
          from += (dx * line.nx + dy * line.ny) / radius;
          const a = clamp(from, -1, 1), b = clamp(to, -1, 1);
          const length = to - from;
          const inside = Math.abs(length) < 1e-8 ? 1 : (b - a) / length;
          sweptTravel = travelLength * inside * (1 - (a * a + a * b + b * b) / 3);
          if (!(sweptTravel > 0)) continue;
          const middle = Math.abs(length) < 1e-8 ? 0.5 : ((a + b) / 2 - from) / length;
          contactX -= (1 - middle) * dx;
          contactY -= (1 - middle) * dy;
        }
        let edit = edits.get(id);
        if (!edit) {
          const rest = { angle: 0, normal: line.restingNormal, phase: 0,
            ux: family.ux, uy: family.uy, nx: family.nx, ny: family.ny };
          edit = { family, index, pose: rest, destination: rest, motion: null, pass: null };
          edits.set(id, edit);
        }
        // An off-center pivot lets the strand swing as well as slide.
        const along = (contactX - width / 2) * line.ux + (contactY - height / 2) * line.uy;
        const contact = line.centerT + along / scale - line.phase;
        const group = Math.floor(contact / family.spacing);
        const leverSide = noise(line.seed ^ 0x51e3a12b, group) < 0.5 ? -1 : 1;
        const lever = (0.58 + 0.68 * noise(line.seed, group)) * radius * leverSide / scale;
        const material = contact + lever;
        let turn, slideX, slideY;
        if (radial) {
          const weight = (1 - to * to) ** 3;
          const side = Math.abs(signed) < 1e-6 ? (line.seed & 1 ? -1 : 1) : Math.sign(signed);
          turn = -side * leverSide * weight * (0.105 + 0.16 * noise(line.seed, 33));
          const lift = side * weight * radius * (0.085 + 0.105 * noise(line.seed, 71)) / scale;
          const drift = weight * radius * (noise(line.seed, 19) - 0.5) * 0.16 / scale;
          slideX = line.nx * lift + line.ux * drift;
          slideY = line.ny * lift + line.uy * drift;
          edit.pass = null;
        } else {
          const sx = dx / travelLength, sy = dy / travelLength;
          const pass = edit.pass;
          const continuing = pass && time - pass.time < 0.35 && pass.scale === scale &&
            Math.abs(from) < 1 && sx * pass.sx + sy * pass.sy > -0.25;
          const used = continuing ? pass.travel : 0;
          const clickLift = clickRadius * (0.085 + 0.105 * noise(line.seed, 71));
          const cap = Math.min(72, 0.85 * clickLift / (0.27 * (1 + coastShare)));
          const amount = Math.min(sweptTravel, Math.max(0, cap - used));
          // Long glides along a single needle stay gentle. Leaving the brush,
          // pausing or reversing the pointer starts a fresh pass.
          edit.pass = Math.abs(to) < 1 ? { time, scale, sx, sy, travel: used + amount } : null;
          if (amount <= 0) continue;
          const normalMotion = sx * line.nx + sy * line.ny;
          const tangentMotion = sx * line.ux + sy * line.uy;
          const glancing = (line.seed & 1 ? -1 : 1) * 0.12 * tangentMotion;
          turn = -leverSide * (normalMotion + glancing) * amount * 0.00115;
          slideX = sx * amount * 0.27 / scale;
          slideY = sy * amount * 0.27 / scale;
        }
        sampleEdit(edit, time);
        moveStrand(edit, material, turn, slideX, slideY, time, radial ? 0.44 : 0);
        if (!radial) {
          const sx = dx / travelLength, sy = dy / travelLength;
          const old = edit.coast;
          // Carry momentum along the hand's new direction. A reversal starts
          // moving the strand the other way on this very input sample.
          const carry = old ? (1 - old.progress) * Math.max(0, sx * old.sx + sy * old.sy) : 0;
          edit.coast = { at: time, progress: 0, material, sx, sy,
            turn: turn * coastShare + (old ? old.turn * carry : 0),
            dx: slideX * coastShare + (old ? old.dx * carry : 0),
            dy: slideY * coastShare + (old ? old.dy * carry : 0) };
        }
      }
      movingLines = true;
    }

    const observer = new ResizeObserver(resize);
    observer.observe(artworkFrame);
    window.addEventListener("resize", resize);
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    document.addEventListener("visibilitychange", updatePlayback);
    resize();
    return {
      zoomBy, panBy,
      setButtonHovered,
      blow(x, y) { addGust(x, y, 0, 0, true); },
      sweep(x, y, dx, dy) { addGust(x, y, dx, dy, false); },
      destroy() {
        destroyed = true;
        updatePlayback();
        observer.disconnect();
        window.removeEventListener("resize", resize);
        viewport?.removeEventListener("resize", resize);
        viewport?.removeEventListener("scroll", resize);
        document.removeEventListener("visibilitychange", updatePlayback);
      }
    };
  };

  // Endpoints traced from the original 600 × 900 portrait, in its local coordinates.
  const strandData = [
    [599.3, 654.8, 0.4, 747.0],
    [599.3, 740.3, 0.2, 697.1],
    [599.3, 401.3, 0.0, 400.0],
    [599.3, 372.0, 0.7, 372.0],
    [599.3, 621.7, 0.0, 775.3],
    [599.3, 579.7, 106.6, 0.2],
    [599.3, 71.7, 0.3, 37.7],
    [545.0, 899.3, 295.7, 0.6],
    [599.3, 532.9, 0.1, 660.3],
    [599.3, 598.1, 0.6, 535.2],
    [599.3, 446.3, 42.8, 898.9],
    [599.3, 411.6, 0.4, 376.2],
    [599.3, 394.8, 0.2, 409.2],
    [599.3, 405.8, 0.4, 384.8],
    [599.3, 145.0, 206.8, 898.9],
    [599.3, 10.0, 0.7, 10.0],
    [599.3, 544.5, 0.0, 658.3],
    [465.2, 899.3, 445.6, 0.2],
    [538.3, 899.3, 0.5, 366.2],
    [535.5, 0.0, 360.7, 899.2],
    [599.3, 374.8, 0.2, 390.5],
    [599.3, 636.8, 0.3, 532.5],
    [599.3, 565.6, 0.2, 636.5],
    [599.3, 380.7, 0.0, 385.9],
    [557.1, 899.3, 402.7, 0.5],
    [599.3, 374.2, 0.4, 395.1],
    [599.3, 648.4, 0.1, 541.4],
    [564.8, 899.3, 402.3, 0.6],
    [599.3, 363.7, 0.5, 340.2],
    [599.3, 399.6, 0.1, 429.7],
    [599.3, 897.5, 0.3, 768.8],
    [599.3, 388.0, 0.0, 389.3],
    [599.3, 721.8, 0.2, 610.7],
    [538.5, 899.3, 0.2, 370.4],
    [599.3, 381.9, 0.1, 372.7],
    [599.3, 668.4, 0.1, 808.1],
    [517.8, 899.3, 0.1, 403.7],
    [599.3, 35.6, 0.2, 634.8],
    [599.3, 610.9, 0.4, 544.0],
    [517.8, 899.3, 0.4, 408.3],
    [599.3, 253.9, 334.5, 0.3],
    [599.3, 845.7, 0.2, 441.6],
    [423.7, 899.3, 380.5, 0.4],
    [599.3, 745.0, 0.2, 583.0],
    [599.3, 396.6, 0.1, 388.7],
    [599.3, 807.8, 0.2, 208.6],
    [599.3, 625.7, 0.1, 530.8],
    [599.3, 591.2, 0.2, 548.0],
    [492.2, 899.3, 419.5, 0.3],
    [599.3, 691.9, 0.5, 668.4],
    [599.3, 211.3, 0.7, 211.3],
    [599.3, 355.3, 0.0, 348.7],
    [599.3, 484.2, 0.1, 846.0],
    [599.3, 535.8, 0.2, 464.9],
    [599.3, 620.7, 0.3, 533.9],
    [599.3, 698.8, 0.5, 660.8],
    [599.3, 697.1, 0.1, 120.9],
    [537.6, 899.3, 0.4, 359.8],
    [599.3, 351.4, 0.6, 435.5],
    [599.3, 103.1, 0.1, 820.4],
    [498.7, 0.0, 114.9, 898.8],
    [599.3, 35.5, 0.0, 707.0],
    [599.3, 488.7, 0.2, 683.4],
    [599.3, 754.0, 0.4, 599.1],
    [599.3, 333.5, 268.0, 898.9],
    [599.3, 766.9, 0.1, 588.0],
    [401.4, 0.0, 0.0, 597.8],
    [599.3, 257.0, 0.6, 346.4],
    [599.3, 151.6, 0.2, 750.8],
    [599.3, 387.3, 0.0, 386.0],
    [599.3, 377.3, 125.5, 898.9],
    [549.8, 0.0, 338.2, 898.8],
    [599.3, 172.3, 0.4, 828.8],
    [599.3, 628.4, 0.5, 560.1],
    [599.3, 390.1, 0.5, 352.2],
    [599.3, 388.4, 0.4, 366.2],
    [599.3, 36.2, 0.0, 696.0],
    [524.2, 0.0, 498.7, 899.0],
    [599.3, 613.1, 0.2, 536.9],
    [599.3, 621.0, 0.5, 781.5],
    [599.3, 718.2, 0.2, 119.1],
    [599.3, 793.6, 0.2, 194.5],
    [599.3, 709.5, 330.9, 899.2],
    [599.3, 274.3, 0.0, 802.2],
    [599.3, 556.4, 0.4, 648.6],
    [561.8, 0.0, 207.8, 898.8],
    [599.3, 151.0, 0.1, 768.8],
    [420.5, 0.0, 278.2, 898.8],
    [599.3, 209.1, 0.2, 808.3],
    [536.2, 0.0, 351.2, 899.2],
    [599.3, 362.2, 0.4, 416.0],
    [599.3, 444.0, 0.7, 444.0],
    [599.3, 741.8, 0.2, 142.6],
    [599.3, 688.4, 0.6, 632.1],
    [599.3, 765.5, 0.5, 219.1],
    [599.3, 188.4, 0.2, 787.5],
    [599.3, 179.0, 0.2, 778.1],
    [599.3, 747.5, 0.1, 542.6],
    [599.3, 183.7, 0.2, 782.8],
    [595.0, 0.0, 5.4, 899.3],
    [599.3, 792.8, 0.0, 209.0],
    [599.3, 561.8, 0.1, 619.5],
    [599.3, 199.7, 0.2, 798.8],
    [599.3, 677.0, 0.3, 509.5],
    [516.7, 899.3, 256.7, 0.2],
    [599.3, 811.6, 0.2, 212.4],
    [599.3, 370.3, 0.3, 414.8],
    [599.3, 210.2, 156.1, 899.2],
    [599.3, 267.6, 0.2, 866.7],
    [509.2, 899.3, 297.6, 0.6],
    [599.3, 470.8, 0.6, 848.6],
    [599.3, 364.2, 0.4, 399.6],
    [515.1, 899.3, 270.0, 0.2],
    [599.3, 121.0, 224.0, 899.2],
    [599.3, 759.9, 0.1, 513.3],
    [599.3, 430.4, 52.9, 899.2],
    [599.3, 771.0, 0.2, 171.9],
    [599.3, 787.0, 0.2, 187.9],
    [599.3, 646.7, 0.3, 531.6],
    [599.3, 204.4, 0.2, 803.6],
    [599.3, 395.4, 0.0, 400.6],
    [599.3, 197.2, 0.4, 748.4],
    [599.3, 151.5, 0.4, 758.3],
    [599.3, 828.8, 0.5, 447.3],
    [512.2, 899.3, 302.6, 0.1],
    [599.3, 698.2, 0.3, 653.7],
    [599.3, 753.2, 0.0, 118.9],
    [599.3, 359.5, 0.1, 423.8],
    [599.3, 662.2, 0.4, 549.8],
    [599.3, 261.0, 0.2, 860.1],
    [599.3, 165.8, 0.2, 764.9],
    [512.8, 899.3, 396.4, 0.2],
    [599.3, 220.4, 0.2, 819.6],
    [599.3, 134.8, 66.8, 898.8],
    [599.3, 278.9, 0.2, 878.0],
    [599.3, 273.8, 0.4, 813.1],
    [566.7, 899.3, 60.5, 0.0],
    [599.3, 412.0, 46.5, 898.9],
    [599.3, 170.3, 193.4, 898.8],
    [599.3, 420.3, 120.4, 899.3],
    [599.3, 602.1, 0.1, 503.2],
    [599.3, 639.0, 0.2, 39.9],
    [599.3, 383.5, 83.6, 899.3],
    [599.3, 409.0, 109.1, 899.3],
    [599.3, 368.5, 68.5, 899.3],
    [599.3, 770.8, 0.1, 549.7],
    [406.5, 899.3, 386.9, 0.2],
    [599.3, 722.4, 0.6, 673.9],
    [599.3, 169.8, 180.6, 898.8],
    [599.3, 632.9, 166.8, 899.2],
    [544.0, 899.3, 469.4, 0.4],
    [505.2, 899.3, 404.7, 0.3],
    [582.5, 899.3, 0.3, 317.1],
    [599.3, 636.6, 0.0, 488.5],
    [599.3, 18.5, 0.1, 661.2],
    [599.3, 15.6, 0.0, 638.9],
    [599.3, 543.1, 0.6, 480.2],
    [599.3, 25.7, 0.4, 758.8],
    [599.3, 368.7, 0.7, 368.7],
    [599.3, 342.9, 0.5, 459.3],
    [599.3, 215.7, 0.2, 814.9],
    [599.3, 347.2, 0.3, 447.4],
    [599.3, 737.7, 0.4, 519.7],
    [526.0, 899.3, 403.6, 0.3],
    [599.3, 774.4, 0.6, 396.6],
    [599.3, 430.7, 0.2, 379.6],
    [599.3, 753.8, 0.6, 473.0],
    [599.3, 365.6, 65.7, 899.3],
    [599.3, 761.6, 0.2, 162.4],
    [599.3, 249.7, 0.2, 848.8],
    [558.6, 899.3, 238.0, 0.1],
    [599.3, 379.8, 79.8, 899.3],
    [599.3, 554.0, 0.6, 638.2],
    [599.3, 891.7, 0.2, 292.5],
    [599.3, 415.0, 0.0, 386.2],
    [599.3, 413.7, 113.8, 899.3],
    [599.3, 811.0, 78.8, 899.3],
    [599.3, 548.8, 0.6, 638.3],
    [599.3, 429.6, 232.4, 899.3],
    [599.3, 533.7, 0.4, 487.9],
    [599.3, 163.2, 0.1, 623.0],
    [599.3, 756.9, 0.2, 157.7],
    [599.3, 389.8, 55.3, 899.3],
    [599.3, 422.4, 233.7, 898.9],
    [599.3, 775.3, 0.5, 369.5],
    [599.3, 752.9, 0.6, 478.5],
    [599.3, 508.7, 0.5, 749.1],
    [599.3, 356.2, 56.3, 899.3],
    [412.6, 0.0, 107.5, 899.0],
    [423.7, 0.0, 89.7, 899.3],
    [599.3, 601.1, 0.2, 519.5],
    [599.3, 545.0, 0.6, 638.4],
    [599.3, 760.4, 0.5, 554.2],
    [599.3, 235.1, 0.2, 622.3],
    [331.6, 0.0, 205.2, 899.2],
    [599.3, 648.5, 0.2, 49.3],
    [537.5, 0.0, 116.1, 898.7],
    [599.3, 143.3, 0.1, 639.5],
    [599.3, 172.4, 83.3, 899.1],
    [599.3, 884.8, 399.2, 0.5],
    [599.3, 381.1, 55.9, 899.0],
    [599.3, 42.2, 0.2, 641.4],
    [599.3, 682.3, 0.4, 628.6],
    [599.3, 314.1, 154.6, 898.9],
    [599.3, 374.6, 0.5, 123.4],
    [599.3, 766.4, 0.6, 461.3],
    [497.2, 0.0, 291.8, 898.8],
    [599.3, 164.6, 319.3, 899.0],
    [593.3, 899.3, 481.0, 0.3],
    [599.3, 781.8, 148.0, 0.1],
    [599.3, 682.6, 0.0, 676.1],
    [599.3, 755.4, 0.2, 630.7],
    [468.4, 0.0, 307.8, 899.1],
    [599.3, 232.7, 0.0, 231.3],
    [599.3, 462.9, 0.2, 850.1],
    [599.3, 516.6, 0.4, 660.4],
    [599.3, 587.9, 0.1, 557.8],
    [476.4, 0.0, 0.2, 751.1],
    [599.3, 58.1, 0.0, 552.1],
    [599.3, 758.4, 78.2, 0.2],
    [524.1, 899.3, 199.1, 0.3],
    [599.3, 747.8, 0.5, 495.1],
    [599.3, 371.6, 0.5, 433.2],
    [462.6, 0.0, 52.9, 899.0],
    [599.3, 565.5, 0.3, 610.0],
    [599.3, 411.8, 0.2, 394.8],
    [599.3, 324.2, 0.5, 349.0],
    [599.3, 217.0, 0.3, 642.3],
    [599.3, 632.3, 0.0, 409.7],
    [599.3, 497.0, 0.1, 81.3],
    [599.3, 676.4, 369.8, 0.3],
    [599.3, 703.6, 0.0, 886.8],
    [599.3, 745.5, 0.5, 565.3],
    [599.3, 6.7, 0.1, 548.7],
    [437.4, 899.3, 388.3, 0.0],
    [599.3, 185.1, 0.2, 797.4],
    [599.3, 593.9, 0.0, 553.3],
    [599.3, 260.1, 0.4, 821.1],
    [599.3, 347.0, 0.5, 463.4],
    [599.3, 464.8, 33.4, 899.1],
    [599.3, 537.3, 0.6, 642.9],
    [599.3, 776.6, 0.0, 628.6],
    [449.1, 899.3, 0.1, 63.7],
    [497.6, 899.3, 83.1, 0.3],
    [599.3, 205.6, 0.4, 623.0],
    [599.3, 687.1, 109.6, 0.5],
    [599.3, 607.9, 0.5, 570.0],
    [599.3, 259.2, 0.4, 608.5],
    [599.3, 200.1, 0.5, 623.3],
    [599.3, 536.3, 63.3, 0.3],
    [599.3, 591.3, 65.9, 899.3],
    [583.0, 899.3, 79.4, 0.1],
    [599.3, 99.6, 312.3, 899.0],
    [439.3, 899.3, 0.2, 300.4],
    [599.3, 404.1, 537.5, 899.0],
    [376.5, 899.3, 125.1, 0.5],
    [599.3, 432.6, 0.6, 335.0],
    [537.1, 899.3, 0.5, 321.4],
    [599.3, 267.1, 0.4, 500.0],
    [599.3, 719.4, 11.8, 0.3],
    [599.3, 792.4, 0.3, 536.6],
    [599.3, 77.7, 0.2, 646.3],
    [599.3, 644.1, 0.5, 680.7],
    [599.3, 670.1, 0.3, 96.6],
    [599.3, 440.7, 0.4, 314.8],
    [441.4, 899.3, 94.0, 0.1],
    [599.3, 168.3, 367.2, 899.0],
    [599.3, 540.3, 0.4, 678.6],
    [557.9, 899.3, 97.4, 0.4],
    [409.3, 899.3, 84.3, 0.3],
    [599.3, 532.0, 0.4, 640.4],
    [439.6, 899.3, 211.3, 0.5],
    [599.3, 601.8, 0.1, 867.1],
    [484.1, 899.3, 0.1, 124.8],
    [599.3, 136.6, 0.5, 573.7],
    [599.3, 326.3, 0.6, 456.3],
    [171.6, 899.3, 0.2, 570.0],
    [599.3, 578.3, 105.1, 899.3],
    [599.3, 619.9, 42.1, 899.2],
    [599.3, 529.7, 69.9, 0.3],
    [417.6, 899.3, 0.3, 150.4],
    [599.3, 274.7, 226.8, 0.3],
    [599.3, 744.0, 256.8, 899.2],
    [599.3, 456.0, 0.7, 456.0],
    [63.3, 899.3, 6.3, 0.5],
    [599.3, 535.0, 0.1, 634.0],
    [599.3, 388.0, 0.6, 116.7],
    [599.3, 107.3, 0.7, 107.3],
    [599.3, 822.5, 0.2, 779.3],
    [599.3, 44.3, 0.0, 538.3],
    [566.9, 899.3, 561.1, 0.0],
    [599.3, 616.7, 79.1, 899.2],
    [599.3, 303.5, 0.2, 232.6],
    [599.3, 669.6, 0.2, 686.6],
    [599.3, 588.1, 1.2, 0.2],
    [401.7, 899.3, 0.1, 196.7],
    [599.3, 468.9, 0.2, 278.5],
    [599.3, 533.7, 0.4, 688.6],
    [599.3, 500.3, 0.2, 457.1],
    [599.3, 65.5, 0.3, 675.1],
    [599.3, 429.1, 0.1, 301.7],
    [507.7, 0.0, 0.2, 503.1],
    [556.1, 899.3, 0.5, 728.2],
    [599.3, 564.5, 116.8, 899.2],
    [418.4, 899.3, 0.1, 394.1],
    [599.3, 488.0, 272.0, 0.4],
    [599.3, 509.3, 55.8, 0.3],
    [599.3, 324.1, 0.2, 291.4],
    [599.3, 317.8, 401.8, 0.2],
    [458.8, 899.3, 0.2, 369.5],
    [599.3, 230.3, 0.6, 120.7],
    [599.3, 534.3, 103.5, 0.3],
    [599.3, 152.8, 0.7, 78.0],
    [599.3, 5.1, 0.2, 620.2],
    [599.3, 179.1, 0.4, 35.3],
    [599.3, 402.3, 0.6, 118.4],
    [599.3, 453.5, 0.3, 62.6],
    [599.3, 817.5, 0.6, 630.2],
    [599.3, 701.0, 332.9, 899.0],
    [599.3, 813.5, 0.1, 634.6],
    [599.3, 386.0, 470.3, 898.7],
    [599.3, 154.1, 0.2, 381.1],
    [599.3, 544.1, 114.1, 0.5],
    [555.5, 899.3, 0.1, 540.4],
    [599.3, 313.7, 0.3, 164.4],
    [524.6, 0.0, 0.2, 411.6],
    [599.3, 531.9, 480.1, 899.0],
    [599.3, 808.2, 0.1, 649.0],
    [599.3, 441.4, 0.6, 48.8],
    [599.3, 502.0, 313.4, 899.2],
    [599.3, 12.6, 0.1, 422.5],
    [599.3, 266.4, 0.0, 97.3],
    [599.3, 367.1, 0.5, 203.9],
    [599.3, 807.5, 474.6, 899.0],
    [310.2, 0.0, 0.1, 216.1],
    [599.3, 287.6, 252.2, 0.2],
    [599.3, 125.4, 0.0, 130.6],
    [599.3, 664.7, 63.1, 899.3],
    [480.3, 0.0, 0.3, 363.3],
    [175.6, 0.0, 0.1, 775.7],
    [599.3, 193.4, 0.3, 211.7],
    [556.1, 899.3, 0.3, 753.0],
    [70.4, 899.3, 0.0, 461.6],
    [599.3, 86.9, 0.1, 37.1],
    [319.3, 0.0, 0.1, 212.3],
    [599.3, 834.6, 0.2, 743.7],
    [599.3, 127.4, 0.4, 381.6],
    [336.2, 0.0, 0.2, 510.0],
    [41.2, 899.3, 0.2, 818.5],
    [599.3, 842.6, 304.1, 899.3],
    [599.3, 838.0, 423.0, 899.2],
    [600, 545.69, 0, 621.81],
    [600, 552.52, 0, 614.53],
    [600, 525.75, 0, 627.35]
  ];
})();
