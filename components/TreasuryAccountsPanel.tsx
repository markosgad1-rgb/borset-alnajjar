import { inBusinessRange, businessWindowLabel, currentBusinessDay, businessKey, entryMs } from '../utils/businessDay';
import React, { useMemo, useState } from 'react';
import { X, Wallet, ArrowDownCircle, ArrowUpCircle, ListChecks } from 'lucide-react';
import { useBackHandler } from '../utils/backNavigation';

// لوحة "أرصدة الحسابات بالفروع": عرض فقط. بتقرا حركات الخزنة وبتجمعها، ومبتكتبش ولا بتغيّر أي حاجة.

type BranchTab = 'ALL' | 'MARG' | 'NOZHA';
const METHODS: { id: string; name: string }[] = [
  { id: 'CASH', name: 'خزنة كاش' },
  { id: 'BANK_AHLY', name: 'البنك الأهلي' },
  { id: 'BANK_MISR', name: 'بنك مصر' },
  { id: 'VF_CASH_AYMAN', name: 'فودافون كاش أيمن' },
  { id: 'VF_CASH_KYRILLOS', name: 'فودافون كاش كيرلس' },
];
const fmt = (n: number) => Math.round(n || 0).toLocaleString('en-US');
const num = (v: any) => { const n = Number(v); return isFinite(n) ? n : 0; };
const branchOf = (t: any): 'MARG' | 'NOZHA' => ((t.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MARG');
const methodOf = (t: any) => t.paymentMethod || 'CASH';

const CATS = [
  'تحصيل من عملاء', 'دفعات فواتير البيع', 'تحويلات', 'سداد موردين / مشتريات', 'مصروفات', 'أخرى', 'رصيد افتتاحي', 'إقفال يوم',
];
const catOf = (t: any): string => {
  const d = String(t.description || '');
  if (t.source === 'DAY_CLOSE') return 'إقفال يوم';
  if (t.source === 'DAY_OPEN' || d.includes('رصيد افتتاحي')) return 'رصيد افتتاحي';
  if (t.source === 'TRANSFER' || d.startsWith('تحويل')) return 'تحويلات';
  if (t.source === 'COLLECTION' || t.source === 'CUSTOMER_PAYMENT') return 'تحصيل من عملاء';
  if (t.source === 'PURCHASE' || d.includes('للمورد') || d.includes('مشتريات')) return 'سداد موردين / مشتريات';
  if (t.invoiceNumber || (d.includes('فاتورة') && num(t.credit) > 0)) return 'دفعات فواتير البيع';
  if (d.includes('تحصيل')) return 'تحصيل من عملاء';
  if (d.includes('مصروف')) return 'مصروفات';
  return 'أخرى';
};
const isNeutral = (c: string) => c === 'رصيد افتتاحي' || c === 'إقفال يوم';

const todayStr = () => currentBusinessDay();
const shift = (days: number) => { const [y, m, dd] = currentBusinessDay().split('-').map(Number); const d = new Date(y, m - 1, dd - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

interface Props {
  treasury: any[];
  invoices: any[];
  onClose: () => void;
  onShowInLog: (method: string, branch: BranchTab, from: string, to: string) => void;
}

export const TreasuryAccountsPanel: React.FC<Props> = ({ treasury, invoices, onClose, onShowInLog }) => {
  useBackHandler(onClose, true, 'treasury-accounts-panel');
  const [method, setMethod] = useState<string>('ALL');
  const [branch, setBranch] = useState<BranchTab>('ALL');
  const [from, setFrom] = useState(() => currentBusinessDay());
  const [to, setTo] = useState(() => currentBusinessDay());

  // ---- الأرصدة الحالية (تراكمي) لكل حساب وفرع ----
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
    let marg = 0, nozha = 0;
    Object.values(balances).forEach(b => { marg += b.MARG; nozha += b.NOZHA; });
    return { marg, nozha };
  }, [balances]);

  // ---- التفاصيل: دخل كام ومنين ----
  const invCustomer = useMemo(() => {
    const m = new Map<string, string>();
    invoices.forEach(i => { if (i && i.id) m.set(String(i.id).replace(/^#/, ''), i.customerName); });
    return m;
  }, [invoices]);

  const filtered = useMemo(() => treasury.filter(t => {
    if (method !== 'ALL' && methodOf(t) !== method) return false;
    return inBusinessRange(t, from, to);
  }), [treasury, method, from, to]);

  const byCat = useMemo(() => {
    const m: Record<string, Record<'MARG' | 'NOZHA', { inc: number; out: number; n: number }>> = {};
    CATS.forEach(c => { m[c] = { MARG: { inc: 0, out: 0, n: 0 }, NOZHA: { inc: 0, out: 0, n: 0 } }; });
    filtered.forEach(t => {
      const c = catOf(t); const b = branchOf(t);
      m[c][b].inc += num(t.credit); m[c][b].out += num(t.debit); m[c][b].n++;
    });
    return m;
  }, [filtered]);

  const scoped = filtered.filter(t => branch === 'ALL' || branchOf(t) === branch);
  const real = scoped.filter(t => !isNeutral(catOf(t)));
  const incTotal = real.reduce((s, t) => s + num(t.credit), 0);
  const outTotal = real.reduce((s, t) => s + num(t.debit), 0);
  const currentBalance = treasury
    .filter(t => (method === 'ALL' || methodOf(t) === method) && (branch === 'ALL' || branchOf(t) === branch))
    .reduce((s, t) => s + num(t.credit) - num(t.debit), 0);

  const sources = useMemo(() => {
    const m = new Map<string, { amount: number; n: number }>();
    real.forEach(t => {
      const c = num(t.credit); if (c <= 0) return;
      const name = t.entityName || (t.invoiceNumber ? invCustomer.get(String(t.invoiceNumber).replace(/^#/, '')) : '') || 'غير محدد';
      const cur = m.get(name) || { amount: 0, n: 0 }; cur.amount += c; cur.n++; m.set(name, cur);
    });
    return Array.from(m.entries()).sort((a, b) => b[1].amount - a[1].amount).slice(0, 8);
  }, [real, invCustomer]);

  // ---- إيراد الفترة لكل حساب (كاش / بنوك / فودافون) — بيتأثر بالفرع والفترة بس ----
  const perAccount = useMemo(() => {
    const m: Record<string, { inc: number; out: number; n: number }> = {};
    METHODS.forEach(x => { m[x.id] = { inc: 0, out: 0, n: 0 }; });
    treasury.forEach(t => {
      if (branch !== 'ALL' && branchOf(t) !== branch) return;
      if (!inBusinessRange(t, from, to)) return;
      if (isNeutral(catOf(t))) return;
      const k = methodOf(t); if (!m[k]) m[k] = { inc: 0, out: 0, n: 0 };
      m[k].inc += num(t.credit); m[k].out += num(t.debit); m[k].n++;
    });
    return m;
  }, [treasury, branch, from, to]);
  const accTotal = Object.values(perAccount).reduce((a, b) => ({ inc: a.inc + b.inc, out: a.out + b.out, n: a.n + b.n }), { inc: 0, out: 0, n: 0 });

  // ---- كشف حساب الفترة: رصيد أول الفترة + الحركات بالترتيب + الرصيد بعد كل حركة ----
  const [stmtLimit, setStmtLimit] = useState(150);
  const statement = useMemo(() => {
    const match = (t: any) => (method === 'ALL' || methodOf(t) === method) && (branch === 'ALL' || branchOf(t) === branch);
    let opening = 0;
    if (from) treasury.forEach(t => { if (match(t) && businessKey(t) < from) opening += num(t.credit) - num(t.debit); });
    const rows = treasury.filter(t => match(t) && inBusinessRange(t, from, to))
      .sort((a, b) => (entryMs(a) - entryMs(b)) || ((a.timestamp || 0) - (b.timestamp || 0)));
    let run = opening;
    const list = rows.map(t => { run += num(t.credit) - num(t.debit); return { t, bal: run }; });
    return { opening, list, closing: run };
  }, [treasury, method, branch, from, to]);

  const setPreset = (p: 'today' | '7' | '30' | 'all') => {
    if (p === 'all') { setFrom(''); setTo(''); }
    else if (p === 'today') { setFrom(todayStr()); setTo(todayStr()); }
    else { setFrom(shift(p === '7' ? 6 : 29)); setTo(todayStr()); }
  };
  const mName = (id: string) => METHODS.find(x => x.id === id)?.name || id;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-stretch sm:items-center justify-center p-0 sm:p-4" dir="rtl" onClick={onClose}>
      <div className="bg-gray-50 w-full max-w-5xl sm:rounded-2xl shadow-2xl flex flex-col max-h-screen sm:max-h-[94vh]" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 p-4 border-b bg-white sm:rounded-t-2xl">
          <div className="flex items-center gap-2 font-black text-gray-900"><Wallet size={20} className="text-brand-600" /> أرصدة الحسابات بالفروع</div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100" aria-label="إغلاق"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto p-4 space-y-5">
          {/* 1) جدول الأرصدة */}
          <div>
            <div className="text-xs font-bold text-gray-500 mb-2">الرصيد الحالي لكل حساب (اضغط على حساب لعرض تفاصيله)</div>
            <div className="overflow-x-auto bg-white border rounded-xl">
              <table className="w-full text-right text-sm">
                <thead className="bg-gray-50 text-gray-600 text-xs font-bold">
                  <tr><th className="p-3">الحساب</th><th className="p-3 text-center text-blue-700">المرج</th><th className="p-3 text-center text-purple-700">النزهة</th><th className="p-3 text-center">الإجمالي</th></tr>
                </thead>
                <tbody className="divide-y">
                  {METHODS.map(m => {
                    const b = balances[m.id] || { MARG: 0, NOZHA: 0 };
                    return (
                      <tr key={m.id} onClick={() => setMethod(m.id)} className={`cursor-pointer ${method === m.id ? 'bg-brand-50' : ''}`}>
                        <td className="p-3 font-bold">{m.name}</td>
                        <td className="p-3 text-center font-mono">{fmt(b.MARG)}</td>
                        <td className="p-3 text-center font-mono">{fmt(b.NOZHA)}</td>
                        <td className="p-3 text-center font-mono font-black">{fmt(b.MARG + b.NOZHA)}</td>
                      </tr>
                    );
                  })}
                  <tr onClick={() => setMethod('ALL')} className={`cursor-pointer font-black bg-gray-50 ${method === 'ALL' ? 'ring-1 ring-inset ring-brand-300' : ''}`}>
                    <td className="p-3">كل الحسابات</td>
                    <td className="p-3 text-center font-mono text-blue-700">{fmt(totals.marg)}</td>
                    <td className="p-3 text-center font-mono text-purple-700">{fmt(totals.nozha)}</td>
                    <td className="p-3 text-center font-mono">{fmt(totals.marg + totals.nozha)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 2) التفاصيل */}
          <div className="bg-white border rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black text-gray-900">تفاصيل: {method === 'ALL' ? 'كل الحسابات' : mName(method)}</div>
              <div className="flex bg-gray-100 rounded-lg p-1 text-xs font-bold">
                {(['ALL', 'MARG', 'NOZHA'] as BranchTab[]).map(b => (
                  <button key={b} onClick={() => setBranch(b)} className={`px-3 py-1.5 rounded-md ${branch === b ? 'bg-white shadow text-gray-900' : 'text-gray-600'}`}>{b === 'ALL' ? 'الفرعين' : b === 'MARG' ? 'المرج' : 'النزهة'}</button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2 text-xs">
              <div className="flex bg-gray-100 rounded-lg p-1 font-bold">
                {([['today', 'النهارده'], ['7', '7 أيام'], ['30', '30 يوم'], ['all', 'الكل']] as ['today' | '7' | '30' | 'all', string][]).map(([k, l]) => (
                  <button key={k} onClick={() => setPreset(k)} className="px-3 py-1.5 rounded-md text-gray-700 hover:bg-white">{l}</button>
                ))}
              </div>
              <label className="flex flex-col gap-0.5 text-gray-500">من<input type="date" value={from} onChange={e => setFrom(e.target.value)} className="border rounded-lg px-2 py-1 bg-white text-gray-800" /></label>
              <label className="flex flex-col gap-0.5 text-gray-500">إلى<input type="date" value={to} onChange={e => setTo(e.target.value)} className="border rounded-lg px-2 py-1 bg-white text-gray-800" /></label>
              {(from || to) && <span className="text-[11px] text-gray-500 self-end pb-1">{businessWindowLabel(from, to)}</span>}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <Box icon={<ArrowDownCircle size={16} />} label="دخل (وارد فعلي)" value={incTotal} tone="green" />
              <Box icon={<ArrowUpCircle size={16} />} label="خرج (صادر فعلي)" value={outTotal} tone="red" />
              <Box label="صافي الفترة" value={incTotal - outTotal} tone={incTotal - outTotal >= 0 ? 'green' : 'red'} />
              <Box label="الرصيد الحالي" value={currentBalance} tone="gray" />
            </div>
            <p className="text-[11px] text-gray-400 -mt-2">الوارد والصادر الفعلي من غير الرصيد الافتتاحي وإقفال اليوم. الرصيد الحالي تراكمي ومش بيتأثر بالتاريخ.</p>

            <div>
              <div className="text-xs font-bold text-gray-500 mb-2">إيراد الفترة لكل حساب {branch !== 'ALL' ? `(${branch === 'MARG' ? 'المرج' : 'النزهة'})` : '(الفرعين)'}</div>
              <div className="overflow-x-auto border rounded-lg">
                <table className="w-full text-right text-sm">
                  <thead className="bg-gray-50 text-gray-600 text-xs font-bold">
                    <tr><th className="p-2">الحساب</th><th className="p-2 text-center text-green-700">دخل</th><th className="p-2 text-center text-red-600">خرج</th><th className="p-2 text-center">الصافي</th><th className="p-2 text-center">حركات</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {METHODS.map(m => {
                      const a = perAccount[m.id] || { inc: 0, out: 0, n: 0 };
                      return (
                        <tr key={m.id} onClick={() => setMethod(m.id)} className={`cursor-pointer ${method === m.id ? 'bg-brand-50' : ''}`}>
                          <td className="p-2 font-bold whitespace-nowrap">{m.name}</td>
                          <Cell v={a.inc} g /><Cell v={a.out} r />
                          <td className="p-2 text-center font-mono font-bold" dir="ltr">{a.inc - a.out === 0 ? '-' : fmt(a.inc - a.out)}</td>
                          <td className="p-2 text-center text-gray-500 font-mono text-xs">{a.n}</td>
                        </tr>
                      );
                    })}
                    <tr onClick={() => setMethod('ALL')} className={`cursor-pointer font-black bg-gray-50 ${method === 'ALL' ? 'ring-1 ring-inset ring-brand-300' : ''}`}>
                      <td className="p-2">الإجمالي</td>
                      <td className="p-2 text-center font-mono text-green-700">{fmt(accTotal.inc)}</td>
                      <td className="p-2 text-center font-mono text-red-600">{fmt(accTotal.out)}</td>
                      <td className="p-2 text-center font-mono" dir="ltr">{fmt(accTotal.inc - accTotal.out)}</td>
                      <td className="p-2 text-center text-gray-500 font-mono text-xs">{accTotal.n}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-gray-400 mt-1">من غير الرصيد الافتتاحي وإقفال اليوم. اضغط على حساب علشان الكشف تحت يعرضه لوحده.</p>
            </div>

            <div>
              <div className="text-xs font-bold text-gray-500 mb-2">الدخل والصرف حسب النوع والفرع</div>
              <div className="overflow-x-auto border rounded-lg">
                <table className="w-full text-right text-xs sm:text-sm">
                  <thead className="bg-gray-50 text-gray-600 font-bold">
                    <tr>
                      <th className="p-2" rowSpan={2}>النوع</th>
                      <th className="p-2 text-center text-blue-700" colSpan={2}>المرج</th>
                      <th className="p-2 text-center text-purple-700" colSpan={2}>النزهة</th>
                      <th className="p-2 text-center" colSpan={2}>الإجمالي</th>
                    </tr>
                    <tr className="text-[11px]">
                      <th className="p-1 text-center text-green-700">وارد</th><th className="p-1 text-center text-red-600">صادر</th>
                      <th className="p-1 text-center text-green-700">وارد</th><th className="p-1 text-center text-red-600">صادر</th>
                      <th className="p-1 text-center text-green-700">وارد</th><th className="p-1 text-center text-red-600">صادر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {CATS.filter(c => byCat[c].MARG.n + byCat[c].NOZHA.n > 0).map(c => {
                      const a = byCat[c].MARG, b = byCat[c].NOZHA;
                      return (
                        <tr key={c} className={isNeutral(c) ? 'text-gray-400 bg-gray-50/60' : ''}>
                          <td className="p-2 font-bold whitespace-nowrap">{c}</td>
                          <Cell v={a.inc} g /><Cell v={a.out} r />
                          <Cell v={b.inc} g /><Cell v={b.out} r />
                          <Cell v={a.inc + b.inc} g bold /><Cell v={a.out + b.out} r bold />
                        </tr>
                      );
                    })}
                    {filtered.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-gray-400 font-bold">مفيش حركات في الفترة دي</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-gray-500 mb-2">أكبر مصادر الدخل {branch !== 'ALL' ? `(${branch === 'MARG' ? 'المرج' : 'النزهة'})` : ''}</div>
              {sources.length === 0 ? <div className="text-xs text-gray-400">لا يوجد</div> : (
                <div className="space-y-1">
                  {sources.map(([name, v]) => (
                    <div key={name} className="flex items-center justify-between text-sm border-b border-gray-100 py-1">
                      <span className="font-bold">{name} <span className="text-[11px] text-gray-400 font-normal">({v.n} حركة)</span></span>
                      <span className="font-mono font-bold text-green-700">{fmt(v.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="text-xs font-bold text-gray-500">كشف حساب الفترة: {method === 'ALL' ? 'كل الحسابات' : mName(method)} {branch !== 'ALL' ? `— ${branch === 'MARG' ? 'المرج' : 'النزهة'}` : ''}</div>
                <div className="text-xs font-bold text-gray-600">رصيد أول الفترة: <span className="font-mono" dir="ltr">{fmt(statement.opening)}</span> — رصيد آخر الفترة: <span className="font-mono" dir="ltr">{fmt(statement.closing)}</span></div>
              </div>
              <div className="overflow-x-auto border rounded-lg max-h-[420px] overflow-y-auto">
                <table className="w-full text-right text-xs sm:text-sm">
                  <thead className="bg-gray-50 text-gray-600 font-bold sticky top-0">
                    <tr><th className="p-2">التاريخ والوقت</th><th className="p-2">الحساب</th><th className="p-2">البيان</th><th className="p-2 text-center text-green-700">وارد</th><th className="p-2 text-center text-red-600">صادر</th><th className="p-2 text-center">الرصيد</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {statement.list.slice(0, stmtLimit).map(({ t, bal }) => (
                      <tr key={t.id} className={isNeutral(catOf(t)) ? 'text-gray-400 bg-gray-50/60' : ''}>
                        <td className="p-2 whitespace-nowrap font-mono text-[11px]">{String(t.date || '').slice(0, 16)}</td>
                        <td className="p-2 whitespace-nowrap">{mName(methodOf(t))}</td>
                        <td className="p-2 min-w-[180px]">{t.description}</td>
                        <Cell v={num(t.credit)} g /><Cell v={num(t.debit)} r />
                        <td className="p-2 text-center font-mono font-bold" dir="ltr">{fmt(bal)}</td>
                      </tr>
                    ))}
                    {statement.list.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-gray-400 font-bold">مفيش حركات في الفترة دي</td></tr>}
                  </tbody>
                </table>
              </div>
              {statement.list.length > stmtLimit && (
                <button onClick={() => setStmtLimit(stmtLimit + 300)} className="mt-2 text-xs font-bold text-brand-700 underline">عرض المزيد ({statement.list.length - stmtLimit} حركة متبقية)</button>
              )}
            </div>

            <div className="flex justify-end">
              <button onClick={() => onShowInLog(method, branch, from, to)} className="flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg bg-brand-600 text-white hover:bg-brand-700">
                <ListChecks size={16} /> عرض الحركات دي في سجل الخزنة
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const Box: React.FC<{ label: string; value: number; tone: 'green' | 'red' | 'gray'; icon?: React.ReactNode }> = ({ label, value, tone, icon }) => (
  <div className={`rounded-lg border p-3 ${tone === 'green' ? 'bg-green-50 border-green-200' : tone === 'red' ? 'bg-red-50 border-red-200' : 'bg-gray-50 border-gray-200'}`}>
    <div className="text-[11px] font-bold text-gray-600 flex items-center gap-1">{icon}{label}</div>
    <div className={`font-mono font-black text-lg ${tone === 'green' ? 'text-green-700' : tone === 'red' ? 'text-red-700' : 'text-gray-800'}`} dir="ltr">{fmt(value)}</div>
  </div>
);
const Cell: React.FC<{ v: number; g?: boolean; r?: boolean; bold?: boolean }> = ({ v, g, r, bold }) => (
  <td className={`p-2 text-center font-mono ${v === 0 ? 'text-gray-300' : g ? 'text-green-700' : r ? 'text-red-600' : ''} ${bold ? 'font-black' : ''}`}>{v === 0 ? '-' : fmt(v)}</td>
);
