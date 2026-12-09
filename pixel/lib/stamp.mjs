/**
 * The address of a picture says which state of the file it is (?v=…), so the browser may keep it: the same address is never another picture.
 *   stampOf(file) → text or null (not there), STAMP: does it look like one (older addresses have a time there)      settled(file, v): is it still that state, and long enough that a second change in the same moment would be seen
 */
import fs from "node:fs";

const word = s => `${s.mtimeNs.toString(36)}-${s.size.toString(36)}-${s.ino.toString(36)}`;
export const STAMP = /^[0-9a-z]+-[0-9a-z]+-[0-9a-z]+$/;
export const stampOf = file => { try { return word(fs.statSync(file, { bigint: true })); } catch { return null; } };
export function settled(file, v) { try { const s = fs.statSync(file, { bigint: true }); return word(s) === v && Date.now() - Number(s.mtimeMs) > 250; } catch { return false; } }
