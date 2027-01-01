(() => {
  'use strict';

  const presets = ['#000000', '#ffffff', '#007cff', '#fee214', '#fd5a41', '#01ae4e'];
  const valid = color => /^#[0-9a-f]{6}$/i.test(color);
  const clamp = n => Math.max(0, Math.min(1, n));
  const $ = id => document.getElementById(id);

  // HSV coordinates keep a stable hue when the cursor reaches white or black.
  function rgbToHSV(hex, oldHue) {
    const [r, g, b] = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255);
    const v = Math.max(r, g, b);
    const range = v - Math.min(r, g, b);
    if (!range) return [oldHue, 0, v];
    const sector = v === r ? (g - b) / range
      : v === g ? 2 + (b - r) / range : 4 + (r - g) / range;
    return [(sector * 60 + 360) % 360, range / v, v];
  }

  function hsvToHex(hue, s, v) {
    const channel = shift => {
      const k = (shift + hue / 60) % 6;
      const c = v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
      return Math.round(255 * c).toString(16).padStart(2, '0');
    };
    return '#' + channel(5) + channel(3) + channel(1);
  }

  // Map only the four corner squares to quarter circles. The inverse lets a
  // pointer grab the handle anywhere on an arc without changing the color.
  function mapCorner(x, y, { width, height, radius }, inverse = false) {
    const dx = x - Math.max(radius, Math.min(width - radius, x));
    const dy = y - Math.max(radius, Math.min(height - radius, y));
    if (!dx || !dy) return [x, y];
    const square = Math.max(Math.abs(dx), Math.abs(dy));
    const circle = Math.hypot(dx, dy);
    const scale = inverse ? Math.min(circle, radius) / square : square / circle;
    return [x + dx * (scale - 1), y + dy * (scale - 1)];
  }

  window.createPalette = ({ show, close, onSelect }) => {
    const form = $('colors'), saturation = $('saturation'), hue = $('hue'), hex = $('hex');
    // Custom swatches belong to this editor instance, just like the drawing.
    const colors = [...presets, null, null, null, null];

    let selected = 0, current = colors[selected], edited = null, h = 0, s, v;
    let dragId = null, track;
    const swatches = colors.map((_, i) => {
      const button = document.createElement('button');
      button.append(document.createElement('i'));
      if (i >= presets.length) {
        button.setAttribute('aria-controls', 'colors');
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-keyshortcuts', 'Delete Backspace');
        button.addEventListener('contextmenu', event => {
          event.preventDefault();
          edit(i);
        });
        $('custom').append(button);
      } else {
        $('presets').append(button);
      }
      button.addEventListener('click', () => {
        if (i >= presets.length && (!colors[i] || i === selected)) edit(i);
        else select(i);
      });
      return button;
    });

    function refresh(button, i) {
      const color = colors[i];
      const icon = button.firstChild;
      const label = color ? color.toUpperCase() : '添加自定义颜色';
      button.setAttribute('aria-pressed', String(selected === i));
      button.setAttribute('aria-label', i < presets.length ? label
        : '自定义颜色 ' + (i - presets.length + 1) + ' ' + label);
      icon.className = color ? (color === '#ffffff' ? 'white' : '') : 'empty';
      icon.style.setProperty('--color', color || 'transparent');
      icon.innerHTML = color ? '' : '<svg viewBox="0 0 12 12"><path d="M6 2v8M2 6h8"/></svg>';
    }
    function select(i, value = colors[i]) {
      if (!value) return;
      close();
      selected = i;
      current = value;
      swatches.forEach(refresh);
      onSelect(current);
    }
    function pick(value) {
      if (!valid(value)) return;
      const color = value.toLowerCase();
      let i = colors.indexOf(color);
      if (i === -1) {
        i = colors.indexOf(null);
        // A full palette still permits sampling without overwriting a saved color.
        if (i !== -1) colors[i] = color;
      }
      select(i, color);
    }
    function moveHandle() {
      const { inset, width, height } = track;
      const [x, y] = mapCorner(s * width, (1 - v) * height, track);
      saturation.firstElementChild.style.left = x + inset + 'px';
      saturation.firstElementChild.style.top = y + inset + 'px';
    }
    function preview(holdText = false) {
      const color = hsvToHex(h, s, v);
      form.style.setProperty('--hue', h);
      form.style.setProperty('--color', color);
      if (!form.hidden) moveHandle();
      hue.value = h;
      if (!holdText) hex.value = color.slice(1).toUpperCase();
      if (color !== current) {
        colors[edited] = current = color;
        refresh(swatches[edited], edited);
        onSelect(color);
      }
    }
    function position() {
      if (form.hidden) return;
      const stage = $('stage').getBoundingClientRect();
      const bar = $('custom').closest('.palette').getBoundingClientRect();
      form.style.left = Math.max(10, bar.right - stage.left - form.offsetWidth) + 'px';
      form.style.top = Math.max(10, bar.top - stage.top - form.offsetHeight - 12) + 'px';
      // Use unscaled CSS dimensions even while the popover animates open.
      const style = getComputedStyle(saturation);
      const inset = parseFloat(style.getPropertyValue('--handle-inset'));
      track = {
        inset,
        width: parseFloat(style.width) - 2 * inset,
        height: parseFloat(style.height) - 2 * inset,
        radius: Math.max(0, parseFloat(style.borderTopLeftRadius) - inset)
      };
      moveHandle();
    }
    function edit(i) {
      if (!form.hidden && edited === i) return close();
      close();
      if (!colors[i]) colors[i] = current;
      select(i);
      edited = i;
      [h, s, v] = rgbToHSV(current, h);
      preview();
      show(form, swatches[i], finishEditing);
      position();
      saturation.focus({ preventScroll: true });
    }

    // A three-digit prefix is ambiguous until the field loses focus or is confirmed.
    function finishHex(cancelled = false) {
      hex.removeAttribute('aria-invalid');
      if (!cancelled && /^[0-9a-f]{3}$/i.test(hex.value)) {
        [h, s, v] = rgbToHSV('#' + hex.value.replace(/./g, '$&$&'), h);
        preview();
      } else {
        hex.value = current.slice(1).toUpperCase();
      }
    }
    function finishEditing(cancelled) {
      endDrag();
      finishHex(cancelled);
      edited = null;
    }
    function endDrag(event) {
      if (dragId === null || (event && event.pointerId !== dragId)) return;
      const id = dragId;
      dragId = null;
      if (saturation.hasPointerCapture(id)) saturation.releasePointerCapture(id);
    }
    function setSV(event) {
      if (form.hidden || edited === null) return;
      const rect = saturation.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const { inset, width, height } = track;
      const x = (event.clientX - rect.left) / rect.width * (width + 2 * inset) - inset;
      const y = (event.clientY - rect.top) / rect.height * (height + 2 * inset) - inset;
      const [sx, sy] = mapCorner(clamp(x / width) * width, clamp(y / height) * height, track, true);
      s = clamp(sx / width);
      v = 1 - clamp(sy / height);
      preview();
    }
    saturation.addEventListener('pointerdown', e => {
      if (form.hidden || !e.isPrimary || e.button !== 0 || dragId !== null) return;
      saturation.focus({ preventScroll: true });
      saturation.setPointerCapture(e.pointerId);
      dragId = e.pointerId;
      setSV(e);
    });
    saturation.addEventListener('pointermove', e => {
      if (e.pointerId === dragId) setSV(e);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      saturation.addEventListener(type, endDrag);
    }
    saturation.addEventListener('keydown', e => {
      if (form.hidden || !e.key.startsWith('Arrow')) return;
      e.preventDefault();
      const step = e.shiftKey ? .1 : .01;
      if (e.key === 'ArrowLeft') s = clamp(s - step);
      if (e.key === 'ArrowRight') s = clamp(s + step);
      if (e.key === 'ArrowUp') v = clamp(v + step);
      if (e.key === 'ArrowDown') v = clamp(v - step);
      preview();
    });
    hue.addEventListener('input', () => {
      if (form.hidden) return;
      h = Number(hue.value);
      preview();
    });
    hex.addEventListener('input', () => {
      if (form.hidden) return;
      hex.removeAttribute('aria-invalid');
      const raw = hex.value.replace(/^#/, '');
      if (raw !== hex.value) hex.value = raw;
      const color = '#' + raw;
      if (!valid(color)) return;
      [h, s, v] = rgbToHSV(color, h);
      preview(true);
    });
    hex.addEventListener('blur', () => {
      if (!form.hidden && edited !== null) finishHex();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      close(true);
    });
    form.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.target === hex && !hex.validity.valid) {
        hex.setAttribute('aria-invalid', 'true');
        return;
      }
      close(true);
    });
    // Toolbar clicks relinquish focus so Enter can open the model.
    let clickedCustom = false;
    document.addEventListener('pointerdown', event => {
      clickedCustom = $('custom').contains(event.target);
    }, true);
    document.addEventListener('keydown', event => {
      if (event.isComposing || event.repeat || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      if (event.target === hex) return;
      let i = swatches.indexOf(event.target);
      if (event.target === document.body && clickedCustom) i = selected;
      if (!form.hidden && form.contains(event.target)) i = edited;
      if (i < presets.length || !colors[i]) return;
      event.preventDefault();
      event.stopPropagation();
      colors[i] = null;
      if (!form.hidden) close(true);
      if (selected === i) select(0);
      else refresh(swatches[i], i);
    });
    swatches.forEach(refresh);
    return {
      get color() { return current; },
      select,
      pick,
      position
    };
  };
})();
