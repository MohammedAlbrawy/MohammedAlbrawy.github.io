// طباعة التذكرة على طابعة حرارية موصلة بـ USB / OTG (تابلت أو موبايل أندرويد، أو كمبيوتر)، من غير درايفر ومن غير نافذة طباعة.
// التذكرة بتترسم صورة (علشان العربي يطلع صح على أي طابعة) وتتبعت بأوامر ESC/POS.
// أول مرة الموظف بيختار الطابعة؛ بعد كده أول ما تتوصل بالـ OTG بيتعرف عليها لوحده.
(function () {
  const U = {
    dev: null, ep: null, iface: null, name: '', listeners: [],
    supported: () => !!(navigator.usb && window.isSecureContext),
  };
  const emit = () => U.listeners.forEach((f) => { try { f(U.status()); } catch (_) {} });
  U.onChange = (f) => { U.listeners.push(f); };
  U.status = () => ({ supported: U.supported(), connected: !!(U.dev && U.ep), name: U.name, kind: U.kind || 'unknown', cmd: U.cmd || [], mfg: U.mfg || '' });

  // هوية الطابعة (IEEE-1284 Device ID): الماركة والموديل واللغات اللي بتفهمها (PCL / ESC/POS / ...)
  async function readId(dev, ifn, alt) {
    for (const index of [(ifn << 8) | alt, ifn]) {
      try {
        const r = await dev.controlTransferIn({ requestType: 'class', recipient: 'interface', request: 0, value: 0, index }, 1024);
        if (r.status !== 'ok' || !r.data || r.data.byteLength < 3) continue;
        const b = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength);
        const n = Math.min(b.length, (b[0] << 8) | b[1]);
        const txt = new TextDecoder('latin1').decode(b.subarray(2, n));
        if (/:/.test(txt)) return txt;
      } catch (_) {}
    }
    return '';
  }
  function parseId(txt) {
    const f = {};
    txt.split(';').forEach((kv) => { const i = kv.indexOf(':'); if (i > 0) f[kv.slice(0, i).trim().toUpperCase()] = kv.slice(i + 1).trim(); });
    const cmd = (f['COMMAND SET'] || f.CMD || '').toUpperCase().split(/[,\s]+/).filter(Boolean);
    return { mfg: f.MANUFACTURER || f.MFG || '', mdl: f.MODEL || f.MDL || '', cmd };
  }
  // نوع الطابعة: pcl = طابعة عادية (ليزر/حبر) بتفهم PCL — escpos = حرارية — gdi = محتاجة درايفر ومش بتطبع مباشرة
  function kindOf(cmd, cls) {
    if (cmd.some((c) => /^PCL(5|5E|5C|3|3GUI)?$/.test(c))) return 'pcl';
    if (cmd.some((c) => /ESC\/?POS|ESCPOS|EPSON|STAR/.test(c)) || cls === 255) return 'escpos';
    if (cmd.length) return 'gdi';
    return 'unknown';
  }

  async function open(dev) {
    try {
      if (!dev.opened) await dev.open();
      if (!dev.configuration) await dev.selectConfiguration(1);
      // أول واجهة فيها مخرج bulk (والأولوية لواجهة الطابعات class 7)
      let best = null;
      for (const itf of dev.configuration.interfaces) {
        for (const alt of itf.alternates) {
          const out = alt.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
          if (!out) continue;
          const score = alt.interfaceClass === 7 ? 2 : alt.interfaceClass === 255 ? 1 : 0;
          if (!best || score > best.score) best = { itf, alt, out, score };
        }
      }
      if (!best) throw new Error('هذا الجهاز ليس طابعة (لا يوجد منفذ طباعة)');
      await dev.claimInterface(best.itf.interfaceNumber);
      if (best.itf.alternates.length > 1) { try { await dev.selectAlternateInterface(best.itf.interfaceNumber, best.alt.alternateSetting); } catch (_) {} }
      U.dev = dev; U.ep = best.out.endpointNumber; U.iface = best.itf.interfaceNumber;
      const id = best.alt.interfaceClass === 7 ? parseId(await readId(dev, best.itf.interfaceNumber, best.alt.alternateSetting)) : { mfg: '', mdl: '', cmd: [] };
      U.cmd = id.cmd; U.mfg = id.mfg || dev.manufacturerName || ''; U.kind = kindOf(id.cmd, best.alt.interfaceClass);
      U.name = (id.mdl ? [id.mfg && !id.mdl.toUpperCase().startsWith(id.mfg.toUpperCase()) ? id.mfg : '', id.mdl] : [dev.manufacturerName, dev.productName]).filter(Boolean).join(' ') || 'طابعة USB';
      emit();
      return true;
    } catch (e) {
      U.dev = null; U.ep = null; emit();
      throw new Error(/Access denied|SecurityError|NetworkError/i.test(e.message)
        ? 'تعذر الوصول للطابعة. على الكمبيوتر غالباً الويندوز حاجز الطابعة بالدرايفر بتاعه؛ استخدم الطباعة العادية، أو شغّل الطابعة على التابلت بالـ OTG.'
        : e.message);
    }
  }
  // اختيار الطابعة أول مرة (لازم من ضغطة زرار)
  U.pick = async () => {
    if (!U.supported()) throw new Error('المتصفح ده مش بيدعم الطباعة على USB؛ استخدم Chrome على أندرويد أو الكمبيوتر');
    const dev = await navigator.usb.requestDevice({ filters: [] });
    return open(dev);
  };
  // الطابعات اللي اتسمحلها قبل كده: بتتعرف لوحدها
  U.auto = async () => {
    if (!U.supported() || U.dev) return false;
    try {
      const list = await navigator.usb.getDevices();
      for (const d of list) { try { if (await open(d)) return true; } catch (_) {} }
    } catch (_) {}
    return false;
  };
  if (navigator.usb) {
    navigator.usb.addEventListener('connect', (e) => { if (!U.dev) open(e.device).then(() => U.justConnected = Date.now()).catch(() => {}); });
    navigator.usb.addEventListener('disconnect', (e) => { if (U.dev && e.device === U.dev) { U.dev = null; U.ep = null; emit(); } });
  }
  U.forget = async () => { try { if (U.dev) { const d = U.dev; U.dev = null; U.ep = null; await d.close(); if (d.forget) await d.forget(); } } catch (_) {} emit(); };

  // صورة → أبيض وأسود → أمر GS v 0 (شرايح علشان ذاكرة الطابعة)
  function raster(canvas) {
    const W = canvas.width, H = canvas.height, bw = Math.ceil(W / 8);
    const px = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const parts = [new Uint8Array([0x1b, 0x40])]; // init
    const band = 200;
    for (let y0 = 0; y0 < H; y0 += band) {
      const h = Math.min(band, H - y0);
      const buf = new Uint8Array(8 + bw * h);
      buf.set([0x1d, 0x76, 0x30, 0x00, bw & 255, bw >> 8, h & 255, h >> 8]);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < W; x++) {
          const i = ((y0 + y) * W + x) * 4;
          const lum = px[i + 3] < 128 ? 255 : (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
          if (lum < 140) buf[8 + y * bw + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
      parts.push(buf);
    }
    parts.push(new Uint8Array([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00])); // تغذية 4 سطور + قص
    return parts;
  }
  // ---------- طابعة عادية (ليزر/حبر) بلغة PCL: من غير نافذة طباعة، ومن الدرج المختار، وبمقاس الورق المطلوب ----------
  // درج 1 رقمه بيختلف حسب الشركة: HP غالباً 4، وأغلب الباقي (درج متعدد الأغراض) 8
  U.trayAuto = () => (/HP|HEWLETT/i.test(U.mfg + ' ' + U.name) ? 4 : 8);
  const MM = (mm) => Math.round(mm / 25.4 * 720); // decipoints
  function pcl(canvas, o) {
    const dpi = 300, dot = (mm) => Math.round(mm / 25.4 * dpi);
    const paper = o.paper || 'p80';
    const custom = !(paper === 'a4' || paper === 'a5' || paper === 'auto');
    const pageH = custom ? 160 : paper === 'a5' ? 210 : 297;
    // التذكرة 66 مم عرض (الطابعة العادية بتسيب حوالي 6 مم هامش من الشمال)
    let w = dot(66), h = Math.round(canvas.height * w / canvas.width);
    const maxH = dot(pageH - 14);
    if (h > maxH) { w = Math.round(w * maxH / h); h = maxH; }
    const left = custom ? 0 : dot(paper === 'a5' ? 34 : 66);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, bw = Math.ceil(w / 8);
    const E = '\x1b', enc = (t) => Uint8Array.from(t, (ch) => ch.charCodeAt(0) & 255);
    const tray = Number(o.tray) > 0 ? Number(o.tray) : U.trayAuto();
    const pjl = U.cmd && U.cmd.includes('PJL');
    let head = E + '%-12345X' + (pjl ? '@PJL JOB NAME="TICKET"\r\n@PJL ENTER LANGUAGE=PCL\r\n' : '') + E + 'E' + E + '&l1X' + E + '&l0O';
    if (custom) head += E + '&f' + MM(80) + 'G' + E + '&f' + MM(160) + 'F' + E + '&l101A'; // مقاس 80×160 مم
    else if (paper === 'a4') head += E + '&l26A'; else if (paper === 'a5') head += E + '&l25A';
    head += E + '&l' + tray + 'H' + E + '&l0E' + E + '&l0L' + E + '*t300R' + E + '*p' + left + 'x' + dot(5) + 'Y' + E + '*r0F' + E + '*r' + w + 'S' + E + '*b0M' + E + '*r1A';
    const parts = [enc(head)];
    for (let y = 0; y < h; y++) {
      const row = new Uint8Array(bw);
      for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if ((px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000 < 150) row[x >> 3] |= 0x80 >> (x & 7); }
      let n = bw; while (n > 0 && !row[n - 1]) n--; // سطر فاضي = صفر بايت
      parts.push(enc(E + '*b' + n + 'W'));
      if (n) parts.push(row.subarray(0, n));
    }
    parts.push(enc(E + '*rC' + '\f' + E + 'E' + E + '%-12345X' + (pjl ? '@PJL EOJ NAME="TICKET"\r\n' + E + '%-12345X' : '')));
    const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0; for (const p of parts) { all.set(p, k); k += p.length; }
    return [all];
  }
  U.printCanvas = async (canvas, o) => {
    o = o || {};
    if (!U.dev || !U.ep) { const ok = await U.auto(); if (!ok) throw new Error('الطابعة غير متصلة'); }
    const lang = o.lang || (U.kind === 'pcl' ? 'pcl' : 'escpos');
    if (lang === 'pcl' && U.kind === 'gdi') throw new Error('الطابعة ' + U.name + ' محتاجة درايفر ومش بتقبل طباعة مباشرة (لغاتها: ' + U.cmd.join(', ') + ')');
    for (const part of lang === 'pcl' ? pcl(canvas, o) : raster(canvas)) {
      for (let i = 0; i < part.length; i += 8192) await U.dev.transferOut(U.ep, part.subarray(i, i + 8192));
    }
  };
  window.USBPRINT = U;
  window.dispatchEvent(new Event('usbprint-ready'));
})();
