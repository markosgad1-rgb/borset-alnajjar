// فحص (قراءة بس): بيدوّر في كشف كل عميل على فاتورة بيع حركتها مكتوبة أكتر من مرة (نفس الرقم).
// مفيش أي تعديل على البيانات هنا.
export interface DupInvoiceFinding {
  code: string;
  name: string;
  invoiceId: string;
  count: number;          // عدد مرات ظهور حركة الفاتورة في الكشف
  dates: string[];
  extraDebit: number;     // مجموع مدين النسخ الزايدة
  extraCredit: number;    // مجموع دفعات النسخ الزايدة (الدفعة اللي بعد الحركة مباشرة)
  net: number;            // الأثر الزايد على الرصيد (سالب = مديونية زايدة)
}

const INV_RE = /^\s*فاتورة بيع\s*#([^\s(]+)/;
const r2 = (n: number) => Math.round(n * 100) / 100;

export const findDuplicateInvoiceEntries = (cust: any): DupInvoiceFinding[] => {
  const h: any[] = Array.isArray(cust?.history) ? cust.history : [];
  const byId = new Map<string, number[]>();
  h.forEach((e, i) => {
    const m = INV_RE.exec(String(e?.description || ''));
    if (!m) return;
    if (!(Number(e?.amount) < 0)) return;
    const id = m[1].trim();
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id)!.push(i);
  });
  const out: DupInvoiceFinding[] = [];
  byId.forEach((idxs, invoiceId) => {
    if (idxs.length < 2) return;
    let extraDebit = 0, extraCredit = 0;
    for (const i of idxs.slice(1)) {
      extraDebit += Math.abs(Number(h[i].amount) || 0);
      const nx = h[i + 1];
      if (nx && Number(nx.amount) > 0 && /^\s*دفعة/.test(String(nx.description || '')) && !/^(cust_pay_|trans_)/.test(String(nx.id || '')) && !/^(T_COL_|TR\d)/.test(String(nx.paymentId || ''))) extraCredit += Number(nx.amount) || 0;
    }
    out.push({
      code: String(cust.code || ''), name: String(cust.name || ''), invoiceId, count: idxs.length,
      dates: idxs.map(i => String(h[i].date || '')),
      extraDebit: r2(extraDebit), extraCredit: r2(extraCredit), net: r2(extraCredit - extraDebit)
    });
  });
  return out;
};
