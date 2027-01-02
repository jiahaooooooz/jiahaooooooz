(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const grid = $('grid'), ctx = grid.getContext('2d', { alpha: false });
  const stage = $('stage'), model = $('model');
  const sizes = [8, 12, 16, 24, 32];
  const modelBar = stage.querySelector('.model-bar');
  const turnToast = $('turn-toast'), exampleToast = $('example-toast');
  let exampleObserver;
  let hasRotated = false;
  const thicknessMenu = $('thicknesses');
  const checkmark = '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3.5 8.2 6.4 11 12.5 5"/></svg>';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const past = [], future = [];
  let size = 16, pixels = Array(size * size).fill(null);
  let tool = 'brush', cursor = -1, keyboardCell = -1, stroke = null;
  let mode = 'draw', popup = null, reveal = null, queuedExample = null;
  let mesh = null, drawing = null;

  function closePopup(focus = false, cancelled = false) {
    if (!popup) return;
    const { panel, button, onClose } = popup;
    popup = null;
    onClose?.(cancelled);
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus({ preventScroll: true });
  }
  function showPopup(panel, button, onClose) {
    closePopup();
    popup = { panel, button, onClose };
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
  }
  function toggleMenu(panel, button) {
    if (popup?.panel === panel) return closePopup();
    showPopup(panel, button);
    const initial = panel.querySelector('[aria-pressed=true]') || panel.querySelector('button');
    initial.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', event => {
    if (reveal && (stage.contains(event.target) || event.target.closest('.examples button'))) stopReveal();
    if (popup && !popup.panel.contains(event.target) && !popup.button.contains(event.target)) closePopup();
  }, true);
  document.addEventListener('focusin', event => {
    if (popup && !popup.panel.contains(event.target) && !popup.button.contains(event.target)) closePopup();
  });
  document.addEventListener('click', event => {
    // Keep Enter available for the model after mouse or touch toolbar actions.
    if (event.detail > 0 && document.activeElement === event.target.closest('button')) {
      document.activeElement.blur();
    }
  });
  function changeTool(name) {
    tool = name;
    document.querySelectorAll('[data-tool]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    });
  }
  document.querySelectorAll('[data-tool]').forEach(button => {
    button.addEventListener('click', () => changeTool(button.dataset.tool));
  });
  const palette = window.createPalette({
    show: showPopup, close: closePopup,
    onSelect(color) {
      if (tool === 'eraser') changeTool('brush');
      $('status').textContent = '当前颜色 ' + color.toUpperCase();
    }
  });

  // Pixel edits share one drawing's thickness. Loading a template or starting
  // over creates a separate drawing so undo can recover the previous settings.
  const newDrawing = (artworkId = null) => ({ artworkId, thickness: PixelVolume.defaultThickness(artworkId) });
  const snapshot = () => ({ size, pixels: pixels.slice(), drawing });
  const samePixels = other => pixels.length === other.length && pixels.every((x, i) => x === other[i]);
  function commit(before) {
    if (!pixels.some(Boolean)) drawing = null;
    else drawing ??= newDrawing();
    if (size === before.size && samePixels(before.pixels) &&
        drawing?.artworkId === before.drawing?.artworkId && drawing?.thickness === before.drawing?.thickness) {
      drawing = before.drawing;
      return;
    }
    past.push(before);
    if (past.length > 1024) past.shift();
    future.length = 0;
    syncControls();
  }
  function replace(nextSize, nextPixels, sourceId) {
    finishStroke();
    const before = snapshot();
    if (size !== nextSize) keyboardCell = -1;
    size = nextSize;
    pixels = nextPixels;
    if (sourceId) drawing = newDrawing(sourceId);
    cursor = -1;
    commit(before);
    render();
  }
  function traverse(from, to) {
    finishStroke();
    if (!from.length) return;
    to.push(snapshot());
    const previous = from.pop();
    if (size !== previous.size) keyboardCell = -1;
    ({ size, pixels, drawing } = previous);
    cursor = -1;
    syncControls();
    render();
  }
  function syncActions() {
    const changed = stroke && !samePixels(stroke.before.pixels);
    $('undo').disabled = !changed && !past.length;
    $('redo').disabled = changed || !future.length;
    $('clear').disabled = $('make').disabled = !pixels.some(Boolean);
  }
  function syncControls() {
    syncActions();
    const label = size + ' × ' + size;
    $('size').firstElementChild.textContent = label;
    $('size').dataset.size = size;
    $('size').setAttribute('aria-description', label);
    grid.setAttribute('aria-label', label + ' 像素画布');
    for (const button of $('sizes').children) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.size) === size));
    }
    exampleButtons.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(samePixels(PixelExamples[i].pixels)));
    });
  }
  function resizeGrid(n) {
    closePopup();
    if (size === n) return;
    // Nearest-neighbour resampling preserves straight pixel edges.
    const source = i => Math.floor((i + .5) * size / n);
    const next = Array.from({length: n * n}, (_, i) =>
      pixels[source(Math.floor(i / n)) * size + source(i % n)]
    );
    replace(n, next);
  }
  for (const n of sizes) {
    const item = document.createElement('button');
    item.setAttribute('aria-label', n + ' × ' + n);
    item.innerHTML = '<span>' + n + '</span><span>×</span><span>' + n + '</span>' + checkmark;
    item.dataset.size = n;
    item.addEventListener('click', () => resizeGrid(n));
    $('sizes').append(item);
  }
  $('size').addEventListener('click', () => toggleMenu($('sizes'), $('size')));
  $('undo').addEventListener('click', () => traverse(past, future));
  $('redo').addEventListener('click', () => traverse(future, past));
  $('clear').addEventListener('click', () => replace(size, Array(size * size).fill(null)));

  function render() {
    const width = grid.width, unit = width / size;
    const scale = width / grid.getBoundingClientRect().width;
    // Round the shared edge, not each tile width, to avoid seams at fractional zoom.
    for (let y = 0; y < size; y++) {
      const y0 = Math.round(y * unit), y1 = Math.round((y + 1) * unit);
      for (let x = 0; x < size; x++) {
        const x0 = Math.round(x * unit), x1 = Math.round((x + 1) * unit);
        const value = !reveal || y < reveal.rows ? pixels[y * size + x] : null;
        ctx.fillStyle = value || ((x + y) % 2 ? '#f8f8f8' : '#e9e9e9');
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    }
    ctx.beginPath();
    for (let i = 1; i < size; i++) {
      const at = i * unit;
      ctx.moveTo(at, 0); ctx.lineTo(at, width);
      ctx.moveTo(0, at); ctx.lineTo(width, at);
    }
    ctx.strokeStyle = 'rgba(0,0,0,.06)';
    ctx.lineWidth = scale;
    ctx.stroke();
    if (cursor >= 0 && !reveal) {
      const x = cursor % size * unit, y = Math.floor(cursor / size) * unit;
      ctx.beginPath();
      ctx.roundRect(x, y, unit, unit, Math.min(1.5 * scale, unit / 5));
      ctx.strokeStyle = 'rgba(20,19,27,.48)';
      ctx.lineWidth = scale * 1.5;
      ctx.stroke();
    }
  }

  function gridPoint(event, rect = grid.getBoundingClientRect()) {
    const x = (event.clientX - rect.left) / rect.width * size;
    const y = (event.clientY - rect.top) / rect.height * size;
    const inside = x >= 0 && y >= 0 && x < size && y < size;
    return { x, y, cell: inside ? Math.floor(y) * size + Math.floor(x) : -1 };
  }
  // Clip the last segment to the edge actually crossed, even for a fast
  // diagonal stroke. A new segment starts when the pointer re-enters.
  function exitCell(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const tx = dx ? ((dx > 0 ? size : 0) - from.x) / dx : Infinity;
    const ty = dy ? ((dy > 0 ? size : 0) - from.y) / dy : Infinity;
    const t = Math.min(tx, ty);
    const index = n => Math.max(0, Math.min(size - 1, Math.floor(n)));
    return index(from.y + dy * t) * size + index(from.x + dx * t);
  }
  function fill(start, color) {
    const original = pixels[start];
    if (original === color) return;
    const queue = [start];
    pixels[start] = color;
    function visit(i) {
      if (pixels[i] !== original) return;
      pixels[i] = color;
      queue.push(i);
    }
    while (queue.length) {
      const i = queue.pop();
      if (i % size) visit(i - 1);
      if (i % size !== size - 1) visit(i + 1);
      if (i >= size) visit(i - size);
      if (i + size < pixels.length) visit(i + size);
    }
  }
  function line(start, end, color) {
    const x = start % size, y = Math.floor(start / size);
    const dx = end % size - x, dy = Math.floor(end / size) - y;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= steps; i++) {
      pixels[Math.round(y + dy * i / steps) * size + Math.round(x + dx * i / steps)] = color;
    }
  }
  function extendStroke(point) {
    const { last, color } = stroke;
    stroke.last = point;
    if (last.cell === point.cell) return false;
    if (last.cell < 0) pixels[point.cell] = color;
    else line(last.cell, point.cell < 0 ? exitCell(last, point) : point.cell, color);
    cursor = point.cell;
    return true;
  }
  function finishStroke(event) {
    if (!stroke || (event && event.pointerId !== stroke.id)) return;
    if (event?.type === 'pointerup') extendStroke(gridPoint(event));
    const { before, id } = stroke;
    stroke = null;
    if (grid.hasPointerCapture(id)) grid.releasePointerCapture(id);
    if (event?.pointerType === 'touch') cursor = -1;
    commit(before);
    render();
  }
  grid.addEventListener('contextmenu', e => e.preventDefault());
  grid.addEventListener('pointerdown', e => {
    if (mode !== 'draw' || stroke || !e.isPrimary || ![0,2,5].includes(e.button)) return;
    e.preventDefault();
    const point = gridPoint(e);
    cursor = point.cell;
    if (cursor < 0) return;
    grid.focus({ preventScroll: true });
    if (e.altKey) {
      palette.pick(pixels[cursor]);
      return;
    }
    const erase = e.button !== 0 || tool === 'eraser';
    const color = erase ? null : palette.color;
    const before = snapshot();
    if (tool === 'fill' && !erase) {
      fill(cursor, color);
      if (e.pointerType === 'touch') cursor = -1;
      commit(before);
    } else {
      grid.setPointerCapture(e.pointerId);
      stroke = { id: e.pointerId, before, color, last: point };
      pixels[cursor] = color;
      syncActions();
    }
    render();
  });
  grid.addEventListener('pointermove', e => {
    if (mode !== 'draw' || reveal || !e.isPrimary || (stroke && e.pointerId !== stroke.id)) return;
    const rect = grid.getBoundingClientRect();
    const point = gridPoint(e, rect);
    if (stroke) {
      let changed = false;
      for (const sample of e.getCoalescedEvents?.() || []) {
        if (extendStroke(gridPoint(sample, rect))) changed = true;
      }
      if (!extendStroke(point) && !changed) return;
      syncActions();
    } else {
      if (cursor === point.cell) return;
      cursor = point.cell;
    }
    render();
  });
  grid.addEventListener('pointerleave', () => {
    if (cursor < 0) return;
    cursor = -1;
    render();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) grid.addEventListener(type, finishStroke);
  window.addEventListener('blur', () => {
    finishStroke();
    closePopup();
  });

  // Reveal is only a rendering mask. Each example is one undoable edit, even
  // when a second click interrupts the animation or the user starts painting.
  function stopReveal() {
    if (!reveal) return;
    cancelAnimationFrame(reveal.frame);
    reveal = null;
    render();
  }
  function playExample(item) {
    dismissExampleToast();
    if (mode !== 'draw') {
      queuedExample = item;
      leaveModel();
      return;
    }
    closePopup();
    stopReveal();
    const start = performance.now();
    reveal = { rows: 0, frame: 0 };
    replace(item.size, item.pixels.slice(), item.id);
    $('status').textContent = '已载入' + item.name;
    function paint(time) {
      const elapsed = Math.max(0, time - start);
      const rows = Math.min(size, 1 + Math.floor(elapsed * size / 352));
      if (elapsed >= 600 || reduceMotion.matches) {
        enterModel();
        return;
      }
      if (rows !== reveal.rows) {
        reveal.rows = rows;
        render();
      }
      reveal.frame = requestAnimationFrame(paint);
    }
    paint(start);
  }

  function showToast(toast) {
    toast.style.rotate = '';
    toast.setAttribute('aria-hidden', 'false');
  }
  function hideToast(toast) {
    if (toast.getAttribute('aria-hidden') === 'true') return;
    if (!reduceMotion.matches) toast.style.rotate = getComputedStyle(toast).rotate;
    toast.setAttribute('aria-hidden', 'true');
  }
  function dismissExampleToast() {
    if (!exampleObserver) return;
    exampleObserver.disconnect();
    exampleObserver = null;
    hideToast(exampleToast);
  }
  // The 162 × 48 pill has 48px of blur bleed per edge. Its center stays
  // fixed while rocking, so the crop only changes with the artwork or layout.
  function paintToast(toast, sources) {
    const layer = toast.querySelector('canvas');
    const ctx = layer.getContext('2d');
    const hint = toast.getBoundingClientRect();
    ctx.clearRect(0, 0, layer.width, layer.height);
    ctx.imageSmoothingEnabled = toast === turnToast;
    for (const source of sources) {
      const board = source.getBoundingClientRect();
      const x = board.left - hint.left + (layer.width - hint.width) / 2;
      const y = board.top - hint.top + (layer.height - hint.height) / 2;
      if (x < layer.width && y < layer.height && x + board.width > 0 && y + board.height > 0) {
        ctx.drawImage(source, x, y, board.width, board.height);
      }
    }
  }
  const turnGuide = {
    paint() {
      paintToast(turnToast, [model]);
    },
    dismiss() {
      hasRotated = true;
      hideToast(turnToast);
    }
  };
  function setModelReady(ready) {
    for (const button of modelBar.querySelectorAll('button')) button.disabled = !ready;
    model.inert = !ready;
    stage.classList.toggle('is-ready', ready);
    if (!ready) hideToast(turnToast);
    else if (!hasRotated) showToast(turnToast);
  }
  function setDrawingEnabled(enabled) {
    for (const el of stage.querySelectorAll('.tools, .palette, #grid')) el.inert = !enabled;
    stage.classList.toggle('is-model', !enabled);
  }
  function enterModel() {
    finishStroke();
    stopReveal();
    if (mode !== 'draw' || $('make').disabled) return;
    dismissExampleToast();
    mesh = PixelVolume.build(pixels, size, drawing.thickness, drawing.artworkId);
    syncThickness();
    mode = 'opening';
    cursor = -1;
    render();
    closePopup();
    setModelReady(false);
    setDrawingEnabled(false);
    model.hidden = modelBar.hidden = false;
    PixelModel.open(model, pixels, size, () => {
      if (mode !== 'opening') return;
      mode = 'model';
      setModelReady(true);
      model.focus({ preventScroll: true });
    }, mesh, hasRotated ? null : turnGuide);
  }
  function leaveModel() {
    if (mode !== 'model' && mode !== 'opening') return;
    mode = 'closing';
    setModelReady(false);
    closePopup();
    PixelModel.close(() => {
      mesh = null;
      model.hidden = modelBar.hidden = true;
      setDrawingEnabled(true);
      mode = 'draw';
      render();
      const next = queuedExample;
      queuedExample = null;
      if (next) playExample(next);
      else grid.focus({ preventScroll: true });
    });
  }
  $('make').addEventListener('click', enterModel);
  $('back').addEventListener('click', () => leaveModel());
  $('reset').addEventListener('click', () => PixelModel.reset());
  function syncThickness() {
    for (const option of thicknessMenu.children) {
      option.setAttribute('aria-pressed', String(Number(option.dataset.thickness) === mesh.thickness));
    }
    $('thickness').setAttribute('aria-description', '当前厚度 ' + mesh.thickness + ' 格');
  }
  function positionThicknessMenu() {
    if (thicknessMenu.hidden) return;
    const trigger = $('thickness').getBoundingClientRect();
    const bounds = stage.getBoundingClientRect();
    const below = Math.min(bounds.bottom, innerHeight) - trigger.bottom;
    const above = trigger.top - Math.max(0, bounds.top);
    thicknessMenu.classList.toggle('above', below < thicknessMenu.offsetHeight + 16 && above > below);
  }
  function thicknessOption(value) {
    const option = document.createElement('button');
    option.dataset.thickness = value;
    option.innerHTML = '<span>' + value + '</span>' + checkmark;
    option.addEventListener('click', () => {
      if (mode !== 'model') return;
      closePopup();
      if (value !== mesh.thickness) {
        const updated = PixelVolume.build(pixels, size, value, drawing.artworkId);
        PixelModel.replaceMesh(updated, pixels);
        mesh = updated;
        drawing.thickness = value;
        syncThickness();
      }
      $('status').textContent = '模型厚度 ' + value + ' 格';
      model.focus({ preventScroll: true });
    });
    return option;
  }
  thicknessMenu.append(...PixelVolume.thicknesses.map(thicknessOption));
  $('thickness').addEventListener('click', () => {
    if (mode !== 'model') return;
    toggleMenu(thicknessMenu, $('thickness'));
    positionThicknessMenu();
  });
  $('export').addEventListener('click', () => {
    if (mode === 'model') toggleMenu($('formats'), $('export'));
  });
  $('formats').addEventListener('click', async e => {
    const format = e.target.closest('[data-format]')?.dataset.format;
    if (!format || mode !== 'model') return;
    // Capture the angle at the click, without changing the reset pose.
    const output = { ...mesh, pose: PixelModel.currentPose() };
    const dimension = format === 'png' ? PixelExport.pngSize : size;
    closePopup();
    model.focus({ preventScroll: true });
    try {
      const blob = await PixelExport.create(pixels, size, format, output);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'pixels-' + dimension + 'x' + dimension + '.' + format;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (error) {
      $('status').textContent = format.toUpperCase() + ' 导出失败，请重试';
      console.error(error);
    }
  });

  const exampleButtons = PixelExamples.map(({ name, pixels: example }, i) => {
    const button = document.createElement('button');
    button.dataset.nodeId = ['188:4694', '188:4695', '188:4697', '188:4699'][i];
    button.setAttribute('aria-label', '载入' + name);
    const art = document.createElement('canvas');
    art.width = art.height = 16;
    const brush = art.getContext('2d');
    let left = 15, right = 0;
    example.forEach((color, j) => {
      if (!color) return;
      left = Math.min(left, j % 16);
      right = Math.max(right, j % 16);
      brush.fillStyle = color;
      brush.fillRect(j % 16, Math.floor(j / 16), 1, 1);
    });
    // Center odd-width thumbnails without shifting editable pixel coordinates.
    art.style.translate = ((15 - right - left) * 50 / 16) + '%';
    button.append(art);
    button.addEventListener('click', () => playExample(PixelExamples[i]));
    exampleToast.before(button);
    return button;
  });

  // A narrow desktop window can put several thumbnails under the same hint.
  const exampleArt = exampleButtons.map(button => button.querySelector('canvas'));
  // Use the host's phone detection, including landscape and device previews.
  const phone = window.frameElement?.ownerDocument.documentElement.classList.contains('is-phone')
    ?? matchMedia('(pointer: coarse)').matches;
  if (phone) exampleToast.hidden = true;
  else {
    exampleObserver = new IntersectionObserver(entries => {
      if (!exampleObserver) return;
      if (entries[entries.length - 1].intersectionRatio < .5) return hideToast(exampleToast);
      paintToast(exampleToast, exampleArt);
      showToast(exampleToast);
    }, { threshold: .5 });
    exampleObserver.observe(exampleButtons[0]);
  }

  document.addEventListener('keydown', e => {
    if (e.isComposing || e.defaultPrevented) return;
    const key = e.key.toLowerCase();
    if (e.repeat && (key === 'escape' || key === 'enter')) {
      e.preventDefault();
      return;
    }
    if (popup) {
      if (key === 'escape') { e.preventDefault(); closePopup(true, true); }
      else if (popup.panel.classList.contains('menu') && ['arrowup', 'arrowdown'].includes(key)) {
        e.preventDefault();
        const items = Array.from(popup.panel.children);
        const i = items.indexOf(document.activeElement) + (key === 'arrowup' ? -1 : 1);
        items[(i + items.length) % items.length].focus();
      }
      return;
    }
    if (mode !== 'draw') {
      if (key === 'escape') {
        queuedExample = null;
        leaveModel();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      if (key === 'z' || key === 'y') {
        e.preventDefault();
        stopReveal();
        if (e.shiftKey || key === 'y') traverse(future, past);
        else traverse(past, future);
      }
      return;
    }
    if (e.altKey || stroke) return;
    const navigate = key.startsWith('arrow') || key === ' ';
    const drawingKey = /^[befg1-6]$/.test(key);
    if (drawingKey || (reveal && (navigate || key === 'escape' || key === 'tab'))) {
      stopReveal();
      if (key !== 'tab') grid.focus({ preventScroll: true });
    }
    if (key === 'enter' && !e.target.closest('button')) { e.preventDefault(); enterModel(); }
    if (key === 'b') changeTool('brush');
    if (key === 'e') changeTool('eraser');
    if (key === 'g' || key === 'f') changeTool('fill');
    if (/^[1-6]$/.test(key)) palette.select(Number(key) - 1);
    if (document.activeElement !== grid) return;
    if (navigate) {
      e.preventDefault();
      cursor = keyboardCell < 0 ? Math.floor(size / 2) * (size + 1) : keyboardCell;
      if (key === 'arrowleft' && cursor % size) cursor--;
      if (key === 'arrowright' && cursor % size < size - 1) cursor++;
      if (key === 'arrowup' && cursor >= size) cursor -= size;
      if (key === 'arrowdown' && cursor + size < pixels.length) cursor += size;
      keyboardCell = cursor;
      if (key === ' ') {
        const before = snapshot();
        if (tool === 'fill') fill(cursor, palette.color);
        else pixels[cursor] = tool === 'brush' ? palette.color : null;
        commit(before);
      }
      render();
    }
  });

  function resize() {
    const cssWidth = grid.getBoundingClientRect().width;
    if (!cssWidth) return;
    const resolution = Math.round(cssWidth * Math.max(devicePixelRatio, 2));
    // A new canvas starts at 300 × 150, so width alone can already match.
    if (resolution !== grid.width || resolution !== grid.height) {
      grid.width = grid.height = resolution;
    }
    render();
    palette.position();
    positionThicknessMenu();
    if (exampleToast.getAttribute('aria-hidden') === 'false') paintToast(exampleToast, exampleArt);
    if (mode !== 'draw') PixelModel.resize();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  observer.observe(grid);
  window.addEventListener('resize', resize);
  resize();
  syncControls();
  const initial = PixelArtworks.find(item => location.hash === '#' + item.id);
  if (initial) playExample(initial);
})();
