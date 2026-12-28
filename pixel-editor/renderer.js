// Both renderers consume the same indexed, vertex-colored quads as the exports.
// A persistent 2D display canvas remains readable for screenshots and drawImage
// even on platforms that discard the WebGL drawing buffer after compositing.
(() => {
  'use strict';

  const STRIDE = 10; // xyz, baked sRGB, original sRGB, sweep position
  const BATCH = 16383; // four vertices per quad, leave the 0xffff restart index unused
  const vertexSource = `
    attribute vec3 position;
    attribute vec3 color;
    attribute vec3 original;
    attribute float diagonal;
    uniform mat4 camera;
    uniform float shading;
    uniform float intro;
    varying vec3 rgb;
    void main() {
      gl_Position = camera * vec4(position, 1.0);
      rgb = mix(original, color, shading);
      if (intro < 650.0) {
        float peak = 155.0 + diagonal * (243.0 + 101.0 * diagonal);
        float duration = 58.0 + diagonal * (24.0 + 58.0 * diagonal);
        float wave = max(0.0, 1.0 - abs(intro - peak) / duration);
        rgb = mix(rgb, vec3(0.949), 0.59 * pow(wave, 0.68));
      }
    }`;
  const fragmentSource = `
    precision mediump float;
    varying vec3 rgb;
    void main() { gl_FragColor = vec4(rgb, 1.0); }`;

  function pack(mesh, pixels) {
    const raw = pixels.map(hex => hex && [1,3,5].map(i => parseInt(hex.slice(i,i+2), 16) / 255));
    const data = new Float32Array(mesh.faces.length * 4 * STRIDE);
    const n = mesh.size;
    let k = 0;
    for (const { points, colors, index } of mesh.faces) {
      const diagonal = (index % n + Math.floor(index/n)) / Math.max(1, 2*n - 2);
      for (let i = 0; i < 4; i++) {
        data.set(points[i], k);
        data.set(colors[i], k+3);
        data.set(raw[index] || colors[i], k+6);
        data[k+9] = diagonal;
        k += STRIDE;
      }
    }
    return data;
  }

  function createGPU() {
    const target = document.createElement('canvas');
    const gl = target.getContext('webgl', { antialias: true, depth: true, alpha: true });
    if (!gl) return null;
    function compile(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      return shader;
    }
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const camera = gl.getUniformLocation(program, 'camera');
    const shading = gl.getUniformLocation(program, 'shading');
    const intro = gl.getUniformLocation(program, 'intro');
    const attributes = ['position','color','original','diagonal'].map(name => gl.getAttribLocation(program, name));
    for (const location of attributes) gl.enableVertexAttribArray(location);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.DITHER);

    const indices = new Uint16Array(BATCH * 6);
    for (let f=0; f<BATCH; f++) {
      const a = f * 4;
      indices.set([a,a+1,a+2, a,a+2,a+3], f*6);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());

    let uploaded = null;
    return (ctx, vertices, matrix, blend, time) => {
      if (gl.isContextLost()) return false;
      const w = ctx.canvas.width;
      if (target.width !== w || target.height !== w) {
        target.width = target.height = w;
        gl.viewport(0, 0, w, w);
      }
      if (uploaded !== vertices) {
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        uploaded = vertices;
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(camera, false, matrix);
      gl.uniform1f(shading, blend);
      gl.uniform1f(intro, time);
      const count = vertices.length / (4 * STRIDE);
      for (let start=0; start<count; start+=BATCH) {
        const offset = start * 4 * STRIDE;
        attributes.forEach((location, i) =>
          gl.vertexAttribPointer(location, i===3 ? 1 : 3, gl.FLOAT, false, STRIDE*4, (offset+3*i)*4));
        gl.drawElements(gl.TRIANGLES, Math.min(count-start, BATCH)*6, gl.UNSIGNED_SHORT, 0);
      }
      ctx.clearRect(0, 0, w, w);
      ctx.drawImage(target, 0, 0);
      return true;
    };
  }

  // Software fallback with the same winding, z-test and interpolated colors.
  // Shared edges are included by both triangles to avoid transparent cracks.
  function createSoftware(ctx, data) {
    let frame, depth, width;
    const v = new Float64Array(24);
    function triangle(a,b,c) {
      const ax=v[a], ay=v[a+1], bx=v[b], by=v[b+1], cx=v[c], cy=v[c+1];
      const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if (det >= -1e-8) return; // the canvas Y axis points down
      const left=Math.max(0, Math.ceil(Math.min(ax,bx,cx)-0.500001));
      const top=Math.max(0, Math.ceil(Math.min(ay,by,cy)-0.500001));
      const right=Math.min(width-1, Math.floor(Math.max(ax,bx,cx)-0.499999));
      const bottom=Math.min(width-1, Math.floor(Math.max(ay,by,cy)-0.499999));
      const ux=(cy-ay)/det, uy=(ax-cx)/det, vx=(ay-by)/det, vy=(bx-ax)/det;
      const rgba=frame.data;
      for (let y=top; y<=bottom; y++) {
        let u=ux*(left+0.5-ax)+uy*(y+0.5-ay);
        let t=vx*(left+0.5-ax)+vy*(y+0.5-ay);
        let i=y*width+left;
        for (let x=left; x<=right; x++, i++, u+=ux, t+=vx) {
          const r=1-u-t;
          if (u < -1e-6 || t < -1e-6 || r < -1e-6) continue;
          const z=r*v[a+2]+u*v[b+2]+t*v[c+2];
          if (z >= depth[i]) continue;
          depth[i]=z;
          const p=i*4;
          rgba[p]   = r*v[a+3]+u*v[b+3]+t*v[c+3];
          rgba[p+1] = r*v[a+4]+u*v[b+4]+t*v[c+4];
          rgba[p+2] = r*v[a+5]+u*v[b+5]+t*v[c+5];
          rgba[p+3] = 255;
        }
      }
    }
    return (m, blend, time) => {
      if (width !== ctx.canvas.width) {
        width = ctx.canvas.width;
        frame = ctx.createImageData(width, width);
        depth = new Float32Array(width*width);
      }
      depth.fill(Infinity);
      frame.data.fill(0);
      const half = width * 0.5;
      for (let base=0; base<data.length; base+=4*STRIDE) {
        let flash = 0;
        if (time < 650) {
          const d=data[base+9], peak=155+d*(243+101*d), duration=58+d*(24+58*d);
          flash = 0.59 * Math.max(0, 1-Math.abs(time-peak)/duration)**0.68;
        }
        for (let j=0, k=base; j<24; j+=6, k+=STRIDE) {
          const x=data[k], y=data[k+1], z=data[k+2];
          v[j]   = half * (1 + m[0]*x + m[4]*y + m[8]*z + m[12]);
          v[j+1] = half * (1 - m[1]*x - m[5]*y - m[9]*z - m[13]);
          v[j+2] = m[2]*x + m[6]*y + m[10]*z;
          for (let c=0; c<3; c++) {
            const rgb=data[k+c+6]*(1-blend)+data[k+c+3]*blend;
            v[j+3+c]=rgb*255*(1-flash) + 242*flash;
          }
        }
        triangle(0,6,12);
        triangle(0,12,18);
      }
      ctx.putImageData(frame, 0, 0);
    };
  }

  // Reuse one GL context across model changes to avoid context exhaustion.
  let gpu;
  function create(canvas, mesh, pixels) {
    const ctx = canvas.getContext('2d');
    const vertices = pack(mesh, pixels);
    let software;
    if (gpu === undefined) {
      try { gpu = createGPU(); }
      catch { gpu = null; }
    }
    return (matrix, blend, time) => {
      if (gpu && gpu(ctx, vertices, matrix, blend, time)) return;
      if (!software) software = createSoftware(ctx, vertices);
      software(matrix, blend, time);
    };
  }

  window.PixelRenderer = { create };
})();
