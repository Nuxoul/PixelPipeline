**[简体中文](README.md)** | English

# Anormal VFX Pix — Whitebox Four-Layer Composable Pixel VFX Engine & AI Forge Studio

A procedural pixel game VFX (Pixel VFX) and synchronized procedural SFX (DSP SFX) authoring system whose core rendering and audio SDK has **zero runtime external dependencies and ships as pure ES Modules**.
Built on the orthogonal four-layer whitebox architecture **「Palette → Element Particles → Dynamic Traits → Shape Bodies」**, it ships with the **VFX Studio V2.9** matte frosted-glass node workbench (Web + Electron desktop), a gallery of **60** PixelFX animated reference cards, a free non-square canvas with a professional PNG sprite-sheet export studio, a multi-curve / rotatable-ellipse storyboard sketchpad, a spatiotemporal-contract composite AI forge pipeline, and a **Minecraft (NetEase / Bedrock) 2D/3D export and WebGL1 real-time preview pipeline**.

---

## VFX Studio V2.9 UI Showcase

### Matte Frosted-Glass Node Workbench (2D Pixel Mode · `@Reference Cards` & 4-Axis Relevance Sliders)

A 48px navigation rail on the left leads directly to Workbench / Reference Card Gallery / Settings. The canvas supports left-drag marquee selection, hover `+` frictionless wiring, composite node merge/split and `F` auto-focus shortcut. The pure-transparent 2D stage on the right offers free `32..512` `W×H` canvas sizing with a `#9EFF00` real-time affine transform gizmo. The frosted-glass capsule at the bottom integrates a 3-mode prompt box, `@reference card` live highlighting and the **「Creativity ↔ Relevance」** 4-axis linked slider:

![VFX Studio V2.9 Workbench](docs/assets/studio_canvas.png)

### 60 PixelFX Lifecycle × Theme Dual-Axis Animated Reference Card Gallery

**60** high-craftsmanship whitebox animated reference cards forged with reference to the MIT open-source project `patch-gg/pixelfx` and Sprite Fusion, jointly filtered by **4 lifecycle phases (anticipation / process / dissipation / full composite) × 10 combat themes**. Every card loops its pixel animation in real time, with detail editing in the right drawer, palette switching, custom card saving and one-click `@ reference into the workbench`:

![60-Card Dual-Axis Reference Gallery](docs/assets/reference_gallery.png)

### Professional PNG Sprite Sheet Export Studio (Free Resolution & Grid Layout)

Built for game engines with diverse requirements on texture resolution, frame cropping and layout specs, this dual-pane live-preview export studio supports **no crop / union auto-crop (+padding) / manual crop**, **per-frame `W×H` sizing by multiplier or reverse-computed from a target sheet size**, **single-row / single-column / custom grid (`Cols×Rows`)** layouts, frame spacing, **Power-of-Two alignment (POT)** and **pixel-sharp (Nearest) / smooth (Bilinear) resampling**:

![PNG Sprite Sheet Export Studio](docs/assets/sprite_export_studio.png)

### Multi-Curve & Rotatable-Ellipse Storyboard Sketchpad

Freehand drawing with auto smooth fitting (4 smoothing strengths), pen-style Bezier curves, rotatable circle/ellipse range tools and per-curve individual annotations, paired with staggered frame-window tracks — driving both the **「AI generates composite bodies along curves」** and **「preset brushes」** modes:

![Multi-Curve Sketch Studio](docs/assets/sketch_studio.png)

### Minecraft 3D Shaders & 5-Pass Depth PostFX, Orchestrated in Real Time

One click in the top bar switches between **2D Pixel** and **3D MC** modes (opening an `mc3d` template switches automatically). Includes 6 MC 3D mesh shader nodes, 6 depth post-processing nodes (true wide-kernel bloom, depth terrain lighting, peak impact frames, etc.) and a WebGL1 voxel stage with real-time rendering, plus one-click export of complete NetEase / Bedrock RP + BP resource packs:

![VFX Studio 3D MC Preview](docs/assets/studio_mc3d_preview.png)

---

## Showcase

### Flagship Pixel Burst Bodies (2D Whitebox Four-Layer Engine + Synchronized DSP SFX)

| Celestial Sword Array | Heavenly Thunder Dragon | Singularity Eclipse |
| :---: | :---: | :---: |
| ![Celestial Sword Array](docs/assets/celestial_sword_array.gif) | ![Heavenly Thunder Dragon](docs/assets/heavenly_thunder_dragon.gif) | ![Singularity Eclipse](docs/assets/singularity_eclipse.gif) |

