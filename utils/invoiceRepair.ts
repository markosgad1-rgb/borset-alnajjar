// إصلاح تعارض رقم الفاتورة: لما فاتورتين خدوا نفس الرقم وإحداهم اتكتب فوق التانية،
// بنرجّع الفاتورة الضايعة برقم جديد ونربطها بحركات العميل والخزنة من غير ما نغيّر أي رصيد أو مخزون.
import { SalesInvoice, TreasuryTransaction } from '../types';
import { invoiceBelongsTo } from './customerStatement';

const r2 = (n: number) => Math.round(n * 100) / 100;
const refRe = (id: string) => new RegExp('#' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9-])');
const isSaleDesc = (d: string) => d.includes('فاتورة بيع') && !d.includes('دفعة') && !d.includes('إلغاء') && !d.includes('تعديل فاتورة');

export type ForeignEntry = { index: number; invId: string; amount: number; date: string; description: string; payIndex: number; paid: number; owner: SalesInvoice };

/** حركات "فاتورة بيع" في كشف العميل رقمها لفاتورة موجودة بس بتاعة عميل تاني */
export const findForeignInvoiceEntries = (cust: any, invoices: SalesInvoice[]): ForeignEntry[] => {
  const out: ForeignEntry[] = [];
  const hist: any[] = cust?.history || [];
  hist.forEach((h, i) => {
    const d = String(h?.description || '');
    if (!isSaleDesc(d)) return;
    const m = d.match(/#([A-Za-z0-9-]+)/);
    if (!m) return;
    const inv = invoices.find(x => x.id === m[1] && !x.isDeleted);
    if (!inv || invoiceBelongsTo(cust, inv)) return;
    const nx = hist[i + 1];
    const hasPay = !!nx && Number(nx.amount) > 0 && String(nx.description || '').includes('دفعة') && !String(nx.description || '').includes('فاتورة بيع');
    out.push({ index: i, invId: m[1], amount: Number(h.amount) || 0, date: h.date, description: d, payIndex: hasPay ? i + 1 : -1, paid: hasPay ? Number(nx.amount) : 0, owner: inv });
  });
  return out;
};

export type RepairInput = { items: { itemCode: string; itemName: string; quantity: number; price: number }[]; paymentMethod: string; date: string; time: string; branchId: string; area?: string };
export type RepairPlan = { error?: string; invoice?: any; renameHistory?: (h: any[]) => any[]; treasuryOld?: TreasuryTransaction; treasuryNew?: TreasuryTransaction; treasuryNote?: string };

export const planForeignRepair = (cust: any, invoices: SalesInvoice[], treasury: TreasuryTransaction[], oldId: string, newId: string, input: RepairInput): RepairPlan => {
  const entries = findForeignInvoiceEntries(cust, invoices).filter(e => e.invId === oldId);
  if (entries.length !== 1) return { error: entries.length === 0 ? 'الحركة مش موجودة أو اتصلحت قبل كده.' : 'فيه أكتر من حركة بنفس الرقم، مينفعش أصلحها أوتوماتيك.' };
  const e = entries[0];
  const items = (input.items || []).filter(it => Number(it.quantity) > 0).map(it => ({ itemCode: it.itemCode, itemName: it.itemName, quantity: Number(it.quantity), price: Number(it.price) || 0, total: r2(Number(it.quantity) * (Number(it.price) || 0)) }));
  if (!items.length) return { error: 'ضيف الأصناف الأول.' };
  const total = r2(items.reduce((a, it) => a + it.total, 0));
  if (Math.abs(total + e.amount) > 0.01) return { error: `مجموع الأصناف (${total.toLocaleString()}) لازم يساوي قيمة الحركة في الكشف (${Math.abs(e.amount).toLocaleString()}).` };
  const paid = e.paid;
  const now = Date.now();
  const invoice: any = {
    id: newId, branchId: input.branchId, area: input.area || cust.area || '', date: input.date || e.date, time: input.time || '',
    customerCode: cust.code, customerName: cust.name, customerPhone: cust.phone || '',
    createdAt: new Date().toISOString(), timestamp: now,
    items, total, paidAmount: paid, remainingAmount: r2(Math.max(0, total - paid)),
    previousBalance: 0, currentBalance: 0,
    ...(paid > 0 ? { paymentMethod: input.paymentMethod } : {}),
    reviewStatus: 'PENDING_REVIEW', restoredFromInvoiceId: oldId
  };
  const renameHistory = (h: any[]) => h.map(x => {
    const d = String(x?.description || '');
    return isSaleDesc(d) && refRe(oldId).test(d) ? { ...x, description: d.split('#' + oldId).join('#' + newId) } : x;
  });
  const plan: RepairPlan = { invoice, renameHistory };
  if (paid > 0) {
    const cands = treasury.filter(t => (t.invoiceNumber === oldId || t.invoiceNumber === '#' + oldId) && Math.abs(Number(t.credit) - paid) < 0.01 &&
      (String(t.description || '').includes(cust.name) || String(t.description || '').includes(cust.code)));
    if (cands.length === 1) {
      const t = cands[0];
      plan.treasuryOld = t;
      plan.treasuryNew = { ...t, id: t.id.includes(oldId) ? t.id.split(oldId).join(newId) : `T_INV_${newId}_${now}`, invoiceNumber: newId, description: String(t.description || '').split('#' + oldId).join('#' + newId) };
    } else if (cands.length === 0) {
      // حركة الخزنة بتاعة الفاتورة اتمسحت (تعديل فاتورة تانية بنفس الرقم بيمسح كل حركات الخزنة بالرقم ده) → نسجّلها من جديد
      plan.treasuryNew = {
        id: `T_INV_${newId}_${now}`, createdAt: new Date().toISOString(), timestamp: now, branchId: input.branchId as any,
        invoiceNumber: newId, date: input.date || e.date, credit: paid, debit: 0, balance: 0, paymentMethod: input.paymentMethod as any,
        description: paid >= total
          ? `تحصيل كلي فاتورة بيع #${newId} - العميل (${cust.name}) [استرجاع]`
          : `تحصيل دفعة من فاتورة بيع #${newId} - العميل (${cust.name}) [استرجاع - متبقي: ${r2(total - paid).toLocaleString()}]`
      } as TreasuryTransaction;
      plan.treasuryNote = 'حركة الخزنة كانت ناقصة فاتسجّلت من جديد.';
    } else plan.treasuryNote = 'فيه أكتر من حركة خزنة مطابقة، سبتها زي ما هي (راجعها يدوي).';
  }
  return plan;
};
