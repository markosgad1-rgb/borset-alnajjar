import React, { useMemo, useState } from 'react';
import { RouteSale, DistRoute } from '../types';
import { businessKey, currentBusinessDay } from '../utils/businessDay';
import { X, Printer, MessageCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { DistSalesPrintOptions } from '../utils/printTemplates';
import { printDistSales, shareDistSalesViaWhatsApp, getDistSalesPdfFileName } from '../utils/whatsapp';

// حصر مبيعات الموزعين (عدد الأطباق) لحساب العمولة. للعرض فقط: مفيش أي حساب أو رصيد بيتغير.
const norm = (s: any) => String(s ?? '').toLowerCase().replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, '');
const CORE_COLS: { id: string; label: string; key: string }[] = [
  { id: 'w', label: 'أبيض', key: norm('ابيض كبير') },
  { id: 'r', label: 'أحمر', key: norm('احمر كبير') },
  { id: 'b', label: 'بلدي', key: norm('بلدي كبير') },
  { id: 'm', label: 'أبيض وسط', key: norm('ابيض وسط') },
  { id: 'p', label: 'أبيض مغلف', key: norm('ابيض مغلف') },
];
const OTHER = 'o'; // مبقاش بيتستخدم: كل صنف بيتباع ليه عمود لوحده
const GRATUITY = ['116'];
const pad = (n: number) => String(n).padStart(2, '0');
const ds = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (day: string, n: number) => { const t = new Date(`${day}T12:00:00`); t.setDate(t.getDate() + n); return ds(t); };
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => r2(n).toLocaleString('en-US');

type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'custom';

