// المساعد الذكي: محرك التحليل. كل الدوال هنا "قراءة فقط": بتاخد نسخة من البيانات وبترجع نتايج،
// ومبتكتبش في أي مكان ومبتغيّرش أي رصيد أو فاتورة أو معادلة في البرنامج.

const DAY = 86400000;

export type BranchScope = 'ALL' | 'MARG' | 'NOZHA';

export interface AssistantSettings {
  lapseFactor: number;      // العميل يعتبر منقطع لو غاب أكتر من (عادته × الرقم ده)
  minOrders: number;        // أقل عدد أيام شراء عشان نعرف عادة العميل
  dropPct: number;          // نسبة نزول المشتريات اللي تنبّه
  overdueDays: number;      // عدد الأيام اللي بعدها الدين يعتبر متأخر
  highDebt: number;         // 0 = تلقائي
  payoutPct: number;        // نسبة مستحقات الموردين اللي هتسددها الأسبوع ده
}

export const DEFAULT_SETTINGS: AssistantSettings = {
  lapseFactor: 2, minOrders: 3, dropPct: 40, overdueDays: 21, highDebt: 0, payoutPct: 25,
};

export const dayNum = (s: any): number | null => {
  const str = String(s || '');
  const m = str.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
  const m2 = str.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m2) return Math.floor(Date.UTC(+m2[3], +m2[2] - 1, +m2[1]) / DAY);
  return null;
};
export const dayLabel = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export const todayNum = (d: Date = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const num = (v: any) => { const n = Number(v); return isFinite(n) ? n : 0; };
const round = (n: number) => Math.round(n);

export interface EngineInput {
  customers: any[];
  invoices: any[];
  treasury: any[];
  products: any[];
  suppliers: any[];
  employees: any[];
  balanceOf: (c: any) => number;
  today: number;            // رقم اليوم (dayNum)
  branch: BranchScope;
  settings: AssistantSettings;
}

export interface CustomerRef { code: string; name: string; phone?: string; branchId: string; area?: string; }

export interface LapsedItem extends CustomerRef {
  lastDay: number; daysSince: number; usualGap: number; orders: number; monthlyAvg: number; debt: number; longGone: boolean; score: number;
}
export interface DebtItem extends CustomerRef {
  debt: number; oldestAge: number; daysSincePay: number | null; lastPayAmount: number; lastPayDay: number | null;
  reasons: string[]; score: number; monthlyAvg: number; paidRecently: boolean;
}
export interface DeclineItem extends CustomerRef {
  prevMonthly: number; lastMonth: number; dropPct: number; debt: number; score: number;
}
export interface ProductAlert {
  code: string; name: string; kind: 'DECLINE' | 'RUNOUT' | 'SLOW';
  stock: number; recent: number; prev: number; dropPct: number; coverDays: number | null; stockValue: number; score: number;
}
export interface CashPlan {
  cashNow: number; cashMarg: number; cashNozha: number;
  payables: number; payoutAmount: number; salaries: number; weeklyExpenses: number;
  need: number; gap: number;
  topSuppliers: { code: string; name: string; owed: number }[];
  collectFirst: DebtItem[]; collectTotal: number;
}
export interface EngineResult {
  lapsed: LapsedItem[]; debts: DebtItem[]; declines: DeclineItem[]; products: ProductAlert[]; cash: CashPlan;
  summary: { lapsed: number; debtCount: number; debtTotal: number; declines: number; products: number; gap: number };
  highDebtLimit: number;
}

const inBranch = (b: any, scope: BranchScope) => scope === 'ALL' || (b || 'MARG') === scope;

export const stockOf = (p: any, scope: BranchScope): number => {
  const marg = num(p.quantityMarg ?? p.branchQuantities?.MARG);
  const nozha = num(p.quantityNozha ?? p.branchQuantities?.NOZHA);
  if (scope === 'MARG') return marg;
  if (scope === 'NOZHA') return nozha;
  const hasSplit = p.quantityMarg !== undefined || p.quantityNozha !== undefined || p.branchQuantities;
  return hasSplit ? marg + nozha : num(p.quantity);
};

export function analyze(inp: EngineInput): EngineResult {
  const { today, branch, settings: S } = inp;
  const customers = inp.customers.filter(c => c && !c.isDeleted);
  const custByCode = new Map<string, any>();
  customers.forEach(c => custByCode.set(String(c.code), c));

  // ---------- فواتير كل عميل ----------
  const invs = inp.invoices.filter(i => i && !i.isDeleted);
  const invById = new Map<string, any>();
  invs.forEach(i => invById.set(String(i.id), i));
  const byCust = new Map<string, { day: number; total: number; paid: number }[]>();
  invs.forEach(i => {
    const d = dayNum(i.date); if (d === null) return;
    const k = String(i.customerCode);
    if (!byCust.has(k)) byCust.set(k, []);
    byCust.get(k)!.push({ day: d, total: num(i.total), paid: num(i.paidAmount ?? i.paid) });
  });
  byCust.forEach(a => a.sort((x, y) => x.day - y.day));

  // ---------- مدفوعات كل عميل (من الخزنة، ومن الفواتير اللي ملهاش حركة خزنة) ----------
  const pays = new Map<string, { day: number; amount: number }[]>();
  const addPay = (code: string, day: number, amount: number) => {
    if (!pays.has(code)) pays.set(code, []);
    pays.get(code)!.push({ day, amount });
  };
  const invWithTreasury = new Set<string>();
  inp.treasury.forEach(t => {
    const credit = num(t.credit);
    if (credit <= 0) return;
    if (t.source === 'DAY_OPEN' || t.source === 'TRANSFER' || t.source === 'PURCHASE') return;
    const day = dayNum(t.date); if (day === null) return;
    let code = '';
    if (t.entityType === 'CUSTOMER' && t.entityCode) code = String(t.entityCode);
    else if (t.invoiceNumber && invById.has(String(t.invoiceNumber))) { code = String(invById.get(String(t.invoiceNumber)).customerCode); invWithTreasury.add(String(t.invoiceNumber)); }
    else {
      const m = String(t.description || '').match(/\(([A-Za-z]*\d+)\)/);
      if (m && custByCode.has(m[1])) code = m[1];
    }
    if (code && custByCode.has(code)) addPay(code, day, credit);
  });
  invs.forEach(i => {
    const paid = num(i.paidAmount ?? i.paid);
    if (paid > 0 && !invWithTreasury.has(String(i.id))) {
      const d = dayNum(i.date); if (d !== null) addPay(String(i.customerCode), d, paid);
    }
  });
  pays.forEach(a => a.sort((x, y) => x.day - y.day));

  const scoped = customers.filter(c => inBranch(c.branchId, branch));
  const ref = (c: any): CustomerRef => ({ code: String(c.code), name: c.name, phone: c.phone, branchId: c.branchId || 'MARG', area: c.area });
  const debtOf = (c: any) => { const b = inp.balanceOf(c); return b < 0 ? -b : 0; };
  const monthlyOf = (arr: { day: number; total: number }[], endDay: number) => {
    const from = endDay - 89;
    return arr.filter(x => x.day >= from && x.day <= endDay).reduce((s, x) => s + x.total, 0) / 3;
  };

  // ---------- 1) عملاء انقطعوا ----------
  const lapsed: LapsedItem[] = [];
  scoped.forEach(c => {
    const arr = byCust.get(String(c.code)); if (!arr) return;
    const days = Array.from(new Set(arr.map(x => x.day))).sort((a, b) => a - b);
    if (days.length < S.minOrders) return;
    const gaps: number[] = [];
    for (let i = 1; i < days.length; i++) gaps.push(days[i] - days[i - 1]);
    const usual = Math.max(1, median(gaps.slice(-12)));
    const last = days[days.length - 1];
    const since = today - last;
    const threshold = Math.max(usual * S.lapseFactor, usual + 7);
    if (since <= threshold || since > 365) return;
    const monthly = monthlyOf(arr, last);
    const longGone = since > Math.max(180, usual * 8);
    lapsed.push({
      ...ref(c), lastDay: last, daysSince: since, usualGap: round(usual), orders: days.length, monthlyAvg: round(monthly),
      debt: round(debtOf(c)), longGone, score: (longGone ? 0.2 : 1) * monthly * (since / usual),
    });
  });
  lapsed.sort((a, b) => b.score - a.score);

  // ---------- 2) تحصيل ----------
  const debtors = customers.filter(c => debtOf(c) > 0);
  const allDebts = debtors.map(c => debtOf(c)).sort((a, b) => a - b);
  const p75 = allDebts.length ? allDebts[Math.floor(allDebts.length * 0.75)] : 0;
  const highLimit = S.highDebt > 0 ? S.highDebt : Math.max(10000, p75);

  const debts: DebtItem[] = [];
  scoped.forEach(c => {
    const debt = debtOf(c);
    if (debt < 500) return;
    const arr = byCust.get(String(c.code)) || [];
    // عمر الدين: نمشي من أحدث فاتورة لورا لحد ما مجموعها يغطي الدين
    let remaining = debt; let age = 0; let covered = false;
    for (let i = arr.length - 1; i >= 0; i--) {
      remaining -= arr[i].total;
      if (remaining <= 0) { age = today - arr[i].day; covered = true; break; }
    }
    if (!covered) age = arr.length ? today - arr[0].day : 0;
    const p = pays.get(String(c.code)) || [];
    const lastPay = p.length ? p[p.length - 1] : null;
    const daysSincePay = lastPay ? today - lastPay.day : null;
    const payDays = Array.from(new Set(p.map(x => x.day)));
    const payGaps: number[] = [];
    for (let i = 1; i < payDays.length; i++) payGaps.push(payDays[i] - payDays[i - 1]);
    const usualPay = payGaps.length >= 2 ? median(payGaps.slice(-8)) : 0;
    const reasons: string[] = [];
    if (debt >= highLimit) reasons.push('مديونية عالية');
    if (age >= S.overdueDays) reasons.push(`أقدم دين من ${age} يوم`);
    const noPayLimit = Math.max(S.overdueDays, usualPay * 1.5);
    if (daysSincePay === null ? arr.length > 0 && (today - arr[0].day) >= 7 : daysSincePay >= noPayLimit) {
      reasons.push(daysSincePay === null ? 'عمره ما دفع' : `مدفعش من ${daysSincePay} يوم`);
    }
    if (!reasons.length) return;
    const monthly = arr.length ? monthlyOf(arr, arr[arr.length - 1].day) : 0;
    debts.push({
      ...ref(c), debt: round(debt), oldestAge: age, daysSincePay, lastPayAmount: lastPay ? round(lastPay.amount) : 0,
      lastPayDay: lastPay ? lastPay.day : null, reasons, monthlyAvg: round(monthly),
      score: debt * (1 + Math.max(age, daysSincePay ?? age) / 30), paidRecently: daysSincePay !== null && daysSincePay <= 10,
    });
  });
  debts.sort((a, b) => b.score - a.score);

  // ---------- 3) نزول المشتريات ----------
  const lapsedCodes = new Set(lapsed.map(l => l.code));
  const declines: DeclineItem[] = [];
  scoped.forEach(c => {
    if (lapsedCodes.has(String(c.code))) return;
    const arr = byCust.get(String(c.code)); if (!arr) return;
    const last30 = arr.filter(x => x.day > today - 30 && x.day <= today).reduce((s, x) => s + x.total, 0);
    const prev = arr.filter(x => x.day > today - 120 && x.day <= today - 30).reduce((s, x) => s + x.total, 0) / 3;
    if (prev < 10000) return;
    const drop = ((prev - last30) / prev) * 100;
    if (drop >= S.dropPct) {
      declines.push({ ...ref(c), prevMonthly: round(prev), lastMonth: round(last30), dropPct: Math.round(drop), debt: round(debtOf(c)), score: (prev - last30) });
    }
  });
  declines.sort((a, b) => b.score - a.score);

  // ---------- 4) الأصناف ----------
  const sold = new Map<string, Map<number, number>>();
  invs.forEach(i => {
    if (!inBranch(i.branchId, branch)) return;
    const d = dayNum(i.date); if (d === null || d > today) return;
    (i.items || []).forEach((it: any) => {
      const k = String(it.itemCode);
      if (!sold.has(k)) sold.set(k, new Map());
      const m = sold.get(k)!;
      m.set(d, (m.get(d) || 0) + num(it.quantity));
    });
  });
  const sumRange = (m: Map<number, number> | undefined, from: number, to: number) => {
    if (!m) return 0; let s = 0; m.forEach((q, d) => { if (d >= from && d <= to) s += q; }); return s;
  };
  const productAlerts: ProductAlert[] = [];
  inp.products.forEach(p => {
    if (!p || p.isDeleted) return;
    const m = sold.get(String(p.code));
    const stock = stockOf(p, branch);
    const cost = num(p.avgCost ?? p.cost);
    const recent = sumRange(m, today - 13, today);
    const prev = sumRange(m, today - 69, today - 14) / 4;
    const avg28 = sumRange(m, today - 27, today) / 28;
    const cover = avg28 > 0 ? stock / avg28 : null;
    if (avg28 > 0 && stock >= 0 && cover !== null && cover <= 7) {
      productAlerts.push({ code: String(p.code), name: p.name, kind: 'RUNOUT', stock, recent: round(recent), prev: round(prev), dropPct: 0, coverDays: Math.max(0, Math.round(cover * 10) / 10), stockValue: round(stock * cost), score: 1000 + avg28 * (8 - Math.min(cover, 7)) });
      return;
    }
    if (prev >= 20 && recent < prev * 0.5) {
      productAlerts.push({ code: String(p.code), name: p.name, kind: 'DECLINE', stock, recent: round(recent), prev: round(prev), dropPct: Math.round((1 - recent / prev) * 100), coverDays: cover, stockValue: round(stock * cost), score: 500 + (prev - recent) });
      return;
    }
    const last45 = sumRange(m, today - 44, today);
    const value = stock * cost;
    if (stock > 0 && last45 === 0 && value >= 5000) {
      productAlerts.push({ code: String(p.code), name: p.name, kind: 'SLOW', stock, recent: 0, prev: round(prev), dropPct: 100, coverDays: null, stockValue: round(value), score: value / 1000 });
    }
  });
  productAlerts.sort((a, b) => b.score - a.score);

  // ---------- 5) السيولة ----------
  const sumTreasury = (b: BranchScope) => inp.treasury
    .filter(t => inBranch(t.branchId, b))
    .reduce((s, t) => s + num(t.credit) - num(t.debit), 0);
  const cashMarg = sumTreasury('MARG'); const cashNozha = sumTreasury('NOZHA');
  const cashNow = cashMarg + cashNozha;
  const sup = inp.suppliers.filter(s => s && !s.isDeleted && num(s.balance) < 0);
  const payables = sup.reduce((s, x) => s + -num(x.balance), 0);
  const topSuppliers = sup.map(s => ({ code: String(s.code), name: s.name, owed: round(-num(s.balance)) })).sort((a, b) => b.owed - a.owed).slice(0, 5);
  const salaries = inp.employees.filter(e => e && !e.isDeleted && num(e.balance) < 0).reduce((s, e) => s + -num(e.balance), 0);
  const from28 = today - 27;
  const exp28 = inp.treasury.filter(t => {
    const d = dayNum(t.date); if (d === null || d < from28 || d > today) return false;
    if (num(t.debit) <= 0) return false;
    if (['TRANSFER', 'DAY_CLOSE', 'DAY_OPEN', 'PURCHASE'].includes(t.source)) return false;
    if (t.entityType === 'SUPPLIER' || t.entityType === 'EMPLOYEE') return false;
    return true;
  }).reduce((s, t) => s + num(t.debit), 0);
  const weeklyExpenses = exp28 / 4;
  const payoutAmount = payables * (S.payoutPct / 100);
  const need = payoutAmount + salaries + weeklyExpenses;
  const gap = Math.max(0, need - cashNow);

  // مين نكلمه عشان نغطي الفجوة: الأعلى مبلغاً والأنتظم في الدفع
  const candidates = [...debts].filter(d => d.debt >= 1000).map(d => {
    const rel = d.paidRecently ? 1.2 : d.daysSincePay === null ? 0.4 : d.daysSincePay < 45 ? 1 : 0.6;
    return { d, w: Math.min(d.debt, Math.max(d.monthlyAvg, d.lastPayAmount, 1000) * 2) * rel };
  }).sort((a, b) => b.w - a.w);
  const collectFirst: DebtItem[] = []; let acc = 0;
  for (const c of candidates) { if (acc >= gap && collectFirst.length >= 3) break; collectFirst.push(c.d); acc += c.d.debt; if (collectFirst.length >= 8) break; }

  const cash: CashPlan = {
    cashNow: round(cashNow), cashMarg: round(cashMarg), cashNozha: round(cashNozha), payables: round(payables), payoutAmount: round(payoutAmount),
    salaries: round(salaries), weeklyExpenses: round(weeklyExpenses), need: round(need), gap: round(gap), topSuppliers,
    collectFirst, collectTotal: round(acc),
  };

  return {
    lapsed, debts, declines, products: productAlerts, cash, highDebtLimit: round(highLimit),
    summary: {
      lapsed: lapsed.length, debtCount: debts.length, debtTotal: round(debts.reduce((s, d) => s + d.debt, 0)),
      declines: declines.length, products: productAlerts.length, gap: round(gap),
    },
  };
}

// ---------- إحصائية نشاط المستخدمين ----------
export interface AuditLite { ts: number; userId?: string; username?: string; userName?: string; action?: string; collection?: string; derived?: boolean; system?: boolean; device?: string; }

export interface UserUsage {
  key: string; name: string; username: string;
  activeMinutes: number; sessions: number; lastSeen: number | null; actions: number; logins: number;
  devices: string[]; salesCount: number; salesTotal: number; purchasesCount: number; byDay: Record<string, number>;
}

/** تقدير مدة الاستخدام من سجل النشاط: أي حركتين بينهم أقل من 20 دقيقة يعتبروا جلسة واحدة. */
export function computeUsage(users: any[], audit: AuditLite[], invoices: any[], purchases: any[], from: number, to: number, gapMin = 20): UserUsage[] {
  const rows = new Map<string, UserUsage>();
  const keyOf = (u: any) => String(u.id || u.username);
  users.forEach(u => rows.set(keyOf(u), {
    key: keyOf(u), name: u.fullName || u.username, username: u.username, activeMinutes: 0, sessions: 0, lastSeen: null,
    actions: 0, logins: 0, devices: [], salesCount: 0, salesTotal: 0, purchasesCount: 0, byDay: {},
  }));
  const byUser = new Map<string, AuditLite[]>();
  audit.forEach(a => {
    if (a.ts < from || a.ts > to) return;
    const u = users.find(x => String(x.id) === String(a.userId) || x.username === a.username);
    if (!u) return;
    const k = keyOf(u);
    if (!byUser.has(k)) byUser.set(k, []);
    byUser.get(k)!.push(a);
  });
  byUser.forEach((list, k) => {
    const r = rows.get(k)!;
    list.sort((a, b) => a.ts - b.ts);
    let sStart = list[0].ts; let sLast = list[0].ts; let sessions = 1; let ms = 0;
    for (let i = 1; i < list.length; i++) {
      if (list[i].ts - sLast > gapMin * 60000) { ms += (sLast - sStart) + 2 * 60000; sStart = list[i].ts; sessions++; }
      sLast = list[i].ts;
    }
    ms += (sLast - sStart) + 2 * 60000;
    r.activeMinutes = Math.round(ms / 60000);
    r.sessions = sessions;
    r.lastSeen = list[list.length - 1].ts;
    r.actions = list.filter(a => !a.derived && !a.system && a.action !== 'login' && a.action !== 'logout').length;
    r.logins = list.filter(a => a.action === 'login').length;
    r.devices = Array.from(new Set(list.map(a => String(a.device || '').trim()).filter(Boolean))).slice(0, 4);
    list.forEach(a => { const d = new Date(a.ts).toLocaleDateString('en-CA'); r.byDay[d] = (r.byDay[d] || 0) + 1; });
  });
  const inRange = (dateStr: any) => { const d = dayNum(dateStr); if (d === null) return false; return d * DAY + 12 * 3600000 >= from - DAY && d * DAY <= to; };
  const match = (u: any, doc: any) => (doc.createdBy && String(doc.createdBy) === String(u.id)) || (!doc.createdBy && doc.createdByName && doc.createdByName === (u.fullName || u.username));
  users.forEach(u => {
    const r = rows.get(keyOf(u))!;
    invoices.filter(i => !i.isDeleted && match(u, i) && inRange(i.date)).forEach(i => { r.salesCount++; r.salesTotal += num(i.total); });
    purchases.filter(p => !p.isDeleted && match(u, p) && inRange(p.date)).forEach(() => { r.purchasesCount++; });
  });
  return Array.from(rows.values()).sort((a, b) => b.activeMinutes - a.activeMinutes || b.salesCount - a.salesCount);
}
