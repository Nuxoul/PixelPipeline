/**
 * Static, ES100 GLSL, Material State, Reference Closure, and Python 2.7 Validator
 * for exported NetEase Minecraft 3D VFX Resource + Behavior Packs.
 */
import fs from "node:fs";
import zlib from "node:zlib";

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function stripCommentsAndVersion300(src) {
  // Remove // and /* */ comments and `#if __VERSION__ >= 300 ... #else` branches
  let s = src.replace(/\/\*[\s\S]*?\*\//g, "");
  s = s.replace(/\/\/[^\n]*/g, "");
  s = s.replace(/#if\s+__VERSION__\s*>=\s*300[\s\S]*?#else/g, "");
  return s;
}

function checkPngFileAndAlpha(filePath, expectedOpaqueAlpha = true) {
  const issues = [];
  if (!fs.existsSync(filePath)) {
    return [`Missing PNG file: ${filePath}`];
  }
  const buf = fs.readFileSync(filePath);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    return [`Invalid PNG signature: ${filePath}`];
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  if (width <= 0 || height <= 0 || bitDepth !== 8 || colorType !== 6) {
    return [`Unexpected PNG format (${width}x${height}, depth=${bitDepth}, colorType=${colorType}) in ${filePath}`];
  }
  if (!expectedOpaqueAlpha) return issues;

  // Collect IDAT chunks and verify every pixel has A === 255
  const idats = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    if (type === "IDAT") {
      idats.push(buf.subarray(off + 8, off + 8 + len));
    }
    off += 12 + len;
    if (type === "IEND") break;
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const rowBytes = width * 4 + 1;
  if (raw.length < rowBytes * height) {
    return [`Truncated PNG IDAT payload in ${filePath}`];
  }
  let badAlpha = 0;
  for (let y = 0; y < height; y++) {
    const base = y * rowBytes;
    const filter = raw[base];
    if (filter !== 0) continue; // Our encoder always writes filter 0
    for (let x = 0; x < width; x++) {
      if (raw[base + 1 + x * 4 + 3] !== 255) {
        badAlpha++;
        break;
      }
    }
    if (badAlpha) break;
  }
  if (badAlpha > 0) {
    issues.push(`Seamless noise PNG must have constant A=255 everywhere: ${filePath}`);
  }
  return issues;
}

function checkGlslFile(filePath, role) {
  const errs = [];
  if (!fs.existsSync(filePath)) {
    return [`Missing GLSL file (${role}): ${filePath}`];
  }
  const src = fs.readFileSync(filePath, "utf8");
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  if (!firstLine.includes("// __multiversion__")) {
    errs.push(`GLSL (${role}) missing '// __multiversion__' header: ${filePath}`);
  }
  if (role === "common_h" && !src.includes("GL_FRAGMENT_PRECISION_HIGH")) {
    errs.push(`GLSL common header missing GL_FRAGMENT_PRECISION_HIGH precision guard: ${filePath}`);
  }
  if (role === "common_h" && !src.includes("vfxSafeNorm3")) {
    errs.push(`GLSL common header missing NaN-safe vfxSafeNorm3 guard: ${filePath}`);
  }

  const es100Body = stripCommentsAndVersion300(src);
  if (/\buint\b/.test(es100Body)) errs.push(`ES100 forbidden token 'uint' in ${filePath}`);
  if (/\btexelFetch\b/.test(es100Body)) errs.push(`ES100 forbidden token 'texelFetch' in ${filePath}`);
  if (/\bgl_VertexID\b/.test(es100Body)) errs.push(`ES100 forbidden token 'gl_VertexID' in ${filePath}`);
  if (/\btexture\s*\(/.test(es100Body)) errs.push(`ES100 forbidden bare 'texture(' in ${filePath}`);

  // Forbid raw pow( outside vfxSafePow definition
  const withoutSafePow = es100Body.replace(/float\s+vfxSafePow\s*\([^)]*\)\s*\{[^}]*\}/g, "");
  if (/\bpow\s*\(/.test(withoutSafePow)) {
    errs.push(`Unguarded pow() found outside vfxSafePow in ${filePath} (K-17)`);
  }

  if (role === "entity_vertex") {
    if (!src.includes("EXTRA_ACTOR_UNIFORM4.z") || !src.includes("VFX_TAG")) {
      errs.push(`Entity vertex shader missing VFX_TAG / EXTRA_ACTOR_UNIFORM4.z visibility gate (R16): ${filePath}`);
    }
    if (!src.includes("WORLDVIEWPROJ")) {
      errs.push(`Entity vertex shader missing WORLDVIEWPROJ projection (K-12): ${filePath}`);
    }
    if (/\bWORLDVIEW\b/.test(es100Body)) {
      errs.push(`Entity vertex shader must not use unavailable WORLDVIEW matrix (K-12): ${filePath}`);
    }
  }

  if (role === "pp_main") {
    if (!src.includes("0.22")) {
      errs.push(`Post-process Pass 0 missing first-person exemption (viewZ < 0.22, K-99): ${filePath}`);
    }
    if (!src.includes("TEXTURE_2")) {
      errs.push(`Post-process Pass 0 missing TEXTURE_2 depth sampler: ${filePath}`);
    }
  }

  if (role === "pp_compose") {
    if (!src.includes("TEXTURE_3") || !src.includes("TEXTURE_0")) {
      errs.push(`Post-process Pass 4 must sample both TEXTURE_3 (Pass 0) and TEXTURE_0 (Pass 3): ${filePath}`);
    }
  }

  return errs;
}

function checkPythonFiles(pyFiles) {
  const errs = [];
  let combined = "";
  for (const fp of pyFiles) {
    if (!fs.existsSync(fp)) {
      errs.push(`Missing Python script: ${fp}`);
      continue;
    }
    const src = fs.readFileSync(fp, "utf8");
    combined += "\n" + src;
    // Reject Python 3 f-strings, async def, bare except:
    if (/(^|[^A-Za-z0-9_])f["']/.test(src)) {
      errs.push(`Python 3 f-string detected in ${fp}`);
    }
    if (/\basync\s+def\b/.test(src)) {
      errs.push(`Python 3 async def detected in ${fp}`);
    }
    if (/^\s*except\s*:/m.test(src)) {
      errs.push(`Bare 'except:' detected in ${fp}`);
    }
    if (/SetParameter\s*\([^)]*["']EXTRA_VECTOR4["']/.test(src)) {
      errs.push(`Python must NEVER write engine-owned EXTRA_VECTOR4 in ${fp}`);
    }
  }
  const requiredTokens = [
    "SetEntityExtraUniforms(1",
    "SetEntityExtraUniforms(2",
    "SetEntityExtraUniforms(3",
    "SetEntityExtraUniforms(4",
    "VFX_TAG = 7.0",
    "PostPassResultToOtherPass",
    "DimensionChangeFinishClientEvent",
    "UnLoadClientAddonScriptsBefore",
    "def Destroy("
  ];
  for (const tok of requiredTokens) {
    if (!combined.includes(tok)) {
      errs.push(`Python runtime missing required lifecycle/uniform contract token: ${tok}`);
    }
  }
  return errs;
}

export function validateMc3dExport(exportResult) {
  const errors = [];
  const warnings = [];
  const checks = {
    effectsChecked: 0,
    glslFilesChecked: 0,
    pyFilesChecked: 0,
    noisePngsChecked: 0
  };

  if (!exportResult || !Array.isArray(exportResult.effects) || exportResult.effects.length === 0) {
    return { ok: false, errors: ["No exported effects to validate"], warnings, checks };
  }

  const shared = exportResult.sharedFiles || {};

  // Check shared GLSL files
  errors.push(...checkGlslFile(shared.commonH, "common_h"));
  errors.push(...checkGlslFile(shared.ppQuadVertex, "pp_quad_vertex"));
  checks.glslFilesChecked += 2;

  // Load material and sound definition JSONs
  let entityMat = null;
  let postMat = null;
  let soundDefs = null;

  if (!fs.existsSync(shared.entityMaterial)) {
    errors.push(`Missing entity.material: ${shared.entityMaterial}`);
  } else {
    try {
      entityMat = JSON.parse(fs.readFileSync(shared.entityMaterial, "utf8"));
    } catch (e) {
      errors.push(`Invalid JSON in entity.material: ${e.message}`);
    }
  }

  if (!fs.existsSync(shared.postMaterial)) {
    errors.push(`Missing postprocess.material: ${shared.postMaterial}`);
  } else {
    try {
      postMat = JSON.parse(fs.readFileSync(shared.postMaterial, "utf8"));
    } catch (e) {
      errors.push(`Invalid JSON in postprocess.material: ${e.message}`);
    }
  }

  if (!fs.existsSync(shared.soundDefs)) {
    errors.push(`Missing sound_definitions.json: ${shared.soundDefs}`);
  } else {
    try {
      soundDefs = JSON.parse(fs.readFileSync(shared.soundDefs, "utf8"));
    } catch (e) {
      errors.push(`Invalid JSON in sound_definitions.json: ${e.message}`);
    }
  }

  const entMatsObj = entityMat?.materials || {};
  const postMatsObj = postMat?.materials || {};
  const soundsObj = soundDefs?.sound_definitions || {};

  for (const eff of exportResult.effects) {
    checks.effectsChecked++;
    const f = eff.files || {};

    // Check JSON files exist and parse cleanly
    for (const key of ["geo", "entity", "renderController"]) {
      if (!f[key] || !fs.existsSync(f[key])) {
        errors.push(`[${eff.slug}] Missing ${key} file: ${f[key]}`);
      } else {
        try {
          const parsed = JSON.parse(fs.readFileSync(f[key], "utf8"));
          if (key === "geo") {
            const gId = parsed?.["minecraft:geometry"]?.[0]?.description?.identifier;
            if (gId !== eff.geometryId) {
              errors.push(`[${eff.slug}] Geometry identifier mismatch: expected ${eff.geometryId}, got ${gId}`);
            }
          } else if (key === "entity") {
            const eId = parsed?.["minecraft:client_entity"]?.description?.identifier;
            if (eId !== eff.entityId) {
              errors.push(`[${eff.slug}] Entity identifier mismatch: expected ${eff.entityId}, got ${eId}`);
            }
          }
        } catch (err) {
          errors.push(`[${eff.slug}] Invalid JSON in ${key}: ${err.message}`);
        }
      }
    }

    // Check noise PNG & curl flowmap PNG (both must have constant A === 255) + pixel flipbook PNG
    errors.push(...checkPngFileAndAlpha(f.noisePng, true));
    checks.noisePngsChecked++;
    errors.push(...checkPngFileAndAlpha(f.flowPng, true));
    checks.noisePngsChecked++;

    if (f.framesPng) {
      errors.push(...checkPngFileAndAlpha(f.framesPng, false));
    } else {
      errors.push(`[${eff.slug}] Missing pixel-art flipbook frames PNG`);
    }

    // Check WAV audio
    if (!f.wav || !fs.existsSync(f.wav)) {
      errors.push(`[${eff.slug}] Missing WAV audio: ${f.wav}`);
    } else if (!soundsObj[eff.soundName]) {
      errors.push(`[${eff.slug}] sound_definitions.json missing key: ${eff.soundName}`);
    }

    // Check GLSL files
    errors.push(...checkGlslFile(f.vertex, "entity_vertex"));
    errors.push(...checkGlslFile(f.fragment, "entity_fragment"));
    errors.push(...checkGlslFile(f.ppMain, "pp_main"));
    errors.push(...checkGlslFile(f.ppExtract, "pp_extract"));
    errors.push(...checkGlslFile(f.ppBlurH, "pp_blur_h"));
    errors.push(...checkGlslFile(f.ppBlurV, "pp_blur_v"));
    errors.push(...checkGlslFile(f.ppCompose, "pp_compose"));
    checks.glslFilesChecked += 7;

    // Check entity.material contract
    const matDef = entMatsObj[eff.materialKey];
    if (!matDef) {
      errors.push(`[${eff.slug}] entity.material missing key: ${eff.materialKey}`);
    } else {
      if (matDef.alphaSrc !== "One" || matDef.alphaDst !== "Zero") {
        errors.push(`[${eff.slug}] Additive entity material must set alphaSrc=One, alphaDst=Zero (K-85)`);
      }
      if (!Array.isArray(matDef.states) || !matDef.states.includes("DisableDepthWrite")) {
        errors.push(`[${eff.slug}] Additive entity material must include DisableDepthWrite`);
      }
    }

    const bodyDef = entMatsObj[eff.bodyMaterialKey];
    if (!bodyDef) {
      errors.push(`[${eff.slug}] entity.material missing dual-pass body key: ${eff.bodyMaterialKey}`);
    } else {
      if (!Array.isArray(bodyDef.defines) || !bodyDef.defines.includes("VFX_PASS_BODY")) {
        errors.push(`[${eff.slug}] Body material must define VFX_PASS_BODY`);
      }
      if (bodyDef.alphaSrc !== "Zero" || bodyDef.alphaDst !== "One") {
        errors.push(`[${eff.slug}] Body material must preserve framebuffer alpha (alphaSrc=Zero, alphaDst=One)`);
      }
      if (eff.isDualInk && !bodyDef.defines.includes("VFX_PASS_INK")) {
        errors.push(`[${eff.slug}] Ink-gold body material must also define VFX_PASS_INK`);
      }
    }

    // Check 5-pass postprocess.material contract
    const passes = eff.postPassMaterials || [];
    if (passes.length !== 5) {
      errors.push(`[${eff.slug}] Expected 5 post-process passes, got ${passes.length}`);
    } else {
      passes.forEach((pName, idx) => {
        const key = `${pName}:pass_common`;
        const pDef = postMatsObj[key] || postMatsObj[pName];
        if (!pDef) {
          errors.push(`[${eff.slug}] postprocess.material missing pass: ${pName}`);
          return;
        }
        if (idx === 0 && pDef.depth_enable !== true) {
          errors.push(`[${eff.slug}] Post-process Pass 0 (${pName}) must set depth_enable: true`);
        }
        if (idx > 0 && pDef.depth_enable === true) {
          errors.push(`[${eff.slug}] Post-process Pass ${idx} (${pName}) must NOT enable depth_enable`);
        }
        if (idx >= 1 && idx <= 3 && pDef.scale !== 0.25) {
          errors.push(`[${eff.slug}] Post-process Pass ${idx} (${pName}) must set scale: 0.25`);
        }
      });
    }
  }

  // Check Python 2.7 scripts
  const pyFiles = shared.pyFiles || [];
  checks.pyFilesChecked = pyFiles.length;
  errors.push(...checkPythonFiles(pyFiles));

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checks
  };
}
