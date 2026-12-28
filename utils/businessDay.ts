// يوم العمل: من الساعة 8 صباحاً إلى 8 صباحاً اليوم التالي.
// للفلترة والعرض فقط — مفيش أي تاريخ متخزن بيتغير، ولا رصيد ولا معادلة بتتأثر.
// لتغيير الساعة عدّل الرقم ده بس:
export const BUSINESS_DAY_START_HOUR: number = 8;

const pad = (n: number) => String(n).padStart(2, '0');
const localDateStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isTs = (n: any) => typeof n === 'number' && n > 1.4e12 && n < 4e12;

/** وقت الحركة بالمللي ثانية (أفضل تقدير): تاريخ + وقت مكتوب، أو وقت التسجيل، أو منتصف يوم التاريخ لو مفيش وقت. */
export function entryMs(item: any): number {
  if (!item) return 0;
  if (isTs(item.__bizMs)) return item.__bizMs; // وقت مُقدَّر من ترتيب أرقام الفواتير (للعرض فقط)
  const raw = String(item.date ?? '').trim();
  const dm = raw.match(/(\d{4})-(\d{2})-(\d{2})/);

  // تاريخ ISO كامل بمنطقة زمنية (مثلاً 2026-12-09T10:20:00.000Z)
  if (dm && /T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const p = Date.parse(raw);
    if (!isNaN(p)) return p;
  }

  if (dm) {
    const y = Number(dm[1]), mo = Number(dm[2]) - 1, d = Number(dm[3]);
    const dateStr = `${dm[1]}-${dm[2]}-${dm[3]}`;

    // وقت التسجيل الحقيقي (لو موجود): بيتقبل بس لو بيخص نفس التاريخ المكتوب.
    // مهم لأن التاريخ في البرنامج ساعات بيتسجل بتوقيت جرينتش (UTC) فبين 12 بالليل و2-3 الفجر بيطلع تاريخ اليوم اللي قبله.
    const cands: number[] = [];
    if (isTs(item.timestamp)) cands.push(item.timestamp);
    if (item.createdAt) { const p = Date.parse(item.createdAt); if (!isNaN(p)) cands.push(p); }
    const idm = String(item.id || '').match(/(\d{13})(?!\d)/);
    if (idm && isTs(Number(idm[1]))) cands.push(Number(idm[1]));
    for (const c of cands) {
      const dt = new Date(c);
      if (localDateStr(dt) === dateStr || dt.toISOString().slice(0, 10) === dateStr) return c;
    }

    // وقت مكتوب في نص التاريخ نفسه
    const tm = raw.slice(dm[0].length).match(/(\d{1,2}):(\d{2})/);
    // أو في حقل time (الفواتير)
    const tm2 = tm || (typeof item.time === 'string' ? item.time.match(/(\d{1,2}):(\d{2})/) : null);
    if (tm2) {
      let hh = Number(tm2[1]);
      const tail = String(typeof item.time === 'string' && !tm ? item.time : raw.slice(dm[0].length));
      if (/(م|PM|pm)/.test(tail) && hh < 12) hh += 12;
      else if (/(ص|AM|am)/.test(tail) && hh === 12) hh = 0;
      // فاتورة (تاريخها بتوقيت UTC) من غير وقت تسجيل حقيقي: لو وقتها قبل فرق التوقيت (2-3 ص) يبقى اتسجلت فعلياً بعد منتصف الليل بتاريخ اليوم اللي بعده
      if (!tm && !item.dateIsLocal && typeof item.time === 'string' && hh < -new Date(y, mo, d, 12).getTimezoneOffset() / 60) {
        return new Date(y, mo, d + 1, hh, Number(tm2[2])).getTime();
      }
      return new Date(y, mo, d, hh, Number(tm2[2])).getTime();
    }

    // تاريخ بس من غير وقت: منتصف النهار (جوه يومها)
    return new Date(y, mo, d, 12, 0).getTime();
  }

  if (isTs(item.timestamp)) return item.timestamp;
  if (item.createdAt) { const p = Date.parse(item.createdAt); if (!isNaN(p)) return p; }
  return 0;
}

/** يوم العمل (YYYY-MM-DD) اللي بتتبعه الحركة: الساعات من 12 بالليل لـ 8 الصبح بتتبع اليوم اللي قبله. */
export function businessKey(item: any): string {
  const ms = entryMs(item);
  if (!ms) return String(item?.date ?? '').slice(0, 10);
  return localDateStr(new Date(ms - BUSINESS_DAY_START_HOUR * 3600 * 1000));
}

/** يوم العمل الحالي */
export function currentBusinessDay(): string {
  return localDateStr(new Date(Date.now() - BUSINESS_DAY_START_HOUR * 3600 * 1000));
}

/** بداية يوم العمل الحالي بالمللي ثانية (الساعة 8 صباحاً) — للعرض الافتراضي فقط */
export function currentBusinessDayStartMs(): number {
  const [y, m, d] = currentBusinessDay().split('-').map(Number);
  return new Date(y, m - 1, d, BUSINESS_DAY_START_HOUR, 0, 0, 0).getTime();
}

/** هل الحركة داخل الفترة من/إلى (كل واحدة اختيارية)؟ */
export function inBusinessRange(item: any, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  const k = businessKey(item);
  if (from && k < from) return false;
  if (to && k > to) return false;
  return true;
}

