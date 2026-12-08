/**
 * Clearing a skeleton for another AI (mcp-routes.mjs looks here too; the tool: clear_skeleton in mcp/tools-clear.mjs). The work is done in rig-clear.mjs.
 *   POST clear_rig    { who, baked?, base? } → { text, undo, baked, stay }       POST restore_rig { who, replace?, base? } → { text, undo, replaced, left }
 *   undoClear(ctx, e) takes one of them back: what was cleared lies in the trash, so there are no copies of files in the undo folder
 */
import { fail, find, undoable } from "./mcp-routes.mjs";
import { clearRig, restoreRig, lookAt } from "./rig-clear.mjs";
import { noteChange } from "./changes.mjs";
import { revOf } from "./rig-routes.mjs";

const tell = (a, what, text, undo, rev) => noteChange({ by: "mcp", id: a.id, name: a.name, what, text, undo, rev });

export const POST = {
  async clear_rig(ctx, b) {
    const a = find(ctx.store, b.who), was = await lookAt(ctx, a.id), r = clearRig(ctx, a.id, { baked: b.baked === true, ...(b.base === undefined ? {} : { base: b.base }) });
    const text = `清掉了骨骼${r.baked.length ? `，还有烘好的${r.baked.map(x => `「${x}」`).join("")}` : ""}`, { n } = await undoable(ctx, [], { id: a.id, name: a.name, what: "clear", text }, () => ({ info: { cleared: r.key } }));
    tell(a, "clear", text, n, null);
    return { id: a.id, name: a.name, rev: null, text, undo: n, baked: r.baked, stay: r.baked.length ? [] : was.baked.map(x => x.name), edited: was.rig?.edited || [], effects: was.rig?.effects || 0 };
  },

  async restore_rig(ctx, b) {
    const a = find(ctx.store, b.who), r = await restoreRig(ctx, a.id, { replace: b.replace === true });
    const text = `恢复了清掉的骨骼${r.replaced ? "，后来做的那套进了回收站" : ""}`, { n } = await undoable(ctx, [], { id: a.id, name: a.name, what: "restore", text }, () => ({ info: { restored: r.rev, key: r.key, baked: r.baked, replaced: r.replaced } }));
    tell(a, "restore", text, n, r.rev);
    return { id: a.id, name: a.name, rev: r.rev, text, undo: n, body_name: r.body, replaced: Boolean(r.replaced), left: r.left };
  }
};

export async function undoClear(ctx, e) {
  const late = () => fail(409, "后来又改过，不能直接撤回，会丢掉后来的改动", { changed: true });
  if (e.cleared) { try { await restoreRig(ctx, e.id, { key: e.cleared }); } catch (err) { throw err.more?.exists ? late() : err; } return; }
  if (revOf(ctx.store.assetDir(e.id)) !== e.restored) throw late();
  clearRig(ctx, e.id, { baked: e.baked === true, as: e.key });
  if (e.replaced) await restoreRig(ctx, e.id, { key: e.replaced });
}
