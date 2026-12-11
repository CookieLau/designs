// stipple.js — Art & History masterpiece loader, contrast-enhanced serpentine
// Floyd-Steinberg stipple dithering, exact dot-count equalization, and
// O(N log N) 2D KD-tree quantile matching.
(function (global) {
  "use strict";

  const LAYOUT = {
    W: 1000,
    H: 690,
    picY: 96,
    picH: 594,
    N: 155000, // constant dot count across all masterpiece states
    boxes: {
      wordmark: [0,   0, 390, 78],
      athens:   [416, 0, 514, 78],
      creation: [514, 0, 628, 78],
      liberty:  [628, 0, 730, 78],
      starry:   [730, 0, 876, 78],
      apollo:   [876, 0, 1000, 78]
    },
    navItems: [
      { key: "athens",   label: "ATHENS" },
      { key: "creation", label: "CREATION" },
      { key: "liberty",  label: "LIBERTY" },
      { key: "starry",   label: "STARRY NIGHT" },
      { key: "apollo",   label: "APOLLO 11" }
    ],
    gallery: {
      home:     { asset: "wave",     caption: "Katsushika Hokusai — <em>The Great Wave off Kanagawa</em>, c. 1831" },
      athens:   { asset: "athens",   caption: "Raphael — <em>The School of Athens</em>, 1509–1511" },
      creation: { asset: "creation", caption: "Michelangelo — <em>The Creation of Adam</em>, c. 1512" },
      liberty:  { asset: "liberty",  caption: "Eugène Delacroix — <em>Liberty Leading the People</em>, 1830" },
      starry:   { asset: "starry",   caption: "Vincent van Gogh — <em>The Starry Night</em>, 1889" },
      apollo:   { asset: "apollo",   caption: "NASA / Neil Armstrong — <em>Buzz Aldrin on the Moon (Apollo 11)</em>, 1969" }
    }
  };

  // ------------------------------------------------------------------ KD-Sort
  // Recursive 2D median-split (Knothe-Rosenblatt / sliced optimal transport):
  // Sorting every state's N packed (y << 16 | x) points with the identical
  // alternating-axis median tree matches index i across ALL states with
  // coherent, minimal-crossing 2D transport trajectories in O(N log N).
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
      if (mid - lo > 1) {
        stackLo[sp] = lo; stackHi[sp] = mid; stackAxis[sp] = nextAxis; sp++;
      }
      if (hi - mid > 1) {
        stackLo[sp] = mid; stackHi[sp] = hi; stackAxis[sp] = nextAxis; sp++;
      }
    }
    return arr;
  }

  function unpackXY(packed) {
    const n = packed.length;
    const out = new Uint16Array(2 * n);
    for (let i = 0; i < n; i++) {
      const v = packed[i];
      out[2 * i] = v & 0xFFFF;
      out[2 * i + 1] = v >>> 16;
    }
    return out;
  }

  // ------------------------------------------------ Floyd-Steinberg Stippling
  // Converts an RGBA ImageData into exactly `targetN` black pixel dots in
  // canvas space (offset by offX, offY), applying percentile auto-contrast
  // and a subtle S-curve so paintings & historical photos read with crisp
  // engraving-like tonal separation in 1-bit stipple.
  function imageDataToStipple(imgData, targetN, offX, offY) {
    const w = imgData.width, h = imgData.height, data = imgData.data;
    const total = w * h;
    const lum = new Float32Array(total);
    const hist = new Uint32Array(256);

    for (let p = 0, o = 0; p < total; p++, o += 4) {
      const l = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
      lum[p] = l / 255;
      hist[Math.min(255, Math.max(0, Math.round(l)))]++;
    }

    // 2nd–98th percentile stretch for crisp black & white endpoints
    const lowCut = total * 0.02, highCut = total * 0.98;
    let acc = 0, loBin = 0, hiBin = 255;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= lowCut) { loBin = b; break; }
    }
    acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= highCut) { hiBin = b; break; }
    }
    const loL = loBin / 255;
    const span = Math.max(0.15, (hiBin - loBin) / 255);

    const dark = new Float32Array(total);
    let sumDark = 0;
    for (let p = 0; p < total; p++) {
      let x = (lum[p] - loL) / span;
      if (x < 0) x = 0; else if (x > 1) x = 1;
      // Gentle S-curve (20% blend with smoothstep) to sharpen midtone detail
      const s = x * x * (3 - 2 * x);
      const l = 0.8 * x + 0.2 * s;
      const d = 1 - l;
      dark[p] = d;
      sumDark += d;
    }

    // Solve gamma so sum(dark^gamma) ~= targetN
    let gamma = 1.0;
    if (sumDark > 1 && targetN > 0 && targetN < total) {
      let lo = 0.25, hi = 4.0;
      for (let iter = 0; iter < 8; iter++) {
        const mid = 0.5 * (lo + hi);
        let s = 0;
        for (let p = 0; p < total; p += 4) s += Math.pow(dark[p], mid);
        s *= 4;
        if (s > targetN) lo = mid; else hi = mid;
      }
      gamma = 0.5 * (lo + hi);
    }

    // Serpentine Floyd-Steinberg error diffusion
    const buf = new Float32Array(total);
    for (let p = 0; p < total; p++) {
      buf[p] = dark[p] > 0 ? Math.pow(dark[p], gamma) : 0;
    }

    const mask = new Uint8Array(total);
    let count = 0;
    for (let y = 0; y < h; y++) {
      const rev = (y & 1) === 1;
      const xStart = rev ? w - 1 : 0;
      const xEnd = rev ? -1 : w;
      const step = rev ? -1 : 1;
      const rowOff = y * w;
      for (let x = xStart; x !== xEnd; x += step) {
        const p = rowOff + x;
        const oldVal = buf[p];
        const newVal = oldVal >= 0.5 ? 1 : 0;
        if (newVal) { mask[p] = 1; count++; }
        const err = oldVal - newVal;
        if (err === 0) continue;
        const nx = x + step;
        if (nx >= 0 && nx < w) buf[p + step] += err * (7 / 16);
        if (y + 1 < h) {
          const nextRow = p + w;
          if (x - step >= 0 && x - step < w) buf[nextRow - step] += err * (3 / 16);
          buf[nextRow] += err * (5 / 16);
          if (nx >= 0 && nx < w) buf[nextRow + step] += err * (1 / 16);
        }
      }
    }

    // Equalize to exact targetN
    const packed = new Uint32Array(targetN);
    if (count === targetN) {
      let k = 0;
      for (let p = 0; p < total; p++) {
        if (!mask[p]) continue;
        const x = (p % w) + offX, y = ((p / w) | 0) + offY;
        packed[k++] = (y << 16) | x;
      }
    } else if (count < targetN) {
      let k = 0;
      const darkList = [];
      for (let p = 0; p < total; p++) {
        if (!mask[p]) continue;
        const x = (p % w) + offX, y = ((p / w) | 0) + offY;
        const v = (y << 16) | x;
        packed[k++] = v;
        if (dark[p] > 0.65) darkList.push(v);
      }
      const pool = darkList.length ? darkList : packed.subarray(0, Math.max(1, k));
      let idx = 0;
      const stride = 7919;
      while (k < targetN) {
        idx = (idx + stride) % pool.length;
        packed[k++] = pool[idx];
      }
    } else {
      let k = 0, stepAcc = 0;
      for (let p = 0; p < total && k < targetN; p++) {
        if (!mask[p]) continue;
        stepAcc += targetN;
        if (stepAcc >= count) {
          stepAcc -= count;
          const x = (p % w) + offX, y = ((p / w) | 0) + offY;
          packed[k++] = (y << 16) | x;
        }
      }
      while (k < targetN) { packed[k] = packed[k - 1]; k++; }
    }

    kdSort(packed);
    return unpackXY(packed);
  }

  function makeOffscreen(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }

  function imageElementToState(imgEl) {
    const c = makeOffscreen(LAYOUT.W, LAYOUT.picH);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, LAYOUT.W, LAYOUT.picH);
    const sw = imgEl.naturalWidth || imgEl.width;
    const sh = imgEl.naturalHeight || imgEl.height;
    const scale = Math.max(LAYOUT.W / sw, LAYOUT.picH / sh);
    const dw = sw * scale, dh = sh * scale;
    ctx.drawImage(imgEl, (LAYOUT.W - dw) * 0.5, (LAYOUT.picH - dh) * 0.5, dw, dh);
    const img = ctx.getImageData(0, 0, LAYOUT.W, LAYOUT.picH);
    return imageDataToStipple(img, LAYOUT.N, 0, LAYOUT.picY);
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Failed to load image: " + src.slice(0, 48)));
      img.src = src;
    });
  }

  async function loadGalleryState(stateKey) {
    const entry = LAYOUT.gallery[stateKey];
    const dataUri = global.GALLERY_DATA && global.GALLERY_DATA[entry.asset];
    const src = dataUri || ("assets/" + entry.asset + ".jpg");
    const img = await loadImage(src);
    return imageElementToState(img);
  }

  // ------------------------------------------------ UI Dot Pools & Static Header
  function extractBinaryDots(imgData, offX, offY, threshold) {
    const w = imgData.width, h = imgData.height, d = imgData.data;
    const pts = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const lum = 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
        if (lum < threshold) pts.push(((y + offY) << 16) | (x + offX));
      }
    }
    return pts;
  }

  function equalizeAndSortPool(pts, targetN) {
    const packed = new Uint32Array(targetN);
    const len = pts.length || 1;
    if (len >= targetN) {
      let k = 0, acc = 0;
      for (let i = 0; i < len && k < targetN; i++) {
        acc += targetN;
        if (acc >= len) { acc -= len; packed[k++] = pts[i]; }
      }
      while (k < targetN) { packed[k] = packed[k - 1]; k++; }
    } else {
      for (let i = 0; i < len; i++) packed[i] = pts[i];
      let k = len, idx = 0;
      while (k < targetN) {
        idx = (idx + 3571) % len;
        packed[k++] = pts[idx];
      }
    }
    kdSort(packed);
    return unpackXY(packed);
  }

  function buildUIPools() {
    const pools = [];
    for (const item of LAYOUT.navItems) {
      const [x0, y0, x1, y1] = LAYOUT.boxes[item.key];
      const bw = x1 - x0, bh = y1 - y0;
      const c = makeOffscreen(bw, bh);
      const ctx = c.getContext("2d");

      // Form 1: idle (black serif text on white)
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, bw, bh);
      ctx.fillStyle = "#000000";
      ctx.font = "600 13px Georgia, 'Times New Roman', serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.label, bw * 0.5, bh * 0.54);
      const idlePts = extractBinaryDots(ctx.getImageData(0, 0, bw, bh), x0, y0, 175);

      // Form 2: active/hovered (solid black rectangle with white serif text)
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, bw, bh);
      ctx.fillStyle = "#000000";
      const padX = 5, padY = 20;
      ctx.fillRect(padX, padY, bw - padX * 2, bh - padY * 2);
      ctx.fillStyle = "#ffffff";
      ctx.font = "600 13px Georgia, 'Times New Roman', serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.label, bw * 0.5, bh * 0.54);
      const activePts = extractBinaryDots(ctx.getImageData(0, 0, bw, bh), x0, y0, 140);

      const poolN = Math.max(idlePts.length, activePts.length);
      pools.push({
        key: item.key,
        n: poolN,
        forms: ["idle", item.key],
        F: {
          idle: equalizeAndSortPool(idlePts, poolN),
          [item.key]: equalizeAndSortPool(activePts, poolN)
        },
        cur: "idle"
      });
    }
    return pools;
  }

  function buildStaticDots() {
    const c = makeOffscreen(LAYOUT.W, LAYOUT.picY);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, LAYOUT.W, LAYOUT.picY);

    ctx.fillStyle = "#000000";
    ctx.textBaseline = "middle";
    ctx.font = "700 38px Georgia, 'Times New Roman', serif";
    ctx.fillText("Atelier", 4, 42);
    const w1 = ctx.measureText("Atelier ").width;
    ctx.font = "italic 700 38px Georgia, 'Times New Roman', serif";
    ctx.fillText("Chronicle", 4 + w1, 42);

    // Double horizontal rule
    ctx.fillRect(0, 81, LAYOUT.W, 2);
    ctx.fillRect(0, 86, LAYOUT.W, 1);

    const pts = extractBinaryDots(ctx.getImageData(0, 0, LAYOUT.W, LAYOUT.picY), 0, 0, 165);
    const out = new Uint16Array(2 * pts.length);
    for (let i = 0; i < pts.length; i++) {
      out[2 * i] = pts[i] & 0xFFFF;
      out[2 * i + 1] = pts[i] >>> 16;
    }
    return out;
  }

  global.StippleData = {
    LAYOUT,
    loadGalleryState,
    imageElementToState,
    buildUIPools,
    buildStaticDots
  };
})(window);
