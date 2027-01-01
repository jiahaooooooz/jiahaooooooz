// Classic script so the editor can run directly from a local HTML file.
(() => {
  'use strict';

  // PixelVolume supplies exposed, outward-facing quads with baked sRGB lighting.
  const volume = window.PixelVolume;
  const normals = [
    [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0],
  ];
  const triangles = [[0, 1, 2], [0, 2, 3]];
  const linear = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

  // RGB following XYZ is the widely supported single-file OBJ vertex color
  // extension. Split vertices only at color changes to preserve the palette.
  function obj({ faces }) {
    const lines = ['o Pixels', ...normals.map(n => 'vn ' + n.join(' ')), 's off'];
    const indices = new Map();
    for (const { points, side, colors } of faces) {
      const vertices = points.map((point, i) => {
        const key = point.join(' ') + ' ' + colors[i].join(' ');
        if (!indices.has(key)) {
          indices.set(key, indices.size + 1);
          lines.push('v ' + key);
        }
        return indices.get(key) + '//' + (side + 1);
      });
      lines.push('f ' + vertices.join(' '));
    }
    return new Blob([lines.join('\n'), '\n'], { type: 'model/obj' });
  }

  function stl({ faces }) {
    const count = faces.length * 2;
    const view = new DataView(new ArrayBuffer(84 + count * 50));
    view.setUint32(80, count, true);
    let offset = 84;
    function vector(values) {
      for (const value of values) {
        view.setFloat32(offset, value, true);
        offset += 4;
      }
    }
    for (const { points, side } of faces) {
      for (const triangle of triangles) {
        vector(normals[side]);
        for (const index of triangle) vector(points[index]);
        offset += 2; // Zero attribute bytes in standard binary STL.
      }
    }
    return new Blob([view], { type: 'model/stl' });
  }

  // glTF uses [x, y, z, w]. Keep the reference view on the node so that
  // resetting its rotation restores the original axis-aligned geometry.
  function rotation([yaw = 0, pitch = 0, roll = 0]) {
    const sx = Math.sin(pitch / 2), cx = Math.cos(pitch / 2);
    const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2);
    const sz = Math.sin(-roll / 2), cz = Math.cos(-roll / 2);
    // Rz(-roll) · Rx(pitch) · Ry(yaw), matching the preview.
    return [
      cz * sx * cy - sz * cx * sy,
      cz * cx * sy + sz * sx * cy,
      cz * sx * sy + sz * cx * cy,
      cz * cx * cy - sz * sx * sy,
    ];
  }

  function glb({ faces, max, pose }) {
    // A separate vertex per face corner keeps edges sharp. The three vec3
    // attributes are interleaved, followed by six indices per quad.
    const count = faces.length * 4;
    const vertices = new Float32Array(count * 9);
    const IndexArray = count > 65535 ? Uint32Array : Uint16Array;
    const indices = new IndexArray(faces.length * 6);
    let v = 0, j = 0;
    for (const { points, side, colors } of faces) {
      const base = v / 9;
      for (let i = 0; i < 4; i++) {
        vertices.set(points[i], v);
        vertices.set(normals[side], v + 3);
        for (let k = 0; k < 3; k++) vertices[v + 6 + k] = linear(colors[i][k]);
        v += 9;
      }
      for (const triangle of triangles) {
        for (const index of triangle) indices[j++] = base + index;
      }
    }

    const byteLength = vertices.byteLength + indices.byteLength;
    const vec3 = { bufferView: 0, count, componentType: 5126, type: 'VEC3' };
    const bounds = Array.from(max, Math.fround);
    const doc = {
      asset: { version: '2.0' },
      extensionsUsed: ['KHR_materials_unlit'],
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: 'Pixels', rotation: pose ? rotation(pose) : undefined }],
      meshes: [{ primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0,
      }] }],
      materials: [{
        extensions: { KHR_materials_unlit: {} },
        pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.85 },
      }],
      buffers: [{ byteLength }],
      bufferViews: [
        { buffer: 0, byteLength: vertices.byteLength, byteStride: 36, target: 34962 },
        { buffer: 0, byteOffset: vertices.byteLength, byteLength: indices.byteLength, target: 34963 },
      ],
      accessors: [
        { ...vec3, byteOffset: 0, min: bounds.map(n => -n), max: bounds },
        { ...vec3, byteOffset: 12 },
        { ...vec3, byteOffset: 24 },
        { bufferView: 1, count: indices.length, componentType: IndexArray === Uint32Array ? 5125 : 5123, type: 'SCALAR' },
      ],
    };
    const json = JSON.stringify(doc);
    // All JSON content is ASCII. GLB requires chunks aligned to four bytes.
    const padded = json.padEnd(Math.ceil(json.length / 4) * 4, ' ');
    const header = new Uint32Array([0x46546c67, 2, 28 + padded.length + byteLength, padded.length, 0x4e4f534a]);
    const binaryHeader = new Uint32Array([byteLength, 0x004e4942]);
    return new Blob([header, padded, binaryHeader, vertices, indices], { type: 'model/gltf-binary' });
  }

  const pngSize = 1920;
  function png(mesh, pixels) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = pngSize;
    window.PixelModel.renderStill(canvas, mesh, pixels);
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode PNG'));
      }, 'image/png');
    });
  }

  const encoders = new Map([['obj', obj], ['stl', stl], ['glb', glb], ['png', png]]);
  window.PixelExport = {
    pngSize,
    create(pixels, size, format, mesh) {
      const encode = encoders.get(format);
      if (!encode) throw new RangeError('Unsupported export format');
      if (!Number.isInteger(size) || size < 1 || pixels?.length !== size * size) {
        throw new RangeError('Invalid pixel grid');
      }
      if (!pixels.some(Boolean)) throw new RangeError('Empty pixel grid');
      return encode(mesh ?? volume.build(pixels, size), pixels);
    },
  };
})();
