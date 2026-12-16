// إكرامية العمال: كل بند كود 116 في أي فاتورة. الحساب بيتاخد من الفواتير مباشرة (للعرض بس، مفيش أي رصيد أو فاتورة بتتغير).
import { entryMs, businessKey } from './businessDay';

export const GRATUITY_CODE = '116';
export type GBranch = 'MARG' | 'NOZHA';
export type GStart = Partial<Record<GBranch, number>>;

const r2 = (n: number) => Math.round(n * 100) / 100;

export function invGratuity(inv: any): number {
  let s = 0;
  for (const it of (inv?.items || [])) {
    if (String(it?.itemCode ?? '').trim() === GRATUITY_CODE) s += Number(it.total ?? (Number(it.quantity || 0) * Number(it.price || 0))) || 0;
  }
  return r2(s);
}

export const gBranchOf = (x: any): GBranch => (x?.branchId === 'NOZHA' ? 'NOZHA' : 'MARG');

export interface GSummary { collected: number; paid: number; remaining: number }

/** الرصيد من آخر مسح لكل فرع: اللي اتجمع − اللي اتصرف */
export function gratuitySummary(invoices: any[], treasury: any[], start: GStart): Record<GBranch, GSummary> {
  const out: Record<GBranch, GSummary> = { MARG: { collected: 0, paid: 0, remaining: 0 }, NOZHA: { collected: 0, paid: 0, remaining: 0 } };
  for (const inv of invoices) {
    const g = invGratuity(inv); if (!g) continue;
    const b = gBranchOf(inv);
    if (entryMs(inv) >= (start[b] || 0)) out[b].collected += g;
  }
  for (const t of treasury) {
    if (t?.source !== 'GRATUITY') continue;
    const b = gBranchOf(t);
    if (entryMs(t) >= (start[b] || 0)) out[b].paid += Number(t.debit || 0);
  }
  (['MARG', 'NOZHA'] as GBranch[]).forEach(b => { out[b].collected = r2(out[b].collected); out[b].paid = r2(out[b].paid); out[b].remaining = r2(out[b].collected - out[b].paid); });
  return out;
}

export interface DayRow { day: string; MARG: number; NOZHA: number; total: number }

/** تفصيل يومي (بيوم العمل 8ص→8ص) لفترة من/إلى (YYYY-MM-DD، شاملة الطرفين) — مستقل عن المسح */
export function gratuityDaily(invoices: any[], from: string, to: string): { rows: DayRow[]; totals: Record<GBranch | 'total', number> } {
  const m = new Map<string, DayRow>();
  for (const inv of invoices) {
    const g = invGratuity(inv); if (!g) continue;
    const day = businessKey(inv); if (!day || (from && day < from) || (to && day > to)) continue;
    const row = m.get(day) || { day, MARG: 0, NOZHA: 0, total: 0 };
    row[gBranchOf(inv)] += g; row.total += g; m.set(day, row);
  }
  const rows = [...m.values()].sort((a, b) => a.day.localeCompare(b.day)).map(r => ({ day: r.day, MARG: r2(r.MARG), NOZHA: r2(r.NOZHA), total: r2(r.total) }));
  const totals = { MARG: 0, NOZHA: 0, total: 0 };
  rows.forEach(r => { totals.MARG += r.MARG; totals.NOZHA += r.NOZHA; totals.total += r.total; });
  return { rows, totals: { MARG: r2(totals.MARG), NOZHA: r2(totals.NOZHA), total: r2(totals.total) } };
}