### Minecraft 3D Meshes & 5-Pass Depth PostFX (WebGL1 Real-Time Rendering · by [@Moki-fit](https://github.com/Moki-fit))

| MC Molten Slash | MC Ink & Gold Crescent | MC Hex Aegis & Beam |
| :---: | :---: | :---: |
| ![MC 3D Molten Slash](docs/assets/mc3d_molten_slash.gif) | ![MC 3D Ink Gold Crescent](docs/assets/mc3d_ink_gold_crescent.gif) | ![MC 3D Hex Aegis Beam](docs/assets/mc3d_hex_aegis_beam.gif) |

### Classic Pixel VFX Samples

| Dimensional Slash | Black Hole | Xianxia Sword Array |
| :---: | :---: | :---: |
| ![Dimensional Slash](docs/assets/dimensional_slash.gif) | ![Black Hole](docs/assets/black_hole.gif) | ![Xianxia Sword Array](docs/assets/xianxia_sword_array.gif) |

---

## Core Features

1. **Orthogonal Four-Layer Whitebox & Hybrid Pixel Kernel (free `32..512` `W×H` canvas)**
   - **Shape Bodies (Body / Composite / Ribbon / Projectile / Beam / Emitter)**: render on a freely adjustable `32..512` even-pixel `W×H` stage (supporting `128×384` extra-tall, `384×128` extra-wide, with existing `128×128` assets auto-centered and never cropped when scaling or dragging), outputting `0..6`-level hard pixel indices, 4×4 Bayer dithering, dark-core overwrite and palette-driven translucent soft smoke, powered by the `pixelfx-kit.js` high-level geometry primitives and a pixel-exact inverse affine transform kernel.
   - **Dynamic Traits (Trait)**: stackable post-processing layers such as afterimage trails, edge arcs, FBM erosion and star-flare flashes.
   - **Element Particles (Element)**: pure-whitebox colorless physical particles (buoyancy, jitter, breakup) and acoustic materials, with colors fully decoupled and controlled by independently wired palettes.
   - **7-Level Palettes (Palette)**: monotonically increasing 7-level pixel palettes — rewire once to recolor the entire skill set.
2. **60 `.vfxcard` PixelFX Reference Card Ecosystem & Dual-Axis Gallery**
   - Ships with **60** whitebox animated reference cards covering 10 themes × 4 lifecycle phases (anticipation 12 / process 27 / dissipation 17 / full composite 4). The gallery features a 48-card LRU frame cache and viewport lazy rendering; supports one-click card saving from selections, portable `.vfxcard.json` import/export and `pixelfx` API-firewalled adaptation of external snippets.
3. **Spatiotemporal-Contract Composite AI Forge + 「Creativity ↔ Relevance」 4-Axis Slider**
   - Unified support for **local CLI** (auto-scans `claude` / `codex` / `gemini` and `~/.claude/settings.json` direct-connect), **OpenAI compatible APIs** and **Anthropic compatible Messages APIs**, with built-in fast/deep-thinking lanes, a live details drawer, "emit code now" takeover and "continue from existing thinking".
   - **Stage 1 spatiotemporal contract → Stage 2 concurrent forging**: automatically plans shared stage coordinates (natively adapting to the current `W×H` canvas), `zOrder` occlusion order and active frame windows, and binds `@reference card` source code by lifecycle phase. The bottom slider jointly controls model temperature, topology locking, source-replica depth and implicit card-matching strength. All generated code passes a static safety scan plus a **5-frame pixel-aesthetic and spatial hard-validation gate** in an isolated Node Worker before being hot-loaded and rendered instantly.
4. **Multi-Curve & Rotatable-Ellipse Storyboard Sketchpad**
   - Freehand drawing with real-time anti-jitter and auto smooth fitting, Bezier curves, rotatable circle/ellipse range tools, per-curve annotations and a staggered timeline — one click drives AI to generate composite bodies along trajectories and regions, or save reusable preset brushes.
5. **Professional PNG Sprite Studio, Transparent MP4 & Procedural Physical DSP SFX**
   - The visual renderer automatically outputs `impact / energy / headX / headY` telemetry curves; combined with `recipe-forge.js` (a multi-stage physically-modeled synthesis inspired by `earshot`) and the deterministic `sfxCheck` acoustic quality gate, it bakes 44.1kHz stereo WAV in real time. Supports the professional PNG sprite sheet export studio, WAV export and aspect-preserved non-square HD transparent MP4 packaging.
