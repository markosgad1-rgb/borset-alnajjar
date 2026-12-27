// تجميع حركات الخزنة بتاعة عهد الموزعين (عرض بس — مفيش أي تأثير على الأرصدة ولا الحركات نفسها)
export interface RouteLookup { rsById: Map<string, any>; rsByInv: Map<string, any>; rById: Map<string, any> }

export const buildRouteLookup = (routes: any[] | undefined, routeSales: any[] | undefined): RouteLookup => {
  const rsById = new Map<string, any>(); const rsByInv = new Map<string, any>(); const rById = new Map<string, any>();
  (routeSales || []).forEach(s => { rsById.set(String(s.id), s); if (s.invoiceId) rsByInv.set(String(s.invoiceId), s); });
  (routes || []).forEach(r => rById.set(String(r.id), r));
  return { rsById, rsByInv, rById };
};

export const routeOfTx = (lk: RouteLookup, t: any): any | null => {
  const rs = (t.routeSaleId && lk.rsById.get(String(t.routeSaleId))) || (t.invoiceNumber && lk.rsByInv.get(String(t.invoiceNumber).replace(/^#/, ''))) || null;
  return rs ? (lk.rById.get(String(rs.routeId)) || null) : null;
};

const credOf = (x: any) => Number(x.credit) || (x.type === 'INCOME' ? Number(x.amount) || 0 : 0);
const debOf = (x: any) => Number(x.debit) || (x.type === 'EXPENSE' ? Number(x.amount) || 0 : 0);

export type GroupedRow = { kind: 'row'; t: any } | { kind: 'group'; key: string; first: any; members: any[]; route: any; credit: number; debit: number };

/** بيجمّع حركات كل عهدة (في نفس الخزنة وطريقة الدفع) في سطر واحد؛ العهدة اللي ليها حركة واحدة بس بتفضل عادية. ترتيب الصفوف بيفضل زي ما هو. */
export const groupRouteRows = (rows: any[], lk: RouteLookup, enabled: boolean): GroupedRow[] => {
  if (!enabled) return rows.map(t => ({ kind: 'row' as const, t }));
  const keyOf = (t: any) => { const r = routeOfTx(lk, t); return r ? `${r.id}|${t.branchId || 'MARG'}|${t.subId || ''}|${t.paymentMethod || 'CASH'}` : null; };
  const groups = new Map<string, any[]>();
  rows.forEach(t => { const k = keyOf(t); if (k) { const a = groups.get(k) || []; a.push(t); groups.set(k, a); } });
  const out: GroupedRow[] = []; const done = new Set<string>();
  rows.forEach(t => {
    const k = keyOf(t);
    if (!k || (groups.get(k) || []).length < 2) { out.push({ kind: 'row', t }); return; }
    if (done.has(k)) return; done.add(k);
    const members = groups.get(k)!;
    out.push({ kind: 'group', key: k, first: t, members, route: routeOfTx(lk, t), credit: members.reduce((a, x) => a + credOf(x), 0), debit: members.reduce((a, x) => a + debOf(x), 0) });
  });
  return out;
};
