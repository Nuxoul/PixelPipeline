import test from "node:test";
import assert from "node:assert/strict";
import elements from "../vfx-studio/sdk/assets/elements/index.js";
import { createRegistry } from "../vfx-studio/sdk/assets/registry.js";
import { compileMc3dScene } from "../vfx-studio/sdk/mc3d/compiler.js";
import { createVfxFile } from "../vfx-studio/sdk/core/vfx-file.js";
import {
  NODE_CARD_WIDTH,
  computeDenseAutoLayout,
  estimateNodeHeight,
  findSmartNodePosition
} from "../vfx-studio/ui/src/utils/node-layout.js";

test("all built-in elements are colorless physical micro-physics with zero palette color ramps", () => {
  assert.ok(elements.length >= 6);
  for (const el of elements) {
    assert.equal(el.palette, undefined, `Element ${el.id} must not carry a hardcoded color ramp`);
    assert.equal(typeof el.decorate, "function");
    assert.ok(el.audioKit, `Element ${el.id} must specify an acoustic audioKit`);
  }

  // Ensure MC 3D compiler still compiles cleanly when elements carry no palette
  const reg = createRegistry([]);
  const mcFile = createVfxFile("mc3d_slash", { name: "MC无色元素兼容测试" });
  const scene = compileMc3dScene(mcFile, reg);
  assert.ok(scene && scene.layers.length > 0);
});

test("computeDenseAutoLayout packs categories densely, collapses empty categories, and produces zero overlaps", () => {
  // Only palette (col 0), element (col 1), and composite/body (col 3) — col 2 (traits) is empty and must collapse!
  const nodes = [
    { id: "p1", type: "palette", x: 900, y: 500, data: {} },
    { id: "e1", type: "element", x: 10, y: 600, data: {} },
    { id: "b1", type: "body", x: 50, y: 50, data: {} },
    { id: "c1", type: "composite", x: 50, y: 50, data: { children: [{ id: "ch1" }, { id: "ch2" }] } }
  ];
  const wires = [
    { id: "w1", from: "p1", to: "c1", port: "palette" },
    { id: "w2", from: "e1", to: "c1", port: "element" }
  ];

  const { positions } = computeDenseAutoLayout(nodes, wires, { workspaceMode: "2d" });
  const pPos = positions.get("p1");
  const ePos = positions.get("e1");
  const bPos = positions.get("b1");
  const cPos = positions.get("c1");

  assert.ok(pPos && ePos && bPos && cPos);
  // Strict left-to-right semantic order with collapsed empty category (no > 260px jump)
  assert.ok(pPos.x < ePos.x && ePos.x < bPos.x);
  assert.equal(bPos.x, cPos.x);
  assert.ok(bPos.x - ePos.x <= 240, `Expected collapsed dense stride, got ${bPos.x - ePos.x}`);

  // Verify zero pairwise overlap
  const placed = nodes.map(n => ({
    id: n.id,
    x: positions.get(n.id).x,
    y: positions.get(n.id).y,
    w: NODE_CARD_WIDTH,
    h: estimateNodeHeight(n, wires)
  }));
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i], b = placed[j];
      const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
      assert.equal(overlap, false, `Nodes ${a.id} and ${b.id} overlapped after auto-layout`);
    }
  }
});

test("findSmartNodePosition places sequentially created nodes into semantic columns with zero collisions", () => {
  const nodes = [];
  const kinds = ["palette", "palette", "element", "trait", "composite", "composite", "body", "custom_shape"];

  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    const pos = findSmartNodePosition(nodes, [], kind, { workspaceMode: "2d" });
    const h = estimateNodeHeight({ type: kind, data: {} }, []);
    for (const prev of nodes) {
      const ph = estimateNodeHeight(prev, []);
      const overlap =
        pos.x < prev.x + NODE_CARD_WIDTH &&
        pos.x + NODE_CARD_WIDTH > prev.x &&
        pos.y < prev.y + ph &&
        pos.y + h > prev.y;
      assert.equal(overlap, false, `Newly spawned ${kind} #${i} collided with ${prev.id}`);
    }
    nodes.push({ id: `n_${i}`, type: kind, x: pos.x, y: pos.y, data: {} });
  }

  // Palettes share col 0, element sits right of palettes, composites sit right of traits
  assert.equal(nodes[0].x, nodes[1].x);
  assert.ok(nodes[2].x > nodes[0].x);
  assert.ok(nodes[3].x > nodes[2].x);
  assert.ok(nodes[4].x > nodes[3].x);
  assert.equal(nodes[4].x, nodes[5].x);
  assert.notEqual(nodes[4].y, nodes[5].y);
});
