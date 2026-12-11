# Designs

A curated collection of remarkable visual and interactive web designs discovered across personal websites—studied, faithfully reproduced as zero-dependency local demos, and formalized into reusable agent **Skills**.

## Goal & Workflow

1. **Discover** — Find distinctive, high-craft UI/visual interactions in the wild.
2. **Analyze** — Inspect the DOM, rendering pipeline, shaders, and motion math to understand the real underlying mechanics.
3. **Reproduce** — Build a clean, self-contained local demo (zero build step, works offline via `file://` or any static server) with proper attribution to the original author.
4. **Formalize** — Distill the architecture, parameters, and reference implementation into a reusable **Skill** (`SKILL.md` + `references/`) so the pattern can be reliably applied to future projects.

## Collection

| Project | Inspiration | Key Techniques | Demo | Skill |
| --- | --- | --- | --- | --- |
| **Atelier Chronicle** (`stipple-morph/`) | [Promontory Labs](https://promontorylabs.com/) | 1-bit serpentine Floyd-Steinberg stippling, constant-count (`N = 155,000`) dot pools, $O(N \log N)$ 2D KD-tree quantile matching, WebGL2 `gl.POINTS` + 32-bit PCG hash sub-pixel jitter, Canvas 2D fallback, interruptible `freeze()` cubic easing | [stipple-morph/index.html](./stipple-morph/index.html) | [stipple-morph](./stipple-morph/skill/SKILL.md) |

## Running Demos Locally

Every demo is self-contained and requires no build step:

- **Direct open**: Open `<demo>/index.html` directly in a modern browser (assets are bundled to avoid `file://` CORS issues).
- **Static server** *(optional)*: Serve the repository root or any demo folder with your preferred static file server (e.g. `python3 -m http.server`, `npx serve`, etc.).

## Credits & Attribution

Every reproduction in this repository credits its original inspiration directly in the UI and documentation:

- **Stipple Particle Morph** (`stipple-morph/`): Visual effect and shader technique inspired by [Promontory Labs](https://promontorylabs.com/). Showcase artworks and historical photography are Public Domain works sourced from Wikimedia Commons (Hokusai, Raphael, Michelangelo, Delacroix, Van Gogh, NASA/Apollo 11).
