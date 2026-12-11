// engine.js — WebGL2 gl.POINTS + Canvas 2D ImageData stipple morph engine
// Faithfully reproduces Promontory Labs' shader, PCG hash jitter, freeze()
// interruptible transitions, cubic inOut/out easing, and UI dot pools.
(function (global) {
  "use strict";

  const { LAYOUT, loadGalleryState, imageElementToState, buildUIPools, buildStaticDots } = global.StippleData;
  const W = LAYOUT.W, H = LAYOUT.H, N = LAYOUT.N;

  let BG_MS = 1300;
  const UI_MS = 320;
  const LEAVE_MS = 140;
  let JIT = 0.45;

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const frame = document.getElementById("frame");
  const loadingEl = document.getElementById("loading");
  const captionEl = document.getElementById("caption");
  const links = Array.from(document.querySelectorAll("#frame a[data-box]"));
  let canvas = document.getElementById("c");

  // ------------------------------------------------------------------ Easing
  function inOut(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function out(x)   { return 1 - Math.pow(1 - x, 3); }

  function pcg(i) {
    let h = (Math.imul(i, 747796405) + 2891336453) >>> 0;
    h = Math.imul(((h >>> ((h >>> 28) + 4)) ^ h) >>> 0, 277803737) >>> 0;
    return ((h >>> 22) ^ h) >>> 0;
  }

  // ----------------------------------------------------------- Layout & Fit
  function fit() {
    const availW = Math.max(1, innerWidth - 32);
    const availH = Math.max(1, innerHeight - 88);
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

  function placeLinks() {
    for (const a of links) {
      const box = LAYOUT.boxes[a.dataset.box];
      if (!box) continue;
      const [x0, y0, x1, y1] = box;
      a.style.left   = (100 * x0 / W) + "%";
      a.style.top    = (100 * y0 / H) + "%";
      a.style.width  = (100 * (x1 - x0) / W) + "%";
      a.style.height = (100 * (y1 - y0) / H) + "%";
    }
  }

  // ------------------------------------------------------------- Runtime Data
  const STATE_NAMES = ["home", "athens", "creation", "liberty", "starry", "apollo"];
  let R = null;
  let gl = null, glLost = false, force2d = false;
  let uT = null, uSize = null, uJit = null;
  let draw2d = null;

  function freshCanvas() {
    const c2 = document.createElement("canvas");
    c2.id = "c";
    c2.setAttribute("aria-hidden", "true");
    canvas.replaceWith(c2);
    canvas = c2;
    gl = null;
    draw2d = null;
  }

  function buildGL() {
    const vs = `#version 300 es
      in vec4 a;
      uniform float t;
      uniform vec2 size;
      uniform float jit;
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
      }`;
    const fs = `#version 300 es
      precision mediump float;
      out vec4 o;
      void main() { o = vec4(0.0, 0.0, 0.0, 1.0); }`;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    uT    = gl.getUniformLocation(prog, "t");
    uSize = gl.getUniformLocation(prog, "size");
    uJit  = gl.getUniformLocation(prog, "jit");

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0);
  }

  function uploadAll() {
    gl.viewport(0, 0, W, H);
    gl.uniform2f(uSize, W, H);
    gl.uniform1f(uJit, JIT);
    gl.bufferData(gl.ARRAY_BUFFER, R.A, gl.DYNAMIC_DRAW);
    for (const g of R.groups) g.dirty = false;
  }

  function setup2d() {
    draw2d = null;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(W, H);
    const px = new Uint32Array(img.data.buffer);
    draw2d = function () {
      const A = R.A;
      px.fill(0xFFFFFFFF);
      const allGroups = [...R.groups, { off: R.TOTAL - R.NS, n: R.NS, ease: inOut, p: 1 }];
      for (const g of allGroups) {
        const e = g.ease(g.p);
        for (let k = g.off, end = g.off + g.n; k < end; k++) {
          const o = 4 * k, h = pcg(k);
          const x = Math.floor(A[o] + (A[o + 2] - A[o]) * e + 0.5 + ((h & 65535) / 65536 - 0.5) * JIT);
          const y = Math.floor(A[o + 1] + (A[o + 3] - A[o + 1]) * e + 0.5 + ((h >>> 16) / 65536 - 0.5) * JIT);
          if (x >= 0 && x < W && y >= 0 && y < H) px[y * W + x] = 0xFF000000;
        }
      }
      ctx.putImageData(img, 0, 0);
    };
  }

  function setupDrawing() {
    freshCanvas();
    canvas.width = W;
    canvas.height = H;
    if (!force2d) {
      try {
        gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false });
        if (gl) {
          canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); glLost = true; });
          canvas.addEventListener("webglcontextrestored", () => {
            glLost = false;
            buildGL();
            if (R) { uploadAll(); render(); }
          });
          buildGL();
          uploadAll();
          return "WebGL2";
        }
      } catch (err) {
        console.warn("WebGL2 unavailable, falling back to 2D:", err);
        freshCanvas();
        canvas.width = W;
        canvas.height = H;
      }
    }
    setup2d();
    return "Canvas 2D";
  }

  function render() {
    if (!R) return;
    if (gl) {
      if (glLost) return;
      for (const g of R.groups) {
        if (g.dirty) {
          gl.bufferSubData(gl.ARRAY_BUFFER, 16 * g.off, R.A, 4 * g.off, 4 * g.n);
          g.dirty = false;
        }
      }
      gl.uniform1f(uJit, JIT);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const g of R.groups) {
        gl.uniform1f(uT, g.ease(g.p));
        gl.drawArrays(gl.POINTS, g.off, g.n);
      }
      gl.uniform1f(uT, 1);
      gl.drawArrays(gl.POINTS, R.TOTAL - R.NS, R.NS);
    } else if (draw2d) {
      draw2d();
    }
  }

  // ------------------------------------------------------- Animation & Freeze
  let looping = false;
  function tick(now) {
    let busy = false;
    if (R) {
      for (const g of R.groups) {
        if (g.p < 1) {
          if (g.t0 < 0) g.t0 = now;
          g.p = g.ms > 0 ? Math.max(0, Math.min(1, (now - g.t0) / g.ms)) : 1;
          busy = true;
        }
      }
    }
    render();
    if (busy) requestAnimationFrame(tick);
    else looping = false;
  }
  function kick() {
    if (!looping) { looping = true; requestAnimationFrame(tick); }
  }

  function freeze(A, g) {
    const inFlight = g.p < 1;
    const e = g.ease(g.p);
    for (let o = 4 * g.off, end = 4 * (g.off + g.n); o < end; o += 4) {
      A[o]     += (A[o + 2] - A[o]) * e;
      A[o + 1] += (A[o + 3] - A[o + 1]) * e;
    }
    g.t0 = -1;
    g.p = reduceMotion.matches ? 1 : 0;
    g.ease = inFlight ? out : inOut;
    g.dirty = true;
  }

  // ------------------------------------------------------------ State Control
  let wanted = "home";
  const formOf = (pl, state) => pl.forms.includes(state) ? state : pl.forms[0];

  function updateCaption(name, customLabel) {
    if (!captionEl) return;
    if (customLabel) {
      captionEl.textContent = customLabel;
      return;
    }
    const meta = LAYOUT.gallery[name];
    if (meta) captionEl.innerHTML = meta.caption;
  }

  function show(name, forceBgRefresh, customLabel) {
    wanted = name;
    if (!R || !R.states[name]) return;
    const A = R.A;

    for (const pl of R.pools) {
      const f = formOf(pl, name);
      if (f === pl.cur) continue;
      freeze(A, pl.g);
      const src = pl.F[f];
      for (let i = 0, o = 4 * pl.off + 2; i < pl.n; i++, o += 4) {
        A[o] = src[2 * i];
        A[o + 1] = src[2 * i + 1];
      }
      pl.cur = f;
    }

    if (R.bgState !== name || forceBgRefresh) {
      const Q = R.states[name];
      const g = R.groups[0];
      g.ms = BG_MS;
      freeze(A, g);
      for (let i = 0, o = 2; i < N; i++, o += 4) {
        A[o] = Q[2 * i];
        A[o + 1] = Q[2 * i + 1];
      }
      R.bgState = name;
      updateCaption(name, customLabel);
    }
    kick();
  }

  // ---------------------------------------------------------- Input Handling
  let hoverName = null, focusName = null, tapName = null, leaveTimer = 0;

  function updateInput() {
    const want = hoverName || focusName || tapName || "home";
    clearTimeout(leaveTimer);
    if (want === "home") {
      if (wanted !== "home") leaveTimer = setTimeout(() => show("home"), LEAVE_MS);
    } else if (want !== wanted) {
      show(want);
    }
  }

  for (const a of links) {
    const name = a.dataset.state;
    if (!name) {
      a.addEventListener("click", e => {
        e.preventDefault();
        hoverName = focusName = tapName = null;
        show("home");
      });
      continue;
    }
    a.addEventListener("pointerenter", e => {
      if (e.pointerType === "mouse") { hoverName = name; tapName = null; updateInput(); }
    });
    a.addEventListener("pointerleave", e => {
      if (e.pointerType === "mouse" && hoverName === name) { hoverName = null; updateInput(); }
    });
    a.addEventListener("focus", () => {
      if (a.matches(":focus-visible")) { focusName = name; tapName = null; updateInput(); }
    });
    a.addEventListener("blur", () => {
      if (focusName === name) { focusName = null; updateInput(); }
    });
    a.addEventListener("click", e => {
      e.preventDefault();
      tapName = tapName === name ? null : name;
      updateInput();
    });
  }

  document.addEventListener("click", e => {
    if (tapName && !e.target.closest("#frame a[data-box]")) {
      tapName = null;
      updateInput();
    }
  });

  // --------------------------------------------------------- Inspector Controls
  const controls = document.getElementById("controls");
  const toggleControls = document.getElementById("toggleControls");
  const bgMsInput = document.getElementById("bgMsInput");
  const bgMsVal = document.getElementById("bgMsVal");
  const jitterInput = document.getElementById("jitterInput");
  const jitterVal = document.getElementById("jitterVal");
  const rendererSelect = document.getElementById("rendererSelect");
  const uploadInput = document.getElementById("uploadInput");
  const statsMeta = document.getElementById("statsMeta");

  toggleControls.addEventListener("click", () => {
    const collapsed = controls.classList.toggle("collapsed");
    toggleControls.setAttribute("aria-expanded", String(!collapsed));
  });

  bgMsInput.addEventListener("input", () => {
    BG_MS = Number(bgMsInput.value);
    bgMsVal.textContent = BG_MS + "ms";
    if (R) R.groups[0].ms = BG_MS;
  });

  jitterInput.addEventListener("input", () => {
    JIT = Number(jitterInput.value);
    jitterVal.textContent = JIT.toFixed(2);
    render();
  });

  rendererSelect.addEventListener("change", () => {
    force2d = rendererSelect.value === "2d";
    const mode = setupDrawing();
    render();
    updateStats(mode);
  });

  uploadInput.addEventListener("change", () => {
    const file = uploadInput.files && uploadInput.files[0];
    if (!file || !R) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      R.states.customUpload = imageElementToState(img);
      URL.revokeObjectURL(url);
      tapName = "customUpload";
      show("customUpload", true, "Custom Upload — " + file.name);
    };
    img.src = url;
  });

  function updateStats(rendererName, initMs) {
    if (!R) return;
    const base = `${rendererName} · ${R.TOTAL.toLocaleString()} dots (${N.toLocaleString()} bg)`;
    statsMeta.textContent = initMs != null ? `${base} · built in ${initMs}ms` : base;
  }

  // --------------------------------------------------------------- Bootstrap
  // Progressive startup: render Home ("The Great Wave") immediately first,
  // then decode & KD-sort the remaining 5 masterpieces in the background so
  // first paint is ultra-fast (~80ms).
  fit();
  placeLinks();
  addEventListener("resize", fit);

  const breathe = () => new Promise(r => setTimeout(r, 0));

  (async function init() {
    try {
      const t0 = performance.now();
      const homeDots = await loadGalleryState("home");
      const pools = buildUIPools();
      const fixed = buildStaticDots();

      let NU = 0;
      for (const pl of pools) { pl.off = N + NU; NU += pl.n; }
      const NS = fixed.length / 2;
      const TOTAL = N + NU + NS;
      const A = new Float32Array(4 * TOTAL);

      for (let i = 0; i < N; i++) {
        A[4 * i] = A[4 * i + 2] = homeDots[2 * i];
        A[4 * i + 1] = A[4 * i + 3] = homeDots[2 * i + 1];
      }
      for (const pl of pools) {
        const F = pl.F.idle;
        for (let i = 0; i < pl.n; i++) {
          const o = 4 * (pl.off + i);
          A[o] = A[o + 2] = F[2 * i];
          A[o + 1] = A[o + 3] = F[2 * i + 1];
        }
      }
      for (let i = 0, k = N + NU; i < NS; i++, k++) {
        const o = 4 * k;
        A[o] = A[o + 2] = fixed[2 * i];
        A[o + 1] = A[o + 3] = fixed[2 * i + 1];
      }

      const groups = [{ off: 0, n: N, t0: 0, ms: BG_MS, ease: inOut, p: 1 }];
      for (const pl of pools) {
        pl.g = { off: pl.off, n: pl.n, t0: 0, ms: UI_MS, ease: inOut, p: 1 };
        groups.push(pl.g);
      }

      R = { states: { home: homeDots }, pools, NS, TOTAL, A, groups, bgState: "home" };
      const mode = setupDrawing();
      render();
      loadingEl.classList.add("hidden");
      updateCaption("home");
      updateStats(mode, Math.round(performance.now() - t0));

      // Load remaining masterpieces progressively without blocking UI
      for (const name of STATE_NAMES) {
        if (name === "home") continue;
        await breathe();
        R.states[name] = await loadGalleryState(name);
        if (wanted === name && R.bgState !== name) show(name);
      }
      updateStats(mode, Math.round(performance.now() - t0));
    } catch (err) {
      console.error(err);
      loadingEl.textContent = "Failed to load gallery: " + err.message;
    }
  })();
})(window);