const addDay = (s: string, n: number) => {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getDate()}/${dt.getMonth() + 1}`;
};
const hourLabel = () => {
  const h = BUSINESS_DAY_START_HOUR;
  return h === 0 ? '12 منتصف الليل' : h < 12 ? `${h} ص` : h === 12 ? '12 ظهراً' : `${h - 12} م`;
};

/** نص توضيحي للفترة الفعلية، أو '' لو مفيش فلتر تاريخ */
export function businessWindowLabel(from?: string, to?: string): string {
  if (!from && !to) return '';
  const h = hourLabel();
  const f = from ? `من ${addDay(from, 0)} الساعة ${h}` : '';
  const t = to ? `إلى ${addDay(to, 1)} الساعة ${h}` : (from ? '' : '');
  if (from && !to) return `${f} وما بعده`;
  if (!from && to) return `${t} وما قبله`;
  return `${f} ${t}`;
}

/** رقم الفاتورة -> وقت تسجيلها الحقيقي، من حركة الخزنة اللي اتسجلت معاها (T_INV_...). للعرض والفلترة فقط. */
export function buildInvoiceTsMap(treasury: any[]): Map<string, number> {
  const m = new Map<string, number>();
  // عينات: الفواتير اللي وقتها الحقيقي معروف بتوضّح هل تاريخ الفاتورة المكتوب بتوقيت الجهاز ولا بتوقيت UTC (بيفرق بين 12 بالليل و2-3 الفجر)
  const styles: { pre: string; n: number; local: boolean }[] = [];
  (treasury || []).forEach((t: any) => {
    if (!t || !/^T_INV_/.test(String(t.id || ''))) return;
    const inv = String(t.invoiceNumber || '').replace(/^#/, '').trim();
    if (!inv || !isTs(t.timestamp)) return;
    const cur = m.get(inv);
    if (!cur || t.timestamp < cur) m.set(inv, t.timestamp);
    const w = String(t.date || '').match(/(\d{4}-\d{2}-\d{2})/);
    const nm = inv.match(/^(\D*)(\d+)$/);
    if (w && nm) {
      const dt = new Date(t.timestamp);
      const loc = localDateStr(dt), utc = dt.toISOString().slice(0, 10);
      if (loc !== utc && (w[1] === loc || w[1] === utc)) styles.push({ pre: nm[1], n: Number(nm[2]), local: w[1] === loc });
    }
  });
  (m as any).styles = styles;
  // نقاط ارتكاز: (رقم الفاتورة -> وقتها الحقيقي)، مرتبة بالرقم. أرقام الفواتير بتزيد مع الوقت، فبنستخدمها نحدد الفاتورة اللي وقتها المكتوب غلط/قديم
  const anchors: { pre: string; n: number; ts: number }[] = [];
  m.forEach((ts, inv) => { const nm = inv.match(/^(\D*)(\d+)$/); if (nm) anchors.push({ pre: nm[1], n: Number(nm[2]), ts }); });
  anchors.sort((a, b) => a.n - b.n);
  (m as any).anchors = anchors;
  return m;
}

/** الفاتورة بوقت تسجيلها الحقيقي لو معروف (علشان الفلترة بيوم العمل تبقى دقيقة) */
export function withInvoiceTs<T extends { id?: any }>(inv0: T, tsMap: Map<string, number>): T {
  let inv = inv0;
  const id = String(inv?.id ?? '').replace(/^#/, '').trim();
  const ts = tsMap.get(id);
  if (ts) return { ...inv, timestamp: ts } as T;
  // فاتورة من غير وقت حقيقي: نعرف نمط تاريخها (محلي ولا UTC) من أقرب فاتورة ليها وقت حقيقي (بترقيم قريب)
  const styles: { pre: string; n: number; local: boolean }[] = (tsMap as any).styles || [];
  const nm = id.match(/^(\D*)(\d+)$/);
  if (nm && styles.length && !(inv as any).timestamp) {
    const n = Number(nm[2]); let best: { d: number; local: boolean } | null = null;
    for (const st of styles) {
      if (st.pre !== nm[1]) continue;
      const d = Math.abs(st.n - n);
      if (d <= 40 && (!best || d < best.d)) best = { d, local: st.local };
    }
    if (best && best.local) inv = { ...inv, dateIsLocal: true } as T;
  }
  // فاتورة من غير وقت حقيقي ووقتها المكتوب قديم/متجمّد (مثلاً فورم فاضل مفتوح من يوم قبله): نتأكد إنه منطقي بالنسبة لأرقام الفواتير اللي حواليها
  const anchors: { pre: string; n: number; ts: number }[] = (tsMap as any).anchors || [];
  if (nm && anchors.length && !(inv as any).timestamp) {
    const n = Number(nm[2]);
    let prev: { ts: number } | null = null, next: { ts: number } | null = null;
    for (const a of anchors) {
      if (a.pre !== nm[1]) continue;
      if (a.n < n) prev = a; else if (a.n > n) { next = a; break; }
    }
    const W = entryMs(inv);
    const TOL = 2 * 60 * 1000;
    if (W) {
      if (prev && W < prev.ts - TOL) return { ...inv, __bizMs: prev.ts } as T;
      if (next && W > next.ts + TOL) return { ...inv, __bizMs: next.ts } as T;
    }
  }
  return inv;
}
