import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where, writeBatch, increment } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { setDoc } from '../utils/firestoreOffline';
import { trackWrite } from '../utils/connectionStatus';
import { useERP } from '../context/ERPContext';
import { canDo } from '../utils/permissions';
import { currentBusinessDay } from '../utils/businessDay';
import { Store, ShoppingCart, Minus, Plus, Trash2, Printer, Banknote, Smartphone, Wallet, Package, BarChart3, Ban, X, Check } from 'lucide-react';

// ===== القطاعي: قسم مستقل تمامًا (مخزن + خزنة + كاشير + إيصال) — مالوش أي علاقة بالفواتير ولا العملاء ولا الخزنة الرئيسية =====
// التخزين (كولكشنز مستقلة):
//   retailItems  : أصناف الفرع والمخزون بالبيضة (qtyEggs) — بيتغيّر بـ increment (آمن لو جهازين شغالين)
//   retailSales  : كل بيعة (إيصال)
//   retailBoxes  : رصيد خزنة الفرع (كاش / فودافون / إنستا باي) — بيتغيّر بـ increment مع كل بيعة في نفس العملية
//   retailMoves  : حركات الخزنة اليدوية + حركات المخزن + قفل الوردية (سجل)

export const RETAIL_BRANCHES: { id: string; name: string }[] = [
  { id: 'R_NOZHA', name: 'قطاعي النزهة' },
];
const EGGS_PER_TRAY = 30;

type Method = 'CASH' | 'VODAFONE' | 'INSTA';
const METHODS: { id: Method; label: string; key: 'cash' | 'vodafone' | 'insta'; icon: React.ReactNode }[] = [
  { id: 'CASH', label: 'كاش', key: 'cash', icon: <Banknote size={16} /> },
  { id: 'VODAFONE', label: 'فودافون كاش', key: 'vodafone', icon: <Smartphone size={16} /> },
  { id: 'INSTA', label: 'إنستا باي', key: 'insta', icon: <Smartphone size={16} /> },
];
const mKey = (m: string) => (METHODS.find(x => x.id === m)?.key || 'cash');
const mLabel = (m: string) => METHODS.find(x => x.id === m)?.label || m;