6. **Minecraft (NetEase / Bedrock) 2D & 3D Export Bridge + Electron Desktop**
   - Offline export of 2D flipbook particles (`vfx.mjs mc`) and 3D parametric meshes + ES100/ES300 GLSL + 5-Pass depth post-processing + Python 2.7 ModSDK runtime (`vfx.mjs mc3d`). Runs in two forms — Web HTTP and `electron-vite` native desktop — sharing the same runtime-agnostic backend core (`vfx-studio/host/`).

---

## Release Highlights

- **V2.9**: Free non-square canvas sizing (any `32..512` `W×H`, existing assets never cropped, AI Stage 1/2 and sandbox natively adapted end-to-end, non-square MP4 export) + professional **PNG sprite sheet export studio** (crop strategies / per-frame or per-sheet resolution / custom grid / POT alignment / Nearest & Bilinear).
- **V2.8**: **60** cards across 10 themes × 4 lifecycle phases forged from the MIT `patch-gg/pixelfx` project; hybrid pixel kernel + `pixelfx-kit.js` primitive library; the bottom **「Creativity ↔ Relevance」** 4-axis slider; element particle node card purification; and a thorough fix for the background-bake race condition that left the stage unrendered after AI generation.
- **V2.7 – V2.6**: zero-truncation strong inheritance of `@reference card` source code with part-level directed binding (`sourceCardId`), sandbox pixel-craft anti-degradation gate, smart auto palette wiring, lifecycle-classified gallery and a high-craftsmanship rewrite of the 4 basic built-in bodies, plus faster Stage 1 planning and offline/auth fast-fail hardening.
- **V2.5 – V2.0**: full rebuild as a React 19 + TypeScript + Zustand matte frosted-glass workbench with an Electron desktop app; introducing the 48px navigation rail, hover `+` frictionless wiring, the composite body spatiotemporal contract (`vfx-composite-contract/1`), shared stage coordinate system, dual-pane multi-curve annotation sketchpad, the `.vfxcard` ecosystem, `earshot`-inspired 12-track physical audio and the `sfxCheck` acoustic gate.
- **Community PRs merged**: PR #1 ([@Moki-fit](https://github.com/Moki-fit), Minecraft 2D/3D bridge and 5-Pass depth post-processing) and PR #2 ([@ZYM-GAME](https://github.com/ZYM-GAME), Codex custom provider HTTP/SSE streaming compatibility).

For the full reverse-chronological release and bug-fix log, see [CHANGELOG.md](CHANGELOG.md).

---

## Quick Start

### Requirements

- **Node.js >= 20** (the core engine `vfx-studio/sdk/` and CLI tools have zero runtime npm dependencies)
- **ffmpeg** (optional; only required for HD transparent MP4 export — PNG sprite sheets and WAV audio export do not need ffmpeg)
- **AI generation channel** (optional, any one of the following):
  - A locally installed and logged-in `claude` / `codex` / `gemini` CLI; or
  - Any OpenAI compatible or Anthropic compatible API filled in on the studio's "Settings" page.

### 1. Install Dependencies, Build and Launch the Web Workbench

```bash
git clone https://github.com/AlanUncommon/anormal-vfx-pix.git
cd anormal-vfx-pix

# Install frontend build dependencies and compile the V2 workbench UI
npm install
npm run build

# Start the local VFX Studio service (auto port fallback when occupied)
npm start
```

Then open in your browser:

```text
http://127.0.0.1:4180/app/
```

### 2. Dev Hot-Reload, Electron Desktop & Automated Checks

```bash
# Frontend Vite dev hot-reload (works together with the npm start backend API)
npm run dev

# Launch Electron desktop dev preview / build desktop artifacts / pack directory
npm run electron:dev
npm run electron:build
npm run electron:pack

# TypeScript type checking + full automated unit tests (38 items)
npm run typecheck
npm test

# Cross-platform environment detection and auto-fix (Windows / macOS / Linux, can auto-install ffmpeg)
npm run doctor
npm run setup
```

### 3. Quick Onboarding Flow

