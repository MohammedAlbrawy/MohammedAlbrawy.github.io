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
  U.status = () => ({ supported: U.supported(), connected: !!(U.dev && U.ep), name: U.name });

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
      U.name = [dev.manufacturerName, dev.productName].filter(Boolean).join(' ') || 'طابعة USB';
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
  U.printCanvas = async (canvas) => {
    if (!U.dev || !U.ep) { const ok = await U.auto(); if (!ok) throw new Error('الطابعة غير متصلة'); }
    for (const part of raster(canvas)) {
      for (let i = 0; i < part.length; i += 8192) await U.dev.transferOut(U.ep, part.subarray(i, i + 8192));
    }
  };
  window.USBPRINT = U;
  window.dispatchEvent(new Event('usbprint-ready'));
})();
