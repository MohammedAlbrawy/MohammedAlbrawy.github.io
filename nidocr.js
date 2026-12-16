// قارئ الرقم القومي من وش البطاقة الشخصية (أرقام عربية ٠-٩) على الجهاز نفسه، من غير خدمات خارجية.
// الفكرة: نفصل الأرقام كأشكال منفصلة (connected components)، الصفر نقطة صغيرة، والباقي نقارنه بنماذج
// مرسومة بخطوط عربية كتير (بتتحمل مرة واحدة)، والنتيجة لازم تعدّي فحص الرقم القومي (تاريخ الميلاد وكود المحافظة).
(function () {
  const FONTS = [
    ['cairo', [400, 700]], ['noto-sans-arabic', [400, 700]], ['noto-naskh-arabic', [400, 700]], ['amiri', [400, 700]],
    ['almarai', [400, 800]], ['ibm-plex-sans-arabic', [400, 700]], ['tajawal', [500, 700]], ['el-messiri', [400, 700]],
    ['harmattan', [400, 700]], ['changa', [400, 700]], ['reem-kufi', [400, 700]], ['lateef', [400, 700]],
  ];
  const GW = 24, GH = 32; // مقاس الشكل بعد التوحيد
  let TPL = null, LOADING = null;

  // نوحّد الشكل: نقصه على حدوده، ونحطه في مربع ثابت مع الحفاظ على نسبته، وننعّمه شوية
  function normalize(bits, w, h) {
    const out = new Float32Array(GW * GH);
    const k = Math.min(GW / w, GH / h);
    const nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k));
    const ox = (GW - nw) >> 1, oy = (GH - nh) >> 1;
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        // متوسط المساحة المقابلة في الأصل
        const x0 = Math.floor(x / k), x1 = Math.max(x0 + 1, Math.floor((x + 1) / k)), y0 = Math.floor(y / k), y1 = Math.max(y0 + 1, Math.floor((y + 1) / k));
        let s = 0, n = 0;
        for (let yy = y0; yy < y1 && yy < h; yy++) for (let xx = x0; xx < x1 && xx < w; xx++) { s += bits[yy * w + xx]; n++; }
        out[(y + oy) * GW + x + ox] = n ? s / n : 0;
      }
    }
    // تنعيم 3×3
    const sm = new Float32Array(GW * GH);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < GW && Y < GH) { s += out[Y * GW + X] * (dx || dy ? 1 : 6); n += dx || dy ? 1 : 6; } }
      sm[y * GW + x] = s / n;
    }
    // نطرح المتوسط ونقسم على الانحراف علشان المقارنة تبقى correlation
    let m = 0; for (let i = 0; i < sm.length; i++) m += sm[i]; m /= sm.length;
    let v = 0; for (let i = 0; i < sm.length; i++) { sm[i] -= m; v += sm[i] * sm[i]; }
    v = Math.sqrt(v) || 1; for (let i = 0; i < sm.length; i++) sm[i] /= v;
    return { f: sm, ar: w / h };
  }

  // نماذج الأرقام ١-٩ من كل خط
  async function load() {
    if (TPL) return TPL;
    if (LOADING) return LOADING;
    LOADING = (async () => {
      const fams = [];
      await Promise.all(FONTS.filter(([slug]) => !(window.NIDOCR_SKIP || []).includes(slug)).flatMap(([slug, ws]) => ws.map(async (w) => {
        const fam = 'nid-' + slug;
        try {
          const ff = new FontFace(fam, `url(https://cdn.jsdelivr.net/npm/@fontsource/${slug}@5/files/${slug}-arabic-${w}-normal.woff2) format('woff2')`, { weight: String(w) });
          await ff.load(); document.fonts.add(ff); fams.push([fam, w]);
        } catch (_) { /* خط مش متاح: نكمل بالباقي */ }
      })));
      fams.push(['Tahoma', 400], ['Tahoma', 700], ['Arial', 400], ['Arial', 700], ['sans-serif', 700], ['serif', 700]);
      const c = document.createElement('canvas'); c.width = 160; c.height = 160;
      const g = c.getContext('2d', { willReadFrequently: true });
      const list = [];
      for (const [fam, w] of fams) {
        for (let d = 1; d <= 9; d++) {
          g.fillStyle = '#fff'; g.fillRect(0, 0, 160, 160); g.fillStyle = '#000';
          g.font = `${w} 96px "${fam}"`; g.textBaseline = 'middle'; g.textAlign = 'center';
          g.fillText(String.fromCharCode(0x660 + d), 80, 84);
          const comp = components(binarize(g.getImageData(0, 0, 160, 160)), 160, 160).sort((a, b) => b.n - a.n)[0];
          if (!comp) continue;
          const t = normalize(comp.bits, comp.w, comp.h);
          if (!list.some((x) => x.d === d && dist(x, t) < 0.02)) list.push(Object.assign(t, { d }));
        }
      }
      TPL = list;
      return TPL;
    })();
    return LOADING;
  }
  const dist = (a, b) => { let s = 0; for (let i = 0; i < a.f.length; i++) s += a.f[i] * b.f[i]; return 1 - s; };

  // أبيض وأسود بعتبة Otsu (الحبر = 1)
  function binarize(img) {
    const p = img.data, n = p.length / 4, L = new Uint8Array(n), hist = new Uint32Array(256);
    for (let i = 0, j = 0; j < n; i += 4, j++) { const y = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 | 0; L[j] = y; hist[y]++; }
    let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF; const v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; th = t; } }
    const b = new Uint8Array(n); for (let j = 0; j < n; j++) b[j] = L[j] <= th ? 1 : 0;
    return b;
  }
  // الأشكال المتصلة (8 اتجاهات)
  function components(b, W, H) {
    const lab = new Int32Array(W * H), out = [], st = [];
    let id = 0;
    for (let s = 0; s < W * H; s++) {
      if (!b[s] || lab[s]) continue;
      id++; let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0; const px = [];
      st.push(s); lab[s] = id;
      while (st.length) {
        const q = st.pop(); const x = q % W, y = (q / W) | 0; px.push(q); n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const r = Y * W + X; if (b[r] && !lab[r]) { lab[r] = id; st.push(r); }
        }
        if (n > 60000) break;
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, bits = new Uint8Array(w * h);
      for (const q of px) bits[((q / W | 0) - y0) * w + (q % W) - x0] = 1;
      out.push({ x0, y0, x1, y1, w, h, n, bits, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
    }
    return out;
  }
  // أقرب رقم، وتاني أقرب رقم (بنستخدمه لو الرقم الأول طلع رقم قومي مش صحيح)
  function classify(c) {
    const t = normalize(c.bits, c.w, c.h);
    const best = new Array(10).fill(9);
    for (const x of TPL) {
      const s = dist(x, t) + Math.abs(Math.log((x.ar + 0.05) / (t.ar + 0.05))) * 0.25; // النسبة بين العرض والطول (١ رفيع جداً)
      if (s < best[x.d]) best[x.d] = s;
    }
    const order = [1, 2, 3, 4, 5, 6, 7, 8, 9].sort((a, b) => best[a] - best[b]);
    return { d: order[0], s: best[order[0]], d2: order[1], s2: best[order[1]] };
  }
  // يقرا سطر الرقم من canvas، ويرجع كل الأرقام الـ14 المحتملة (من الشمال لليمين زي ما الأرقام بتتكتب)
  function readLine(canvas) {
    const W = canvas.width, H = canvas.height;
    const b = binarize(canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H));
    let comps = components(b, W, H).filter((c) => c.n >= 4 && c.h < H * 0.95 && c.w < W * 0.3);
    if (!comps.length) return [];
    // ارتفاع الأرقام: أكتر ارتفاع متكرر بين الأشكال الطويلة
    const tall = comps.filter((c) => c.h > H * 0.12).map((c) => c.h).sort((a, b) => a - b);
    if (!tall.length) return [];
    // نجرب كل سطر محتمل (الأرقام في سطر واحد بنفس الارتفاع تقريباً)
    const results = [];
    const seen = new Set();
    for (const ref of comps.filter((c) => c.h > H * 0.12)) {
      const lh = ref.h, mid = ref.cy;
      const key = Math.round(mid / (lh * 0.5)) + ':' + Math.round(lh / 4);
      if (seen.has(key)) continue; seen.add(key);
      const row = comps.filter((c) => Math.abs(c.cy - mid) < lh * 0.45 && c.h <= lh * 1.35 && (c.h >= lh * 0.55 || (c.h >= lh * 0.08 && c.w <= lh * 0.6)))
        .sort((a, b) => a.x0 - b.x0);
      // أي شكلين فوق بعض (زي نقطة مكسورة) نعتبرهم شكل واحد
      const merged = [];
      for (const c of row) {
        const p = merged[merged.length - 1];
        if (p && c.x0 <= p.x1 - Math.min(p.w, c.w) * 0.5) {
          const x0 = Math.min(p.x0, c.x0), y0 = Math.min(p.y0, c.y0), x1 = Math.max(p.x1, c.x1), y1 = Math.max(p.y1, c.y1), w = x1 - x0 + 1, h = y1 - y0 + 1, bits = new Uint8Array(w * h);
          for (const q of [p, c]) for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) if (q.bits[y * q.w + x]) bits[(y + q.y0 - y0) * w + x + q.x0 - x0] = 1;
          merged[merged.length - 1] = { x0, y0, x1, y1, w, h, n: p.n + c.n, bits, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
        } else merged.push(c);
      }
      if (merged.length < 14) continue;
      const digs = merged.map((c) => (c.h < lh * 0.55 && c.w < lh * 0.6 ? { d: 0, s: 0.1 } : classify(c)));
      for (let i = 0; i + 14 <= digs.length; i++) {
        // المسافات بين الأرقام لازم تكون متقاربة (علشان ناخد الرقم بس من غير كلام جنبه)
        const span = merged[i + 13].x1 - merged[i].x0;
        if (span > lh * 14 * 1.6 || span < lh * 14 * 0.25) continue;
        const s = digs.slice(i, i + 14);
        const base = s.map((x) => x.d);
        const score = s.reduce((a, x) => a + x.s, 0) / 14;
        results.push({ nid: base.join(''), score });
        // بدائل: نغيّر رقم أو اتنين من الأرقام اللي كان عليها شك (الفرق بين أول وتاني اختيار صغير)
        const doubt = s.map((x, k) => ({ k, gap: x.d2 ? x.s2 - x.s : 9 })).filter((x) => x.gap < 0.06).sort((a, b) => a.gap - b.gap).slice(0, 4);
        doubt.forEach((x, n) => {
          const v = base.slice(); v[x.k] = s[x.k].d2; results.push({ nid: v.join(''), score: score + x.gap / 14 });
          doubt.slice(n + 1).forEach((y) => { const w = v.slice(); w[y.k] = s[y.k].d2; results.push({ nid: w.join(''), score: score + (x.gap + y.gap) / 14 }); });
        });
      }
    }
    return results.sort((a, b) => a.score - b.score);
  }
  window.NIDOCR = { load, readLine };
})();
