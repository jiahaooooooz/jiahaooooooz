// One grid cell is one unit cube. Repeat the entire drawing along +Z and
// keep only the exposed faces, shared by the preview and all exporters.
(() => {
  'use strict';

  const thicknesses = Object.freeze([1, 4, 8, 12, 16, 24, 32]);
  // A preset applies to the whole drawing, including isolated pixels.
  const presets = {
    burger: { thickness: 8, pose: [-.35,.304,-.163], light: .77, side: [.64,.525,.23] },
    earth: { thickness: 4, pose: [-.56855,.30747,.09295], light: .69, side: [.19,.56,.59] },
    disc: { thickness: 1, pose: [-.3512,-.6138,-.40489], light: .43, side: [.74,.74,.74], bottom: .74 },
    tv: { thickness: 4, pose: [0,0,0], light: .76, side: [.37,.37,.37] },
    dino: { thickness: 4, pose: [0,0,0], light: .71, side: [.37,.37,.37] },
    jelly: { thickness: 4, pose: [0,0,0], light: .65 },
    alien: { thickness: 4, pose: [0,0,0], light: .20 },
  };
  const freehand = { thickness: 1, pose: [0,0,0], light: .63 };
  const presetFor = id => Object.hasOwn(presets, id) ? presets[id] : freehand;
  const edges = [[1,2,1,0], [3,0,-1,0], [2,3,0,-1], [0,1,0,1]];

  function build(pixels, size, depth, artworkId = null) {
    const style = presetFor(artworkId);
    if (depth === undefined) depth = style.thickness;
    if (!thicknesses.includes(depth)) throw new RangeError('Invalid thickness');
    if (!Number.isInteger(size) || size < 1 || !Array.isArray(pixels) || pixels.length !== size * size) {
      throw new RangeError('Invalid pixel grid');
    }
    let left = size, top = size, right = -1, bottom = -1;
    pixels.forEach((hex, i) => {
      if (hex == null) return;
      if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new RangeError('Invalid pixel color');
      const x = i % size, y = Math.floor(i / size);
      left = Math.min(left,x); right = Math.max(right,x);
      top = Math.min(top,y); bottom = Math.max(bottom,y);
    });
    if (right < left) throw new RangeError('Empty pixel grid');
    const center = [(left + right + 1 - size) / 2, (size - top - bottom - 1) / 2];
    const max = [(right - left + 1) / 2, (bottom - top + 1) / 2, depth / 2];
    const front = max[2], back = -front;
    const sideTint = style.side || [.55,.55,.55];
    const faces = [];
    const filled = (x,y) => x >= left && x <= right && y >= top && y <= bottom && pixels[y * size + x] != null;

    // Subdivide a flat square for the subtle seams in the baked vertex
    // colors. The border and center stay on exactly the same plane.
    function square(index, side, points, colors, inset, shade) {
      const inner = points.map((p,i) => p.map((v,k) => v + (points[(i+2)%4][k] - v) * inset));
      const rim = colors.map(color => color.map(c => c * shade));
      for (let j = 0; j < 4; j++) {
        const k = (j+1) % 4;
        faces.push({ index, side, points: [points[j],points[k],inner[k],inner[j]],
          colors: [rim[j],rim[k],colors[k],colors[j]] });
      }
      faces.push({ index, side, points: inner, colors });
    }

    pixels.forEach((hex, index) => {
      if (hex == null) return;
      const col = index % size, row = Math.floor(index / size);
      const x = col - left - max[0], y = bottom - row - max[1];
      const base = [1,3,5].map(i => parseInt(hex.slice(i,i+2), 16) / 255);
      const reflection = .105 * Math.max(0, 1 - Math.max(...base) / .14);
      const rgb = base.map(c => c + reflection);
      const dark = Math.max(...rgb) < .22;
      const outline = [[x,y,front],[x+1,y,front],[x+1,y+1,front],[x,y+1,front]];
      const faceColor = dark ? rgb.map(c => .93*c) : rgb;
      square(index, 0, outline, Array(4).fill(faceColor), .039, dark ? .935 : .875);
      faces.push({ index, side: 1,
        points: [1,0,3,2].map(k => [outline[k][0], outline[k][1], back]),
        colors: Array(4).fill(rgb.map(c => c*.79)) });

      edges.forEach(([a,b,dx,dy], j) => {
        // The presence of a neighbor hides the entire shared wall,
        // regardless of either pixel's color or location in the image.
        if (filled(col+dx,row+dy)) return;
        const side = j+2;
        const point = (i,d) => [outline[i][0],outline[i][1],back+d];
        function wallColor(d) {
          const specular = side === 4 ? style.light * (.82 + .18*d/depth) : side === 3 ? .13 : 0;
          const ambient = .94 + .06*d/depth;
          return rgb.map((c,k) => {
            const tint = side === 4 ? .88 : side === 5 ? (style.bottom || .52) : sideTint[k];
            return (c*tint*(1-specular) + specular) * ambient;
          });
        }
        let far = wallColor(0);
        for (let layer = 1; layer <= depth; layer++) {
          const near = wallColor(layer);
          const points = [point(a,layer), point(a,layer-1), point(b,layer-1), point(b,layer)];
          const colors = [near, far, far, near];
          if (side === 4) square(index, side, points, colors, .05, .917);
          else faces.push({ index, side, points, colors });
          far = near;
        }
      });
    });
    return { faces, max, center, size, pose: style.pose.slice(), thickness: depth };
  }

  window.PixelVolume = { build, thicknesses, defaultThickness: id => presetFor(id).thickness };
})();
