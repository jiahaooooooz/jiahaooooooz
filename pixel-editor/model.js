// Orthographic camera and interactions for the same mesh used by the exporters.
(() => {
  'use strict';

  const TAU = 2 * Math.PI;
  const INTRO_MS = 1660;
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const wrap = a => a - TAU * Math.round(a / TAU);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function ease(t) {
    t = clamp(t, 0, 1);
    return t < 0.5 ? 4*t*t*t : 1 - 4*(1-t)**3;
  }

  // World Y points up. Project to screen coordinates (positive Y down)
  // after applying Rz(-roll) * Rx(pitch) * Ry(yaw).
  function basis(yaw, pitch, roll) {
    const cp = Math.cos(pitch), cy = Math.cos(yaw), cr = Math.cos(roll);
    const sp = Math.sin(pitch), sy = Math.sin(yaw), sr = Math.sin(roll);
    return [
      [cy*cr + sp*sy*sr, cy*sr - sp*sy*cr, -cp*sy],
      [cp*sr, -cp*cr, sp],
      [sy*cr - sp*cy*sr, sy*sr + sp*cy*cr, cp*cy]
    ];
  }

  // Record the support of each occupied column once. Projecting those
  // bounds is much cheaper than visiting every tessellated face on drag.
  function cameraData(mesh) {
    const columns = new Map();
    for (const face of mesh.faces) {
      let bounds = columns.get(face.index);
      if (!bounds) {
        bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        columns.set(face.index, bounds);
      }
      for (const point of face.points) {
        for (let i=0; i<3; i++) {
          bounds[i] = Math.min(bounds[i], point[i]);
          bounds[i+3] = Math.max(bounds[i+3], point[i]);
        }
      }
    }
    // A sparse drawing can have an empty center. At high magnification
    // keep at least one occupied column in the camera's field of view.
    let nearest = Infinity, anchor = [0,0,0];
    for (const box of columns.values()) {
      const point = [0,1,2].map(i => clamp(0, box[i], box[i+3]));
      const distance = Math.hypot(...point);
      if (distance < nearest) {
        nearest = distance;
        anchor = point;
      }
    }
    const boxes = Array.from(columns.values());
    const home = mesh.pose || [0,0,0];
    return {
      size: mesh.size, center: mesh.center, home, anchor, boxes,
      homeSpan: boundsOf(boxes, basis(...home)).span,
      depth: Math.hypot(...mesh.max) + 1
    };
  }

  function boundsOf(boxes, [a,b,c]) {
    let l=Infinity, r=-Infinity, t=Infinity, bottom=-Infinity;
    for (const box of boxes) {
      const x=(box[0]+box[3])*0.5, y=(box[1]+box[4])*0.5, z=(box[2]+box[5])*0.5;
      const dx=box[3]-x, dy=box[4]-y, dz=box[5]-z;
      const u=a[0]*x+b[0]*y+c[0]*z, v=a[1]*x+b[1]*y+c[1]*z;
      const du=Math.abs(a[0])*dx+Math.abs(b[0])*dy+Math.abs(c[0])*dz;
      const dv=Math.abs(a[1])*dx+Math.abs(b[1])*dy+Math.abs(c[1])*dz;
      l=Math.min(l,u-du); r=Math.max(r,u+du);
      t=Math.min(t,v-dv); bottom=Math.max(bottom,v+dv);
    }
    return { x:(l+r)*0.5, y:(t+bottom)*0.5, span:Math.max(r-l,bottom-t) };
  }

  function projection(axes, depth, scale, cx, cy) {
    const matrix = new Float32Array(16);
    for (let i=0; i<3; i++) {
      matrix[4*i]   =  2*scale*axes[i][0];
      matrix[4*i+1] = -2*scale*axes[i][1];
      matrix[4*i+2] = -axes[i][2]/depth;
    }
    matrix[12]=2*cx;
    matrix[13]=-2*cy;
    matrix[15]=1;
    return matrix;
  }

  // Fit the complete silhouette at the captured angle, independent of the
  // preview's zoom, toolbar offset, screen size and device pixel ratio.
  function renderStill(canvas, mesh, pixels) {
    const { boxes, depth, home } = cameraData(mesh);
    const axes = basis(...home);
    const { x, y, span } = boundsOf(boxes, axes);
    const scale = .84 / span;
    const draw = window.PixelRenderer.create(canvas, mesh, pixels);
    draw(projection(axes, depth, scale, -x*scale, -y*scale), 1, INTRO_MS);
  }

  function render(s) {
    const { data, yaw, pitch, roll, amount, zoom, intro } = s;
    const { flat, fit, center, boxes, depth, anchor } = data;
    if (!flat) return;
    const axes = basis(yaw, pitch, roll);
    const bounds = boundsOf(boxes, axes);
    const scale = lerp(flat, Math.min(fit, 0.94 / bounds.span), amount) * zoom;
    const [a,b,c] = axes;
    const pan = Math.max(0, 1 - 1/(zoom*zoom));
    const pivot = i => a[i]*anchor[0]+b[i]*anchor[1]+c[i]*anchor[2];
    // The starting and final flat frames use the pixel grid's original
    // origin, including the displacement of an off-center drawing.
    const cx = lerp(flat*center[0], -scale*lerp(bounds.x, pivot(0), pan), amount);
    const cy = lerp(-flat*center[1], -scale*lerp(bounds.y, pivot(1), pan), amount);
    s.draw(projection(axes, depth, scale, cx, cy), ease(amount*3.5), intro);
    if (intro === INTRO_MS) s.guide?.paint(data.side);
  }

  let view = null;

  function resize(paintNow = true) {
    if (!view) return;
    const { canvas, data } = view;
    const side = canvas.getBoundingClientRect().width;
    if (!side) return;
    data.side = side;
    // A fixed home scale avoids changing apparent size on every drag.
    // Both modes use the exact same square. Keep the extrusion inside it
    // with a little breathing room for rotation at the default zoom.
    data.flat = 1 / data.size;
    data.fit = Math.min(Math.max(data.flat * 1.6, 0.16), 0.9 / data.homeSpan);
    const width = Math.round(side * clamp(window.devicePixelRatio, 2, 3));
    if (width !== canvas.width || width !== canvas.height) canvas.width = canvas.height = width;
    if (paintNow) render(view);
  }

  function releaseDrag({ surface, pointers }) {
    for (const id of pointers.keys()) {
      if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
    }
    pointers.clear();
    surface.classList.remove('is-dragging');
  }

  function dispose() {
    if (!view) return;
    const { surface, events, frame, touchAction } = view;
    cancelAnimationFrame(frame);
    events.abort();
    releaseDrag(view);
    surface.style.touchAction = touchAction;
    view = null;
  }

  function animate(s, duration, update, done, hold = 0) {
    cancelAnimationFrame(s.frame);
    const start = performance.now();
    let previous = -1;
    function step(time) {
      if (view !== s) return;
      const elapsed = reduceMotion.matches ? duration + hold : Math.max(0, time - start);
      const active = Math.min(duration, elapsed);
      if (active !== previous) {
        update(active);
        render(s);
        previous = active;
      }
      if (elapsed < duration + hold) s.frame = requestAnimationFrame(step);
      else done?.();
    }
    step(start);
  }

  function setPose([yaw,pitch,roll]) {
    const s = view, zoom = s.zoom;
    const dx = wrap(s.yaw-yaw), dy = wrap(s.pitch-pitch), dz = wrap(s.roll-roll);
    releaseDrag(s);
    s.canvas.focus({ preventScroll: true });
    const tail = Math.exp(-620 / 146);
    animate(s, 620, ms => {
      const k = (Math.exp(-ms / 146) - tail) / (1 - tail);
      s.yaw = yaw + dx*k;
      s.pitch = pitch + dy*k;
      s.roll = roll + dz*k;
      s.zoom = lerp(1, zoom, k);
    });
  }

  function reset() {
    if (view?.ready) setPose(view.data.home);
  }

  // Keep the current orbit and zoom when only the extrusion changes.
  function replaceMesh(mesh, pixels) {
    if (!view?.ready) return;
    cancelAnimationFrame(view.frame);
    releaseDrag(view);
    view.data = cameraData(mesh);
    view.draw = window.PixelRenderer.create(view.canvas, mesh, pixels);
    resize();
  }

  function controls(s) {
    const { canvas, surface, pointers } = s;
    const listen = (target, type, fn) => target.addEventListener(type, fn, { signal: s.events.signal, passive: false });
    const blocked = e => e.target.closest('.bar, .popup, button, a, input, textarea, select, [contenteditable]');
    let vx = 0, vy = 0, last = 0, pinch = 0;
    // Only a user turn counts, not the opening spin, zoom or reset animation.
    function turn(dx, dy) {
      if (!dx && !dy) return;
      s.yaw = wrap(s.yaw + dx);
      s.pitch = wrap(s.pitch + dy);
      s.guide?.dismiss();
      s.guide = null;
    }
    function distance() {
      const [a,b] = pointers.values();
      return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }
    function coast(time) {
      if (s !== view || !s.ready || pointers.size || reduceMotion.matches) return;
      const dt = clamp(time - last, 0, 50);
      last = time;
      const damping = Math.exp(-dt / 215);
      vx *= damping;
      vy *= damping;
      if (Math.hypot(vx, vy) < 0.000025) return;
      s.yaw = wrap(s.yaw + vx * dt);
      s.pitch = wrap(s.pitch + vy * dt);
      render(s);
      s.frame = requestAnimationFrame(coast);
    }
    listen(surface, 'pointerdown', e => {
      if (!s.ready || e.button !== 0 || pointers.size > 1 || blocked(e)) return;
      e.preventDefault();
      cancelAnimationFrame(s.frame);
      canvas.focus({ preventScroll: true });
      surface.setPointerCapture(e.pointerId);
      surface.classList.add('is-dragging');
      pointers.set(e.pointerId, e);
      if (pointers.size === 2) pinch = distance();
      last = performance.now();
      vx = vy = 0;
    });
    listen(surface, 'pointermove', e => {
      const prev = pointers.get(e.pointerId);
      if (!prev || !s.ready) return;
      pointers.set(e.pointerId, e);
      const now = performance.now();
      if (pointers.size === 2) {
        const d = distance();
        if (pinch && d) s.zoom = clamp(s.zoom * d/pinch, 0.4, 3);
        pinch = d;
        vx = vy = 0;
      } else {
        const dx = (e.clientX - prev.clientX) * 0.009;
        const dy = (e.clientY - prev.clientY) * 0.009;
        turn(dx, dy);
        const dt = Math.max(8, now - last);
        vx = lerp(vx, clamp(dx/dt, -0.022, 0.022), 0.52);
        vy = lerp(vy, clamp(dy/dt, -0.022, 0.022), 0.52);
      }
      last = now;
      render(s);
    });
    const end = e => {
      if (!pointers.delete(e.pointerId) || pointers.size || !s.ready) return;
      surface.classList.remove('is-dragging');
      const now = performance.now();
      if (e.type === 'pointerup' && now - last < 120 && (vx || vy) && !reduceMotion.matches) {
        cancelAnimationFrame(s.frame);
        last = now;
        s.frame = requestAnimationFrame(coast);
      }
    };
    for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(surface, type, end);
    listen(window, 'blur', () => releaseDrag(s));
    listen(canvas, 'wheel', e => {
      if (!s.ready) return;
      e.preventDefault();
      cancelAnimationFrame(s.frame);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientWidth : 1);
      s.zoom = clamp(s.zoom * Math.exp(-delta * 0.002), 0.4, 3);
      render(s);
    });
    listen(surface, 'dblclick', e => {
      if (!blocked(e)) reset();
    });
    listen(canvas, 'keydown', e => {
      if (!s.ready || e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === '0') {
        e.preventDefault();
        setPose([0,0,0]);
        return;
      }
      const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key];
      if (!delta) return;
      e.preventDefault();
      cancelAnimationFrame(s.frame);
      turn(delta[0]*0.18, delta[1]*0.18);
      render(s);
    });
  }

  function open(canvas, pixels, size, onReady, mesh, guide) {
    dispose();
    mesh ||= window.PixelVolume.build(pixels, size);
    const surface = canvas.closest('#stage') || canvas;
    const s = view = {
      canvas, surface, guide, data: cameraData(mesh), draw: window.PixelRenderer.create(canvas, mesh, pixels),
      yaw: 0, pitch: 0, roll: 0, amount: 0, zoom: 1, frame: 0, intro: 0, ready: false,
      pointers: new Map(), events: new AbortController(),
      touchAction: surface.style.touchAction
    };
    surface.style.touchAction = 'none';
    controls(s);
    resize(false);
    animate(s, INTRO_MS, ms => {
      s.intro = ms;
      s.amount = ease((ms - 32) / 960);
      const turn = ease((ms - 160) / 1470);
      const [yaw,pitch,roll] = s.data.home;
      s.yaw = turn < 1 ? wrap((TAU+yaw) * turn) : yaw;
      // A level home pose stays level for the entire turn, including the back.
      s.pitch = pitch !== 0 && turn < 1 ? 0.33 * Math.sin(Math.PI * turn) + pitch*turn : pitch;
      s.roll = roll * turn;
    }, () => {
      s.ready = true;
      onReady?.();
    });
  }

  function close(then) {
    if (!view) return then?.();
    const s = view, { amount, zoom, yaw, pitch, roll } = s;
    s.ready = false;
    s.guide = null;
    releaseDrag(s);
    s.intro = INTRO_MS;
    animate(s, 540, ms => {
      const k = 1 - ease(ms / 540);
      s.amount = amount*k;
      s.zoom = lerp(1, zoom, k);
      s.yaw = yaw*k;
      s.pitch = pitch*k;
      s.roll = roll*k;
    }, () => {
      dispose();
      then?.();
    }, 180);
  }

  function currentPose() {
    return view && [view.yaw, view.pitch, view.roll];
  }

  window.PixelModel = { open, close, resize, reset, currentPose, replaceMesh, renderStill };
})();
