import React, { useMemo, useState } from 'react';
import { X, Building, Wallet } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { entryMs, inBusinessRange, currentBusinessDayStartMs } from '../utils/businessDay';
import { buildRouteLookup, groupRouteRows } from '../utils/routeGroups';

const PM: Record<string, string> = {
  CASH: 'خزنة كاش', BANK_AHLY: 'البنك الأهلي', BANK_MISR: 'بنك مصر', VF_CASH_AYMAN: 'فودافون أيمن',
  VF_CASH_KYRILLOS: 'فودافون كيرلس', INSTA_AYMAN: 'انستا أيمن', INSTA_KYRILLOS: 'انستا كيرلس'
};
const fmt = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
const creationMs = (t: any): number => {
  if (typeof t.timestamp === 'number' && t.timestamp > 1.4e12 && t.timestamp < 4e12) return t.timestamp;
  const m = String(t.id || '').match(/(\d{13})(?!\d)/);
  if (m && Number(m[1]) > 1.4e12 && Number(m[1]) < 4e12) return Number(m[1]);
  if (t.createdAt) { const p = Date.parse(t.createdAt); if (!isNaN(p)) return p; }
  return entryMs(t);
};

export const SubTreasuryPanel: React.FC<{ onClose: () => void; onCloseDay?: () => void; subKey?: string; title?: string }> = ({ onClose, onCloseDay, subKey = 'WS', title = 'الخزنة الفرعية للمرج' }) => {
  const { treasury, routes: __rts, routeSales: __rss } = useERP() as any;
  const subTxs = useMemo(() => (treasury as any[]).filter(t => (t.subId || '') === subKey), [treasury, subKey]);

  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pmFilter, setPmFilter] = useState<'ALL' | string>('ALL');
  const [op, setOp] = useState<'ALL' | 'IN' | 'OUT'>('ALL');
  const [sinceClose, setSinceClose] = useState(true);
  const [groupR, setGroupR] = useState(true);
  const [openG, setOpenG] = useState<Set<string>>(new Set());
  const routeLk = useMemo(() => buildRouteLookup(__rts, __rss), [__rts, __rss]);

  const balances = useMemo(() => {
    const m: Record<string, number> = {};
    subTxs.forEach(t => { const k = t.paymentMethod || 'CASH'; m[k] = (m[k] || 0) + (Number(t.credit) || 0) - (Number(t.debit) || 0); });
    return m;
  }, [subTxs]);
  const total = Object.values(balances).reduce((a, b) => a + b, 0);

  // آخر إقفال للخزنة الفرعية لكل حساب (للعرض فقط)
  const cuts = useMemo(() => {
    const c: Record<string, { ms: number; groupId: any }> = {};
    subTxs.forEach(t => {
      if (t.source !== 'DAY_CLOSE') return;
      const k = t.paymentMethod || 'CASH'; const ms = creationMs(t);
      if (!c[k] || ms > c[k].ms) c[k] = { ms, groupId: t.groupId };
    });
    return c;
  }, [subTxs]);
  const hasCuts = Object.keys(cuts).length > 0;
  const filtering = !!(search.trim() || from || to || op !== 'ALL');
  const useCut = sinceClose && !filtering;

  const isIn = (t: any) => Number(t.credit) > 0;
  const dayStartMs = useMemo(() => currentBusinessDayStartMs(), []);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = subTxs.filter(t => {
      if (pmFilter !== 'ALL' && (t.paymentMethod || 'CASH') !== pmFilter) return false;
      if (!inBusinessRange(t, from, to)) return false;
      if (op === 'IN' && !isIn(t)) return false;
      if (op === 'OUT' && isIn(t)) return false;
      if (q && !`${t.description || ''} ${t.invoiceNumber || ''} ${t.credit || ''} ${t.debit || ''}`.toLowerCase().includes(q)) return false;
      if (useCut) {
        // العرض الافتراضي: يوم العمل الحالي (من 8 ص) أو من آخر إقفال لو حصل النهاردة — للعرض فقط
        const cut = cuts[t.paymentMethod || 'CASH'];
        if (cut && t.source === 'DAY_CLOSE') return false;
        if (cut && cut.ms >= dayStartMs && t.source === 'DAY_OPEN' && t.groupId === cut.groupId) return true;
        return creationMs(t) >= Math.max(dayStartMs, cut ? cut.ms : 0);
      }
      return true;
    });
    return list.sort((a, b) => creationMs(b) - creationMs(a));
  }, [subTxs, search, from, to, pmFilter, op, useCut, cuts]);

  const totals = useMemo(() => {
    let inc = 0, out = 0;
    rows.forEach(t => {
      if (t.source === 'DAY_CLOSE' || t.source === 'DAY_OPEN') return;
      inc += Number(t.credit) || 0; out += Number(t.debit) || 0;
    });
    return { inc, out };
  }, [rows]);

  const grouped = useMemo(() => groupRouteRows(rows as any[], routeLk, groupR), [rows, routeLk, groupR]);

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-5xl my-4" onClick={e => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-2 p-4 border-b">
          <Building size={20} className="text-teal-600" />
          <h3 className="font-black text-lg">{title}</h3>
          <span className="text-sm font-mono font-black text-teal-800 bg-teal-50 border border-teal-200 rounded-full px-3 py-0.5" dir="ltr">{fmt(total)} ج.م</span>
          {onCloseDay && <button type="button" onClick={onCloseDay} className="mr-auto flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-amber-500 text-white"><Wallet size={14} />إقفال الخزنة الفرعية</button>}
          <button onClick={onClose} className={`${onCloseDay ? '' : 'mr-auto'} p-1.5 rounded-lg hover:bg-gray-100`}><X size={18} /></button>
        </div>

        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {Object.keys(PM).map(k => (
              <button key={k} type="button" onClick={() => setPmFilter(pmFilter === k ? 'ALL' : k)}
                className={`text-right rounded-xl border p-2.5 ${pmFilter === k ? 'border-teal-500 bg-teal-50' : 'bg-white'}`}>
                <div className="text-[11px] text-gray-500 font-bold">{PM[k]}</div>
                <div className={`font-mono font-black text-sm ${(balances[k] || 0) < 0 ? 'text-red-600' : 'text-gray-800'}`} dir="ltr">{fmt(balances[k] || 0)}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 items-end">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث (اسم / بيان / رقم فاتورة / مبلغ)" className="flex-1 min-w-[180px] border rounded-lg px-3 py-2 text-sm" />
            <label className="text-xs text-gray-500">من <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="border rounded-lg px-2 py-1.5 text-sm block" /></label>
            <label className="text-xs text-gray-500">إلى <input type="date" value={to} onChange={e => setTo(e.target.value)} className="border rounded-lg px-2 py-1.5 text-sm block" /></label>
            <select value={op} onChange={e => setOp(e.target.value as any)} className="border rounded-lg px-2 py-2 text-sm">
              <option value="ALL">كل العمليات</option><option value="IN">وارد</option><option value="OUT">صادر</option>
            </select>
            {(search || from || to || op !== 'ALL' || pmFilter !== 'ALL') && <button type="button" onClick={() => { setSearch(''); setFrom(''); setTo(''); setOp('ALL'); setPmFilter('ALL'); }} className="text-xs font-bold px-3 py-2 rounded-lg bg-gray-100">مسح الفلاتر</button>}
          </div>

          {useCut && (
            <div className="text-xs bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-900">
              السجل معروض ليوم العمل الحالي فقط (من 8 ص)، أو من آخر إقفال لو حصل النهاردة. الحركات الأقدم مخفية من العرض بس والأرصدة مش متأثرة. لعرض أيام تانية اختر من/إلى تاريخ.
              <button type="button" onClick={() => setSinceClose(false)} className="font-bold underline mr-2">عرض كل السجل</button>
            </div>
          )}
          {!useCut && !filtering && (
            <div className="text-xs"><button type="button" onClick={() => setSinceClose(true)} className="font-bold underline text-teal-700">الرجوع لعرض اليوم الحالي</button></div>
          )}

          <div className="flex items-center"><label className="flex items-center gap-1.5 text-xs font-bold text-gray-700 cursor-pointer"><input type="checkbox" checked={groupR} onChange={e => setGroupR(e.target.checked)} /> تجميع عمليات عهد الموزعين في سطر واحد (اضغط على السطر للتفاصيل)</label></div>
          <div className="flex flex-wrap gap-3 text-xs font-bold">
            <span className="text-gray-600">المعروض: {rows.length} حركة</span>
            <span className="text-emerald-700">إجمالي الوارد: {fmt(totals.inc)} ج.م</span>
            <span className="text-red-600">إجمالي الصادر: {fmt(totals.out)} ج.م</span>
          </div>

          <div className="overflow-x-auto border rounded-xl">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs"><tr>
                <th className="p-2 text-right">التاريخ</th><th className="p-2 text-right">الحساب</th><th className="p-2 text-right">البيان</th>
                <th className="p-2">دائن (وارد)</th><th className="p-2">مدين (صادر)</th>
              </tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-gray-400">مفيش حركات في {title}</td></tr>}
                {grouped.map(row => {
                  const renderRow = (t: any, nested: boolean, rn?: string) => {
                  const ms = creationMs(t);
                  return (
                    <tr key={t.id} className={`border-t align-top ${nested ? 'bg-amber-100 border-r-[10px] border-r-amber-500' : ''}`}>
                      <td className="p-2 font-mono text-xs whitespace-nowrap">{String(t.date || '').slice(0, 10)}<div className="text-[10px] text-gray-400">{ms ? new Date(ms).toLocaleTimeString('en-GB') : ''}</div></td>
                      <td className="p-2 text-xs whitespace-nowrap"><span className="bg-gray-100 rounded-full px-2 py-0.5">{PM[t.paymentMethod || 'CASH'] || t.paymentMethod}</span></td>
                      <td className="p-2 text-xs">{nested && <span className="bg-amber-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded ml-1">ضمن عهدة {rn}</span>}{t.description}</td>
                      <td className="p-2 text-center font-mono font-bold text-emerald-700">{Number(t.credit) > 0 ? fmt(t.credit) : '-'}</td>
                      <td className="p-2 text-center font-mono font-bold text-red-600">{Number(t.debit) > 0 ? fmt(t.debit) : '-'}</td>
                    </tr>
                  );
                  };
                  if (row.kind === 'row') return renderRow(row.t, false);
                  const open = openG.has(row.key); const rn = row.route?.distributorName || '';
                  const toggle = () => setOpenG(prev => { const n = new Set(prev); if (n.has(row.key)) n.delete(row.key); else n.add(row.key); return n; });
                  const t0 = row.first; const ms0 = creationMs(t0);
                  return (
                    <React.Fragment key={'g_' + row.key}>
                      <tr className="border-t align-top bg-amber-50 hover:bg-amber-100 cursor-pointer" onClick={toggle}>
                        <td className="p-2 font-mono text-xs whitespace-nowrap">{String(t0.date || '').slice(0, 10)}<div className="text-[10px] text-gray-400">{ms0 ? new Date(ms0).toLocaleTimeString('en-GB') : ''}</div></td>
                        <td className="p-2 text-xs whitespace-nowrap"><span className="bg-gray-100 rounded-full px-2 py-0.5">{PM[t0.paymentMethod || 'CASH'] || t0.paymentMethod}</span></td>
                        <td className="p-2 text-xs font-bold"><span className="bg-amber-200 text-amber-900 text-[10px] font-black px-1.5 py-0.5 rounded border border-amber-300 ml-1">عهدة</span>{rn} — {row.members.length} عملية <span className="text-[11px] text-amber-800 mr-1">{open ? '▲ إخفاء التفاصيل' : '▼ اضغط للتفاصيل'}</span></td>
                        <td className="p-2 text-center font-mono font-black text-emerald-700">{row.credit > 0 ? fmt(row.credit) : '-'}</td>
                        <td className="p-2 text-center font-mono font-black text-red-600">{row.debit > 0 ? fmt(row.debit) : '-'}</td>
                      </tr>
                      {open && row.members.map((m: any) => renderRow(m, true, rn))}
                      {open && <tr className="bg-amber-200"><td colSpan={3} className="p-1.5 text-xs font-black text-amber-900 border-r-[10px] border-r-amber-500">▲ نهاية عهدة {rn} ({row.members.length} عملية)</td><td className="p-1.5 text-center font-mono font-black text-emerald-800">{row.credit > 0 ? fmt(row.credit) : '-'}</td><td className="p-1.5 text-center font-mono font-black text-red-700">{row.debit > 0 ? fmt(row.debit) : '-'}</td></tr>}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