interface RItem { id: string; branch: string; name: string; trayPrice: number; eggPrice: number; qtyEggs: number; active?: boolean }
interface SaleLine { id: string; name: string; unit: 'TRAY' | 'EGG'; qty: number; eggs: number; unitPrice: number; total: number }
interface RSale { id: string; branch: string; day: string; ts: number; at: string; no: string; dev: string; cashier: string; items: SaleLine[]; total: number; method: Method; status: 'OK' | 'VOID'; voidedBy?: string; voidedAt?: string }
interface RMove { id: string; branch: string; day: string; ts: number; at: string; type: string; box?: 'cash' | 'vodafone' | 'insta'; dir?: 'IN' | 'OUT'; amount?: number; note?: string; by?: string; status?: 'OK' | 'VOID'; extra?: any }
interface RBox { cash: number; vodafone: number; insta: number }

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const money = (n: number) => r2(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const stockLabel = (eggs: number) => {
  const neg = eggs < 0; const e = Math.abs(Math.round(eggs));
  const t = Math.floor(e / EGGS_PER_TRAY); const rem = e % EGGS_PER_TRAY;
  return `${neg ? '-' : ''}${t} طبق${rem ? ` + ${rem} بيضة` : ''}`;
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const hhmm = (iso: string) => { try { return new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const fullDt = (iso: string) => { try { return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
const lget = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const lset = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

// ===== الإيصال =====
const printReceipt = (s: RSale, branchName: string, paper: '58' | '80') => {
  const w = paper === '58' ? '48mm' : '72mm';
  const rows = s.items.map(l => `<tr><td>${l.name}<br><small>${l.qty} ${l.unit === 'TRAY' ? 'طبق' : 'بيضة'} × ${money(l.unitPrice)}</small></td><td class="n">${money(l.total)}</td></tr>`).join('');
  const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>إيصال ${s.no}</title><style>
    @page{margin:0} body{font-family:Tahoma,Arial,sans-serif;width:${w};margin:0 auto;padding:3mm 0;font-size:12px;color:#000}
    h1{font-size:15px;text-align:center;margin:0 0 2px} .c{text-align:center} small{color:#333}
    table{width:100%;border-collapse:collapse;margin:6px 0} td{padding:2px 0;vertical-align:top} td.n{text-align:left;white-space:nowrap}
    hr{border:0;border-top:1px dashed #000;margin:4px 0} .t{font-size:15px;font-weight:bold;display:flex;justify-content:space-between}
  </style></head><body>
    <h1>بورصة النجار</h1><div class="c">${branchName}</div><hr>
    <div>إيصال رقم: <b>${s.no}</b>${s.status === 'VOID' ? ' <b>(ملغي)</b>' : ''}</div>
    <div>${fullDt(s.at)}</div><div>الكاشير: ${s.cashier || ''}</div><hr>
    <table>${rows}</table><hr>
    <div class="t"><span>الإجمالي</span><span>${money(s.total)} ج</span></div>
    <div>الدفع: ${mLabel(s.method)}</div><hr><div class="c">شكراً لزيارتكم</div>
  </body></html>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const d = f.contentWindow!.document; d.open(); d.write(html); d.close();
  setTimeout(() => { try { f.contentWindow!.focus(); f.contentWindow!.print(); } catch { /* ignore */ } setTimeout(() => f.remove(), 4000); }, 250);
};

type Tab = 'sell' | 'report' | 'stock' | 'treasury';

export const Retail: React.FC = () => {
  const { currentUser } = useERP() as any;
  const canManage = canDo(currentUser, 'retail.manage');
  const canVoid = canDo(currentUser, 'retail.void') || canManage;
  const who = String(currentUser?.fullName || currentUser?.username || '');

  const [branch, setBranch] = useState(RETAIL_BRANCHES[0].id);
  const branchName = RETAIL_BRANCHES.find(b => b.id === branch)?.name || '';
  const [tab, setTab] = useState<Tab>('sell');
  const [items, setItems] = useState<RItem[]>([]);
  const [sales, setSales] = useState<RSale[]>([]);
  const [moves, setMoves] = useState<RMove[]>([]);
  const [box, setBox] = useState<RBox>({ cash: 0, vodafone: 0, insta: 0 });
  const [day, setDay] = useState(currentBusinessDay());
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [paper, setPaper] = useState<'58' | '80'>(lget('retail_paper', '80') === '58' ? '58' : '80');
  const [autoPrint, setAutoPrint] = useState(lget('retail_autoprint', '1') === '1');
  const [dev, setDev] = useState(lget('retail_dev', 'A'));

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.ok ? 3000 : 7000); return () => clearTimeout(t); }, [toast]);

  // ===== الاشتراكات =====
  useEffect(() => {
    setLoaded(false);
    const err = (e: any) => console.error('retail snapshot', e);
    const u1 = onSnapshot(query(collection(db, 'retailItems'), where('branch', '==', branch)), s => { setItems(s.docs.map(d => ({ id: d.id, ...(d.data() as any) }))); setLoaded(true); }, err);
    const u2 = onSnapshot(doc(db, 'retailBoxes', branch), s => { const x: any = s.exists() ? s.data() : {}; setBox({ cash: Number(x.cash || 0), vodafone: Number(x.vodafone || 0), insta: Number(x.insta || 0) }); }, err);
    return () => { u1(); u2(); };
  }, [branch]);
  useEffect(() => {
    const err = (e: any) => console.error('retail snapshot', e);
    const u1 = onSnapshot(query(collection(db, 'retailSales'), where('branch', '==', branch), where('day', '==', day)), s => setSales(s.docs.map(d => ({ id: d.id, ...(d.data() as any) })).sort((a: any, b: any) => b.ts - a.ts) as RSale[]), err);
    const u2 = onSnapshot(query(collection(db, 'retailMoves'), where('branch', '==', branch), where('day', '==', day)), s => setMoves(s.docs.map(d => ({ id: d.id, ...(d.data() as any) })).sort((a: any, b: any) => b.ts - a.ts) as RMove[]), err);
    return () => { u1(); u2(); };
  }, [branch, day]);

  const itemsActive = useMemo(() => items.filter(i => i.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'ar')), [items]);
  const itemById = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);

  // ===== كتابة ذرّية (كل العملية في batch واحد: لو اتنفذت كلها أو ولا حاجة) =====
  const commit = (fn: (b: ReturnType<typeof writeBatch>) => void): Promise<void> => {
    const b = writeBatch(db); fn(b);
    const p = b.commit(); trackWrite(p);
    return p;
  };
  const boxDelta = (b: ReturnType<typeof writeBatch>, key: 'cash' | 'vodafone' | 'insta', delta: number) => {
    b.set(doc(db, 'retailBoxes', branch), { [key]: increment(r2(delta)), updatedAt: new Date().toISOString() }, { merge: true });
  };
  const stockDelta = (b: ReturnType<typeof writeBatch>, itemId: string, deltaEggs: number) => {
    b.set(doc(db, 'retailItems', itemId), { qtyEggs: increment(Math.round(deltaEggs)) }, { merge: true });
  };

  // ======================= البيع =======================
  const [cart, setCart] = useState<{ itemId: string; unit: 'TRAY' | 'EGG'; qty: number }[]>([]);
  const [method, setMethod] = useState<Method>('CASH');
  const [received, setReceived] = useState('');
  const [saving, setSaving] = useState(false);

  const lines: SaleLine[] = useMemo(() => cart.map(c => {
    const it = itemById.get(c.itemId);
    const unitPrice = it ? (c.unit === 'TRAY' ? it.trayPrice : it.eggPrice) : 0;
    return { id: c.itemId, name: it?.name || '؟', unit: c.unit, qty: c.qty, eggs: c.unit === 'TRAY' ? c.qty * EGGS_PER_TRAY : c.qty, unitPrice, total: r2(c.qty * unitPrice) };
  }), [cart, itemById]);
  const total = r2(lines.reduce((a, l) => a + l.total, 0));
  const change = method === 'CASH' && Number(received) > 0 ? r2(Number(received) - total) : null;

  const addToCart = (id: string) => setCart(prev => {
    const i = prev.findIndex(c => c.itemId === id && c.unit === 'TRAY');
    if (i >= 0) return prev.map((c, k) => k === i ? { ...c, qty: c.qty + 1 } : c);
    return [...prev, { itemId: id, unit: 'TRAY', qty: 1 }];
  });
  const setLine = (idx: number, patch: Partial<{ unit: 'TRAY' | 'EGG'; qty: number }>) => setCart(prev => prev.map((c, k) => k === idx ? { ...c, ...patch } : c));
  const rmLine = (idx: number) => setCart(prev => prev.filter((_, k) => k !== idx));

  const nextNo = () => {
    const mine = sales.filter(s => s.dev === dev).map(s => parseInt(String(s.no).replace(/\D/g, ''), 10)).filter(n => !isNaN(n));
    return `${dev}${(mine.length ? Math.max(...mine) : 0) + 1}`;
  };

  const completeSale = async () => {
    if (saving || !lines.length || total <= 0) return;
    if (day !== currentBusinessDay()) { setToast({ ok: false, text: 'التاريخ المعروض مش النهارده. ارجع ليوم العمل الحالي في تبويب التقرير.' }); return; }
    // لو كمية أي صنف أكبر من المخزون: نسأل
    const need = new Map<string, number>(); lines.forEach(l => need.set(l.id, (need.get(l.id) || 0) + l.eggs));
    const short = Array.from(need.entries()).filter(([id, e]) => (itemById.get(id)?.qtyEggs ?? 0) < e).map(([id]) => itemById.get(id)?.name);
    if (short.length && !confirm(`المخزون مش كافي لـ: ${short.join('، ')}\nتكمل البيع برضو؟`)) return;
    setSaving(true);
    try {
      const now = new Date();
      const sale: RSale = { id: `S_${branch}_${now.getTime()}_${uid().slice(-4)}`, branch, day: currentBusinessDay(), ts: now.getTime(), at: now.toISOString(), no: nextNo(), dev, cashier: who, items: lines, total, method, status: 'OK' };
      void commit(b => {
        b.set(doc(db, 'retailSales', sale.id), sale as any);
        need.forEach((e, id) => stockDelta(b, id, -e));
        boxDelta(b, mKey(method), total);
      }).catch(e => { console.error(e); setToast({ ok: false, text: 'تعذّر حفظ البيعة ' + sale.no + ' على السيرفر. راجع الاتصال.' }); });
      if (autoPrint) printReceipt(sale, branchName, paper);
      setCart([]); setReceived(''); setToast({ ok: true, text: `تم البيع · إيصال ${sale.no} · ${money(total)} ج` });
    } finally { setSaving(false); }
  };

  const voidSale = (s: RSale) => {
    if (s.status === 'VOID') return;
    if (!confirm(`إلغاء الإيصال ${s.no} بمبلغ ${money(s.total)} ج؟\nهيرجّع الكميات للمخزن ويخصم المبلغ من الخزنة.`)) return;
    void commit(b => {
      b.set(doc(db, 'retailSales', s.id), { status: 'VOID', voidedBy: who, voidedAt: new Date().toISOString() }, { merge: true });
      const need = new Map<string, number>(); s.items.forEach(l => need.set(l.id, (need.get(l.id) || 0) + l.eggs));
      need.forEach((e, id) => stockDelta(b, id, e));
      boxDelta(b, mKey(s.method), -s.total);
    }).catch(e => { console.error(e); setToast({ ok: false, text: 'تعذّر الإلغاء. راجع الاتصال.' }); });
    setToast({ ok: true, text: `تم إلغاء الإيصال ${s.no}` });
  };

  // ======================= التقرير =======================
  const okSales = useMemo(() => sales.filter(s => s.status === 'OK'), [sales]);
  const rep = useMemo(() => {
    const byMethod: Record<string, number> = { CASH: 0, VODAFONE: 0, INSTA: 0 };
    const byItem = new Map<string, { name: string; eggs: number; total: number }>();
    okSales.forEach(s => {
      byMethod[s.method] = r2((byMethod[s.method] || 0) + s.total);
      s.items.forEach(l => { const e = byItem.get(l.id) || { name: l.name, eggs: 0, total: 0 }; e.eggs += l.eggs; e.total = r2(e.total + l.total); byItem.set(l.id, e); });
    });
    return { total: r2(okSales.reduce((a, s) => a + s.total, 0)), count: okSales.length, byMethod, byItem: Array.from(byItem.values()).sort((a, b) => b.total - a.total) };
  }, [okSales]);

  // ======================= المخزن =======================
  const [itemForm, setItemForm] = useState<{ id?: string; name: string; trayPrice: string; eggPrice: string } | null>(null);
  const [stockForm, setStockForm] = useState<{ item: RItem; mode: 'ADD' | 'SET'; trays: string; eggs: string } | null>(null);

  const saveItem = async () => {
    if (!itemForm) return;
    const name = itemForm.name.trim(); const tp = Number(itemForm.trayPrice); let ep = Number(itemForm.eggPrice);
    if (!name || !(tp > 0)) { setToast({ ok: false, text: 'اكتب الاسم وسعر الطبق.' }); return; }
    if (!(ep > 0)) ep = r2(tp / EGGS_PER_TRAY);
    const id = itemForm.id || `RI_${branch}_${uid()}`;
    if (!itemForm.id && items.some(i => i.name.trim() === name)) { setToast({ ok: false, text: 'فيه صنف بنفس الاسم.' }); return; }
    await setDoc(doc(db, 'retailItems', id), { branch, name, trayPrice: tp, eggPrice: ep, active: true, ...(itemForm.id ? {} : { qtyEggs: 0 }) }, { merge: true });
    setItemForm(null); setToast({ ok: true, text: 'تم حفظ الصنف' });
  };
  const saveStock = () => {
    if (!stockForm) return;
    const eggs = Math.round(Number(stockForm.trays || 0) * EGGS_PER_TRAY + Number(stockForm.eggs || 0));
    if (stockForm.mode === 'ADD' && !(eggs > 0)) { setToast({ ok: false, text: 'اكتب كمية أكبر من صفر.' }); return; }
    if (stockForm.mode === 'SET' && eggs < 0) { setToast({ ok: false, text: 'الكمية غير صحيحة.' }); return; }
    const it = stockForm.item; const now = new Date();
    const delta = stockForm.mode === 'ADD' ? eggs : eggs - it.qtyEggs;
    if (stockForm.mode === 'SET' && !confirm(`ضبط مخزون «${it.name}» على ${stockLabel(eggs)} (كان ${stockLabel(it.qtyEggs)})؟`)) return;
    void commit(b => {
      stockDelta(b, it.id, delta);
      b.set(doc(db, 'retailMoves', `M_${branch}_${now.getTime()}_${uid().slice(-4)}`), { branch, day: currentBusinessDay(), ts: now.getTime(), at: now.toISOString(), type: stockForm.mode === 'ADD' ? 'STOCK_IN' : 'STOCK_SET', note: it.name, by: who, status: 'OK', extra: { itemId: it.id, deltaEggs: delta, before: it.qtyEggs, after: it.qtyEggs + delta } } as any);
    }).catch(e => { console.error(e); setToast({ ok: false, text: 'تعذّر حفظ المخزون. راجع الاتصال.' }); });
    setStockForm(null); setToast({ ok: true, text: 'تم تحديث المخزن' });
  };
  const deactivate = async (it: RItem) => {
    if (!confirm(`إيقاف الصنف «${it.name}» من شاشة البيع؟ (المخزون والتقارير تفضل زي ما هي)`)) return;
    await setDoc(doc(db, 'retailItems', it.id), { active: false }, { merge: true });
  };

  // ======================= الخزنة =======================
  const [moveForm, setMoveForm] = useState<{ kind: 'EXPENSE' | 'HANDOVER' | 'DEPOSIT'; box: 'cash' | 'vodafone' | 'insta'; amount: string; note: string } | null>(null);
  const [counted, setCounted] = useState('');
  const KIND_LABEL: Record<string, string> = { EXPENSE: 'مصروف', HANDOVER: 'تسليم للإدارة', DEPOSIT: 'إيداع / رصيد', ADJUST: 'تسوية جرد', SHIFT_CLOSE: 'قفل وردية', STOCK_IN: 'إضافة مخزون', STOCK_SET: 'ضبط مخزون' };

  const saveMove = () => {
    if (!moveForm) return; const amt = r2(Number(moveForm.amount));
    if (!(amt > 0)) { setToast({ ok: false, text: 'اكتب مبلغ أكبر من صفر.' }); return; }
    if (moveForm.kind !== 'DEPOSIT' && !moveForm.note.trim()) { setToast({ ok: false, text: 'اكتب البيان.' }); return; }
    const dir: 'IN' | 'OUT' = moveForm.kind === 'DEPOSIT' ? 'IN' : 'OUT'; const now = new Date();
    if (dir === 'OUT' && amt > box[moveForm.box] && !confirm(`المبلغ أكبر من رصيد الخزنة (${money(box[moveForm.box])}). تكمل؟`)) return;
    void commit(b => {
      b.set(doc(db, 'retailMoves', `M_${branch}_${now.getTime()}_${uid().slice(-4)}`), { branch, day: currentBusinessDay(), ts: now.getTime(), at: now.toISOString(), type: moveForm.kind, box: moveForm.box, dir, amount: amt, note: moveForm.note.trim(), by: who, status: 'OK' } as any);
      boxDelta(b, moveForm.box, dir === 'IN' ? amt : -amt);
    }).catch(e => { console.error(e); setToast({ ok: false, text: 'تعذّر حفظ الحركة. راجع الاتصال.' }); });
    setMoveForm(null); setToast({ ok: true, text: 'تم تسجيل الحركة' });
  };
  const voidMove = (m: RMove) => {
    if (m.status === 'VOID' || !m.box || !m.amount) return;
    if (!confirm(`إلغاء حركة «${KIND_LABEL[m.type] || m.type}» بمبلغ ${money(m.amount)}؟`)) return;
    void commit(b => {
      b.set(doc(db, 'retailMoves', m.id), { status: 'VOID', voidedBy: who }, { merge: true });
      boxDelta(b, m.box!, m.dir === 'IN' ? -m.amount! : m.amount!);
    }).catch(e => { console.error(e); setToast({ ok: false, text: 'تعذّر الإلغاء.' }); });
  };
  const closeShift = () => {
    const c = Number(counted); if (counted === '' || isNaN(c) || c < 0) { setToast({ ok: false, text: 'اكتب الكاش الفعلي اللي عديته.' }); return; }
    const diff = r2(c - box.cash);
    if (!confirm(`قفل الوردية:\nكاش البرنامج: ${money(box.cash)}\nالكاش الفعلي: ${money(c)}\n${diff === 0 ? 'مفيش فرق ✓' : (diff > 0 ? `زيادة ${money(diff)}` : `عجز ${money(-diff)}`)}\n\nتأكيد؟`)) return;
    const now = new Date(); const base = `M_${branch}_${now.getTime()}`;
    void commit(b => {
      b.set(doc(db, 'retailMoves', `${base}_c`), { branch, day: currentBusinessDay(), ts: now.getTime(), at: now.toISOString(), type: 'SHIFT_CLOSE', note: diff === 0 ? 'مفيش فرق' : diff > 0 ? `زيادة ${money(diff)}` : `عجز ${money(-diff)}`, by: who, status: 'OK', extra: { expected: box.cash, counted: c, diff, salesTotal: rep.total, salesCount: rep.count, byMethod: rep.byMethod } } as any);
      if (diff !== 0) {
        b.set(doc(db, 'retailMoves', `${base}_a`), { branch, day: currentBusinessDay(), ts: now.getTime() + 1, at: now.toISOString(), type: 'ADJUST', box: 'cash', dir: diff > 0 ? 'IN' : 'OUT', amount: Math.abs(diff), note: 'تسوية قفل الوردية', by: who, status: 'OK' } as any);
        boxDelta(b, 'cash', diff);
      }
    }).catch(e => { console.error(e); setToast({ ok: false, text: 'تعذّر قفل الوردية.' }); });
    setCounted(''); setToast({ ok: true, text: 'تم قفل الوردية' });
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode; manage?: boolean }[] = [
    { id: 'sell', label: 'البيع', icon: <ShoppingCart size={16} /> },
    { id: 'report', label: 'تقرير اليوم', icon: <BarChart3 size={16} />, manage: true },
    { id: 'stock', label: 'المخزن', icon: <Package size={16} />, manage: true },
    { id: 'treasury', label: 'الخزنة', icon: <Wallet size={16} />, manage: true },
  ];
  const visibleTabs = tabs.filter(t => !t.manage || canManage);
  const isToday = day === currentBusinessDay();
  const inp = 'w-full border rounded-lg px-3 py-2 text-sm bg-white';

  return (
    <div className="p-3 md:p-5 space-y-3" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">
        <Store className="text-brand-700" size={22} />
        <h1 className="text-lg font-black text-brand-900">القطاعي</h1>
        {RETAIL_BRANCHES.length > 1 ? (
          <select value={branch} onChange={e => { setBranch(e.target.value); setCart([]); }} className="border rounded-lg px-2 py-1 text-sm font-bold bg-white">
            {RETAIL_BRANCHES.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        ) : <span className="text-sm font-bold text-gray-600">{branchName}</span>}
        <div className="flex gap-1 mr-auto flex-wrap">
          {visibleTabs.map(t => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`px-3 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 ${tab === t.id ? 'bg-brand-700 text-white' : 'bg-white border text-gray-700'}`}>{t.icon}{t.label}</button>
          ))}
        </div>
      </div>

      {toast && <div className={`fixed top-3 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-xl shadow-xl text-sm font-bold flex items-center gap-2 ${toast.ok ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'}`}>{toast.ok ? <Check size={16} /> : <X size={16} />}{toast.text}</div>}

      {/* ===================== البيع ===================== */}
      {tab === 'sell' && (
        <div className="grid lg:grid-cols-5 gap-3">
          <div className="lg:col-span-3 space-y-2">
            {!loaded ? <div className="text-gray-500 text-sm p-6 text-center">جاري التحميل...</div> :
              itemsActive.length === 0 ? <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center text-sm font-bold text-amber-800">لسه مفيش أصناف في {branchName}.{canManage ? ' روح تبويب «المخزن» وضيف الأصناف والأسعار.' : ' اطلب من المدير يضيف الأصناف.'}</div> :
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
                  {itemsActive.map(it => (
                    <button key={it.id} type="button" onClick={() => addToCart(it.id)} className="bg-white border-2 border-brand-200 hover:border-brand-600 active:scale-95 transition rounded-xl p-3 text-right shadow-sm">
                      <div className="font-black text-brand-900 text-base leading-tight">{it.name}</div>
                      <div className="text-xs text-gray-600 mt-1">طبق {money(it.trayPrice)} · بيضة {money(it.eggPrice)}</div>
                      <div className={`text-[11px] mt-1 font-bold ${it.qtyEggs <= 0 ? 'text-red-600' : 'text-gray-500'}`}>المتاح: {stockLabel(it.qtyEggs)}</div>
                    </button>
                  ))}
                </div>}
          </div>
          <div className="lg:col-span-2 bg-white border rounded-xl p-3 space-y-3 self-start">
            <div className="font-black text-gray-800 flex items-center gap-2"><ShoppingCart size={18} /> الفاتورة الحالية</div>
            {lines.length === 0 ? <div className="text-center text-gray-400 text-sm py-6">اضغط على صنف عشان تضيفه</div> : (
              <div className="space-y-2">
                {cart.map((c, idx) => {
                  const l = lines[idx];
                  return (
                    <div key={idx} className="border rounded-lg p-2 space-y-1">
                      <div className="flex items-center justify-between"><b className="text-sm">{l.name}</b><button type="button" onClick={() => rmLine(idx)} className="text-red-500"><Trash2 size={16} /></button></div>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => setLine(idx, { qty: Math.max(1, c.qty - 1) })} className="w-8 h-8 rounded-lg border flex items-center justify-center"><Minus size={14} /></button>
                        <input inputMode="numeric" value={c.qty} onChange={e => setLine(idx, { qty: Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 0)) })} className="w-14 text-center border rounded-lg py-1 font-bold" />
                        <button type="button" onClick={() => setLine(idx, { qty: c.qty + 1 })} className="w-8 h-8 rounded-lg border flex items-center justify-center"><Plus size={14} /></button>
                        <div className="flex rounded-lg overflow-hidden border mr-1">
                          <button type="button" onClick={() => setLine(idx, { unit: 'TRAY' })} className={`px-2 py-1 text-xs font-bold ${c.unit === 'TRAY' ? 'bg-brand-700 text-white' : 'bg-white'}`}>طبق</button>
                          <button type="button" onClick={() => setLine(idx, { unit: 'EGG' })} className={`px-2 py-1 text-xs font-bold ${c.unit === 'EGG' ? 'bg-brand-700 text-white' : 'bg-white'}`}>بيضة</button>
                        </div>
                        <div className="mr-auto text-sm font-black">{money(l.total)}</div>
                      </div>
                      <div className="text-[11px] text-gray-500">{money(l.unitPrice)} ج لل{c.unit === 'TRAY' ? 'طبق' : 'بيضة'}</div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex items-center justify-between text-xl font-black border-t pt-2"><span>الإجمالي</span><span className="text-brand-800">{money(total)} ج</span></div>
            <div className="grid grid-cols-3 gap-1">
              {METHODS.map(m => <button key={m.id} type="button" onClick={() => setMethod(m.id)} className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 border ${method === m.id ? 'bg-brand-700 text-white border-brand-700' : 'bg-white text-gray-700'}`}>{m.icon}{m.label}</button>)}
            </div>
            {method === 'CASH' && (
              <div className="flex items-center gap-2 text-sm"><span className="shrink-0">المدفوع</span><input inputMode="decimal" value={received} onChange={e => setReceived(e.target.value.replace(/[^\d.]/g, ''))} className={inp} placeholder="اختياري" />{change !== null && <b className={`shrink-0 ${change < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{change < 0 ? 'ناقص' : 'الباقي'} {money(Math.abs(change))}</b>}</div>
            )}
            <button type="button" disabled={saving || !lines.length || total <= 0} onClick={completeSale} className="w-full py-3 rounded-xl bg-emerald-600 disabled:bg-gray-300 text-white font-black text-base flex items-center justify-center gap-2"><Check size={18} /> إتمام البيع{autoPrint ? ' وطباعة' : ''}</button>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-600 border-t pt-2">
              <label className="flex items-center gap-1"><input type="checkbox" checked={autoPrint} onChange={e => { setAutoPrint(e.target.checked); lset('retail_autoprint', e.target.checked ? '1' : '0'); }} /> طباعة تلقائية</label>
              <label className="flex items-center gap-1">الورق <select value={paper} onChange={e => { setPaper(e.target.value as any); lset('retail_paper', e.target.value); }} className="border rounded px-1"><option value="80">80 مم</option><option value="58">58 مم</option></select></label>
              <label className="flex items-center gap-1">رمز الجهاز <select value={dev} onChange={e => { setDev(e.target.value); lset('retail_dev', e.target.value); }} className="border rounded px-1"><option>A</option><option>B</option><option>C</option></select></label>
            </div>
            <div className="text-[11px] text-gray-500">آخر البيعات النهارده: {okSales.slice(0, 3).map(s => `${s.no} (${money(s.total)})`).join(' · ') || '—'}</div>
          </div>
        </div>
      )}

      {/* ===================== التقرير ===================== */}
      {tab === 'report' && canManage && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-bold">يوم العمل:</span><input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} className="border rounded-lg px-2 py-1 bg-white" />{!isToday && <button type="button" onClick={() => setDay(currentBusinessDay())} className="px-2 py-1 rounded-lg border text-xs font-bold">النهارده</button>}<span className="text-xs text-gray-500">(من 8 صباحًا لـ 8 صباحًا)</span></div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <Stat label="إجمالي المبيعات" v={`${money(rep.total)} ج`} strong /><Stat label="عدد الإيصالات" v={String(rep.count)} />
            {METHODS.map(m => <Stat key={m.id} label={m.label} v={`${money(rep.byMethod[m.id] || 0)} ج`} />)}
          </div>
          <div className="grid lg:grid-cols-2 gap-3">
            <div className="bg-white border rounded-xl p-3"><div className="font-black mb-2">المبيعات حسب الصنف</div>
              {rep.byItem.length === 0 ? <div className="text-gray-400 text-sm">لا توجد مبيعات</div> : <table className="w-full text-sm"><tbody>{rep.byItem.map(r => <tr key={r.name} className="border-t"><td className="py-1 font-bold">{r.name}</td><td className="text-gray-600">{stockLabel(r.eggs)}</td><td className="text-left font-black">{money(r.total)}</td></tr>)}</tbody></table>}</div>
            <div className="bg-white border rounded-xl p-3 max-h-[28rem] overflow-auto"><div className="font-black mb-2">الإيصالات ({sales.length})</div>
              {sales.length === 0 ? <div className="text-gray-400 text-sm">لا توجد إيصالات</div> : sales.map(s => (
                <div key={s.id} className={`border-t py-2 text-sm ${s.status === 'VOID' ? 'opacity-50 line-through' : ''}`}>
                  <div className="flex items-center gap-2"><b>{s.no}</b><span className="text-gray-500 text-xs">{hhmm(s.at)} · {s.cashier} · {mLabel(s.method)}</span><b className="mr-auto">{money(s.total)}</b>
                    <button type="button" title="إعادة طباعة" onClick={() => printReceipt(s, branchName, paper)} className="text-gray-600"><Printer size={15} /></button>
                    {canVoid && s.status === 'OK' && <button type="button" title="إلغاء الإيصال" onClick={() => voidSale(s)} className="text-red-500"><Ban size={15} /></button>}</div>
                  <div className="text-xs text-gray-500">{s.items.map(l => `${l.name} ${l.qty}${l.unit === 'TRAY' ? ' طبق' : ' بيضة'}`).join(' · ')}</div>
                </div>))}
            </div>
          </div>
        </div>
      )}

      {/* ===================== المخزن ===================== */}
      {tab === 'stock' && canManage && (
        <div className="space-y-3">
          <button type="button" onClick={() => setItemForm({ name: '', trayPrice: '', eggPrice: '' })} className="px-3 py-2 rounded-lg bg-brand-700 text-white font-bold text-sm flex items-center gap-1"><Plus size={16} /> صنف جديد</button>
          <div className="bg-white border rounded-xl overflow-x-auto">
            <table className="w-full text-sm"><thead><tr className="text-gray-500 text-xs text-right"><th className="p-2">الصنف</th><th>سعر الطبق</th><th>سعر البيضة</th><th>المخزون</th><th></th></tr></thead><tbody>
              {[...items].sort((a, b) => a.name.localeCompare(b.name, 'ar')).map(it => (
                <tr key={it.id} className={`border-t ${it.active === false ? 'opacity-50' : ''}`}>
                  <td className="p-2 font-bold">{it.name}{it.active === false && ' (موقوف)'}</td><td>{money(it.trayPrice)}</td><td>{money(it.eggPrice)}</td>
                  <td className={`font-black ${it.qtyEggs < 0 ? 'text-red-600' : ''}`}>{stockLabel(it.qtyEggs)}</td>
                  <td className="p-2 flex flex-wrap gap-1 justify-end">
                    <button type="button" onClick={() => setStockForm({ item: it, mode: 'ADD', trays: '', eggs: '' })} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold">+ إضافة</button>
                    <button type="button" onClick={() => setStockForm({ item: it, mode: 'SET', trays: String(Math.floor(it.qtyEggs / EGGS_PER_TRAY)), eggs: String(it.qtyEggs % EGGS_PER_TRAY) })} className="px-2 py-1 rounded-lg border text-xs font-bold">جرد</button>
                    <button type="button" onClick={() => setItemForm({ id: it.id, name: it.name, trayPrice: String(it.trayPrice), eggPrice: String(it.eggPrice) })} className="px-2 py-1 rounded-lg border text-xs font-bold">تعديل</button>
                    {it.active !== false && <button type="button" onClick={() => deactivate(it)} className="px-2 py-1 rounded-lg border text-xs font-bold text-red-600">إيقاف</button>}
                  </td></tr>))}
              {items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-gray-400">لسه مفيش أصناف</td></tr>}
            </tbody></table>
          </div>
          <div className="text-xs text-gray-500">المخزون بيتخزّن بالبيضة ويتعرض بالأطباق (الطبق = {EGGS_PER_TRAY} بيضة). كل إضافة أو جرد بيتسجل في سجل الخزنة/المخزن.</div>
        </div>
      )}

      {/* ===================== الخزنة ===================== */}
      {tab === 'treasury' && canManage && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Stat label="كاش" v={`${money(box.cash)} ج`} strong /><Stat label="فودافون كاش" v={`${money(box.vodafone)} ج`} /><Stat label="إنستا باي" v={`${money(box.insta)} ج`} /><Stat label="إجمالي الخزنة" v={`${money(box.cash + box.vodafone + box.insta)} ج`} strong />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setMoveForm({ kind: 'EXPENSE', box: 'cash', amount: '', note: '' })} className="px-3 py-2 rounded-lg bg-amber-600 text-white font-bold text-sm">+ مصروف</button>
            <button type="button" onClick={() => setMoveForm({ kind: 'HANDOVER', box: 'cash', amount: '', note: '' })} className="px-3 py-2 rounded-lg bg-brand-700 text-white font-bold text-sm">تسليم للإدارة</button>
            <button type="button" onClick={() => setMoveForm({ kind: 'DEPOSIT', box: 'cash', amount: '', note: '' })} className="px-3 py-2 rounded-lg bg-white border font-bold text-sm">إيداع / رصيد افتتاحي</button>
          </div>
          <div className="bg-white border rounded-xl p-3 space-y-2"><div className="font-black">قفل الوردية (الكاش)</div>
            <div className="text-xs text-gray-600">كاش البرنامج دلوقتي: <b>{money(box.cash)}</b>. عدّ الكاش الفعلي في الدرج واكتبه.</div>
            <div className="flex gap-2"><input inputMode="decimal" value={counted} onChange={e => setCounted(e.target.value.replace(/[^\d.]/g, ''))} placeholder="الكاش الفعلي" className={inp} /><button type="button" onClick={closeShift} className="px-4 rounded-lg bg-emerald-600 text-white font-bold text-sm shrink-0">قفل</button></div>
            {counted !== '' && !isNaN(Number(counted)) && <div className={`text-sm font-bold ${Number(counted) === box.cash ? 'text-emerald-700' : 'text-amber-700'}`}>{Number(counted) === box.cash ? 'مفيش فرق' : Number(counted) > box.cash ? `زيادة ${money(Number(counted) - box.cash)}` : `عجز ${money(box.cash - Number(counted))}`}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-bold">سجل يوم:</span><input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} className="border rounded-lg px-2 py-1 bg-white" /></div>
          <div className="bg-white border rounded-xl p-3 max-h-96 overflow-auto">
            {moves.length === 0 ? <div className="text-gray-400 text-sm">لا توجد حركات في اليوم ده</div> : moves.map(m => (
              <div key={m.id} className={`border-t py-2 text-sm flex items-center gap-2 ${m.status === 'VOID' ? 'opacity-50 line-through' : ''}`}>
                <span className="text-xs text-gray-500 w-14 shrink-0">{hhmm(m.at)}</span>
                <b>{KIND_LABEL[m.type] || m.type}</b>
                <span className="text-gray-600 truncate">{m.note}{m.type === 'STOCK_IN' || m.type === 'STOCK_SET' ? ` (${stockLabel(m.extra?.deltaEggs ?? 0)})` : ''}{m.box ? ` · ${METHODS.find(x => x.key === m.box)?.label}` : ''}</span>
                {m.amount ? <b className={`mr-auto ${m.dir === 'IN' ? 'text-emerald-700' : 'text-red-600'}`}>{m.dir === 'IN' ? '+' : '-'}{money(m.amount)}</b> : <span className="mr-auto" />}
                {canVoid && m.box && m.status !== 'VOID' && m.type !== 'ADJUST' && <button type="button" onClick={() => voidMove(m)} className="text-red-500"><Ban size={14} /></button>}
              </div>))}
          </div>
        </div>
      )}

      {/* ===================== نوافذ ===================== */}
      {itemForm && (
        <Modal title={itemForm.id ? 'تعديل صنف' : 'صنف جديد'} onClose={() => setItemForm(null)}>
          <label className="text-xs font-bold">اسم الصنف</label><input className={inp} value={itemForm.name} onChange={e => setItemForm({ ...itemForm, name: e.target.value })} />
          <label className="text-xs font-bold">سعر الطبق ({EGGS_PER_TRAY} بيضة)</label><input inputMode="decimal" className={inp} value={itemForm.trayPrice} onChange={e => setItemForm({ ...itemForm, trayPrice: e.target.value.replace(/[^\d.]/g, '') })} />
          <label className="text-xs font-bold">سعر البيضة (فاضي = سعر الطبق ÷ {EGGS_PER_TRAY})</label><input inputMode="decimal" className={inp} value={itemForm.eggPrice} placeholder={Number(itemForm.trayPrice) > 0 ? String(r2(Number(itemForm.trayPrice) / EGGS_PER_TRAY)) : ''} onChange={e => setItemForm({ ...itemForm, eggPrice: e.target.value.replace(/[^\d.]/g, '') })} />
          <button type="button" onClick={saveItem} className="w-full py-2 rounded-lg bg-brand-700 text-white font-bold">حفظ</button>
        </Modal>)}
      {stockForm && (
        <Modal title={`${stockForm.mode === 'ADD' ? 'إضافة مخزون' : 'جرد (ضبط الكمية)'} — ${stockForm.item.name}`} onClose={() => setStockForm(null)}>
          <div className="text-xs text-gray-600">الحالي: {stockLabel(stockForm.item.qtyEggs)}</div>
          <div className="grid grid-cols-2 gap-2"><div><label className="text-xs font-bold">أطباق</label><input inputMode="numeric" className={inp} value={stockForm.trays} onChange={e => setStockForm({ ...stockForm, trays: e.target.value.replace(/\D/g, '') })} /></div>
            <div><label className="text-xs font-bold">بيض فرط</label><input inputMode="numeric" className={inp} value={stockForm.eggs} onChange={e => setStockForm({ ...stockForm, eggs: e.target.value.replace(/\D/g, '') })} /></div></div>
          <button type="button" onClick={saveStock} className="w-full py-2 rounded-lg bg-brand-700 text-white font-bold">{stockForm.mode === 'ADD' ? 'إضافة للمخزن' : 'ضبط الكمية'}</button>
        </Modal>)}
      {moveForm && (
        <Modal title={KIND_LABEL[moveForm.kind]} onClose={() => setMoveForm(null)}>
          <label className="text-xs font-bold">من / إلى خزنة</label>
          <select className={inp} value={moveForm.box} onChange={e => setMoveForm({ ...moveForm, box: e.target.value as any })}>{METHODS.map(m => <option key={m.key} value={m.key}>{m.label} (الرصيد {money(box[m.key])})</option>)}</select>
          <label className="text-xs font-bold">المبلغ</label><input inputMode="decimal" className={inp} value={moveForm.amount} onChange={e => setMoveForm({ ...moveForm, amount: e.target.value.replace(/[^\d.]/g, '') })} />
          <label className="text-xs font-bold">البيان{moveForm.kind === 'DEPOSIT' ? ' (اختياري)' : ''}</label><input className={inp} value={moveForm.note} onChange={e => setMoveForm({ ...moveForm, note: e.target.value })} />
          <button type="button" onClick={saveMove} className="w-full py-2 rounded-lg bg-brand-700 text-white font-bold">تسجيل</button>
        </Modal>)}
    </div>
  );
};

const Stat: React.FC<{ label: string; v: string; strong?: boolean }> = ({ label, v, strong }) => (
  <div className={`rounded-xl border p-3 ${strong ? 'bg-brand-700 text-white border-brand-700' : 'bg-white'}`}><div className={`text-xs ${strong ? 'text-brand-100' : 'text-gray-500'}`}>{label}</div><div className="text-lg font-black">{v}</div></div>
);

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-3" onClick={onClose}>
    <div className="bg-white rounded-2xl p-4 w-full max-w-sm space-y-2 shadow-2xl" onClick={e => e.stopPropagation()} dir="rtl">
      <div className="flex items-center justify-between"><b>{title}</b><button type="button" onClick={onClose}><X size={18} /></button></div>
      {children}
    </div>
  </div>
);

export default Retail;
