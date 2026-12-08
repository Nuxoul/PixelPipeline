/** JPEG → { w, h, rgba }: baseline and progressive, grey / YCbCr / RGB / CMYK, 8 bit. Image services often answer with JPEG, and Node has no decoder of its own. */
const ZZ = Uint8Array.from([0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]);
const COS = Float64Array.from({ length: 64 }, (_, i) => { const x = i >> 3, u = i & 7; return Math.cos((2 * x + 1) * u * Math.PI / 16) * (u ? 0.5 : Math.SQRT1_2 / 2); });
const bad = why => { throw new Error(`JPEG 打不开：${why}`); };

/** code lengths → look-up by length: first code, first index, count */
function table(counts, symbols) { const first = new Int32Array(17), at = new Int32Array(17); let code = 0, k = 0; for (let n = 1; n <= 16; n++) { first[n] = code; at[n] = k; code = (code + counts[n - 1]) << 1; k += counts[n - 1]; } return { counts, first, at, symbols }; }

export function decodeJpeg(buf, maxPixels = 64e6) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) bad("不是 JPEG");
  const q = [], dc = [], ac = [];
  let p = 2, F = null, restart = 0, adobe = -1, scans = 0;
  const u16 = o => (o + 1 < buf.length ? (buf[o] << 8) | buf[o + 1] : bad("文件不完整"));
  for (;;) {
    while (p < buf.length && buf[p] !== 0xff) p++;
    while (buf[p] === 0xff) p++;
    const m = buf[p++];
    if (m === undefined || m === 0xd9) break;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8) || m === 0) continue;
    const len = u16(p), end = p + len;
    if (len < 2 || end > buf.length) bad("文件不完整");
    let o = p + 2;
    if (m === 0xdb) while (o < end) { const t = buf[o++], T = new Uint16Array(64); for (let i = 0; i < 64; i++) { T[ZZ[i]] = t >> 4 ? u16(o) : buf[o]; o += t >> 4 ? 2 : 1; } q[t & 15] = T; }
    else if (m === 0xc4) while (o < end) { const t = buf[o++], counts = buf.subarray(o, o + 16), n = counts.reduce((a, b) => a + b, 0); o += 16; (t >> 4 ? ac : dc)[t & 15] = table(counts, buf.subarray(o, o + n)); o += n; }
    else if (m === 0xdd) restart = u16(o);
    else if (m === 0xee && len >= 14 && buf.toString("latin1", o, o + 5) === "Adobe") adobe = buf[o + 11];
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (F) bad("有两张图");
      const h = u16(o + 1), w = u16(o + 3), n = buf[o + 5];
      if (buf[o] !== 8) bad("不是 8 位的");
      if (!w || !h || w * h > maxPixels) bad("尺寸不对");
      if (![1, 3, 4].includes(n)) bad("颜色格式不认识");
      F = { w, h, prog: m === 0xc2, c: Array.from({ length: n }, (_, i) => { const a = o + 6 + i * 3; return { id: buf[a], H: buf[a + 1] >> 4, V: buf[a + 1] & 15, tq: buf[a + 2], pred: 0 }; }) };
      if (F.c.some(c => !(c.H >= 1 && c.H <= 4 && c.V >= 1 && c.V <= 4))) bad("颜色格式不对");
      F.H = Math.max(...F.c.map(c => c.H)); F.V = Math.max(...F.c.map(c => c.V)); F.mx = Math.ceil(w / 8 / F.H); F.my = Math.ceil(h / 8 / F.V);
      for (const c of F.c) { c.bw = Math.ceil(Math.ceil(w * c.H / F.H) / 8); c.bh = Math.ceil(Math.ceil(h * c.V / F.V) / 8); c.W = F.mx * c.H; c.HH = F.my * c.V; c.co = new Int16Array(c.W * c.HH * 64); }
    } else if (m >= 0xc3 && m <= 0xcf && m !== 0xc8 && m !== 0xcc) bad("这种压缩方式不支持");
    else if (m === 0xda) {
      if (!F) bad("没有图");
      if (++scans > 500) bad("扫描太多");
      const n = buf[o++], list = [];
      for (let i = 0; i < n; i++) { const c = F.c.find(x => x.id === buf[o]) || bad("颜色通道不对"); c.dc = dc[buf[o + 1] >> 4]; c.ac = ac[buf[o + 1] & 15]; list.push(c); o += 2; }
      p = scan(list, buf[o], buf[o + 1], buf[o + 2] >> 4, buf[o + 2] & 15, end);
      continue;
    }
    p = end;
  }
  if (!F || !scans) bad("没有图");

  function scan(list, ss, se, ah, al, at) {
    let bits = 0, left = 0, eob = 0, over = 0;
    const bit = () => { if (!left) { let b = buf[at]; if (b === undefined) { if (++over > 1e6) bad("文件不完整"); b = 0; } else if (b === 0xff) { const c = buf[at + 1]; if (c === 0) at += 2; else { if (++over > 1e6) bad("文件不完整"); b = 0; } } else at++; bits = b; left = 8; } return (bits >> --left) & 1; };
    const take = n => { let v = 0; while (n--) v = (v << 1) | bit(); return v; }, signed = n => { if (!n) return 0; const v = take(n); return v < 1 << (n - 1) ? v - (1 << n) + 1 : v; };
    const sym = t => { if (!t) bad("码表没有"); let c = 0; for (let n = 1; n <= 16; n++) { c = (c << 1) | bit(); const d = c - t.first[n]; if (d >= 0 && d < t.counts[n - 1]) return t.symbols[t.at[n] + d]; } return bad("数据坏了"); };
    const block = !F.prog ? (c, k) => {
      const t = sym(c.dc); c.co[k] = c.pred += signed(t & 15);
      for (let i = 1; i < 64;) { const s = sym(c.ac), r = s >> 4, n = s & 15; if (!n) { if (r < 15) break; i += 16; continue; } i += r; if (i > 63) break; c.co[k + ZZ[i++]] = signed(n); }
    } : ss === 0 ? (ah ? (c, k) => { if (bit()) c.co[k] |= 1 << al; } : (c, k) => { c.co[k] = (c.pred += signed(sym(c.dc) & 15)) * (1 << al); })
      : !ah ? (c, k) => {
        if (eob > 0) { eob--; return; }
        for (let i = ss; i <= se;) { const s = sym(c.ac), r = s >> 4, n = s & 15; if (!n) { if (r < 15) { eob = (1 << r) - 1 + (r ? take(r) : 0); break; } i += 16; continue; } i += r; if (i > 63) break; c.co[k + ZZ[i++]] = signed(n) * (1 << al); }
      } : (c, k) => {
        const one = 1 << al, fix = z => { if (bit() && !(c.co[z] & one)) c.co[z] += c.co[z] < 0 ? -one : one; };
        let i = ss;
        if (!eob) for (; i <= se; i++) {
          const s = sym(c.ac), n = s & 15; let r = s >> 4, v = 0;
          if (!n) { if (r < 15) { eob = (1 << r) + (r ? take(r) : 0); break; } } else v = bit() ? one : -one;
          for (; i <= se; i++) { const z = k + ZZ[i]; if (c.co[z]) fix(z); else if (r-- === 0) { if (v) c.co[z] = v; break; } }
        }
        if (eob > 0) { for (; i <= se; i++) { const z = k + ZZ[i]; if (c.co[z]) fix(z); } eob--; }
      };
    const alone = list.length === 1, one = list[0], total = alone ? one.bw * one.bh : F.mx * F.my;
    for (let n = 0; n < total; n++) {
      if (restart && n && n % restart === 0) { left = 0; eob = 0; for (const c of F.c) c.pred = 0; while (at < buf.length - 1 && !(buf[at] === 0xff && buf[at + 1] >= 0xd0 && buf[at + 1] <= 0xd7)) { if (buf[at] === 0xff && buf[at + 1] !== 0 && buf[at + 1] !== 0xff) break; at++; } if (buf[at + 1] >= 0xd0 && buf[at + 1] <= 0xd7) at += 2; }
      if (alone) block(one, ((Math.floor(n / one.bw) * one.W) + (n % one.bw)) * 64);
      else { const mx = n % F.mx, my = Math.floor(n / F.mx); for (const c of list) for (let v = 0; v < c.V; v++) for (let h = 0; h < c.H; h++) block(c, ((my * c.V + v) * c.W + mx * c.H + h) * 64); }
    }
    for (const c of F.c) c.pred = 0;
    while (at < buf.length - 1 && !(buf[at] === 0xff && buf[at + 1] !== 0 && !(buf[at + 1] >= 0xd0 && buf[at + 1] <= 0xd7))) at++;
    return at;
  }

  // coefficients → samples
  const tmp = new Float64Array(64), planes = F.c.map(c => {
    const Q = q[c.tq] || bad("量化表没有"), W = c.W * 8, out = new Uint8ClampedArray(W * c.HH * 8);
    for (let b = 0; b < c.W * c.HH; b++) {
      const k = b * 64, x0 = (b % c.W) * 8, y0 = Math.floor(b / c.W) * 8;
      for (let v = 0; v < 8; v++) for (let x = 0; x < 8; x++) { let s = 0; for (let u = 0; u < 8; u++) { const a = c.co[k + v * 8 + u]; if (a) s += a * Q[v * 8 + u] * COS[x * 8 + u]; } tmp[v * 8 + x] = s; }
      for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { let s = 128; for (let v = 0; v < 8; v++) s += tmp[v * 8 + x] * COS[y * 8 + v]; out[(y0 + y) * W + x0 + x] = s; }
    }
    return { out, W, sx: c.H / F.H, sy: c.V / F.V, H: c.HH * 8 };
  });
  const { w, h } = F, rgba = new Uint8ClampedArray(w * h * 4), n = planes.length, rgb = n === 3 && (adobe === 0 || (adobe < 0 && F.c.map(c => String.fromCharCode(c.id)).join("") === "RGB"));
  // (smaller colour planes: between their samples, like browsers do)
  const at = (P, x, y) => {
    if (P.sx === 1 && P.sy === 1) return P.out[y * P.W + x];
    const fx = Math.max(0, (x + 0.5) * P.sx - 0.5), fy = Math.max(0, (y + 0.5) * P.sy - 0.5), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(P.W - 1, x0 + 1), y1 = Math.min(P.H - 1, y0 + 1), a = fx - x0, b = fy - y0;
    return (P.out[y0 * P.W + x0] * (1 - a) + P.out[y0 * P.W + x1] * a) * (1 - b) + (P.out[y1 * P.W + x0] * (1 - a) + P.out[y1 * P.W + x1] * a) * b;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, a = at(planes[0], x, y);
    let r = a, g = a, b = a;
    if (n >= 3) { const cb = at(planes[1], x, y), cr = at(planes[2], x, y); if (rgb || (n === 4 && adobe !== 2)) { g = cb; b = cr; } else { r = a + 1.402 * (cr - 128); g = a - 0.344136 * (cb - 128) - 0.714136 * (cr - 128); b = a + 1.772 * (cb - 128); } }
    if (n === 4) { const k = at(planes[3], x, y) / 255; if (adobe >= 0) { r = Math.max(0, Math.min(255, r)) * k; g = Math.max(0, Math.min(255, g)) * k; b = Math.max(0, Math.min(255, b)) * k; } else { r = (255 - r) * (1 - k); g = (255 - g) * (1 - k); b = (255 - b) * (1 - k); } }
    rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
  }
  return { w, h, rgba };
}