1. **Try the built-in templates**: expand the floating drawer in the top-left and open any built-in `.vfx.json` template; the stage on the right immediately plays the pixel animation with synchronized audio.
2. **Frictionless four-layer wiring**: hover over any palette / element / brush / trait node and drag out the `+` handle on its right into a target body node. Press `F` to auto-focus; marquee-select multiple bodies with the left mouse button and right-click to merge them into a composite node.
3. **Reference cards + AI forging**: browse the 60 animated cards in the "Gallery" on the left and one-click `@ reference into the workbench`, or simply type trigger words like `@crescent` / `@sword` / `@thunderfall` in the frosted-glass input box at the bottom and adjust the **「Creativity ↔ Relevance」** slider to generate composite pixel VFX with a spatiotemporal contract and synchronized audio.
4. **Custom canvas range & multi-curve storyboarding**: click `128×128 ▾` in the top-right of the 2D stage to freely switch to non-square sizes like `128×384` (AI generation adapts accordingly); or open the "Multi-Curve Shape Sketchpad" from the node library to draw trajectories and rotated ellipses that drive generation.
5. **Export deliverables**: click the green **「Export」** button in the top bar to open the **PNG sprite sheet export studio** with custom cropping, per-frame/per-sheet resolution, grid layout, POT alignment and resampling algorithms; or one-click export **WAV audio**, **transparent HD MP4** and **MC 3D (RP+BP)**.

> [!TIP]
> **Codex custom provider tip**: when using a custom Codex provider, if "Test Connectivity" reports a broken or reconnecting response stream, fill in the ID of the current `model_provider` from your Codex config (e.g. `custom`) in **Settings → AI Channel → Local CLI → Codex → Codex HTTP/SSE Custom Provider**. After a successful test and save, generation requests will connect over HTTP/SSE with a one-shot `-c model_providers.<id>.supports_websockets=false` flag without modifying your local `~/.codex/config.toml`.

### 4. Zero-Dependency SDK CLI & Minecraft (NetEase / Bedrock) Export

The core SDK CLI requires no `npm install` — Node.js >= 20 alone is enough to run validation and offline batch rendering:

```bash
# Validate audio-visual consistency of all built-in assets and templates
node vfx-studio/sdk/cli/vfx.mjs validate --all

# 1. Export a single 2D flipbook particle → staging directory
node vfx-studio/sdk/cli/vfx.mjs mc vfx-studio/sdk/templates/projectile_fireball.vfx.json out/mc --ns pixvfx --frame 64

# 2. Batch-export templates (with --split for per-frame images, for Mesh / UI use)
node vfx-studio/sdk/cli/vfx.mjs mc vfx-studio/sdk/templates out/mc --ns pixvfx --frame 64 --split

# 3. Export a single 3D VFX pack (RP + BP + automatic ES100/material/Python static validation)
node vfx-studio/sdk/cli/vfx.mjs mc3d vfx-studio/sdk/templates/mc3d_molten_slash.vfx.json out/mc3d --ns pixvfx
```

For full parameters (`--pack`, `--anchor`, `--size`, `--fps`, `--material`, `--max-frame`) and the 3D shader / post-processing architecture, see [vfx-studio/docs/minecraft-bridge.md](vfx-studio/docs/minecraft-bridge.md).

---

## Directory Structure

```text
.
├── vfx-studio/                     # VFX Studio workbench & core zero-dependency pixel engine
│   ├── server.mjs                  # Web HTTP host entry (zero runtime deps, reuses host/core-handlers.mjs)
│   ├── host/                       # Runtime-agnostic StudioHostBridge interface & backend core handlers
│   ├── electron/                   # Electron Main + Preload IPC bridge and vfx-asset:// protocol
│   ├── ui/                         # V2 React 19 + TypeScript + Zustand matte frosted-glass workbench source
│   ├── ai/                         # AI channels, context-engine, part-splitter, card-store, earshot-bridge & pixelfx adapter
│   ├── sdk/                        # Zero-dependency pure-ESM four-layer pixel VFX, 60-card library & physical audio SDK
│   │   ├── core/                   # IndexSurface, pixelfx-kit, sprite-export, transform affine kernel, vfx-file & pipeline compositor
│   │   ├── cards/                  # 60 built-in .vfxcard animated reference cards (4 lifecycles × 10 themes)
│   │   ├── assets/                 # Built-in palettes, colorless element particles, dynamic traits, ribbon brushes & flagship burst bodies
│   │   ├── audio/                  # recipe-forge 12-track physical synthesis engine, sfx-critic acoustic gate & DSP kernel
│   │   ├── mc3d/                   # Minecraft 3D parametric meshes, ES100/ES300 GLSL, 5-Pass postFX & WebGL1 stage
│   │   ├── templates/              # 18 built-in combat & 3D MC project templates
│   │   └── cli/                    # CLI batch validation, headless rendering, doctor/setup & MC resource-pack export tools
│   └── docs/                       # UI spec (ui-spec.md), pixel VFX design principles & Minecraft bridge docs
├── tests/                          # Automated unit & end-to-end regression tests (node --test)
├── .agents/skills/                 # Companion AI forge sub-skills (body/texture/trait/element/audio-design)
├── docs/assets/                    # README showcase GIFs & V2.9 HD UI screenshots
├── NOTICE.md                       # Third-party open-source license statements & design reference credits
├── CHANGELOG.md                    # Full reverse-chronological release & fix log
└── LICENSE                         # MIT License
```

