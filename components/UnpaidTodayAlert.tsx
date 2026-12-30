import React, { useMemo, useState } from 'react';
import { AlertTriangle, MessageCircle, X } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { canDo } from '../utils/permissions';
import { businessKey, currentBusinessDay, buildInvoiceTsMap, withInvoiceTs } from '../utils/businessDay';
import { buildWhatsAppUrl } from '../utils/whatsapp';

export interface UnpaidRow { code: string; name: string; area: string; phone?: string; invoices: string[]; total: number; balance: number; branchId: string }

// عملاء اشتروا بضاعة النهارده (يوم العمل 8ص→8ص) ومدفعوش أي حاجة، لا على الفاتورة ولا تحصيل منفصل. للعرض والتنبيه بس.
export const useUnpaidToday = (): { enabled: boolean; rows: UnpaidRow[] } => {
  const erp = useERP() as any;
  const { currentUser, invoices = [], treasury = [], customers = [], customerBalanceOf } = erp;
  const enabled = !!currentUser && canDo(currentUser, 'alerts.unpaidToday');
  const rows = useMemo(() => {
    if (!enabled) return [] as UnpaidRow[];
    const today = currentBusinessDay();
    const tsMap = buildInvoiceTsMap(treasury);
    const byCust = new Map<string, { inv: string[]; total: number; paid: number; branchId: string; name: string }>();
    for (const inv of invoices as any[]) {
      if (inv.isDeleted || inv.routeId) continue;
      if (businessKey(withInvoiceTs(inv, tsMap)) !== today) continue;
      const total = Number(inv.total) || 0;
      if (total <= 0) continue;
      const code = String(inv.customerCode || '');
      if (!code) continue;
      const a: { inv: string[]; total: number; paid: number; branchId: string; name: string } = byCust.get(code) || { inv: [] as string[], total: 0, paid: 0, branchId: inv.branchId || 'MARG', name: inv.customerName || '' };
      a.inv.push(String(inv.id)); a.total += total; a.paid += Number(inv.paidAmount) || 0;
      byCust.set(code, a);
    }
    // تحصيل منفصل النهارده لنفس العميل
    const paidToday = new Set<string>();
    for (const t of treasury as any[]) {
      if (t.entityType === 'CUSTOMER' && t.entityCode && Number(t.credit) > 0 && businessKey(t) === today) paidToday.add(String(t.entityCode));
    }
    // تحصيلات النهارده (بتتسجّل في الخزنة من غير كود العميل، فبنربطها بسجل العميل عن طريق رقم الدفعة)
    const todayCreditIds = new Set<string>();
    for (const t of treasury as any[]) {
      if (Number(t.credit) > 0 && (t.source === 'COLLECTION' || t.source === 'TRANSFER' || t.entityType === 'CUSTOMER') && businessKey(t) === today) {
        todayCreditIds.add(String(t.id)); if (t.groupId) todayCreditIds.add(String(t.groupId));
      }
    }
    const out: UnpaidRow[] = [];
    byCust.forEach((a, code) => {
      if (a.paid > 0 || paidToday.has(code)) return;
      const c: any = (customers as any[]).find(x => String(x.code) === code);
      if (c && (c.history || []).some((h: any) => Number(h.amount) > 0 && (todayCreditIds.has(String(h.paymentId || '')) || todayCreditIds.has(String(h.id || '').replace(/^cust_pay_/, ''))))) return;
      out.push({ code, name: c?.name || a.name, area: c?.area || '', phone: c?.phone, invoices: a.inv, total: a.total, balance: c && customerBalanceOf ? customerBalanceOf(c) : 0, branchId: a.branchId });
    });
    return out.sort((x, y) => y.total - x.total);
  }, [enabled, invoices, treasury, customers, customerBalanceOf]);
  return { enabled, rows };
};

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export const UnpaidTodayBanner: React.FC<{ rows: UnpaidRow[] }> = ({ rows }) => {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  return (
    <>
      <div className="mb-4 bg-amber-500/10 border-2 border-amber-500/40 rounded-xl p-3 md:p-4 text-amber-950 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs print:hidden">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-amber-500 text-white rounded-xl shrink-0"><AlertTriangle size={22} /></div>
          <div>
            <h4 className="font-bold text-sm md:text-base text-amber-900 flex items-center gap-2">
              <span>تنبيه: عملاء اشتروا النهارده ومدفعوش حاجة</span>
              <span className="bg-amber-200 text-amber-950 text-xs px-2 py-0.5 rounded-full font-black">{rows.length}</span>
            </h4>
            <p className="text-xs md:text-sm text-amber-800">إجمالي فواتيرهم {fmt(rows.reduce((t, r) => t + r.total, 0))} ج.م. بيختفي العميل لما يدفع أي مبلغ.</p>
          </div>
        </div>
        <button onClick={() => setOpen(true)} className="shrink-0 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-lg text-xs md:text-sm font-bold">عرض العملاء</button>
      </div>
      {open && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4 print:hidden" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-4 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h3 className="font-black text-gray-800">اشتروا النهارده ومدفعوش ({rows.length})</h3><button type="button" onClick={() => setOpen(false)} className="p-1 text-gray-500"><X size={18} /></button></div>
            {rows.map(r => (
              <div key={r.code} className="border rounded-lg p-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[10rem]">
                  <div className="font-bold text-gray-800">{r.name} <span className="text-[11px] text-gray-400 font-mono">{r.code}</span></div>
                  <div className="text-[11px] text-gray-500">{r.area || '—'} · {r.branchId === 'NOZHA' ? 'النزهة' : 'المرج'} · فواتير: <span className="font-mono">{r.invoices.join('، ')}</span></div>
                </div>
                <div className="text-left">
                  <div className="font-mono font-black text-amber-800">{fmt(r.total)} ج.م</div>
                  <div className={`text-[11px] font-bold ${r.balance < 0 ? 'text-red-600' : 'text-emerald-700'}`}>رصيده: {fmt(Math.abs(r.balance))} {r.balance < 0 ? '(مدين)' : r.balance > 0 ? '(دائن)' : ''}</div>
                </div>
                {r.phone && (
                  <a href={buildWhatsAppUrl(r.phone, `أهلاً ${r.name}، بخصوص فاتورة النهارده بقيمة ${fmt(r.total)} ج.م لسه ما اتسددتش. ممكن تتواصل معانا؟`)} target="_blank" rel="noreferrer" className="px-2.5 py-1.5 rounded-lg bg-green-600 text-white text-xs font-bold flex items-center gap-1"><MessageCircle size={14} /> واتساب</a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
