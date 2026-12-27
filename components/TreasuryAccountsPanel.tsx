import React, { useMemo, useState } from 'react';
import { buildRouteLookup, groupRouteRows } from '../utils/routeGroups';
import { X, Banknote, Printer, MessageCircle, FileDown } from 'lucide-react';
import { CashDrawerPrintOptions } from '../utils/printTemplates';
import { printCashDrawer, shareCashDrawerPdfViaWhatsApp, downloadCashDrawerPdf, getCashDrawerPdfFileName } from '../utils/whatsapp';
import { useBackHandler } from '../utils/backNavigation';
import { inBusinessRange, businessWindowLabel, currentBusinessDay, businessKey, entryMs } from '../utils/businessDay';

// لوحة "أرصدة الحسابات": عرض فقط. بتقرا حركات الخزنة وبتجمعها، ومبتكتبش ولا بتغيّر أي حاجة.

type BranchTab = 'ALL' | 'MARG' | 'NOZHA';
const METHODS: { id: string; name: string }[] = [
  { id: 'CASH', name: 'خزنة كاش (الدرج)' },
  { id: 'BANK_AHLY', name: 'البنك الأهلي' },
  { id: 'BANK_MISR', name: 'بنك مصر' },
  { id: 'VF_CASH_AYMAN', name: 'فودافون كاش أيمن' },
  { id: 'VF_CASH_KYRILLOS', name: 'فودافون كاش كيرلس' },
  { id: 'INSTA_AYMAN', name: 'انستا أيمن' },
  { id: 'INSTA_KYRILLOS', name: 'انستا كيرلس' },
];
const BRANCH_NAME: Record<string, string> = { MARG: 'المرج', NOZHA: 'النزهة', ALL: 'الفرعين' };
const fmt = (n: number) => Math.round(n || 0).toLocaleString('en-US');
const num = (v: any) => { const n = Number(v); return isFinite(n) ? n : 0; };
const branchOf = (t: any): 'MARG' | 'NOZHA' => ((t.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MARG');
const methodOf = (t: any) => t.paymentMethod || 'CASH';
const mName = (id: string) => METHODS.find(m => m.id === id)?.name || id;

type Cat = 'CLOSE' | 'OPEN' | 'TRANSFER' | 'SALES' | 'SUPPLIER' | 'EXPENSE' | 'OTHER';
const catOf = (t: any): Cat => {
  const d = String(t.description || '');
  if (t.source === 'DAY_CLOSE') return 'CLOSE';
  if (t.source === 'DAY_OPEN' || d.includes('رصيد افتتاحي')) return 'OPEN';
  if (t.source === 'TRANSFER' || d.startsWith('تحويل')) return 'TRANSFER';
  if (t.source === 'COLLECTION' || t.source === 'CUSTOMER_PAYMENT') return 'SALES';
  if (t.source === 'PURCHASE' || d.includes('للمورد') || d.includes('مشتريات')) return 'SUPPLIER';
  if (t.invoiceNumber || (d.includes('فاتورة') && num(t.credit) > 0)) return 'SALES';
  if (d.includes('تحصيل')) return 'SALES';
  if (d.includes('مصروف')) return 'EXPENSE';
  return 'OTHER';
};

const shiftDay = (base: string, days: number) => {
  const [y, m, d] = base.split('-').map(Number);
  const x = new Date(y, m - 1, d + days);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

const CAT_LABEL: Record<Cat, string> = { CLOSE: 'إقفال يوم', OPEN: 'رصيد افتتاحي', TRANSFER: 'تحويل', SALES: 'تحصيل من عميل', SUPPLIER: 'سداد مورد / مشتريات', EXPENSE: 'مصروف', OTHER: 'أخرى' };
const typeLabel = (t: any): string => {
  if (t && t.id === '__PREV_OPEN') return 'رصيد سابق';
  const c = catOf(t);
  if (c === 'SALES') return (t.invoiceNumber || /^T_INV_/.test(String(t.id || ''))) ? 'دفعة فاتورة بيع' : 'تحصيل من عميل';
  return CAT_LABEL[c];
};
const creationMs = (t: any): number => {
  if (typeof t.timestamp === 'number' && t.timestamp > 1.4e12 && t.timestamp < 4e12) return t.timestamp;
  const m = String(t.id || '').match(/(\d{13})(?!\d)/);
  if (m && Number(m[1]) > 1.4e12 && Number(m[1]) < 4e12) return Number(m[1]);
  if (t.createdAt) { const p = Date.parse(t.createdAt); if (!isNaN(p)) return p; }
  return entryMs(t);
};

interface DetailState { method: string; branch: BranchTab; scope: 'DAY' | 'BAL' | 'DRAWER'; }

interface Props {
  treasury: any[];
  invoices: any[];
  routes?: any[];
  routeSales?: any[];
  initialBranch?: BranchTab;
  companyLogo?: string;
  onClose: () => void;
  onShowInLog: (method: string, branch: BranchTab, from: string, to: string) => void;
}

export const TreasuryAccountsPanel: React.FC<Props> = ({ treasury, invoices, routes, routeSales, onClose, onShowInLog, initialBranch, companyLogo }) => {
  useBackHandler(onClose, true, 'treasury-accounts-panel');
  const [branch, setBranch] = useState<BranchTab>(initialBranch || 'ALL');
  const [day, setDay] = useState(() => currentBusinessDay());
  const [counted, setCounted] = useState('');
  const [showStmt, setShowStmt] = useState(false);
  const [stmtMethod, setStmtMethod] = useState('CASH');
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [detailQ, setDetailQ] = useState('');
  useBackHandler(() => setDetail(null), !!detail, 'treasury-detail-modal');
  const invCustomer = useMemo(() => {
    const m = new Map<string, string>();
    (invoices || []).forEach(i => { if (i && i.id) m.set(String(i.id).replace(/^#/, ''), i.customerName); });
    return m;
  }, [invoices]);
  const partyOf = (t: any): string => {
    if (t.entityName) return String(t.entityName);
    const inv = t.invoiceNumber ? invCustomer.get(String(t.invoiceNumber).replace(/^#/, '')) : '';
    if (inv) return inv;
    const d = String(t.description || '');
    const m1 = d.match(/العميل \(([^)]+)\)/) || d.match(/(?:عميل|مورد|موظف)[^:]*: ([^(]+?) \(/);
    return m1 ? m1[1].trim() : '';
  };

  const calcDrawer = (br: BranchTab) => {
    // الجرد بيتحسب من آخر إقفال في اليوم ده (لو فيه): رصيد افتتاحي بعد الإقفال + كل اللي دخل وخرج بعده.
    // من غير إقفال في اليوم: رصيد أول اليوم + حركات اليوم.
    const branches: ('MARG' | 'NOZHA')[] = br === 'ALL' ? ['MARG', 'NOZHA'] : [br];
    let opening = 0, preClose = 0, closeAt = 0, preCount = 0;
    const lines: Record<string, number> = { SALES: 0, TR_IN: 0, TR_OUT: 0, SUPPLIER: 0, EXPENSE: 0, OTHER: 0, OPEN: 0 };
    const rows: any[] = [];
    branches.forEach(b => {
      const mine = treasury.filter(t => methodOf(t) === 'CASH' && branchOf(t) === b);
      const dayRows = mine.filter(t => inBusinessRange(t, day, day));
      const closes = dayRows.filter(t => catOf(t) === 'CLOSE');
      const cut = closes.length ? Math.max(...closes.map(creationMs)) : 0;
      if (cut) { closes.forEach(t => { preClose += num(t.debit) - num(t.credit); }); closeAt = Math.max(closeAt, cut); }
      else mine.forEach(t => { if (businessKey(t) < day) opening += num(t.credit) - num(t.debit); });
      dayRows.forEach(t => {
        const c = catOf(t);
        if (c === 'CLOSE') return;
        if (cut && creationMs(t) <= cut) { preCount++; return; }
        rows.push(t);
        const net = num(t.credit) - num(t.debit);
        if (c === 'TRANSFER') { if (net >= 0) lines.TR_IN += net; else lines.TR_OUT += net; return; }
        lines[c] += net;
      });
    });
    const expected = opening + lines.SALES + lines.TR_IN + lines.TR_OUT + lines.SUPPLIER + lines.EXPENSE + lines.OTHER + lines.OPEN;
    // الرصيد القديم (اللي كان في الدرج قبل اليوم) بيظهر كأول سطر في الكشف، وباقي الحركات بتتبني عليه
    const prev: any = opening !== 0 ? { id: '__PREV_OPEN', source: 'DAY_OPEN', branchId: br === 'ALL' ? 'MARG' : br, paymentMethod: 'CASH', date: `${day} 08:00:00`, credit: opening > 0 ? opening : 0, debit: opening < 0 ? -opening : 0, description: 'رصيد سابق (اللي كان في الدرج قبل اليوم ده)' } : null;
    return { opening, lines, preClose, closeAt, expected, rows, preCount, prev };
  };
  const drawer = useMemo(() => calcDrawer(branch), [treasury, branch, day]);

  // تفاصيل حساب: الحركات اللي كوّنت الرقم (اليوم المختار، أو الرصيد الحالي من آخر إقفال)
  const detailRows = useMemo(() => {
    if (!detail) return [] as any[];
    const inB = (t: any) => detail.branch === 'ALL' || branchOf(t) === detail.branch;
    let rows = treasury.filter(t => methodOf(t) === detail.method && inB(t));
    if (detail.scope === 'DRAWER') {
      const ids = new Set(drawer.rows.map((t: any) => t.id));
      rows = rows.filter(t => ids.has(t.id));
      if (drawer.prev) rows = [drawer.prev, ...rows];
    } else if (detail.scope === 'DAY') {
      rows = rows.filter(t => inBusinessRange(t, day, day) && catOf(t) !== 'OPEN' && catOf(t) !== 'CLOSE');
    } else {
      const cuts: Record<string, { ms: number; groupId: any }> = {};
      treasury.forEach(t => {
        if (t.source !== 'DAY_CLOSE' || methodOf(t) !== detail.method) return;
        const b = branchOf(t); const ms = creationMs(t);
        if (!cuts[b] || ms > cuts[b].ms) cuts[b] = { ms, groupId: t.groupId };
      });
      rows = rows.filter(t => {
        if (t.source === 'DAY_CLOSE') return false;
        const cut = cuts[branchOf(t)];
        if (!cut) return true;
        if (t.source === 'DAY_OPEN' && t.groupId === cut.groupId) return true;
        return creationMs(t) > cut.ms;
      });
    }
    return rows.sort((a, b) => (entryMs(a) - entryMs(b)) || (creationMs(a) - creationMs(b)));
  }, [detail, treasury, day, drawer]);
  const detailShown = useMemo(() => {
    const q = detailQ.trim().toLowerCase();
    if (!q) return detailRows;
    return detailRows.filter(t => `${partyOf(t)} ${t.invoiceNumber || ''} ${t.description || ''}`.toLowerCase().includes(q));
  }, [detailRows, detailQ]);
  const [openG, setOpenG] = useState<Set<string>>(new Set());
  const routeLk = useMemo(() => buildRouteLookup(routes, routeSales), [routes, routeSales]);
  const detailGrouped = useMemo(() => groupRouteRows(detailShown, routeLk, true), [detailShown, routeLk]);
  const detailByType = useMemo(() => {
    const m = new Map<string, { inc: number; out: number; n: number }>();
    detailShown.forEach(t => {
      const k = typeLabel(t); const cur = m.get(k) || { inc: 0, out: 0, n: 0 };
      cur.inc += num(t.credit); cur.out += num(t.debit); cur.n++; m.set(k, cur);
    });
    return Array.from(m.entries());
  }, [detailShown]);
  const detailTotal = detailShown.reduce((s2, t) => s2 + num(t.credit) - num(t.debit), 0);

  // ---- 1) الأرصدة الحالية لكل حساب وفرع ----
  const balances = useMemo(() => {
    const m: Record<string, { MARG: number; NOZHA: number }> = {};
    METHODS.forEach(x => { m[x.id] = { MARG: 0, NOZHA: 0 }; });
    treasury.forEach(t => {
      const k = methodOf(t); if (!m[k]) m[k] = { MARG: 0, NOZHA: 0 };
      m[k][branchOf(t)] += num(t.credit) - num(t.debit);
    });
    return m;
  }, [treasury]);
  const totals = useMemo(() => {
    let MARG = 0, NOZHA = 0;
    Object.values(balances).forEach(b => { MARG += b.MARG; NOZHA += b.NOZHA; });
    return { MARG, NOZHA };
  }, [balances]);

  const inBranch = (t: any) => branch === 'ALL' || branchOf(t) === branch;

  // ---- 2) داخل اليوم: كل حساب دخل كام (مبيعات/تحصيل/تحويلات) ----
  const perAccount = useMemo(() => {
    const m: Record<string, { inc: number; out: number }> = {};
    METHODS.forEach(x => { m[x.id] = { inc: 0, out: 0 }; });
    treasury.forEach(t => {
      if (!inBranch(t) || !inBusinessRange(t, day, day)) return;
      const c = catOf(t); if (c === 'OPEN' || c === 'CLOSE') return;
      const k = methodOf(t); if (!m[k]) m[k] = { inc: 0, out: 0 };
      m[k].inc += num(t.credit); m[k].out += num(t.debit);
    });
    return m;
  }, [treasury, branch, day]);
  const perTotal = Object.values(perAccount).reduce((a, b) => ({ inc: a.inc + b.inc, out: a.out + b.out }), { inc: 0, out: 0 });

  // ---- 3) جرد الدرج (الكاش) لليوم المختار ----
  // ---- طباعة / PDF / واتساب لكشف الدرج أو كشف التفاصيل المفتوح ----
  const fmtTime = (t: any) => {
    const ms = entryMs(t); if (!ms) return String(t.date || '').slice(0, 16);
    const d = new Date(ms); const p2 = (n: number) => String(n).padStart(2, '0');
    return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };
  const buildPrintOptions = (kind: 'DRAWER' | 'DETAIL'): CashDrawerPrintOptions => {
    // من نافذة التفاصيل: الكاش في اليوم المختار بيتطبع بنفس شكل جرد الدرج (عشان الرقم اللي في الآخر يطابق الحركات)
    const useDrawer = kind === 'DRAWER' || (!!detail && detail.method === 'CASH' && detail.scope !== 'BAL');
    const br: BranchTab = kind === 'DRAWER' ? branch : detail!.branch;
    const dr = kind === 'DRAWER' ? drawer : calcDrawer(br);
    const list: any[] = useDrawer ? (dr.prev ? [dr.prev, ...dr.rows] : dr.rows) : detailShown;
    const sorted = [...list].sort((a, b) => (entryMs(a) - entryMs(b)) || (creationMs(a) - creationMs(b)));
    const rows = sorted.map(t => {
      const sales = catOf(t) === 'SALES';
      const tags = (String(t.description || '').match(/\[[^\]]+\]/g) || []).join(' ');
      return { time: fmtTime(t), type: typeLabel(t), party: partyOf(t), invoice: t.invoiceNumber ? `#${String(t.invoiceNumber).replace(/^#/, '')}` : '', desc: sales ? tags : String(t.description || ''), credit: num(t.credit), debit: num(t.debit) };
    });
    const m = new Map<string, { count: number; inc: number; out: number }>();
    rows.forEach(r => { const c = m.get(r.type) || { count: 0, inc: 0, out: 0 }; c.count++; c.inc += r.credit; c.out += r.debit; m.set(r.type, c); });
    const byType = Array.from(m.entries()).map(([label, v]) => ({ label, ...v }));
    const totalIn = rows.reduce((a, r) => a + r.credit, 0), totalOut = rows.reduce((a, r) => a + r.debit, 0);
    const closeTime = dr.closeAt ? new Date(dr.closeAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
    if (useDrawer) {
      const note = dr.closeAt > 0
        ? `اتعمل إقفال لليوم ده الساعة ${closeTime} بمبلغ ${fmt(dr.preClose)} (الرصيد اتصفّر) — الأرقام من بعد الإقفال${dr.preCount ? ` (${dr.preCount} حركة قبل الإقفال مش داخلة في الرقم)` : ''}.`
        : undefined;
      return {
        title: 'كشف جرد الكاش (الدرج)', accountLabel: 'خزنة كاش (الدرج)', branchLabel: BRANCH_NAME[br], dayLabel: day, windowLabel: businessWindowLabel(day, day),
        summary: [
          { label: 'رصيد الكاش أول اليوم', value: dr.opening },
          { label: dr.closeAt > 0 ? 'رصيد افتتاحي (اللي فضل في الدرج بعد الإقفال)' : 'رصيد افتتاحي مضاف', value: dr.lines.OPEN, sign: true },
          { label: 'مبيعات وتحصيلات كاش', value: dr.lines.SALES, sign: true },
          { label: 'تحويلات واردة كاش', value: dr.lines.TR_IN, sign: true },
          { label: 'تحويلات صادرة كاش', value: dr.lines.TR_OUT, sign: true },
          { label: 'سداد موردين / مشتريات', value: dr.lines.SUPPLIER, sign: true },
          { label: 'مصروفات', value: dr.lines.EXPENSE, sign: true },
          { label: 'أخرى', value: dr.lines.OTHER, sign: true },
        ].filter(x => x.value !== 0),
        expected: dr.expected, expectedLabel: `المفروض في الدرج${isToday ? ' الآن' : ' آخر اليوم'}`,
        summaryNote: note,
        rows, byType, totalIn, totalOut
      };
    }
    const isBal = detail!.scope === 'BAL';
    const allTotal = detailRows.reduce((a: number, t: any) => a + num(t.credit) - num(t.debit), 0);
    return {
      title: 'كشف حركات الحساب', accountLabel: mName(detail!.method), branchLabel: BRANCH_NAME[br],
      dayLabel: isBal ? 'الرصيد الحالي' : day,
      windowLabel: isBal ? 'الحركات اللي كوّنت الرصيد الحالي (من آخر إقفال لحد دلوقتي)' : businessWindowLabel(day, day),
      filterNote: detailQ.trim() ? `بحث: ${detailQ.trim()}` : undefined,
      expected: detailQ.trim() ? detailTotal : allTotal,
      expectedLabel: isBal ? (detail!.method === 'CASH' ? 'المفروض في الدرج الآن' : 'الرصيد الحالي للحساب') : 'صافي حركات اليوم',
      rows, byType, totalIn, totalOut
    };
  };
  const [pBusy, setPBusy] = useState<'' | 'wa' | 'pdf'>('');
  const doPrint = (kind: 'DRAWER' | 'DETAIL') => { try { printCashDrawer(buildPrintOptions(kind), companyLogo); } catch (e) { console.error(e); alert('حصل خطأ في الطباعة'); } };
  const doPdf = async (kind: 'DRAWER' | 'DETAIL', mode: 'wa' | 'pdf') => {
    if (pBusy) return; setPBusy(mode);
    try {
      const o = buildPrintOptions(kind);
      const br = kind === 'DRAWER' ? branch : detail!.branch;
      const fn = getCashDrawerPdfFileName(br, day);
      if (mode === 'wa') await shareCashDrawerPdfViaWhatsApp(o, fn, companyLogo); else await downloadCashDrawerPdf(o, fn, companyLogo);
    } catch (e: any) { if (e?.name !== 'AbortError') { console.error(e); alert('حصل خطأ في تجهيز الـ PDF'); } }
    finally { setPBusy(''); }
  };
  const PrintBar: React.FC<{ kind: 'DRAWER' | 'DETAIL' }> = ({ kind }) => (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => doPrint(kind)} className="px-3 py-1.5 rounded-lg bg-gray-800 text-white text-xs font-bold flex items-center gap-1.5"><Printer size={14} />طباعة</button>
      <button type="button" disabled={!!pBusy} onClick={() => doPdf(kind, 'wa')} className="px-3 py-1.5 rounded-lg bg-[#25D366] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"><MessageCircle size={14} />{pBusy === 'wa' ? 'جاري التحويل...' : 'إرسال PDF عبر واتساب'}</button>
      <button type="button" disabled={!!pBusy} onClick={() => doPdf(kind, 'pdf')} className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"><FileDown size={14} />{pBusy === 'pdf' ? 'جاري التحويل...' : 'تحميل PDF'}</button>
    </div>
  );

  const countedN = counted.trim() === '' ? null : Number(counted.replace(/,/g, ''));
  const diff = countedN === null || !isFinite(countedN) ? null : countedN - drawer.expected;

  // ---- 4) كشف الحركات (مخفي لحد ما تفتحه) ----
  const statement = useMemo(() => {
    if (!showStmt) return { list: [] as any[], opening: 0, closing: 0 };
    const match = (t: any) => methodOf(t) === stmtMethod && inBranch(t);
    let opening = 0;
    treasury.forEach(t => { if (match(t) && businessKey(t) < day) opening += num(t.credit) - num(t.debit); });
    const rows = treasury.filter(t => match(t) && inBusinessRange(t, day, day))
      .sort((a, b) => (entryMs(a) - entryMs(b)) || ((a.timestamp || 0) - (b.timestamp || 0)));
    let run = opening;
    const list = rows.map(t => { run += num(t.credit) - num(t.debit); return { t, bal: run }; });
    return { list, opening, closing: run };
  }, [treasury, showStmt, stmtMethod, branch, day]);

  const isToday = day === currentBusinessDay();
  const Row: React.FC<{ label: string; v: number; sign?: boolean }> = ({ label, v, sign }) => (
    v === 0 ? null : (
      <div className="flex justify-between py-1.5 text-sm border-b border-gray-100 last:border-0">
        <span className="text-gray-700">{label}</span>
        <span className={`font-mono font-bold ${sign ? (v > 0 ? 'text-green-700' : 'text-red-600') : ''}`} dir="ltr">{sign && v > 0 ? '+' : ''}{fmt(v)}</span>
      </div>
    )
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-stretch sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-3xl sm:rounded-2xl shadow-xl flex flex-col max-h-full" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b shrink-0">
          <h3 className="font-black text-gray-900 text-lg">أرصدة الحسابات</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto p-4 space-y-5">
          {/* الكاش في الدرج الآن */}
          <div className="grid grid-cols-2 gap-3">
            {(['NOZHA', 'MARG'] as const).map(b => (
              <div key={b} className="rounded-xl border-2 border-emerald-200 bg-emerald-50 p-3 text-center">
                <div className="text-xs font-bold text-emerald-800 flex items-center justify-center gap-1"><Banknote size={14} /> الكاش في الدرج الآن — {BRANCH_NAME[b]}</div>
                <div className="text-2xl font-black text-emerald-900 font-mono mt-1" dir="ltr">{fmt(balances.CASH?.[b] || 0)}</div>
              </div>
            ))}
          </div>

          {/* الأرصدة */}
          <div>
            <div className="text-xs font-bold text-gray-500 mb-2">الرصيد الحالي في كل حساب <span className="font-normal text-gray-400">(اضغط على أي رقم تشوف جه منين)</span></div>
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-right text-sm">
                <thead className="bg-gray-50 text-gray-600 text-xs font-bold">
                  <tr><th className="p-2">الحساب</th><th className="p-2 text-center">المرج</th><th className="p-2 text-center">النزهة</th><th className="p-2 text-center">الإجمالي</th></tr>
                </thead>
                <tbody className="divide-y">
                  {METHODS.map(m => {
                    const b = balances[m.id] || { MARG: 0, NOZHA: 0 };
                    return (
                      <tr key={m.id}>
                        <td className="p-2 font-bold whitespace-nowrap">{m.name}</td>
                        <td className="p-2 text-center font-mono cursor-pointer text-brand-700 hover:bg-brand-50 rounded" dir="ltr" onClick={() => { setDetailQ(''); setDetail({ method: m.id, branch: 'MARG', scope: 'BAL' }); }}>{fmt(b.MARG)}</td>
                        <td className="p-2 text-center font-mono cursor-pointer text-brand-700 hover:bg-brand-50 rounded" dir="ltr" onClick={() => { setDetailQ(''); setDetail({ method: m.id, branch: 'NOZHA', scope: 'BAL' }); }}>{fmt(b.NOZHA)}</td>
                        <td className="p-2 text-center font-mono font-bold cursor-pointer text-brand-700 hover:bg-brand-50 rounded" dir="ltr" onClick={() => { setDetailQ(''); setDetail({ method: m.id, branch: 'ALL', scope: 'BAL' }); }}>{fmt(b.MARG + b.NOZHA)}</td>
                      </tr>
                    );
                  })}
                  <tr className="bg-gray-50 font-black">
                    <td className="p-2">الإجمالي</td>
                    <td className="p-2 text-center font-mono" dir="ltr">{fmt(totals.MARG)}</td>
                    <td className="p-2 text-center font-mono" dir="ltr">{fmt(totals.NOZHA)}</td>
                    <td className="p-2 text-center font-mono" dir="ltr">{fmt(totals.MARG + totals.NOZHA)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* اختيار الفرع واليوم */}
          <div className="rounded-xl border bg-gray-50 p-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-gray-600">جرد ومبيعات:</span>
              {(['NOZHA', 'MARG', 'ALL'] as BranchTab[]).map(b => (
                <button key={b} type="button" onClick={() => setBranch(b)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${branch === b ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700'}`}>{BRANCH_NAME[b]}</button>
              ))}
              <span className="mx-1 text-gray-300">|</span>
              <button type="button" onClick={() => setDay(currentBusinessDay())} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${isToday ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700'}`}>النهارده</button>
              <button type="button" onClick={() => setDay(shiftDay(currentBusinessDay(), -1))} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${day === shiftDay(currentBusinessDay(), -1) ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700'}`}>أمس</button>
              <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} className="border rounded-lg px-2 py-1 text-xs bg-white" />
            </div>
            <div className="text-[11px] text-gray-500">{businessWindowLabel(day, day)}</div>

            {/* دخل كام النهارده في كل حساب */}
            <div>
              <div className="text-xs font-bold text-gray-600 mb-1.5">الداخل في اليوم ده — {BRANCH_NAME[branch]}</div>
              <div className="overflow-x-auto border rounded-lg bg-white">
                <table className="w-full text-right text-sm">
                  <thead className="bg-gray-50 text-gray-600 text-xs font-bold">
                    <tr><th className="p-2">الحساب</th><th className="p-2 text-center text-green-700">دخل</th><th className="p-2 text-center text-red-600">خرج</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {METHODS.map(m => (
                      <tr key={m.id} className="cursor-pointer hover:bg-brand-50" onClick={() => { setDetailQ(''); setDetail({ method: m.id, branch, scope: 'DAY' }); }}>
                        <td className="p-2 font-bold whitespace-nowrap text-brand-700">{m.name} <span className="text-[10px] font-normal text-gray-400">← تفاصيل</span></td>
                        <td className="p-2 text-center font-mono text-green-700" dir="ltr">{perAccount[m.id]?.inc ? fmt(perAccount[m.id].inc) : '-'}</td>
                        <td className="p-2 text-center font-mono text-red-600" dir="ltr">{perAccount[m.id]?.out ? fmt(perAccount[m.id].out) : '-'}</td>
                      </tr>
                    ))}
                    <tr className="bg-gray-50 font-black">
                      <td className="p-2">الإجمالي</td>
                      <td className="p-2 text-center font-mono text-green-700" dir="ltr">{fmt(perTotal.inc)}</td>
                      <td className="p-2 text-center font-mono text-red-600" dir="ltr">{fmt(perTotal.out)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-gray-400 mt-1">من غير الرصيد الافتتاحي وإقفال اليوم.</p>
            </div>

            {/* جرد الدرج */}
            <div className="rounded-lg border-2 border-emerald-200 bg-white p-3">
              <div className="text-sm font-black text-emerald-900 mb-1">جرد الكاش (الدرج) — {BRANCH_NAME[branch]}</div>
              <Row label="رصيد الكاش أول اليوم" v={drawer.opening} />
              <Row label={drawer.closeAt > 0 ? "رصيد افتتاحي (اللي فضل في الدرج بعد الإقفال)" : "رصيد افتتاحي مضاف"} v={drawer.lines.OPEN} sign />
              <Row label="مبيعات وتحصيلات كاش" v={drawer.lines.SALES} sign />
              <Row label="تحويلات واردة كاش" v={drawer.lines.TR_IN} sign />
              <Row label="تحويلات صادرة كاش" v={drawer.lines.TR_OUT} sign />
              <Row label="سداد موردين / مشتريات" v={drawer.lines.SUPPLIER} sign />
              <Row label="مصروفات" v={drawer.lines.EXPENSE} sign />
              <Row label="أخرى" v={drawer.lines.OTHER} sign />
              <div className="flex justify-between items-center mt-2 pt-2 border-t-2 border-emerald-200">
                <span className="font-black text-emerald-900">المفروض في الدرج{isToday ? ' الآن' : ' آخر اليوم'}</span>
                <span className="text-xl font-black font-mono text-emerald-900" dir="ltr">{fmt(drawer.expected)}</span>
              </div>
              {drawer.closeAt > 0 && (
                <div className="mt-1 text-[11px] text-gray-600">
                  اتعمل إقفال لليوم ده الساعة {new Date(drawer.closeAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} بمبلغ <b>{fmt(drawer.preClose)}</b> (الرصيد اتصفّر). الأرقام فوق محسوبة من بعد الإقفال: الرصيد الافتتاحي + اللي دخل وخرج بعده.
                </div>
              )}
              <button type="button" onClick={() => { setDetailQ(''); setDetail({ method: 'CASH', branch, scope: 'DRAWER' }); }} className="mt-2 text-xs font-bold text-brand-700 underline-offset-2 hover:underline">عرض كل الحركات اللي كوّنت الرقم بالتفصيل ({drawer.rows.length})</button>
              <div className="mt-3 pt-2 border-t"><PrintBar kind="DRAWER" /></div>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <label className="text-xs font-bold text-gray-600">الكاش اللي عديته:</label>
                <input type="number" inputMode="decimal" value={counted} onChange={e => setCounted(e.target.value)} placeholder="اكتب المبلغ" className="border rounded-lg px-2 py-1 w-36 text-sm font-mono" />
                {diff !== null && (
                  <span className={`text-sm font-black ${diff === 0 ? 'text-green-700' : diff > 0 ? 'text-blue-700' : 'text-red-600'}`}>
                    {diff === 0 ? 'مطابق ✓' : diff > 0 ? `زيادة ${fmt(diff)}` : `عجز ${fmt(Math.abs(diff))}`}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-gray-400 mt-1">الجرد للمقارنة بس، مش بيتسجل ولا بيغيّر أي رصيد.</p>
            </div>
          </div>

          {/* كشف الحركات */}
          <div>
            <button type="button" onClick={() => setShowStmt(s => !s)} className="text-xs font-bold text-brand-700 underline">{showStmt ? 'إخفاء كشف الحركات' : 'عرض كشف الحركات لليوم ده'}</button>
            {showStmt && (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select value={stmtMethod} onChange={e => setStmtMethod(e.target.value)} className="border rounded-lg px-2 py-1 bg-white">
                    {METHODS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <span className="font-bold text-gray-600">أول اليوم: <span className="font-mono" dir="ltr">{fmt(statement.opening)}</span> — آخر اليوم: <span className="font-mono" dir="ltr">{fmt(statement.closing)}</span></span>
                </div>
                <div className="overflow-x-auto border rounded-lg max-h-[320px] overflow-y-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-gray-50 text-gray-600 font-bold sticky top-0">
                      <tr><th className="p-2">الوقت</th><th className="p-2">البيان</th><th className="p-2 text-center">وارد</th><th className="p-2 text-center">صادر</th><th className="p-2 text-center">الرصيد</th></tr>
                    </thead>
                    <tbody className="divide-y">
                      {statement.list.map(({ t, bal }) => (
                        <tr key={t.id}>
                          <td className="p-2 whitespace-nowrap font-mono">{String(t.date || '').slice(11, 16) || String(t.date || '').slice(0, 10)}</td>
                          <td className="p-2 min-w-[160px]">{t.description}</td>
                          <td className="p-2 text-center font-mono text-green-700" dir="ltr">{num(t.credit) ? fmt(num(t.credit)) : '-'}</td>
                          <td className="p-2 text-center font-mono text-red-600" dir="ltr">{num(t.debit) ? fmt(num(t.debit)) : '-'}</td>
                          <td className="p-2 text-center font-mono font-bold" dir="ltr">{fmt(bal)}</td>
                        </tr>
                      ))}
                      {statement.list.length === 0 && <tr><td colSpan={5} className="p-3 text-center text-gray-400 font-bold">مفيش حركات</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {detail && (
            <div className="fixed inset-0 z-[70] bg-black/50 flex items-stretch sm:items-center justify-center p-0 sm:p-4" onClick={() => setDetail(null)}>
              <div className="bg-white w-full sm:max-w-4xl sm:rounded-2xl shadow-xl flex flex-col max-h-full" dir="rtl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between p-4 border-b shrink-0">
                  <div>
                    <h3 className="font-black text-gray-900">{mName(detail.method)} — {BRANCH_NAME[detail.branch]}</h3>
                    <div className="text-[11px] text-gray-500">{detail.scope === 'DRAWER' ? `الحركات اللي كوّنت المفروض في الدرج — يوم ${day} (${businessWindowLabel(day, day)})${drawer.closeAt > 0 ? ' — من بعد الإقفال' : ''}` : detail.scope === 'DAY' ? `الحركات اللي حصلت في يوم ${day} (${businessWindowLabel(day, day)})` : 'الحركات اللي كوّنت الرصيد الحالي (من آخر إقفال لحد دلوقتي)'}</div>
                  </div>
                  <button type="button" onClick={() => setDetail(null)} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={20} /></button>
                </div>
                <div className="overflow-y-auto p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button type="button" onClick={() => setDetail({ ...detail, scope: 'DAY' })} className={`px-3 py-1.5 rounded-lg font-bold border ${detail.scope === 'DAY' ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700'}`}>اليوم المختار</button>
                    <button type="button" onClick={() => setDetail({ ...detail, scope: 'BAL' })} className={`px-3 py-1.5 rounded-lg font-bold border ${detail.scope === 'BAL' ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700'}`}>الرصيد الحالي</button>
                    <input type="text" value={detailQ} onChange={e => setDetailQ(e.target.value)} placeholder="ابحث باسم العميل أو رقم الفاتورة" className="border rounded-lg px-2 py-1.5 flex-1 min-w-[160px] bg-white" />
                  </div>
                  <PrintBar kind="DETAIL" />
                  <div className="flex flex-wrap gap-2">
                    {detailByType.map(([k, v]) => (
                      <div key={k} className="rounded-lg border bg-gray-50 px-2.5 py-1.5 text-xs">
                        <span className="font-bold text-gray-700">{k}</span> <span className="text-gray-400">({v.n})</span>
                        {v.inc > 0 && <span className="font-mono font-bold text-green-700 mr-1.5" dir="ltr">+{fmt(v.inc)}</span>}
                        {v.out > 0 && <span className="font-mono font-bold text-red-600 mr-1.5" dir="ltr">-{fmt(v.out)}</span>}
                      </div>
                    ))}
                  </div>
                  <div className="overflow-x-auto border rounded-lg max-h-[55vh] overflow-y-auto">
                    <table className="w-full text-right text-xs sm:text-sm">
                      <thead className="bg-gray-50 text-gray-600 font-bold sticky top-0">
                        <tr><th className="p-2">الوقت</th><th className="p-2">النوع</th><th className="p-2">العميل / الطرف</th><th className="p-2">رقم الفاتورة</th><th className="p-2">البيان</th><th className="p-2 text-center text-green-700">وارد</th><th className="p-2 text-center text-red-600">صادر</th></tr>
                      </thead>
                      <tbody className="divide-y">
                        {detailGrouped.map(row => {
                          const renderRow = (t: any, nested: boolean, rn?: string) => (
                            <tr key={t.id} className={nested ? 'bg-amber-100 border-r-[10px] border-amber-500' : ''}>
                              <td className="p-2 whitespace-nowrap font-mono text-[11px]">{String(t.date || '').slice(0, 16)}</td>
                              <td className="p-2 whitespace-nowrap font-bold">{typeLabel(t)}</td>
                              <td className="p-2 whitespace-nowrap">{partyOf(t) || '-'}</td>
                              <td className="p-2 whitespace-nowrap font-mono text-brand-700">{t.invoiceNumber ? `#${String(t.invoiceNumber).replace(/^#/, '')}` : '-'}</td>
                              <td className="p-2 min-w-[180px] text-gray-600">{nested && <span className="bg-amber-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded ml-1">ضمن عهدة {rn}</span>}{t.description}</td>
                              <td className="p-2 text-center font-mono text-green-700" dir="ltr">{num(t.credit) ? fmt(num(t.credit)) : '-'}</td>
                              <td className="p-2 text-center font-mono text-red-600" dir="ltr">{num(t.debit) ? fmt(num(t.debit)) : '-'}</td>
                            </tr>
                          );
                          if (row.kind === 'row') return renderRow(row.t, false);
                          const open = openG.has(row.key); const rn = row.route?.distributorName || '';
                          const toggle = () => setOpenG(prev => { const n = new Set(prev); if (n.has(row.key)) n.delete(row.key); else n.add(row.key); return n; });
                          return (
                            <React.Fragment key={'g_' + row.key}>
                              <tr className="bg-amber-50 hover:bg-amber-100 cursor-pointer" onClick={toggle}>
                                <td className="p-2 whitespace-nowrap font-mono text-[11px]">{String(row.first.date || '').slice(0, 16)}</td>
                                <td className="p-2 whitespace-nowrap font-bold"><span className="bg-amber-200 text-amber-900 text-[10px] font-black px-1.5 py-0.5 rounded border border-amber-300">عهدة</span></td>
                                <td className="p-2 whitespace-nowrap font-black">{rn}</td>
                                <td className="p-2 whitespace-nowrap text-gray-500">{row.members.length} عملية</td>
                                <td className="p-2 text-[11px] font-bold text-amber-800">{open ? '▲ إخفاء التفاصيل' : '▼ اضغط للتفاصيل'}</td>
                                <td className="p-2 text-center font-mono font-black text-green-700" dir="ltr">{row.credit ? fmt(row.credit) : '-'}</td>
                                <td className="p-2 text-center font-mono font-black text-red-600" dir="ltr">{row.debit ? fmt(row.debit) : '-'}</td>
                              </tr>
                              {open && row.members.map((m: any) => renderRow(m, true, rn))}
                              {open && <tr className="bg-amber-200"><td colSpan={5} className="p-1.5 text-xs font-black text-amber-900 border-r-[10px] border-amber-500">▲ نهاية عهدة {rn} ({row.members.length} عملية)</td><td className="p-1.5 text-center font-mono font-black text-green-800" dir="ltr">{row.credit ? fmt(row.credit) : '-'}</td><td className="p-1.5 text-center font-mono font-black text-red-700" dir="ltr">{row.debit ? fmt(row.debit) : '-'}</td></tr>}
                            </React.Fragment>
                          );
                        })}
                        {detailShown.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-gray-400 font-bold">مفيش حركات</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-between items-center bg-gray-50 border rounded-lg px-3 py-2">
                    <span className="font-black text-gray-800">الإجمالي ({detailShown.length} حركة)</span>
                    <span className="font-black font-mono text-lg" dir="ltr">{fmt(detailTotal)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button type="button" onClick={() => onShowInLog('ALL', branch, day, day)} className="px-4 py-2 rounded-lg bg-gray-800 text-white text-xs font-bold">عرض اليوم ده في سجل الخزنة</button>
          </div>
        </div>
      </div>
    </div>
  );
};
