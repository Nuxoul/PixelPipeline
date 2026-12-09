/**
 * What an AI-written module may import, in one place (PixelPipeline addition): generator.mjs tells the AI, the helper process (helper.mjs) enforces it.
 * A module may use these files of the workbench and nothing else. It says so in lines of this one form; any other "import" in it is taken away before it runs.
 */
export const CORE_FILES = Object.freeze(["math.js", "bezier.js", "timeline.js", "ribbon.js", "index-surface.js", "pixelfx-kit.js"]);

const FROM = `(?:/sdk/core/|\\.\\./\\.\\./sdk/core/|\\.\\./\\.\\./core/)(?:${CORE_FILES.join("|").replaceAll(".", "\\.")})`, NAME = "[A-Za-z_$][\\w$]*";
const LINE = new RegExp(`(^|[;\\n])[ \\t]*import\\s+(?:\\{[\\w$\\s,]*\\}|\\*\\s+as\\s+${NAME}|${NAME})\\s*from\\s*(["'])(${FROM})\\2[ \\t]*;?(?!\\s*with\\b)`, "g");

/** "/sdk/core/math.js" → "math.js"; null = not allowed */
export function coreFile(spec) { const m = new RegExp(`^${FROM}$`).exec(String(spec)); return m ? m[0].slice(m[0].lastIndexOf("/") + 1) : null; }

/**
 * The module as it is run: the allowed import lines stay, the word `import` is replaced everywhere else (a keyword can't be written any other way, so there is no
 * import() and no import.meta left, whatever the code around it looks like; in a comment or a text nobody notices).
 */
export function withoutImports(source) {
  const kept = [], s = String(source).replace(LINE, (all, before, _, spec) => { kept.push(all.slice(before.length).replace(spec, `/sdk/core/${coreFile(spec)}`)); return `${before}\u0000${kept.length - 1}\u0000`; });
  return s.replace(/\bimport\b/g, "__no_import__").replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
}

/** are there other imports than the allowed lines? → what they say (for the message to the AI). Comments don't count */
export function otherImports(source) {
  const rest = String(source).replace(LINE, "$1").replace(/\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
  return [...rest.matchAll(/\bimport\b[^\n;]{0,80}|\bexport\b[^\n;]{0,80}?\bfrom\b\s*["'][^"']*["']/g)].map(m => m[0].trim()).slice(0, 5);
}
