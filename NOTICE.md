# Third-Party Open-Source Notices & Acknowledgements

This project (**Anormal VFX Pix**) is licensed under the MIT License (see [LICENSE](LICENSE)).  
Below are the third-party open-source projects, algorithms, inspirations, and build dependencies referenced or adapted in this repository.

---

## 1. Direct Code & Algorithmic Ports

### `patch-gg/pixelfx` & Sprite Fusion Pixel-Art VFX Algorithms (MIT License)

- **Upstream Repository**: https://github.com/patch-gg/pixelfx
- **Original Algorithm Reference**: https://www.spritefusion.com/pixel-art-vfx
- **Copyright**:
  - `Copyright (c) 2026 Patch`
  - `Copyright (c) 2026 Hugo Duprez`
- **License**: MIT License
- **Usage in This Repository**:
  - `vfx-studio/sdk/core/pixelfx-kit.js` adapts procedural pixel-art VFX geometry primitives (crescent smears, jagged branching lightning bolts, faceted crystal spikes, perspective tilted bands, 4x4 Bayer ordered dithering workflows, closed-form ballistic trajectories, and deterministic particle/debris simulation patterns) to Anormal VFX Studio's 7-step indexed `IndexSurface` and palette-driven soft-smoke architecture.
  - Built-in reference cards under `vfx-studio/sdk/cards/*` tagged with `"sourceType": "pixelfx-port"` adapt motion choreography, timing rhythms, and visual recipes from `patch-gg/pixelfx` under the MIT License.
  - `vfx-studio/ai/adapters/pixelfx-adapter.mjs` provides an API-Firewall import adapter for converting external `pixelfx`-style source snippets into portable `.vfxcard` definitions.
- **Explicit Exclusion**:
  - The non-MIT `PatchPixel` font located in `patch-gg/pixelfx/gallery/fonts` is **NOT** included, referenced, or distributed anywhere in this repository.

```text
MIT License

Copyright (c) 2026 Patch
Copyright (c) 2026 Hugo Duprez (Sprite Fusion)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 2. Architectural & Conceptual Inspirations (Clean-Room Implementations)

No upstream source code from the projects below is copied into this repository; they are acknowledged for architectural inspiration:

- **Priompt & DSPy / Ax** (`https://github.com/anysphere/priompt`, `https://github.com/stanfordnlp/dspy`):
  - Inspired the priority-budgeted token allocation, KV-Cache static prefix layout, and progressive `L2 -> L1 -> L0` reference-card context distillation implemented from scratch in `vfx-studio/ai/context-engine.mjs`.
- **Earshot (Procedural Physical-Modeling SFX Workflow)**:
  - Inspired the multi-stage physical acoustic recipe architecture (`Pre-Impact Swell -> Micro-Layered Transient -> Material Body/Debris Tail -> Spatial FDN Reverb`) in `vfx-studio/sdk/audio/recipe-forge.js` and the optional local `earshot` CLI bridge in `vfx-studio/ai/earshot-bridge.mjs`. All audio DSP synthesis in `vfx-studio/sdk/audio/` is original zero-dependency pure JavaScript.

---

## 3. Studio Frontend & Desktop Build Tooling (`devDependencies`)

The core pixel VFX engine (`vfx-studio/sdk/`), CLI (`vfx-studio/sdk/cli/`), and Web host (`vfx-studio/server.mjs`) have **zero runtime npm dependencies**.  
The V2 Studio UI (`vfx-studio/ui/`) and optional desktop packaging (`vfx-studio/electron/`) rely on the following open-source build/UI packages declared in `package.json`:

| Package | Role | License |
| :--- | :--- | :--- |
| **React / React DOM** (`react`, `react-dom`) | Studio V2 workbench UI framework | MIT |
| **Zustand** (`zustand`) | Lightweight reactive state store | MIT |
| **Lucide React** (`lucide-react`) | Monochrome vector UI iconography | ISC |
| **Vite / @vitejs/plugin-react** (`vite`) | Frontend bundler and dev server | MIT |
| **TypeScript** (`typescript`) | Static type checking for UI & Electron | Apache-2.0 |
| **Electron / electron-vite / electron-builder** | Optional native desktop shell & packaging | MIT |