export const DistSalesReport: React.FC<{ routes: DistRoute[]; routeSales: RouteSale[]; users?: any[]; onClose: () => void }> = ({ routes, routeSales, users = [], onClose }) => {
  const today = currentBusinessDay();
  const [preset, setPreset] = useState<Preset>('today');
  const [cFrom, setCFrom] = useState(today);
  const [cTo, setCTo] = useState(today);
  const [branch, setBranch] = useState<'' | 'MARG' | 'NOZHA'>('');
  const [basis, setBasis] = useState<'APPROVED' | 'ALL'>('APPROVED');
  const [rate, setRate] = useState<string>(() => { try { return localStorage.getItem('dist_comm_rate') || ''; } catch { return ''; } });
  const [counted, setCounted] = useState<Record<string, boolean>>({}); // الافتراضي: كل الأصناف داخلة في الحصر (الإكرامية 116 بس برّه)
  const [open, setOpen] = useState<string>('');
  const [sharing, setSharing] = useState(false);
  const { companyLogo } = useERP() as any;

  const [from, to] = useMemo((): [string, string] => {
    const t = new Date(`${today}T12:00:00`);
    if (preset === 'today') return [today, today];
    if (preset === 'yesterday') return [shift(today, -1), shift(today, -1)];
    if (preset === 'week') return [shift(today, -6), today];
    if (preset === 'month') return [ds(new Date(t.getFullYear(), t.getMonth(), 1)), today];
    if (preset === 'lastMonth') return [ds(new Date(t.getFullYear(), t.getMonth() - 1, 1)), ds(new Date(t.getFullYear(), t.getMonth(), 0))];
    return cFrom <= cTo ? [cFrom, cTo] : [cTo, cFrom];
  }, [preset, cFrom, cTo, today]);

  const routeById = useMemo(() => new Map(routes.map(r => [r.id, r])), [routes]);

  const [rows, extraCols] = useMemo((): [any[], { id: string; label: string; key: string }[]] => {
    const labels = new Map<string, string>();
    // الحصر باسم المستخدم (صاحب العهدة) مهما كان اسم العهدة أو المنطقة
    const userName = (uname: string) => users.find((u: any) => String(u.username) === uname)?.fullName || '';
    type Acc = { name: string; branch: string; qty: Record<string, number>; pending: number; days: Record<string, Record<string, number>>; invoices: number };
    const map = new Map<string, Acc>();
    for (const s of routeSales) {
      if (s.kind === 'COLLECTION') continue;
      const r = routeById.get(s.routeId);
      if (!r) continue; // بس العهد اللي المستخدم مسموح له يشوفها
      if (branch && r.branchId !== branch) continue;
      const k = businessKey(s);
      if (k < from || k > to) continue;
      const isApproved = s.status === 'APPROVED';
      const uname = String(r.ownerUsername ?? r.createdBy ?? '').trim();
      const name = (uname && userName(uname)) || r.ownerName || r.createdByName || r.distributorName || '—';
      // التجميع بالاسم (مش بكود المستخدم) عشان نفس الشخص ما يتكررش لو عهده اتسجّلت بحسابين أو بصيغ مختلفة
      const id = norm(name);
      let a = map.get(id);
      if (!a) { a = { name, branch: r.branchId, qty: {}, pending: 0, days: {}, invoices: 0 }; map.set(id, a); }
      else if (a.branch !== r.branchId) a.branch = 'BOTH';
      let plates = 0; const perCol: Record<string, number> = {}; const perLabel = new Map<string, string>();
      for (const it of s.items || []) {
        if (GRATUITY.includes(String(it.itemCode ?? '').trim())) continue;
        const q = Number(it.quantity) || 0; if (!q) continue;
        const nk = norm(it.itemName);
        const c = CORE_COLS.find(x => x.key === nk);
        const cid = c ? c.id : `i:${String(it.itemCode ?? '').trim() || nk}`;
        if (!c) perLabel.set(cid, String(it.itemName || it.itemCode || '—'));
        perCol[cid] = (perCol[cid] || 0) + q; plates += q;
      }
      if (!isApproved) { a.pending = r2(a.pending + plates); if (basis === 'APPROVED') continue; }
      a.invoices++;
      perLabel.forEach((lb, id2) => { if (!labels.has(id2)) labels.set(id2, lb); });
      for (const [cid, q] of Object.entries(perCol)) {
        a.qty[cid] = r2((a.qty[cid] || 0) + q);
        const d = (a.days[k] ||= {}); d[cid] = r2((d[cid] || 0) + q);
      }
    }
    const extra = Array.from(labels.entries()).map(([id2, label]) => ({ id: id2, label, key: id2 })).sort((x, y) => x.label.localeCompare(y.label, 'ar'));
    return [Array.from(map.values()).filter(a => a.invoices > 0 || a.pending > 0).sort((x, y) => x.name.localeCompare(y.name, 'ar')), extra];
  }, [routeSales, routeById, from, to, branch, basis, users]);

  // الأعمدة: الخمسة الأساسية دايمًا + أي صنف تاني اتباع في الفترة (كل صنف عمود لوحده)
  const COLS = useMemo(() => [...CORE_COLS, ...extraCols], [extraCols]);
  const isCounted = (c: string) => counted[c] !== false;
  const countedOf = (qty: Record<string, number>) => Object.entries(qty).reduce((t, [c, q]) => t + (isCounted(c) ? q : 0), 0);
  const rateN = parseFloat(rate) || 0;
  const colTotal = (cid: string) => r2(rows.reduce((t, a) => t + (a.qty[cid] || 0), 0));
  const grandCounted = r2(rows.reduce((t, a) => t + countedOf(a.qty), 0));

  const brLabel = (b: string) => b === 'BOTH' ? 'المرج والنزهة' : b === 'NOZHA' ? 'النزهة' : 'المرج';
  const buildPrint = (): DistSalesPrintOptions => ({
    periodLabel: from === to ? from : `من ${from} إلى ${to}`,
    branchLabel: branch === 'MARG' ? 'عهد المرج' : branch === 'NOZHA' ? 'عهد النزهة' : 'كل الفروع',
    basisLabel: basis === 'APPROVED' ? 'المعتمد بس' : 'المعتمد + غير المعتمد',
    countedLabel: COLS.filter(c => isCounted(c.id)).map(c => c.label).join(' + ') || '—',
    rate: rateN,
    colLabels: COLS.map(c => c.label),
    rows: rows.map(a => { const cnt = countedOf(a.qty); return { name: a.name, branch: brLabel(a.branch), cols: COLS.map(c => a.qty[c.id] || 0), other: 0, counted: r2(cnt), commission: r2(cnt * rateN), pending: basis === 'APPROVED' ? a.pending : 0 }; }),
    totals: { cols: COLS.map(c => colTotal(c.id)), other: 0, counted: grandCounted, commission: r2(grandCounted * rateN) },
  });
  const doShare = async () => {
    if (sharing) return; setSharing(true);
    try { await shareDistSalesViaWhatsApp(buildPrint(), getDistSalesPdfFileName(from, to), companyLogo); }
    catch (e: any) { alert('تعذّر تجهيز الكشف: ' + (e?.message || e)); }
    finally { setSharing(false); }
  };

  const PBtn = ({ id, label }: { id: Preset; label: string }) => (
    <button onClick={() => setPreset(id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${preset === id ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-gray-600 border-gray-200'}`}>{label}</button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start md:items-center justify-center p-2 md:p-6 overflow-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-5xl max-h-[95vh] overflow-auto" onClick={e => e.stopPropagation()}>
        <div className="p-4 border-b flex items-center justify-between sticky top-0 bg-white z-10">
          <div>
            <div className="font-bold text-lg text-gray-800">حصر مبيعات الموزعين (عدد الأطباق)</div>
            <div className="text-xs text-gray-500">الحصر باسم المستخدم (صاحب العهدة) · الفترة بأيام العمل (8ص لـ 8ص): من {from} إلى {to}</div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100"><X size={20} /></button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <PBtn id="today" label="اليوم" /><PBtn id="yesterday" label="امبارح" /><PBtn id="week" label="آخر 7 أيام" /><PBtn id="month" label="الشهر ده" /><PBtn id="lastMonth" label="الشهر اللي فات" /><PBtn id="custom" label="فترة محددة" />
            {preset === 'custom' && <>
              <input type="date" value={cFrom} onChange={e => e.target.value && setCFrom(e.target.value)} className="border rounded-lg px-2 py-1.5 text-sm" />
              <span className="text-xs">إلى</span>
              <input type="date" value={cTo} onChange={e => e.target.value && setCTo(e.target.value)} className="border rounded-lg px-2 py-1.5 text-sm" />
            </>}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <select value={branch} onChange={e => setBranch(e.target.value as any)} className="border rounded-lg px-2 py-1.5 bg-white font-bold"><option value="">كل الفروع</option><option value="MARG">عهد المرج</option><option value="NOZHA">عهد النزهة</option></select>
            <select value={basis} onChange={e => setBasis(e.target.value as any)} className="border rounded-lg px-2 py-1.5 bg-white font-bold"><option value="APPROVED">المعتمد بس (للعمولة)</option><option value="ALL">المعتمد + غير المعتمد</option></select>
            <label className="flex items-center gap-2 font-bold">سعر عمولة الطبق (ج)<input type="number" min={0} step="any" value={rate} onChange={e => { setRate(e.target.value); try { localStorage.setItem('dist_comm_rate', e.target.value); } catch { /* ignore */ } }} className="w-24 border rounded-lg px-2 py-1.5 font-normal" placeholder="0" /></label>
            <span className="mr-auto flex gap-2">
              <button onClick={() => printDistSales(buildPrint(), companyLogo)} disabled={!rows.length} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border bg-white font-bold disabled:opacity-40"><Printer size={14} />طباعة كشف</button>
              <button onClick={doShare} disabled={!rows.length || sharing} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white font-bold disabled:opacity-40"><MessageCircle size={14} />{sharing ? 'جاري التجهيز...' : 'إرسال واتساب'}</button>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs bg-gray-50 border rounded-lg p-2">
            <span className="font-bold text-gray-600">الأصناف اللي تدخل في العمولة:</span>
            {COLS.map(c => (
              <label key={c.id} className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={isCounted(c.id)} onChange={e => setCounted(m => ({ ...m, [c.id]: e.target.checked }))} />{c.label}</label>
            ))}
          </div>

          <div className="overflow-x-auto border rounded-xl">
            <table className="w-full text-right text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="p-2.5">الموزع</th>
                  {COLS.map(c => <th key={c.id} className="p-2.5 text-center">{c.label}</th>)}
                  <th className="p-2.5 text-center bg-emerald-50 text-emerald-800">أطباق محسوبة</th>
                  <th className="p-2.5 text-center bg-amber-50 text-amber-800">العمولة (ج)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.length === 0 && <tr><td colSpan={COLS.length + 3} className="p-8 text-center text-gray-400 font-bold">مفيش مبيعات للموزعين في الفترة دي.</td></tr>}
                {rows.map(a => {
                  const id = norm(a.name); const cnt = countedOf(a.qty); const isOpen = open === id;
                  const dayKeys = Object.keys(a.days).sort().reverse();
                  return (
                    <React.Fragment key={id}>
                      <tr className="hover:bg-gray-50 cursor-pointer" onClick={() => setOpen(isOpen ? '' : id)}>
                        <td className="p-2.5 font-bold whitespace-nowrap">{isOpen ? <ChevronUp size={14} className="inline ml-1" /> : <ChevronDown size={14} className="inline ml-1" />}{a.name} <span className="text-[11px] text-gray-400 font-normal">· {a.branch === 'BOTH' ? 'المرج والنزهة' : a.branch === 'NOZHA' ? 'النزهة' : 'المرج'}</span>{a.pending > 0 && basis === 'APPROVED' && <span className="block text-[11px] text-amber-600 font-normal">+ {fmt(a.pending)} طبق لسه غير معتمد (مش محسوب)</span>}</td>
                        {COLS.map(c => <td key={c.id} className="p-2.5 text-center">{a.qty[c.id] ? fmt(a.qty[c.id]) : '—'}</td>)}
                        <td className="p-2.5 text-center font-bold text-emerald-800 bg-emerald-50/50">{fmt(cnt)}</td>
                        <td className="p-2.5 text-center font-bold text-amber-800 bg-amber-50/50">{rateN ? fmt(cnt * rateN) : '—'}</td>
                      </tr>
                      {isOpen && dayKeys.map(k => {
                        const d: Record<string, number> = a.days[k]; const dc = Object.entries(d).reduce((t, [c, q]) => t + (isCounted(c) ? q : 0), 0);
                        return (
                          <tr key={k} className="bg-gray-50/70 text-xs text-gray-600">
                            <td className="p-2 pr-8">{k}</td>
                            {COLS.map(c => <td key={c.id} className="p-2 text-center">{d[c.id] ? fmt(d[c.id]) : '—'}</td>)}
                            <td className="p-2 text-center font-bold">{fmt(dc)}</td>
                            <td className="p-2 text-center">{rateN ? fmt(dc * rateN) : '—'}</td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
              {rows.length > 0 && (
                <tfoot className="bg-yellow-50 font-bold">
                  <tr>
                    <td className="p-2.5">الإجمالي</td>
                    {COLS.map(c => <td key={c.id} className="p-2.5 text-center">{fmt(colTotal(c.id))}</td>)}
                    <td className="p-2.5 text-center text-emerald-800">{fmt(grandCounted)}</td>
                    <td className="p-2.5 text-center text-amber-800">{rateN ? fmt(grandCounted * rateN) : '—'}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="text-[11px] text-gray-500">الأطباق من فواتير العهدة (بدون الإكرامية كود 116). دوس على اسم الموزع يفتح التفصيل بالأيام. التقرير للعرض بس ومفيش أي رصيد أو خزنة بتتأثر.</p>
        </div>
      </div>
    </div>
  );
};
