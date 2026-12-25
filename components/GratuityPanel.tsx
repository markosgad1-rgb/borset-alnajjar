import React, { useMemo, useState } from 'react';
import { X, HandCoins, Trash2 } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { gratuitySummary, gratuityDaily, GBranch } from '../utils/gratuity';
import { entryMs, currentBusinessDay } from '../utils/businessDay';
import { logOp } from '../utils/auditLog';

const fmt = (n: number) => (Number(n) || 0).toLocaleString('en-US');
const BR: Record<GBranch, string> = { MARG: 'المرج', NOZHA: 'النزهة' };

export const GratuityPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { invoices, treasury, gratuityStart, resetGratuity, addTreasuryTransaction } = useERP() as any;
  const sum = useMemo(() => gratuitySummary(invoices, treasury, gratuityStart || {}), [invoices, treasury, gratuityStart]);
  const total = { collected: sum.MARG.collected + sum.NOZHA.collected, paid: sum.MARG.paid + sum.NOZHA.paid, remaining: sum.MARG.remaining + sum.NOZHA.remaining };

  const today = currentBusinessDay();
  const [from, setFrom] = useState(today.slice(0, 7) + '-01');
  const [to, setTo] = useState(today);
  const daily = useMemo(() => gratuityDaily(invoices, from, to), [invoices, from, to]);
  const shiftDay = (k: string, n: number) => { const [y, m, d] = k.split('-').map(Number); const dt = new Date(y, m - 1, d + n); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
  const monthStart = (k: string, back = 0) => { const [y, m] = k.split('-').map(Number); const dt = new Date(y, m - 1 - back, 1); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-01`; };
  const monthEnd = (k: string, back = 0) => { const [y, m] = k.split('-').map(Number); const dt = new Date(y, m - back, 0); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
  const preset = (a: string, b: string) => { setFrom(a); setTo(b); };

  const [payBranch, setPayBranch] = useState<GBranch>('MARG');
  const [payAmt, setPayAmt] = useState('');
  const [payNote, setPayNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetScope, setResetScope] = useState<'ALL' | GBranch>('ALL');
  const [fromDate, setFromDate] = useState('');
  const noReset = !gratuityStart || (!gratuityStart.MARG && !gratuityStart.NOZHA);

  const payouts = useMemo(() => (treasury as any[]).filter(t => t.source === 'GRATUITY')
    .sort((a, b) => entryMs(b) - entryMs(a)).slice(0, 30), [treasury]);

  const doPay = async () => {
    const amt = Math.round((parseFloat(payAmt.replace(/,/g, '')) || 0) * 100) / 100;
    if (!(amt > 0)) { alert('اكتب مبلغ الصرف.'); return; }
    if (amt > sum[payBranch].remaining + 0.001 && !window.confirm(`المبلغ (${fmt(amt)}) أكبر من رصيد إكرامية ${BR[payBranch]} (${fmt(sum[payBranch].remaining)}). تكمل؟`)) return;
    if (!window.confirm(`صرف ${fmt(amt)} ج.م إكرامية عمال من خزينة ${BR[payBranch]}؟ هيتخصم من الخزنة في جرد النهارده.`)) return;
    setBusy(true);
    try {
      const d = new Date();
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      await addTreasuryTransaction({
        id: `T_GRAT_${d.getTime()}`, branchId: payBranch, date, credit: 0, debit: amt, paymentMethod: 'CASH',
        description: `صرف إكرامية عمال${payNote.trim() ? ` - ${payNote.trim()}` : ''}`, source: 'GRATUITY', type: 'EXPENSE', amount: amt,
      });
      logOp('create', `صرف إكرامية عمال ${fmt(amt)} (${BR[payBranch]})`, [`المبلغ: ${fmt(amt)}`, `الفرع: ${BR[payBranch]}`, ...(payNote.trim() ? [`ملاحظات: ${payNote.trim()}`] : [])]);
      setPayAmt(''); setPayNote('');
    } finally { setBusy(false); }
  };

  // تصفير رصيد إكرامية الفرع المختار من غير أي خصم من الخزنة (بيبدأ العدّ من دلوقتي)
  const doZero = async () => {
    const r = sum[payBranch].remaining;
    if (!window.confirm(`تصفير رصيد إكرامية ${BR[payBranch]} (الحالي ${fmt(r)} ج.م)؟\nمفيش أي مبلغ هيتخصم من الخزنة، ومفيش فواتير ولا حركات هتتمسح. العدّ هيبدأ من دلوقتي.`)) return;
    setBusy(true);
    try {
      await resetGratuity(payBranch, undefined);
    } finally { setBusy(false); }
  };

  const doReset = async () => {
    const label = resetScope === 'ALL' ? 'الفرعين' : BR[resetScope];
    let fromMs: number | undefined;
    if (fromDate) { const [y, m, d] = fromDate.split('-').map(Number); fromMs = new Date(y, m - 1, d, 8, 0, 0).getTime(); }
    if (!window.confirm(`ابدأ عدّ رصيد الإكرامية (${label}) ${fromDate ? `من يوم ${fromDate} الساعة 8 ص` : 'من دلوقتي'}؟\nمفيش فواتير ولا حركات خزنة هتتمسح.`)) return;
    await resetGratuity(resetScope, fromMs);
    setFromDate('');
  };

  const Card = ({ b }: { b: GBranch }) => (
    <div className={`rounded-xl border p-3 ${b === 'MARG' ? 'bg-blue-50 border-blue-200' : 'bg-purple-50 border-purple-200'}`}>
      <div className="text-xs font-bold mb-1">{BR[b]}</div>
      <div className="text-2xl font-black font-mono" dir="ltr">{fmt(sum[b].remaining)}</div>
      <div className="text-[11px] text-gray-600 mt-1">اتجمع {fmt(sum[b].collected)} − اتصرف {fmt(sum[b].paid)}</div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl my-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 p-4 border-b">
          <HandCoins size={20} className="text-amber-600" />
          <h3 className="font-black text-lg">إكرامية العمال (بند 116)</h3>
          <button onClick={onClose} className="mr-auto p-1.5 rounded-lg hover:bg-gray-100"><X size={18} /></button>
        </div>

        <div className="p-4 space-y-5">
          <div>
            <div className="text-xs font-bold text-gray-600 mb-2">الرصيد الحالي (من آخر مسح)</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Card b="MARG" /><Card b="NOZHA" />
              <div className="rounded-xl border p-3 bg-gray-900 text-white">
                <div className="text-xs font-bold mb-1">الإجمالي</div>
                <div className="text-2xl font-black font-mono text-amber-300" dir="ltr">{fmt(total.remaining)}</div>
                <div className="text-[11px] text-gray-300 mt-1">اتجمع {fmt(total.collected)} − اتصرف {fmt(total.paid)}</div>
              </div>
            </div>
            {noReset && <div className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 mt-2">لسه ما عملتش «مسح» ولا حددت بداية، فالرصيد ده بيجمع إكرامية كل الفواتير من أول ما التطبيق اشتغل. حدّد من أسفل اليوم اللي عايز تبدأ العدّ منه (مثلًا أول الشهر).</div>}
            <div className="text-[11px] text-gray-500 mt-2">الرصيد بيتحسب من الفواتير مباشرة، وإقفال الخزنة مبيأثرش عليه. بيتصفّر بس لما تدوس «مسح الرصيد».</div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
            <div className="text-sm font-bold">صرف إكرامية للعمال</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <select value={payBranch} onChange={e => setPayBranch(e.target.value as GBranch)} className="border rounded-lg px-2 py-2 text-sm bg-white">
                <option value="MARG">خزينة المرج</option><option value="NOZHA">خزينة النزهة</option>
              </select>
              <input inputMode="decimal" value={payAmt} onChange={e => setPayAmt(e.target.value)} placeholder={`المبلغ (المتاح ${fmt(sum[payBranch].remaining)})`} className="border rounded-lg px-2 py-2 text-sm font-mono" />
              <input value={payNote} onChange={e => setPayNote(e.target.value)} placeholder="ملاحظات (اختياري)" className="border rounded-lg px-2 py-2 text-sm col-span-2" />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setPayAmt(String(Math.max(0, sum[payBranch].remaining)))} className="text-xs font-bold px-3 py-2 rounded-lg border bg-white">صرف الرصيد كله</button>
              <button type="button" disabled={busy} onClick={doPay} className="text-sm font-bold px-4 py-2 rounded-lg bg-amber-600 text-white disabled:opacity-50">{busy ? 'جاري الحفظ...' : 'صرف من الخزنة'}</button>
              <button type="button" disabled={busy} onClick={doZero} className="text-sm font-bold px-4 py-2 rounded-lg bg-white border-2 border-red-500 text-red-700 disabled:opacity-50">تصفير الرصيد (من غير خصم من الخزنة)</button>
            </div>
            <div className="text-[11px] text-gray-600">«صرف من الخزنة» بيتخصم من جرد اليوم. «تصفير الرصيد» بيصفّر رصيد الفرع المختار فوق (المرج أو النزهة) من غير ما يتخصم أي مبلغ من الخزنة.</div>
          </div>

          <div>
            <div className="text-sm font-bold mb-2">التفصيل اليومي (فلتر بفترة)</div>
            <div className="flex flex-wrap items-center gap-2 mb-2 text-xs">
              <label className="flex items-center gap-1">من <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className="border rounded-lg px-2 py-1 text-sm" /></label>
              <label className="flex items-center gap-1">إلى <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className="border rounded-lg px-2 py-1 text-sm" /></label>
            </div>
            <div className="flex flex-wrap gap-1.5 mb-2">
              <button type="button" onClick={() => preset(today, today)} className="text-xs font-bold px-2.5 py-1 rounded-full border bg-white">النهارده</button>
              <button type="button" onClick={() => preset(shiftDay(today, -6), today)} className="text-xs font-bold px-2.5 py-1 rounded-full border bg-white">آخر 7 أيام</button>
              <button type="button" onClick={() => preset(monthStart(today), today)} className="text-xs font-bold px-2.5 py-1 rounded-full border bg-white">الشهر الحالي</button>
              <button type="button" onClick={() => preset(monthStart(today, 1), monthEnd(today, 1))} className="text-xs font-bold px-2.5 py-1 rounded-full border bg-white">الشهر اللي فات</button>
              <button type="button" onClick={() => preset('', '')} className="text-xs font-bold px-2.5 py-1 rounded-full border bg-white">الكل</button>
            </div>
            <div className="overflow-x-auto border rounded-xl">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs"><tr><th className="p-2 text-right">اليوم</th><th className="p-2">المرج</th><th className="p-2">النزهة</th><th className="p-2">الإجمالي</th></tr></thead>
                <tbody>
                  {daily.rows.length === 0 && <tr><td colSpan={4} className="p-4 text-center text-gray-400">مفيش إكرامية في الفترة دي</td></tr>}
                  {daily.rows.map(r => (
                    <tr key={r.day} className="border-t text-center"><td className="p-2 text-right font-mono">{r.day}</td><td className="p-2 font-mono">{fmt(r.MARG)}</td><td className="p-2 font-mono">{fmt(r.NOZHA)}</td><td className="p-2 font-mono font-bold">{fmt(r.total)}</td></tr>
                  ))}
                </tbody>
                {daily.rows.length > 0 && <tfoot className="bg-amber-50 font-black text-center"><tr><td className="p-2 text-right">إجمالي الفترة</td><td className="p-2 font-mono">{fmt(daily.totals.MARG)}</td><td className="p-2 font-mono">{fmt(daily.totals.NOZHA)}</td><td className="p-2 font-mono">{fmt(daily.totals.total)}</td></tr></tfoot>}
              </table>
            </div>
          </div>

          {payouts.length > 0 && (
            <div>
              <div className="text-sm font-bold mb-2">آخر عمليات الصرف</div>
              <div className="border rounded-xl divide-y text-sm">
                {payouts.map(t => (
                  <div key={t.id} className="flex items-center gap-2 p-2">
                    <span className="font-mono text-xs text-gray-500">{String(t.date || '').slice(0, 10)}</span>
                    <span className="text-xs px-2 rounded-full bg-gray-100">{BR[(t.branchId === 'NOZHA' ? 'NOZHA' : 'MARG') as GBranch]}</span>
                    <span className="truncate text-gray-700">{t.description}</span>
                    <span className="mr-auto font-mono font-bold text-red-600">{fmt(t.debit)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-red-200 bg-red-50/60 p-3 flex flex-wrap items-center gap-2">
            <div className="text-sm font-bold">بداية عدّ جديدة / مسح الرصيد</div>
            <label className="text-xs text-gray-600 flex items-center gap-1">ابدأ من يوم <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="border rounded-lg px-2 py-1 text-sm bg-white" /> <span className="text-gray-400">(فاضي = من دلوقتي)</span></label>
            <select value={resetScope} onChange={e => setResetScope(e.target.value as any)} className="border rounded-lg px-2 py-1.5 text-sm bg-white mr-auto">
              <option value="ALL">الفرعين</option><option value="MARG">المرج</option><option value="NOZHA">النزهة</option>
            </select>
            <button type="button" onClick={doReset} className="flex items-center gap-1.5 text-sm font-bold px-3 py-2 rounded-lg bg-red-600 text-white"><Trash2 size={14} />ابدأ العدّ</button>
          </div>
        </div>
      </div>
    </div>
  );
};
