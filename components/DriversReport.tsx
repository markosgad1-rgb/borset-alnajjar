import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Truck } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { isWholesale } from '../utils/customerType';
import { businessKey, currentBusinessDay, buildInvoiceTsMap, withInvoiceTs } from '../utils/businessDay';

// حصر الموزعين والسواقين (للعرض فقط: مفيش أي حساب أو رصيد بيتغير)
//  - عهدة الموزعين: بالطبق (من مبيعات العهد المعتمدة)
//  - فواتير قطاعي بمندوب: بالطبق
//  - فواتير جملة بسواق: بالنقلة (كل فاتورة = نقلة)
const norm = (s: any) => String(s ?? '').toLowerCase().replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, '');
const GRATUITY = ['116'];
const pad = (n: number) => String(n).padStart(2, '0');
const ds = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (day: string, n: number) => { const t = new Date(`${day}T12:00:00`); t.setDate(t.getDate() + n); return ds(t); };
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => r2(n).toLocaleString('en-US');
type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'custom';

const platesOf = (items: any[]) => (items || []).reduce((t, it) => GRATUITY.includes(String(it.itemCode ?? '').trim()) ? t : t + (Number(it.quantity) || 0), 0);

export const DriversReport: React.FC = () => {
  const erp = useERP() as any;
  const { invoices = [], routes = [], routeSales = [], users = [], treasury = [], customers = [] } = erp;
  const today = currentBusinessDay();
  const [preset, setPreset] = useState<Preset>('today');
  const [cFrom, setCFrom] = useState(today);
  const [cTo, setCTo] = useState(today);
  const [branch, setBranch] = useState<'' | 'MARG' | 'NOZHA'>('');
  const [basis, setBasis] = useState<'APPROVED' | 'ALL'>('APPROVED');
  const [plateRate, setPlateRate] = useState<string>(() => { try { return localStorage.getItem('dist_comm_rate') || ''; } catch { return ''; } });
  const [tripRate, setTripRate] = useState<string>(() => { try { return localStorage.getItem('dist_trip_rate') || ''; } catch { return ''; } });
  const [open, setOpen] = useState('');
  const setPR = (v: string) => { setPlateRate(v); try { localStorage.setItem('dist_comm_rate', v); } catch { /* */ } };
  const setTR = (v: string) => { setTripRate(v); try { localStorage.setItem('dist_trip_rate', v); } catch { /* */ } };

  const [from, to] = useMemo((): [string, string] => {
    const t = new Date(`${today}T12:00:00`);
    if (preset === 'today') return [today, today];
    if (preset === 'yesterday') return [shift(today, -1), shift(today, -1)];
    if (preset === 'week') return [shift(today, -6), today];
    if (preset === 'month') return [ds(new Date(t.getFullYear(), t.getMonth(), 1)), today];
    if (preset === 'lastMonth') return [ds(new Date(t.getFullYear(), t.getMonth() - 1, 1)), ds(new Date(t.getFullYear(), t.getMonth(), 0))];
    return cFrom <= cTo ? [cFrom, cTo] : [cTo, cFrom];
  }, [preset, cFrom, cTo, today]);

  const invTsMap = useMemo(() => buildInvoiceTsMap(treasury || []), [treasury]);
  const custByCode = useMemo(() => new Map((customers as any[]).map(c => [c.code, c])), [customers]);

  const rows = useMemo(() => {
    type Det = { date: string; ref: string; who: string; kind: string; qty: number; amount?: number };
    type Acc = { name: string; routePlates: number; routePending: number; platePlates: number; plateInvoices: number; trips: number; tripPlates: number; tripValue: number; det: Det[] };
    const map = new Map<string, Acc>();
    const get = (name: string): Acc => {
      const id = norm(name);
      let a = map.get(id);
      if (!a) { a = { name, routePlates: 0, routePending: 0, platePlates: 0, plateInvoices: 0, trips: 0, tripPlates: 0, tripValue: 0, det: [] }; map.set(id, a); }
      return a;
    };
    const userName = (uname: string) => (users as any[]).find(u => String(u.username) === uname)?.fullName || '';
    const routeById = new Map((routes as any[]).map(r => [r.id, r]));
    // 1) عهدة الموزعين
    for (const s of routeSales as any[]) {
      if (s.kind === 'COLLECTION') continue;
      const r: any = routeById.get(s.routeId); if (!r) continue;
      if (branch && r.branchId !== branch) continue;
      const k = businessKey(s); if (k < from || k > to) continue;
      const uname = String(r.ownerUsername ?? r.createdBy ?? '').trim();
      const name = (uname && userName(uname)) || r.ownerName || r.createdByName || r.distributorName || '—';
      const plates = platesOf(s.items);
      const a = get(name);
      if (s.status !== 'APPROVED') { a.routePending = r2(a.routePending + plates); if (basis === 'APPROVED') continue; }
      a.routePlates = r2(a.routePlates + plates);
      a.det.push({ date: k, ref: String(s.invoiceId || s.id || ''), who: String(s.customerName || r.distributorName || ''), kind: 'عهدة', qty: plates });
    }
    // 2) فواتير بسواق/مندوب (من غير فواتير العهد عشان ما تتحسبش مرتين)
    for (const inv of invoices as any[]) {
      if (inv.isDeleted || !inv.driverName || inv.routeId) continue;
      if (branch && (inv.branchId || 'MARG') !== branch) continue;
      const k = businessKey(withInvoiceTs(inv, invTsMap)); if (k < from || k > to) continue;
      const plates = platesOf(inv.items);
      const a = get(inv.driverName);
      const cu: any = custByCode.get(inv.customerCode);
      const kind = inv.driverKind || (cu && isWholesale(cu) ? 'TRIP' : 'PLATE');
      if (kind === 'TRIP') {
        a.trips += 1; a.tripPlates = r2(a.tripPlates + plates); a.tripValue = r2(a.tripValue + (Number(inv.total) || 0));
        a.det.push({ date: k, ref: String(inv.id), who: String(inv.customerName || ''), kind: 'نقلة (جملة)', qty: plates, amount: Number(inv.total) || 0 });
      } else {
        a.platePlates = r2(a.platePlates + plates); a.plateInvoices += 1;
        a.det.push({ date: k, ref: String(inv.id), who: String(inv.customerName || ''), kind: 'قطاعي', qty: plates, amount: Number(inv.total) || 0 });
      }
    }
    return Array.from(map.values()).filter(a => a.routePlates || a.routePending || a.platePlates || a.trips)
      .map(a => ({ ...a, det: a.det.sort((x, y) => y.date.localeCompare(x.date)) }))
      .sort((x, y) => x.name.localeCompare(y.name, 'ar'));
  }, [routes, routeSales, invoices, users, customers, from, to, branch, basis, invTsMap, custByCode]);

  // فحص: كام فاتورة في النظام كله عليها سواق/مندوب (عشان لو الحصر فاضي نعرف السبب)
  const driverInvs = useMemo(() => (invoices as any[]).filter(i => !i.isDeleted && i.driverName && !i.routeId), [invoices]);
  const lastDriverInv: any = useMemo(() => driverInvs.slice().sort((x: any, y: any) => (Number(y.timestamp) || 0) - (Number(x.timestamp) || 0) || String(y.id).localeCompare(String(x.id)))[0], [driverInvs]);
  const pr = parseFloat(plateRate) || 0;
  const tr = parseFloat(tripRate) || 0;
  const plateTotal = (a: any) => r2(a.routePlates + a.platePlates);
  const due = (a: any) => r2(plateTotal(a) * pr + a.trips * tr);
  const T = rows.reduce((t, a) => ({ rp: t.rp + a.routePlates, pp: t.pp + a.platePlates, tr: t.tr + a.trips, tp: t.tp + a.tripPlates, tv: t.tv + a.tripValue, due: t.due + due(a) }), { rp: 0, pp: 0, tr: 0, tp: 0, tv: 0, due: 0 });

  const PBtn = ({ id, label }: { id: Preset; label: string }) => (
    <button type="button" onClick={() => setPreset(id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${preset === id ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-gray-600 border-gray-200'}`}>{label}</button>
  );

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 space-y-3">
      <div className="flex items-center gap-2 text-gray-800 font-bold"><Truck size={18} /> حصر الموزعين والسواقين</div>
      <div className="text-xs text-gray-500">عهدة الموزعين وقطاعي الفواتير بالطبق، وفواتير الجملة بالنقلة (كل فاتورة = نقلة). الفترة بأيام العمل (8ص لـ 8ص): من {from} إلى {to}</div>
      <div className="flex flex-wrap items-center gap-2">
        <PBtn id="today" label="اليوم" /><PBtn id="yesterday" label="امبارح" /><PBtn id="week" label="آخر 7 أيام" /><PBtn id="month" label="الشهر ده" /><PBtn id="lastMonth" label="الشهر اللي فات" /><PBtn id="custom" label="فترة محددة" />
        {preset === 'custom' && <>
          <input type="date" value={cFrom} onChange={e => setCFrom(e.target.value)} className="border rounded-lg p-1.5 text-xs" />
          <span className="text-xs text-gray-500">إلى</span>
          <input type="date" value={cTo} onChange={e => setCTo(e.target.value)} className="border rounded-lg p-1.5 text-xs" />
        </>}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <select value={branch} onChange={e => setBranch(e.target.value as any)} className="border rounded-lg p-1.5 font-bold bg-white"><option value="">كل الفروع</option><option value="MARG">المرج</option><option value="NOZHA">النزهة</option></select>
        <select value={basis} onChange={e => setBasis(e.target.value as any)} className="border rounded-lg p-1.5 font-bold bg-white"><option value="APPROVED">عهد: المعتمد بس</option><option value="ALL">عهد: المعتمد + غير المعتمد</option></select>
        <label className="flex items-center gap-1.5 font-bold text-gray-700">سعر الطبق (ج): <input inputMode="decimal" dir="ltr" value={plateRate} onChange={e => setPR(e.target.value)} className="w-20 border rounded-lg p-1.5 font-mono" placeholder="0" /></label>
        <label className="flex items-center gap-1.5 font-bold text-gray-700">سعر النقلة (ج): <input inputMode="decimal" dir="ltr" value={tripRate} onChange={e => setTR(e.target.value)} className="w-20 border rounded-lg p-1.5 font-mono" placeholder="0" /></label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs sm:text-sm">
          <thead className="bg-gray-50 text-gray-700">
            <tr>
              <th className="p-2.5">الاسم</th>
              <th className="p-2.5">أطباق العهدة</th>
              <th className="p-2.5">أطباق قطاعي (فواتير)</th>
              <th className="p-2.5">إجمالي الأطباق</th>
              <th className="p-2.5">نقلات الجملة</th>
              <th className="p-2.5">أطباق النقلات</th>
              <th className="p-2.5">قيمة فواتير النقلات</th>
              {(pr > 0 || tr > 0) && <th className="p-2.5 text-emerald-700">المستحق</th>}
              <th className="p-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && <tr><td colSpan={9} className="p-8 text-center text-gray-400">مفيش حصر في الفترة دي</td></tr>}
            {rows.map(a => {
              const id = norm(a.name); const isOpen = open === id;
              return (
                <React.Fragment key={id}>
                  <tr className="hover:bg-gray-50 cursor-pointer" onClick={() => setOpen(isOpen ? '' : id)}>
                    <td className="p-2.5 font-bold text-gray-800">{a.name}{basis === 'APPROVED' && a.routePending > 0 && <span className="mr-2 text-[10px] text-amber-700 font-bold">({fmt(a.routePending)} طبق عهدة لسه ما اتعتمدش)</span>}</td>
                    <td className="p-2.5 font-mono">{fmt(a.routePlates)}</td>
                    <td className="p-2.5 font-mono">{fmt(a.platePlates)}</td>
                    <td className="p-2.5 font-mono font-black text-emerald-800">{fmt(plateTotal(a))}</td>
                    <td className="p-2.5 font-mono font-black text-blue-800">{a.trips}</td>
                    <td className="p-2.5 font-mono">{fmt(a.tripPlates)}</td>
                    <td className="p-2.5 font-mono">{fmt(a.tripValue)}</td>
                    {(pr > 0 || tr > 0) && <td className="p-2.5 font-mono font-black text-emerald-700">{fmt(due(a))}</td>}
                    <td className="p-2.5 text-gray-400">{isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</td>
                  </tr>
                  {isOpen && (
                    <tr><td colSpan={9} className="p-0 bg-gray-50">
                      <div className="p-3 space-y-1 max-h-72 overflow-auto">
                        {a.det.map((d: any, i: number) => (
                          <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs bg-white border rounded-lg px-3 py-1.5">
                            <span className="font-mono text-gray-500">{d.date}</span>
                            <span className="font-mono font-bold text-gray-700">{d.ref}</span>
                            <span className="text-gray-700 flex-1 min-w-[8rem]">{d.who}</span>
                            <span className={`font-bold ${d.kind.startsWith('نقلة') ? 'text-blue-700' : d.kind === 'عهدة' ? 'text-amber-700' : 'text-emerald-700'}`}>{d.kind}</span>
                            <span className="font-mono">{fmt(d.qty)} طبق</span>
                            {d.amount !== undefined && <span className="font-mono text-gray-500">{fmt(d.amount)} ج</span>}
                          </div>
                        ))}
                      </div>
                    </td></tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="bg-emerald-50 font-black text-gray-800">
              <tr>
                <td className="p-2.5">الإجمالي</td>
                <td className="p-2.5 font-mono">{fmt(T.rp)}</td>
                <td className="p-2.5 font-mono">{fmt(T.pp)}</td>
                <td className="p-2.5 font-mono">{fmt(T.rp + T.pp)}</td>
                <td className="p-2.5 font-mono">{T.tr}</td>
                <td className="p-2.5 font-mono">{fmt(T.tp)}</td>
                <td className="p-2.5 font-mono">{fmt(T.tv)}</td>
                {(pr > 0 || tr > 0) && <td className="p-2.5 font-mono text-emerald-700">{fmt(T.due)}</td>}
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <div className="text-[11px] text-gray-600 bg-gray-50 border rounded-lg p-2">{driverInvs.length === 0 ? 'لسه مفيش ولا فاتورة متسجّل عليها سواق/مندوب في النظام.' : `فواتير عليها سواق/مندوب في النظام كله: ${driverInvs.length} — آخر واحدة ${lastDriverInv?.id} (${lastDriverInv?.date} ${lastDriverInv?.time || ''}) باسم ${lastDriverInv?.driverName}.`}</div>
      <div className="text-[11px] text-gray-500">الفواتير اللي طلعت من عهدة موزع ما بتتحسبش تاني في حصر السواقين (بتتحسب في العهدة بس). الأطباق ما بتشملش الإكرامية (116). الاسم الواحد بيتجمع حتى لو اتسجل في العهدة وفي الفواتير بنفس الكتابة.</div>
    </div>
  );
};
