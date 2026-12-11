# Stipple Morph — Reference Implementation

Complete reference snippets for the core algorithms described in `SKILL.md`.

## 1. WebGL2 `#version 300 es` Shaders & PCG Jitter

```glsl
// Vertex Shader
#version 300 es
in vec4 a;          // (from.x, from.y, to.x, to.y) in logical pixel coords
uniform float t;    // eased progress in [0, 1]
uniform vec2 size;  // (W, H) logical canvas size
uniform float jit;  // default 0.45 (must be < 1.0 so |offset| < 0.5)

vec2 jitter(uint i) {
  uint h = i * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return vec2(float(h & 65535u), float(h >> 16u)) / 65536.0;
}

void main() {
  vec2 p = floor(mix(a.xy, a.zw, t) + 0.5 + (jitter(uint(gl_VertexID)) - 0.5) * jit);
  vec2 c = (p + 0.5) / size * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  gl_PointSize = 1.0;
}
```

```glsl
// Fragment Shader
#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.0, 0.0, 0.0, 1.0); }
```

### Matching JS PCG Hash (for Canvas 2D `ImageData` Fallback)

```js
function pcg(i) {
  let h = (Math.imul(i, 747796405) + 2891336453) >>> 0;
  h = Math.imul(((h >>> ((h >>> 28) + 4)) ^ h) >>> 0, 277803737) >>> 0;
  return ((h >>> 22) ^ h) >>> 0;
}
```

## 2. Easing & Interruptible `freeze()`

```js
function inOut(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
function out(x)   { return 1 - Math.pow(1 - x, 3); }

function freeze(A, g, reduceMotion) {
  const inFlight = g.p < 1;
  const e = g.ease(g.p);
  for (let o = 4 * g.off, end = 4 * (g.off + g.n); o < end; o += 4) {
    A[o]     += (A[o + 2] - A[o]) * e;
    A[o + 1] += (A[o + 3] - A[o + 1]) * e;
  }
  g.t0 = -1;
  g.p = reduceMotion ? 1 : 0;
  g.ease = inFlight ? out : inOut;
  g.dirty = true;
}
```

## 3. Iterative `O(N log N)` 2D KD-Tree Quantile Sort

```js
function nthElement(arr, lo, hi, k, shift) {
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const a = (arr[lo] >>> shift) & 0xFFFF;
    const b = (arr[mid] >>> shift) & 0xFFFF;
    const c = (arr[hi - 1] >>> shift) & 0xFFFF;
    const piv = (a <= b)
      ? (b <= c ? b : (a <= c ? c : a))
      : (a <= c ? a : (b <= c ? c : b));
    let i = lo, j = hi - 1;
    while (i <= j) {
      while (((arr[i] >>> shift) & 0xFFFF) < piv) i++;
      while (((arr[j] >>> shift) & 0xFFFF) > piv) j--;
      if (i <= j) {
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        i++; j--;
      }
    }
    if (k <= j) hi = j + 1;
    else if (k >= i) lo = i;
    else break;
  }
}

function kdSort(arr) {
  const n = arr.length;
  if (n <= 1) return arr;
  const stackLo = new Int32Array(64);
  const stackHi = new Int32Array(64);
  const stackAxis = new Uint8Array(64);
  let sp = 0;
  stackLo[sp] = 0; stackHi[sp] = n; stackAxis[sp] = 0; sp++;
  while (sp > 0) {
    sp--;
    const lo = stackLo[sp], hi = stackHi[sp], axis = stackAxis[sp];
    if (hi - lo <= 1) continue;
    const mid = (lo + hi) >> 1;
    nthElement(arr, lo, hi, mid, axis ? 16 : 0);
    const nextAxis = axis ^ 1;
    if (mid - lo > 1) { stackLo[sp] = lo; stackHi[sp] = mid; stackAxis[sp] = nextAxis; sp++; }
    if (hi - mid > 1) { stackLo[sp] = mid; stackHi[sp] = hi; stackAxis[sp] = nextAxis; sp++; }
  }
  return arr;
}
```

## 4. Integer-Pixel Canvas Snapping

```js
function fit(frame, W, H, padX = 32, padY = 88) {
  const availW = Math.max(1, innerWidth - padX);
  const availH = Math.max(1, innerHeight - padY);
  const dpr = window.devicePixelRatio || 1;
  let s = Math.min(availW / W, availH / H);
  const ds = s * dpr;
  if (ds >= 1) {
    const k = Math.floor(ds);
    if (k / ds >= 0.8) s = k / dpr;
  }
  frame.style.width = (W * s) + "px";
  frame.style.height = (H * s) + "px";
  frame.style.aspectRatio = "auto";
  frame.classList.toggle("smooth", ds < 1);
}
```
