/**
 * Who may ask a workbench anything (the same file in both: pixel/lib/own-page.mjs and vfx/vfx-studio/pp-own-page.mjs, the test compares them).
 * Both listen on this computer only, but any web page he has open can send requests there too. So, for every address, not only the dangerous ones:
 *   Host             must be this computer (a foreign name that was made to point here could otherwise even read the answers)
 *   Origin           none (programs on this computer: the other workbench, the MCP server, the app), or this page. Not "null": a page without an origin of its own
 *   Sec-Fetch-Site   pictures and links send no Origin; browsers say here that it comes from another page (same-site: another port of this computer). Opening the workbench by a link is all right, an /api/ address isn't
 * `also`: one other origin that may ask too (the VFX page reads the stage picture of the pixel workbench).
 */
const LOCAL = /^(localhost|\[::1\]|127\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d{1,5})?$/i;

export function fromHere(req, p, also = null) {
  const h = req.headers, o = h.origin;
  if (!LOCAL.test(h.host || "")) return false;
  if (also && o === also) return true;
  if (o !== undefined && o !== `http://${h.host}`) return false;
  if (h["sec-fetch-site"] === "cross-site" || h["sec-fetch-site"] === "same-site") return !p.startsWith("/api/") && h["sec-fetch-mode"] === "navigate" && h["sec-fetch-dest"] === "document";
  return true;
}

/** answers 403 itself; → may it go on? */
export function letIn(req, res, p, also = null) {
  if (fromHere(req, p, also)) return true;
  res.writeHead(403, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ ok: false, error: "别的网页不能用这个工作台" }));
  return false;
}
