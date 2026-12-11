---
name: stipple-morph
description: >-
  Build interactive 1-bit monochrome stipple particle-morphing web visuals inspired by
  Promontory Labs (https://promontorylabs.com/), where hovering or selecting sections
  smoothly transports dithered black dots across a single canvas to reform another image
  and morph navigation highlights. Use when the user asks for pixel/stipple/dot-cloud
  image morphing, Promontory Labs-style hover transitions, or WebGL2 point-transport
  dithered UI effects.
---

# Stipple Particle Morph Skill

Implement crisp 1-bit monochrome stipple morphing where a fixed pool of `N` black dots
flows smoothly along 2D trajectories between images (and UI navigation highlights) on
hover, focus, or tap.

> **Attribution**: This visual pattern and shader technique is inspired by
> [Promontory Labs](https://promontorylabs.com/). Include a credit link when showcasing
> demos based on this effect.

## Architecture Overview

1. **Single Canvas + Accessible Hit-Target Overlay**
   - Render the entire visual—wordmark, rules, hoverable navigation labels, and main
     stipple picture—inside one `<canvas>`.
   - Overlay transparent `<a>` elements with percentage coordinates matching each UI box
     for mouse hover, keyboard focus (`:focus-visible`), and screen-reader semantics.
   - Apply `image-rendering: pixelated; image-rendering: crisp-edges;` and snap the
     canvas CSS size to an integer multiple of `window.devicePixelRatio` when
     `Math.floor(scale * dpr) / (scale * dpr) >= 0.8`.

2. **Constant-Count 1-Bit Stippling (`N` Dots per State)**
   - Convert every image state into the **exact same number of black dots `N`**
     (typically `100,000–160,000` for a `~1000×600` picture area, ~20–26% ink density).
   - Pipeline per image:
     1. Rec.709 grayscale + 2%–98% percentile contrast stretch + subtle 20% smoothstep S-curve.
     2. Binary-search gamma (`7–8` iterations) so `∑ dark^γ ≈ N`.
     3. Serpentine Floyd-Steinberg error diffusion (alternating scan direction per row).
     4. Exact equalization: stack remaining dots on darkest pixels if `count < N`, or
        Bresenham-thin evenly if `count > N`.

3. **Coherent 2D Particle Matching (`O(N log N)` KD-Tree Quantile Sort)**
   - Pack each dot as a 32-bit integer `(y << 16) | x` in a `Uint32Array(N)`.
   - Sort every state with the **identical alternating-axis recursive median split**
     (X on even depth, Y on odd depth) using iterative Hoare `nthElement` with
     median-of-three pivot.
   - Because every state shares the same binary spatial-quantile tree, index `i` across
     all states is automatically paired with smooth, minimal-crossing 2D transport paths
     in `~50–100 ms` per image—no offline pair table required.
   - *(Optional production optimization)*: For static sites with fixed art, precompute
     exact optimal-transport permutations offline and stream delta+zigzag gzipped blobs.

4. **WebGL2 `gl.POINTS` Renderer + PCG Hash Sub-Pixel Jitter**
   - Store vertex buffer as `Float32Array(4 * TOTAL)` with `vec4 a = (from.x, from.y, to.x, to.y)`.
   - In the `#version 300 es` vertex shader, compute a deterministic 32-bit PCG hash of
     `gl_VertexID` and add `(hash - 0.5) * JIT` (`JIT = 0.45`, i.e., `±0.225 px`) before
     `floor(mix(a.xy, a.zw, t) + 0.5 + ...)`.
     - Breaks up regular rounding crack lines during mid-flight stretching.
     - Guarantees exact integer pixel landing at `t = 0` and `t = 1` because `|offset| < 0.5`.
   - Always provide a Canvas 2D `ImageData` (`Uint32Array` pixel buffer) fallback using
     the identical JS PCG hash for environments where WebGL2 is unavailable or lost.

5. **Interruptible Smooth Transitions & UI Dot Pools**
   - Default timings: `bgMs = 1300`, `uiMs = 320`, `leaveMs = 140`, `jitter = 0.45`.
   - Respect `prefers-reduced-motion: reduce` (snap `p = 1` immediately).
   - On state change, call `freeze(A, group)`: write each dot's current interpolated
     position into `from`, write new targets into `to`, and switch easing from
     `easeInOutCubic` to `easeOutCubic` if `group.p < 1` so interrupted morphs turn
     smoothly without pausing.
   - Give each nav item its own dot pool morphing between `idle` (black serif text) and
     `active` (solid black rectangle with white serif text).

## Step-by-Step Procedure

1. **Prepare Assets**
   - Crop target images to match the canvas picture region aspect ratio so key subjects
     are cleanly framed.
   - If the page must work directly via `file://` without a local server, bundle the
     cropped JPEGs as Base64 Data URIs in a classic `<script>` file (`window.GALLERY_DATA`)
     so `ctx.getImageData()` never throws a CORS `SecurityError`.
   - Use classic `<script src="...">` tags (or a single bundled HTML) if `file://`
     compatibility is required.

2. **Implement Stipple & Engine Modules**
   - Consult [references/implementation-guide.md](./references/implementation-guide.md)
     for the complete reference code for:
     - WebGL2 `#version 300 es` shader + Canvas 2D fallback
     - `kdSort` / `nthElement` + serpentine Floyd-Steinberg stippler
     - `freeze()` interruptible animation loop + progressive first-frame loading

3. **Add Attribution & Progressive Loading**
   - Decode and render the default (`home`) state first so first paint finishes in
     `< 150 ms`, then decode remaining states with `setTimeout(r, 0)` yields in between.
   - Add a visible credit line linking to `https://promontorylabs.com/` and attribute any
     third-party artwork/photography sources.

## Validation Checklist

- Run `node --check` on all generated `.js` files to confirm zero syntax errors.
- Verify crisp 1px monochrome rendering (`image-rendering: pixelated; crisp-edges;`).
- Verify smooth mid-flight redirection by rapidly hovering across multiple nav items.
- Verify `jitter = 0` vs `jitter = 0.45` eliminates stretching crack lines while landing
  sharply at rest.
- Verify both WebGL2 and Canvas 2D fallback render identically.
