import React, { useMemo, useState } from 'react';
import { X, Search, Printer, CheckCircle2 } from 'lucide-react';
import { routeAreasOf } from '../types';

// ===== سجل المديونية للمنطقة: كل عملاء مناطق العهدة وأرصدتهم (كشف مجمّع) — عرض فقط، مفيش أي حساب بيتغير =====
const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US');
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);

interface Props {
  route: any;
  customers: any[];            // كل العملاء (غير المحذوفين) المسموح للمستخدم يشوفهم
  balanceOf: (c: any) => number;
  sales: any[];                // حركات العهدة دي (مسودات ومعتمدة)
  onClose: () => void;
}

export const RouteAreaDebt: React.FC<Props> = ({ route: r, customers, balanceOf, sales, onClose }) => {
  const routeAreas = routeAreasOf(r);
  const [q, setQ] = useState('');
  const [onlyDebt, setOnlyDebt] = useState(true);
  const [areaSel, setAreaSel] = useState<string>('');
  const [sort, setSort] = useState<'DEBT' | 'NAME' | 'OLD'>('DEBT');

  // حركات العهدة دي لكل عميل (عشان نعرف مين اتزار النهارده)
  const visit = useMemo(() => {
    const m: Record<string, { net: number; paid: number; sale: number }> = {};
    sales.forEach(s => {
      const k = s.customerCode; const x = m[k] || (m[k] = { net: 0, paid: 0, sale: 0 });
      const total = s.kind === 'COLLECTION' ? 0 : Number(s.total || 0);
      x.sale += total; x.paid += Number(s.paidAmount || 0); x.net += total - Number(s.paidAmount || 0);
    });
    return m;
  }, [sales]);

  const base = useMemo(() => customers.filter(c => (c.branchId || 'MARG') === r.branchId && (!routeAreas.length || routeAreas.includes(String(c.area || '').trim()))), [customers, r.branchId, r.area, r.areas]);
  const areaList = useMemo(() => Array.from(new Set(base.map(c => String(c.area || '').trim()).filter(Boolean))), [base]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = base.filter(c => {
      if (areaSel && String(c.area || '').trim() !== areaSel) return false;
      const bal = r2(Number(balanceOf(c)) || 0);
      if (onlyDebt && !(bal < 0)) return false;
      if (s && !`${c.name || ''} ${c.code || ''} ${c.phone || ''}`.toLowerCase().includes(s)) return false;
      return true;
    }).map(c => {
      const bal = r2(Number(balanceOf(c)) || 0);
      const h = Array.isArray(c.history) && c.history.length ? c.history[c.history.length - 1] : null;
      return { c, bal, last: h ? String(h.date || '').slice(0, 10) : '', v: visit[c.code] };
    });
    if (sort === 'DEBT') list.sort((a, b) => a.bal - b.bal);
    else if (sort === 'OLD') list.sort((a, b) => (a.last || '9999').localeCompare(b.last || '9999'));
    else list.sort((a, b) => String(a.c.name).localeCompare(String(b.c.name), 'ar'));
    return list;
  }, [base, q, onlyDebt, areaSel, sort, balanceOf, visit]);

  const totalDebt = r2(rows.reduce((a, x) => a + (x.bal < 0 ? -x.bal : 0), 0));
  const totalCredit = r2(rows.reduce((a, x) => a + (x.bal > 0 ? x.bal : 0), 0));
  const debtors = rows.filter(x => x.bal < 0).length;
  const visited = rows.filter(x => x.v).length;

  const doPrint = () => {
    const trs = rows.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.c.name)}</td><td>${esc(x.c.area || '')}</td><td dir="ltr">${esc(x.c.phone || '')}</td><td>${esc(x.last)}</td><td class="n ${x.bal < 0 ? 'd' : x.bal > 0 ? 'c' : ''}">${x.bal < 0 ? money(-x.bal) : x.bal > 0 ? money(x.bal) + ' (له)' : '0'}</td><td></td></tr>`).join('');
    const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>سجل المديونية</title><style>
      body{font-family:Tahoma,Arial,sans-serif;margin:14px;color:#111} h2{margin:0 0 4px} .m{color:#555;font-size:12px;margin-bottom:8px}
      table{width:100%;border-collapse:collapse;font-size:12px} th,td{border:1px solid #999;padding:4px 6px;text-align:right} th{background:#eee}
      .n{font-weight:bold;text-align:center} .d{color:#b00020} .c{color:#0a7a2f} tfoot td{font-weight:bold;background:#f5f5f5}
      @media print{@page{size:A4;margin:10mm}}</style></head><body>
      <h2>سجل المديونية — ${esc(r.distributorName)}</h2>
      <div class="m">${esc(r.date)}${routeAreas.length ? ' · المناطق: ' + esc(routeAreas.join('، ')) : ''} · عدد العملاء: ${rows.length} · إجمالي المديونية: ${money(totalDebt)} ج.م</div>
      <table><thead><tr><th>#</th><th>العميل</th><th>المنطقة</th><th>التليفون</th><th>آخر حركة</th><th>المديونية</th><th>تحصيل</th></tr></thead><tbody>${trs}</tbody>
      <tfoot><tr><td colspan="5">الإجمالي</td><td class="n d">${money(totalDebt)}</td><td></td></tr></tfoot></table></body></html>`;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d = f.contentWindow!.document; d.open(); d.write(html); d.close();
    setTimeout(() => { try { f.contentWindow!.focus(); f.contentWindow!.print(); } catch {} setTimeout(() => f.remove(), 2000); }, 300);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-2" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl my-2" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 p-3 border-b">
          <h3 className="font-black text-brand-900 text-lg">سجل المديونية للمنطقة</h3>
          <span className="text-[11px] text-gray-500 truncate">{routeAreas.length ? routeAreas.join('، ') : 'كل مناطق الفرع'}</span>
          <button onClick={doPrint} className="mr-auto flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-lg border hover:bg-gray-50"><Printer size={14} />طباعة</button>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={18} /></button>
        </div>

        <div className="p-3 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="bg-red-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">إجمالي المديونية</p><p className="font-black text-red-700 font-mono" dir="ltr">{money(totalDebt)}</p></div>
            <div className="bg-gray-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">عملاء عليهم فلوس</p><p className="font-black text-gray-800">{debtors}</p></div>
            <div className="bg-emerald-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">اتزاروا في العهدة دي</p><p className="font-black text-emerald-700">{visited} / {rows.length}</p></div>
            <div className="bg-blue-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">أرصدة دائنة (لهم)</p><p className="font-black text-blue-700 font-mono" dir="ltr">{money(totalCredit)}</p></div>
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[160px]"><Search size={14} className="absolute right-2.5 top-3 text-gray-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="ابحث بالاسم / الكود / التليفون" className="w-full p-2 pr-8 border rounded-lg text-sm" /></div>
            <select value={sort} onChange={e => setSort(e.target.value as any)} className="p-2 border rounded-lg text-sm bg-white"><option value="DEBT">الأكبر مديونية</option><option value="OLD">الأقدم حركة</option><option value="NAME">بالاسم</option></select>
            <label className="flex items-center gap-1.5 text-xs font-bold text-gray-700 cursor-pointer"><input type="checkbox" checked={onlyDebt} onChange={e => setOnlyDebt(e.target.checked)} /> اللي عليهم فلوس بس</label>
          </div>
          {areaList.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setAreaSel('')} className={`px-3 py-1 rounded-lg border text-xs font-bold ${!areaSel ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-600'}`}>كل المناطق</button>
              {areaList.map(a => <button key={a} type="button" onClick={() => setAreaSel(a === areaSel ? '' : a)} className={`px-3 py-1 rounded-lg border text-xs font-bold ${areaSel === a ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-600'}`}>{a}</button>)}
            </div>
          )}

          <div className="border rounded-xl divide-y overflow-hidden">
            {rows.length === 0 ? <p className="p-6 text-center text-sm text-gray-400">مفيش عملاء مطابقين</p> : rows.map(x => (
              <div key={x.c.code} className={`flex items-center gap-2 px-3 py-2 ${x.v ? 'bg-emerald-50/50' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm text-gray-900 truncate flex items-center gap-1">{x.c.name}{x.v && <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />}</p>
                  <p className="text-[11px] text-gray-500 truncate">#{x.c.code}{x.c.area ? ` · ${x.c.area}` : ''}{x.c.phone ? ` · ${x.c.phone}` : ''}{x.last ? ` · آخر حركة ${x.last}` : ''}</p>
                  {x.v && <p className="text-[11px] text-emerald-700">في العهدة دي: بيع {money(x.v.sale)} · مدفوع {money(x.v.paid)}</p>}
                </div>
                <div className="text-left shrink-0">
                  <p className={`font-black font-mono text-base ${x.bal < 0 ? 'text-red-600' : x.bal > 0 ? 'text-emerald-700' : 'text-gray-400'}`} dir="ltr">{x.bal < 0 ? money(-x.bal) : money(x.bal)}</p>
                  <p className="text-[10px] text-gray-400 text-center">{x.bal < 0 ? 'عليه' : x.bal > 0 ? 'له' : 'متزن'}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-gray-400">الأرصدة دي هي رصيد كشف حساب كل عميل دلوقتي (المعتمد). المسودات اللي لسه ما اتعتمدتش مش داخلة فيها. العرض بس، مفيش أي حساب بيتغير من هنا.</p>
        </div>
      </div>
    </div>
  );
};