---

## Open-Source Credits & Notices

This project follows transparent and disciplined open-source attribution. Full copyright texts, porting boundaries and dependency license lists are in [NOTICE.md](NOTICE.md):

- **`patch-gg/pixelfx` & Hugo Duprez (Sprite Fusion) (MIT License)**:
  - Upstream repository: <https://github.com/patch-gg/pixelfx> · Algorithm source: <https://www.spritefusion.com/pixel-art-vfx>
  - `vfx-studio/sdk/core/pixelfx-kit.js` and the 60 built-in reference cards marked `"sourceType": "pixelfx-port"` under `vfx-studio/sdk/cards/*` adapt, under the MIT license, their procedural pixel VFX primitives, Bayer 4×4 ordered dithering workflow, closed ballistic trajectories and deterministic particle/debris simulation recipes.
  - **Explicit exclusion**: the non-MIT-licensed `PatchPixel` font files from the original repository are not included, referenced or distributed anywhere in this repository.
- **Architecture & design concept references (independent pure-JS implementations from scratch, no upstream code copied)**:
  - **Priompt & DSPy / Ax**: inspired the priority token budgeting, KV-Cache static prefixes and `L2 → L1 → L0` progressive knowledge distillation design in `vfx-studio/ai/context-engine.mjs`.
  - **Earshot (procedural physical SFX workflow)**: inspired the four-stage physical acoustic synthesis recipes in `vfx-studio/sdk/audio/recipe-forge.js` and the optional local CLI bridge design in `vfx-studio/ai/earshot-bridge.mjs`.
- **Frontend & desktop build dependencies**: the core engine and server keep zero runtime npm dependencies; the V2 workbench UI and Electron desktop are built on **React**, **Zustand**, **Lucide React**, **Vite**, **TypeScript** and **Electron** (see [NOTICE.md](NOTICE.md)).

---

## Contributors

Thanks to the developers who contributed code, VFX pipelines and improvement suggestions to **Anormal VFX Pix**:

| Contributor | Main Contributions |
| :--- | :--- |
| **[@AlanUncommon](https://github.com/AlanUncommon)** | Project founder & core author: the four-layer whitebox hybrid pixel VFX engine, the 60-card reference ecosystem, the procedural physical DSP audio engine, the VFX Studio V2 node workbench & desktop app, the multi-curve/ellipse sketchpad, the spatiotemporal-contract composite AI forge with a 5-frame sandbox gate, and the free canvas + PNG sprite studio |
| **[@Moki-fit](https://github.com/Moki-fit)** | **PR #1**: integrated Minecraft (NetEase / Bedrock) 2D flipbook particle export (`vfx.mjs mc`), 3D parametric meshes / ES100 GLSL / 5-Pass depth post-processing / Python 2.7 ModSDK export pipeline (`vfx.mjs mc3d`) and the WebGL1 real-time `3D MC` stage preview |
| **[@ZYM-GAME](https://github.com/ZYM-GAME)** | **PR #2**: Codex custom provider support via one-shot `-c model_providers.<id>.supports_websockets=false` HTTP/SSE streaming, plus provider-ID safety whitelist validation, Codex stream-break timeout diagnostics and connectivity-test model echo fixes |

---

## License

This project is open-sourced under the [MIT License](LICENSE); third-party components and ported algorithm license statements are in [NOTICE.md](NOTICE.md).

---

## Community

Welcome to the **AnormalVFX WeChat group** — discuss pixel VFX creation, the 60 reference cards and multi-curve orchestration, AI channel configuration and feature feedback:

<div align="center">
  <img src="docs/assets/wechat_group_qr.jpg" alt="AnormalVFX WeChat group QR code" width="260" />
  <p>Scan with WeChat to join "AnormalVFX Group 1" (if the QR code expires, leave a note in Issues to request an update)</p>
</div>
