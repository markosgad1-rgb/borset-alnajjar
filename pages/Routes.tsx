import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useERP, boxOfTx, defaultBox, boxFields } from '../context/ERPContext';
import { logOp } from '../utils/auditLog';
import { isWholesale, customerKind } from '../utils/customerType';
import { Printer, MessageCircle, FileDown, ClipboardList, Plus, ArrowRight, Trash2, Pencil, CheckCircle2, AlertTriangle, Users, Package, Wallet, Check, X, UserPlus } from 'lucide-react';
import { BranchId, DistRoute, RouteSale, InvoiceItem, PaymentMethod, BRANCH_AREAS, getBranchAreas, routeAreasOf } from '../types';
import { currentBusinessDay } from '../utils/businessDay';
import { DistSalesReport } from './DistSalesReport';
import { RouteAreaDebt } from '../components/RouteAreaDebt';
import { canDo, isFullAdmin, forcedBoxOf } from '../utils/permissions';
import type { RouteSettlementOptions } from '../utils/printTemplates';
import { shareSalesInvoicePdfViaWhatsApp, shareSalesInvoiceImageViaWhatsApp } from '../utils/whatsapp';
import { printRouteSettlement, shareRouteSettlementViaWhatsApp, downloadRouteSettlementPdf, getRouteSettlementFileName } from '../utils/whatsapp';

const nowLocalDate = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
const nowLocalTime = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const num = (v: any) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US');
const r2 = (n: number) => Math.round(n * 100) / 100;
const PM_OPTIONS: { v: PaymentMethod; l: string }[] = [
  { v: 'CASH', l: 'خزنة رئيسية (كاش نقدية)' }, { v: 'BANK_MISR', l: 'بنك مصر' }, { v: 'BANK_AHLY', l: 'البنك الأهلي' },
  { v: 'VF_CASH_AYMAN', l: 'فودافون كاش - أيمن' }, { v: 'VF_CASH_KYRILLOS', l: 'فودافون كاش - كيرلس' }, { v: 'INSTA_AYMAN', l: 'انستا أيمن' }, { v: 'INSTA_KYRILLOS', l: 'انستا كيرلس' },
];
const PM_SHORT: Record<string, string> = { CASH: 'كاش', BANK_MISR: 'بنك مصر', BANK_AHLY: 'الأهلي', VF_CASH_AYMAN: 'فودافون أيمن', VF_CASH_KYRILLOS: 'فودافون كيرلس', INSTA_AYMAN: 'انستا أيمن', INSTA_KYRILLOS: 'انستا كيرلس' };
// أرقام فواتير اتولدت في الجلسة دي (عشان رقم فاتورة محذوفة ما يتكررش في نفس الوقت)
const usedInvNums = new Set<number>();
let approveRunning = false;
const BR_LABEL: Record<string, string> = { MARG: 'المرج', NOZHA: 'النزهة' };

// ===================== عهدة جديدة =====================
const NewRoute: React.FC<{ day: string; distNames: string[]; onClose: () => void; onCreated: (id: string) => void }> = ({ day, distNames, onClose, onCreated }) => {
    const erp: any = useERP();
    const { products, saveRoute, currentUser, userScope, users } = erp;
    const canEditPrices = canDo(currentUser, 'price.edit');
    const seeAllRoutes = canDo(currentUser, 'route.viewAll');
    const [owner, setOwner] = useState('');
    const [areas, setAreas] = useState<string[]>([]);
    const activeProducts = (products as any[]).filter(p => !p.isDeleted);
    const [name, setName] = useState(() => (!canDo(currentUser, 'route.viewAll') ? String(currentUser?.fullName || '') : ''));
    const [branch, setBranch] = useState<BranchId>(userScope?.restricted ? userScope.branch : 'MARG');
    const [qty, setQty] = useState<Record<string, string>>({});
    const [price, setPrice] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const areaOpts = useMemo(() => getBranchAreas(branch, (erp.customers as any[]) || []), [branch, erp.customers]);
    const save = async () => {
      if (busy) return;
      const nm = name.trim();
      if (!nm) { alert('اكتب اسم الموزع.'); return; }
      const loaded = activeProducts
        .filter(p => num(qty[p.code]) > 0)
        .map(p => ({ itemCode: p.code, itemName: p.name, qty: num(qty[p.code]), price: price[p.code] !== undefined && price[p.code] !== '' ? num(price[p.code]) : Number(p.price || 0) }));
      if (loaded.length === 0) { alert('اكتب الكمية اللي خرجت مع الموزع لصنف واحد على الأقل.'); return; }
      setBusy(true);
      const id = `R${Date.now()}`;
      const r: DistRoute = {
        id, date: day, branchId: branch, distributorName: nm, ...(areas.length ? { areas } : {}), loaded, returned: {}, status: 'OPEN',
        ...(seeAllRoutes ? (owner ? { ownerUsername: owner, ownerName: String(((users as any[]) || []).find(u => u.username === owner)?.fullName || owner) } : {}) : { ownerUsername: String(currentUser?.username || ''), ownerName: String(currentUser?.fullName || currentUser?.username || '') }),
        createdAt: new Date().toISOString(), createdBy: String(currentUser?.username || ''), createdByName: String(currentUser?.fullName || currentUser?.username || '')
      };
      await saveRoute(r);
      setBusy(false); onCreated(id);
    };
    return (
      <div className="fixed inset-0 bg-black/50 z-[70] flex items-center justify-center p-3" dir="rtl">
        <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg text-brand-900">عهدة جديدة — الصبح (البضاعة اللي خرجت مع الموزع)</h3>
            <button onClick={() => onClose()} className="p-1 rounded hover:bg-gray-100"><X size={18} /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs font-bold text-gray-600">اسم الموزع
              <input list="dist-names" value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" placeholder="مثلاً: أحمد" autoFocus />
              <datalist id="dist-names">{distNames.map(n => <option key={n} value={n} />)}</datalist>
            </label>
            <label className="text-xs font-bold text-gray-600">الفرع
              <select value={branch} disabled={!!userScope?.restricted} onChange={e => { setBranch(e.target.value as BranchId); setAreas([]); }} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white">
                <option value="MARG">المرج</option><option value="NOZHA">النزهة</option>
              </select>
            </label>
            <div className="text-xs font-bold text-gray-600 sm:col-span-2">المناطق (اختار منطقة أو أكتر — الموزع مش هيشوف ولا يسجّل غير عملاء المناطق دي)
              <div className="mt-1 flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setAreas([])} className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${areas.length === 0 ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700'}`}>كل مناطق الفرع</button>
                {areaOpts.map(a => { const on = areas.includes(a); return <button key={a} type="button" onClick={() => setAreas(on ? areas.filter(x => x !== a) : [...areas, a])} className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${on ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-gray-700'}`}>{on ? '✓ ' : ''}{a}</button>; })}
              </div>
            </div>
          </div>
          {seeAllRoutes && (
            <label className="text-xs font-bold text-gray-600 block">المستخدم المسؤول عن العهدة (اختياري)
              <select value={owner} onChange={e => setOwner(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white">
                <option value="">— من غير تحديد (يشوفها اللي معاه صلاحية كل العُهد بس) —</option>
                {((users as any[]) || []).filter(u => u.username !== 'admin').map(u => <option key={u.username} value={u.username}>{u.fullName || u.username}</option>)}
              </select>
            </label>
          )}
          <div className="border rounded-xl overflow-hidden">
            <div className="grid grid-cols-[1fr_90px_90px] bg-gray-50 text-[11px] font-bold text-gray-600 px-3 py-2"><span>الصنف</span><span className="text-center">الكمية الخارجة</span><span className="text-center">السعر</span></div>
            {activeProducts.map(p => (
              <div key={p.code} className="grid grid-cols-[1fr_90px_90px] items-center gap-2 px-3 py-1.5 border-t">
                <span className="text-sm font-semibold truncate">{p.name}</span>
                <input inputMode="decimal" value={qty[p.code] || ''} onChange={e => setQty({ ...qty, [p.code]: e.target.value.replace(/[^0-9.]/g, '') })} className="border rounded-lg px-2 py-1.5 text-center text-sm" placeholder="0" />
                <input inputMode="decimal" value={price[p.code] ?? String(p.price ?? '')} readOnly={!canEditPrices} onChange={e => setPrice({ ...price, [p.code]: e.target.value.replace(/[^0-9.]/g, '') })} className={`border rounded-lg px-2 py-1.5 text-center text-sm ${canEditPrices ? '' : 'bg-gray-100 text-gray-500'}`} />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-gray-500">المخزن مش بيتخصم دلوقتي. الخصم من المخزن بيحصل لما تعتمد فواتير الموزع.</p>
          <div className="flex gap-2 justify-end">
            <button onClick={() => onClose()} className="px-4 py-2 rounded-lg border text-sm font-bold">إلغاء</button>
            <button onClick={save} disabled={busy} className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-60">حفظ العهدة</button>
          </div>
        </div>
      </div>
    );
  };

// ===================== شاشة الموزع =====================
type NewCustData = { code: string; name: string; phone: string; branchId: BranchId; area: string; balance: number; reason: string; customerType: 'WHOLESALE' | 'MEDIUM' | 'RETAIL' };
const AddCustomerModal: React.FC<{ branchId: BranchId; initialName: string; initialCode: string; allCustomers: any[]; restricted: boolean; allowedAreas?: string[]; onClose: () => void; onSave: (d: NewCustData) => Promise<void> }> = ({ branchId, initialName, initialCode, allCustomers, restricted: restrictedProp, allowedAreas, onClose, onSave }) => {
  const lockArea = allowedAreas && allowedAreas.length ? allowedAreas : undefined;
  const restricted = restrictedProp || !!lockArea;
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState('');
  const [br, setBr] = useState<BranchId>(branchId);
  const [area, setArea] = useState(() => (lockArea ? lockArea[0] : '') || getBranchAreas(branchId, allCustomers)[0] || (branchId === 'NOZHA' ? 'النزهة الجديدة' : 'المرج القديمة'));
  const [balStr, setBalStr] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [ctype, setCtype] = useState<'WHOLESALE' | 'MEDIUM' | 'RETAIL'>('RETAIL');
  const areas = useMemo(() => lockArea ? lockArea : getBranchAreas(br, allCustomers), [br, allCustomers, allowedAreas]);
  const bal = (() => { const n = parseFloat(balStr.replace(/,/g, '')); return isFinite(n) ? n : 0; })();
  const dup = name.trim() && allCustomers.some(c => !c.isDeleted && (c.branchId || 'MARG') === br && String(c.name).trim() === name.trim());
  const changeBranch = (nb: BranchId) => {
    setBr(nb);
    const list = getBranchAreas(nb, allCustomers);
    if (!list.includes(area) || (nb === 'MARG' ? BRANCH_AREAS.NOZHA : BRANCH_AREAS.MARG).includes(area)) setArea(list[0] || '');
  };
  const save = async () => {
    if (busy) return;
    if (!code.trim()) { alert('اكتب كود العميل.'); return; }
    if (!name.trim()) { alert('اكتب اسم العميل.'); return; }
    if (!area.trim()) { alert('اختار المنطقة.'); return; }
    if (bal !== 0 && !reason.trim()) { alert('اكتب سبب/بيان الرصيد الافتتاحي.'); return; }
    const ex = allCustomers.find(c => String(c.code).trim().toLowerCase() === code.trim().toLowerCase());
    if (ex) { alert(ex.isDeleted ? `الكود ${code} محجوز لعميل محذوف (${ex.name}) في سلة المهملات.` : 'الكود ده مستخدم لعميل تاني!'); return; }
    if (dup && !confirm('فيه عميل بنفس الاسم في الفرع ده. تضيف برضو؟')) return;
    setBusy(true); try { await onSave({ code: code.trim(), name: name.trim(), phone: phone.trim(), branchId: br, area: area.trim(), balance: bal, reason: reason.trim(), customerType: ctype }); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 bg-black/50 z-[70] flex items-center justify-center p-3" dir="rtl">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="p-4 flex justify-between items-center text-white bg-brand-600 shrink-0">
          <h3 className="text-base font-bold flex items-center gap-2"><UserPlus size={18} />إضافة عميل جديد</h3>
          <button onClick={() => onClose()} className="hover:bg-black/20 p-1 rounded-full"><X size={20} /></button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <label className="block text-xs font-bold text-gray-700">كود العميل
            <input value={code} onChange={e => setCode(e.target.value)} className="mt-1 w-full p-2.5 border border-gray-300 rounded-lg font-mono font-bold text-sm bg-gray-50" placeholder="مثال: C001" />
          </label>
          <label className="block text-xs font-bold text-gray-700">الإدارة / الفرع <span className="text-red-500">*</span>
            <select value={br} disabled={restricted} onChange={e => changeBranch(e.target.value as BranchId)} className="mt-1 w-full p-2.5 bg-gray-50 border border-gray-300 rounded-lg text-sm font-bold">
              <option value="MARG">إدارة المرج</option><option value="NOZHA">إدارة النزهة</option>
            </select>
          </label>
          {br !== branchId && <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">⚠ الفرع مختلف عن فرع العهدة ({branchId === 'NOZHA' ? 'النزهة' : 'المرج'}). العميل هيتختار هنا، لكن مش هيظهر في قائمة عملاء العهدة بعد كده.</div>}
          <div className="grid grid-cols-3 gap-2">
            {([['WHOLESALE', 'جملة'], ['RETAIL', 'قطاعي'], ['MEDIUM', 'مناطق']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setCtype(k)} className={`py-2 rounded-lg border-2 text-sm font-bold ${ctype === k ? (k === 'WHOLESALE' ? 'border-purple-600 bg-purple-50 text-purple-800' : k === 'MEDIUM' ? 'border-amber-600 bg-amber-50 text-amber-800' : 'border-brand-600 bg-brand-50 text-brand-800') : 'border-gray-200 text-gray-500 bg-white'}`}>{l}</button>
            ))}
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">المنطقة الجغرافية <span className="text-red-500">*</span></label>
            <input list="route-modal-areas" value={area} readOnly={!!lockArea} onChange={e => { if (!lockArea) setArea(e.target.value); }} className="w-full p-2.5 border border-gray-300 rounded-lg text-sm font-bold bg-white" placeholder="اختر من القائمة أو اكتب منطقة جديدة..." />
            <datalist id="route-modal-areas">{areas.map(a => <option key={a} value={a} />)}</datalist>
            <div hidden={!!lockArea && lockArea.length < 2} className="mt-2 flex flex-wrap gap-1 max-h-24 overflow-y-auto p-1 bg-gray-50 rounded-lg border border-gray-200">
              {areas.map(a => (
                <button key={a} type="button" onClick={() => setArea(a)} className={`text-[11px] px-2 py-1 rounded-md font-medium flex items-center gap-1 ${area === a ? 'bg-brand-600 text-white font-bold' : 'bg-white text-gray-700 border border-gray-200'}`}>{area === a && <Check size={11} />}<span>{a}</span></button>
              ))}
            </div>
          </div>
          <label className="block text-xs font-bold text-gray-700">اسم العميل <span className="text-red-500">*</span>
            <input value={name} onChange={e => setName(e.target.value)} autoFocus className="mt-1 w-full p-2.5 border border-gray-300 rounded-lg text-sm font-bold" placeholder="اسم العميل أو المحل" />
          </label>
          {dup && <div className="text-[11px] font-bold text-amber-700">⚠ فيه عميل بنفس الاسم في الفرع ده.</div>}
          <label className="block text-xs font-bold text-gray-700">رقم الهاتف
            <input dir="ltr" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} className="mt-1 w-full p-2.5 border border-gray-300 rounded-lg text-sm font-mono" placeholder="01xxxxxxxxx" />
          </label>
          <label className="block text-xs font-bold text-gray-700">رصيد افتتاحي <span className="text-[11px] text-gray-400 font-normal">(سالب = عليه)</span>
            <input dir="ltr" value={balStr} onChange={e => setBalStr(e.target.value.replace(/[^0-9.\-,]/g, ''))} onFocus={e => e.target.select()} className="mt-1 w-full p-2.5 border border-gray-300 rounded-lg font-mono font-bold text-center text-sm" placeholder="0" />
          </label>
          {bal !== 0 && (
            <div className="p-3 bg-amber-50 rounded-xl border border-amber-300 space-y-2">
              <label className="text-xs font-bold text-amber-900">سبب/بيان الرصيد <span className="text-red-600 font-black">* (إجباري)</span></label>
              <input value={reason} onChange={e => setReason(e.target.value)} className="w-full p-2.5 bg-white border border-amber-300 rounded-lg text-xs font-bold" placeholder="مثال: رصيد افتتاحي، تسوية حساب..." />
              <div className="flex flex-wrap gap-1.5">{['رصيد افتتاحي', 'تسوية حساب', 'فرق حساب'].map(ch => <button key={ch} type="button" onClick={() => setReason(ch)} className="text-[11px] px-2 py-1 rounded-md bg-white border border-amber-300 font-bold text-amber-800">{ch}</button>)}</div>
            </div>
          )}
        </div>
        <div className="p-3 border-t flex gap-2 justify-end shrink-0">
          <button onClick={() => onClose()} className="px-4 py-3 rounded-xl border text-sm font-bold">إلغاء</button>
          <button onClick={save} disabled={busy} className="px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold disabled:opacity-60">حفظ العميل</button>
        </div>
      </div>
    </div>
  );
};

const EditLoad: React.FC<{ r: DistRoute; used: Record<string, number>; onClose: () => void }> = ({ r, used, onClose }) => {
  const erp: any = useERP();
  const { products, saveRoute, currentUser, routeSales, saveRouteSale, users } = erp;
  const canEditPrices = canDo(currentUser, 'price.edit');
  const canAssignOwner = canDo(currentUser, 'route.viewAll');
  const [owner, setOwner] = useState(r.ownerUsername || '');
  const [areas, setAreas] = useState<string[]>(() => routeAreasOf(r));
  const [applyDrafts, setApplyDrafts] = useState(true);
  const [branch, setBranch] = useState<BranchId>(r.branchId);
  const myRouteSales = (routeSales as RouteSale[]).filter(x => x.routeId === r.id);
  const hasApproved = myRouteSales.some(x => x.status === 'APPROVED');
  const branchLocked = hasApproved || !!erp.userScope?.restricted;
  const activeProducts = (products as any[]).filter(p => !p.isDeleted);
  const extra = r.loaded.filter(li => !activeProducts.some(p => p.code === li.itemCode));
  const [name, setName] = useState(r.distributorName);
  const [qty, setQty] = useState<Record<string, string>>(() => { const q: Record<string, string> = {}; r.loaded.forEach(li => { q[li.itemCode] = String(li.qty); }); return q; });
  const [price, setPrice] = useState<Record<string, string>>(() => { const q: Record<string, string> = {}; r.loaded.forEach(li => { q[li.itemCode] = String(li.price); }); return q; });
  const rows = [...activeProducts.map(p => ({ code: p.code, name: p.name, defPrice: Number(p.price || 0) })), ...extra.map(li => ({ code: li.itemCode, name: li.itemName, defPrice: li.price }))];
  const save = async () => {
    const nm = name.trim(); if (!nm) { alert('اسم الموزع مطلوب.'); return; }
    const loaded = rows.filter(x => num(qty[x.code]) > 0).map(x => {
      const old = r.loaded.find(li => li.itemCode === x.code);
      return { itemCode: x.code, itemName: old?.itemName || x.name, qty: num(qty[x.code]), price: canEditPrices && price[x.code] !== undefined && price[x.code] !== '' ? num(price[x.code]) : (old ? old.price : x.defPrice) };
    });
    if (loaded.length === 0) { alert('لازم صنف واحد على الأقل.'); return; }
    const bad = rows.filter(x => (used[x.code] || 0) > 0 && !loaded.some(l => l.itemCode === x.code));
    if (bad.length) { alert(`مينفعش تشيل ${bad.map(b => b.name).join('، ')} لأن فيه فواتير مسجلة عليه في العهدة دي.`); return; }
    const below = loaded.filter(l => (used[l.itemCode] || 0) + 0.0001 > l.qty + 0.0001 && (used[l.itemCode] || 0) > l.qty);
    if (below.length && !confirm(`الكمية الخارجة أقل من المسجل في الفواتير لـ: ${below.map(b => b.itemName).join('، ')}. تكمل برضو؟`)) return;
    const returned: Record<string, number> = {};
    Object.keys(r.returned || {}).forEach(k => { if (loaded.some(l => l.itemCode === k)) returned[k] = r.returned[k]; });
    const branchChanged = branch !== r.branchId;
    if (branchChanged) {
      if (branchLocked) { alert('مينفعش تغيّر الفرع دلوقتي.'); return; }
      const drafts = myRouteSales.filter(x => x.status === 'DRAFT');
      const lbl = (b: string) => (b === 'NOZHA' ? 'النزهة' : 'المرج');
      if (!confirm(`تنقل العهدة من فرع ${lbl(r.branchId)} لفرع ${lbl(branch)}؟${drafts.length ? `\n${drafts.length} فاتورة/تحصيل غير معتمد هيتنقلوا للفرع الجديد، والمخزون هيتخصم من الفرع الجديد وقت الاعتماد.` : ''}`)) return;
    }
    const ownerPatch = canAssignOwner ? (owner ? { ownerUsername: owner, ownerName: String(((users as any[]) || []).find(u => u.username === owner)?.fullName || owner) } : { ownerUsername: '', ownerName: '' }) : {};
    await saveRoute({ ...r, distributorName: nm, loaded, returned, branchId: branch, areas: branch === r.branchId ? areas : [], area: '', ...ownerPatch });
    if (branchChanged) {
      for (const d of myRouteSales.filter(x => x.status === 'DRAFT')) await saveRouteSale({ ...d, branchId: branch });
      logOp('update', `نقل عهدة الموزع ${nm} (${r.date}) من فرع ${r.branchId === 'NOZHA' ? 'النزهة' : 'المرج'} لفرع ${branch === 'NOZHA' ? 'النزهة' : 'المرج'}`, [`مسودات اتنقلت: ${myRouteSales.filter(x => x.status === 'DRAFT').length}`], r.id);
    }
    // تطبيق الأسعار الجديدة على الفواتير غير المعتمدة (المعتمدة ما بتتغيرش)
    if (applyDrafts && canEditPrices) {
      const changed: Record<string, number> = {};
      loaded.forEach(l => { const old = r.loaded.find(o => o.itemCode === l.itemCode); if (old && Math.abs(old.price - l.price) > 0.0001) changed[l.itemCode] = l.price; });
      if (Object.keys(changed).length) {
        const drafts = (routeSales as RouteSale[]).filter(x => x.routeId === r.id && x.status === 'DRAFT' && x.kind !== 'COLLECTION' && x.items.some(i => changed[i.itemCode] !== undefined));
        for (const d of drafts) {
          const items = d.items.map(i => changed[i.itemCode] !== undefined ? { ...i, price: changed[i.itemCode], total: r2(i.quantity * changed[i.itemCode]) } : i);
          const total = r2(items.reduce((a, i) => a + i.total, 0));
          const wasFull = Math.abs(Number(d.paidAmount || 0) - Number(d.total || 0)) < 0.005;
          const paidAmount = wasFull ? total : Math.min(Number(d.paidAmount || 0), total);
          await saveRouteSale({ ...d, items, total, paidAmount });
        }
      }
    }
    onClose();
  };
  return (
    <div className="fixed inset-0 bg-black/50 z-[70] flex items-center justify-center p-3" dir="rtl">
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-4 space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-bold text-lg text-brand-900">تعديل العهدة (البضاعة اللي خرجت)</h3><button onClick={onClose} className="p-1 rounded hover:bg-gray-100"><X size={18} /></button></div>
        <label className="text-xs font-bold text-gray-600 block">اسم الموزع<input value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm" /></label>
        {canAssignOwner && (
          <label className="text-xs font-bold text-gray-600 block">المستخدم المسؤول عن العهدة
            <select value={owner} onChange={e => setOwner(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white">
              <option value="">— من غير تحديد (يشوفها اللي معاه صلاحية كل العُهد بس) —</option>
              {((users as any[]) || []).filter(u => u.username !== 'admin').map(u => <option key={u.username} value={u.username}>{u.fullName || u.username}</option>)}
            </select>
          </label>
        )}
        <div>
          <div className="text-xs font-bold text-gray-600 mb-1">فرع العهدة</div>
          <div className="grid grid-cols-2 gap-2">
            {(['MARG', 'NOZHA'] as BranchId[]).map(b => (
              <button key={b} type="button" disabled={branchLocked} onClick={() => setBranch(b)} className={`py-2 rounded-lg border-2 text-sm font-bold disabled:opacity-60 ${branch === b ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-gray-200 text-gray-500 bg-white'}`}>{b === 'NOZHA' ? 'النزهة' : 'المرج'}</button>
            ))}
          </div>
          {hasApproved && <p className="text-[11px] text-red-600 font-bold mt-1">مينفعش تغيّر الفرع لأن فيه فواتير أو تحصيلات معتمدة على العهدة دي (اتسجلت على الفرع الحالي).</p>}
          <div className="block text-xs font-bold text-gray-700">المناطق (اختار منطقة أو أكتر — الموزع مش هيشوف ولا يسجّل غير عملاء المناطق دي)
            <div className="mt-1 flex flex-wrap gap-1.5">
              <button type="button" disabled={branch !== r.branchId} onClick={() => setAreas([])} className={`px-3 py-1.5 rounded-lg border text-xs font-bold disabled:opacity-50 ${areas.length === 0 || branch !== r.branchId ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700'}`}>كل مناطق الفرع</button>
              {getBranchAreas(r.branchId, (erp.customers as any[]) || []).map(x => { const on = branch === r.branchId && areas.includes(x); return <button key={x} type="button" disabled={branch !== r.branchId} onClick={() => setAreas(on ? areas.filter(y => y !== x) : [...areas, x])} className={`px-3 py-1.5 rounded-lg border text-xs font-bold disabled:opacity-50 ${on ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-gray-700'}`}>{on ? '✓ ' : ''}{x}</button>; })}
            </div>
          </div>
        </div>
        <div className="border rounded-xl overflow-hidden">
          <div className="grid grid-cols-[1fr_90px_90px_70px] bg-gray-50 text-[11px] font-bold text-gray-600 px-3 py-2"><span>الصنف</span><span className="text-center">الكمية الخارجة</span><span className="text-center">السعر</span><span className="text-center">اتسجل</span></div>
          {rows.map(x => (
            <div key={x.code} className="grid grid-cols-[1fr_90px_90px_70px] items-center gap-2 px-3 py-1.5 border-t">
              <span className="text-sm font-semibold truncate">{x.name}</span>
              <input inputMode="decimal" value={qty[x.code] || ''} onChange={e => setQty({ ...qty, [x.code]: e.target.value.replace(/[^0-9.]/g, '') })} className="border rounded-lg px-2 py-1.5 text-center text-sm" placeholder="0" />
              <input inputMode="decimal" value={price[x.code] ?? String(x.defPrice)} readOnly={!canEditPrices} onChange={e => setPrice({ ...price, [x.code]: e.target.value.replace(/[^0-9.]/g, '') })} className={`border rounded-lg px-2 py-1.5 text-center text-sm ${canEditPrices ? '' : 'bg-gray-100 text-gray-500'}`} />
              <span className="text-center text-sm text-gray-600">{used[x.code] || 0}</span>
            </div>
          ))}
        </div>
        {canEditPrices ? (
          <label className="flex items-start gap-2 text-xs font-bold text-gray-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"><input type="checkbox" checked={applyDrafts} onChange={e => setApplyDrafts(e.target.checked)} className="mt-0.5" />
            <span>طبّق الأسعار الجديدة على الفواتير غير المعتمدة اللي اتسجلت قبل كده في العهدة دي (الإجمالي بيتحسب تاني. لو الفاتورة كانت مدفوعة بالكامل بيتعدل المدفوع معاها). الفواتير المعتمدة ما بتتغيرش.</span></label>
        ) : (
          <p className="text-[11px] text-red-600 font-bold">مفيش عندك صلاحية تعديل الأسعار (خيار "تعديل السعر داخل الفاتورة"). الكميات بس هي اللي بتتعدل.</p>
        )}
        <p className="text-[11px] text-gray-500">تعديل العهدة بيغيّر أرقام "المباع المفروض". الفواتير المعتمدة ما بتتغيرش أبداً.</p>
        <div className="flex gap-2 justify-end"><button onClick={onClose} className="px-4 py-2 rounded-lg border text-sm font-bold">إلغاء</button><button onClick={save} className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">حفظ التعديل</button></div>
      </div>
    </div>
  );
};

const RouteView: React.FC<{ r: DistRoute; onBack: () => void }> = ({ r, onBack }) => {
    const erp: any = useERP();
    const { routeSales, saveRoute, deleteRoute, saveRouteSale, deleteRouteSale, markRouteSaleApproved, customers, rawCustomers, rawInvoices, addInvoice, addCollection, addCustomer, currentUser, customerBalanceOf, companyLogo, routes: allRoutes, purgeRouteSale, deleteInvoice, deleteTransfer, treasury } = erp;
    const canApprove = canDo(currentUser, 'route.approve');
    const canDeleteRoute = canDo(currentUser, 'route.delete');
    // العهدة اللي اتسلّمت مقفولة: مفيش بيع ولا تعديل ولا حذف ولا أرقام مرتجع/كاش لحد ما الأدمن يعيد فتحها
    const locked = r.status === 'SETTLED';
    // عهدة مستخدم تاني: بتتشاف بس. الكتابة والتعديل في العهدة بتاعتك (أو بصلاحية «التسجيل على عُهد التانيين») بس
    const isMine = (r.ownerUsername || r.createdBy || '') === String(currentUser?.username || '') && String(currentUser?.username || '') !== '';
    const canWrite = isFullAdmin(currentUser) || canDo(currentUser, 'route.writeAll') || isMine;
    const ro = locked || !canWrite;
    const roMsg = !canWrite ? 'دي عهدة مستخدم تاني، تقدر تشوفها بس. التسجيل والتعديل في العهدة بتاعتك بس.' : 'العهدة دي متسلّمة ومقفولة. الأدمن لازم يعيد فتحها الأول.';
    const canReopen = canDo(currentUser, 'route.reopen');
    const canEditPrices = canDo(currentUser, 'price.edit');
    // ref على مستوى الـProvider: بيفضل محدّث حتى لو سبت الصفحة والاعتماد شغال
    const latest = erp.latestApi as React.MutableRefObject<any>;
    const routeIds = useMemo(() => new Set((allRoutes as DistRoute[]).map(x => x.id)), [allRoutes]);
    const sales: RouteSale[] = useMemo(() => (routeSales as RouteSale[]).filter(x => x.routeId === r.id), [routeSales, r.id]);
    const drafts = sales.filter(x => x.status === 'DRAFT');
    const customerList: any[] = useMemo(() => (customers as any[]).filter(c => !c.isDeleted), [customers]);
    // عملاء فرع العهدة بس (للاختيار والبحث)؛ الحسابات والأرصدة بتفضل على القائمة الكاملة
    // عهد المرج: البحث بيظهر عملاء القطاعي بس (عملاء الجملة مبيظهروش)
    const pickList: any[] = useMemo(() => customerList.filter(c => (c.branchId || 'MARG') === r.branchId && !(r.branchId === 'MARG' && isWholesale(c)) && (!routeAreasOf(r).length || routeAreasOf(r).includes(String(c.area || '').trim()))), [customerList, r.branchId, r.area, r.areas]);

    // ---- أرقام التسليم ----
    // الرصيد المتوقع بعد كل مسودة (بالترتيب الزمني، على رصيد الكشف الفعلي)
    const draftAfter: Record<string, number> = useMemo(() => {
      const acc: Record<string, number> = {}; const out: Record<string, number> = {};
      (routeSales as RouteSale[]).filter(x => x.status === 'DRAFT' && routeIds.has(x.routeId)).forEach(x => {
        if (acc[x.customerCode] === undefined) { const cu = customerList.find(c => c.code === x.customerCode); acc[x.customerCode] = cu ? Number(customerBalanceOf(cu)) : 0; }
        acc[x.customerCode] = r2(acc[x.customerCode] - Number(x.total || 0) + Number(x.paidAmount || 0));
        out[x.id] = acc[x.customerCode];
      });
      return out;
    }, [routeSales, customerList, customerBalanceOf, routeIds]);

    const perItem = r.loaded.map(li => {
      const returned = Number(r.returned?.[li.itemCode] || 0);
      const expected = r2(li.qty - returned);
      const entered = r2(sales.reduce((a, s) => a + s.items.filter(i => i.itemCode === li.itemCode).reduce((b, i) => b + Number(i.quantity || 0), 0), 0));
      return { ...li, returned, expected, entered, left: r2(expected - entered) };
    });
    const expectedValue = r2(perItem.reduce((a, x) => a + x.expected * x.price, 0));
    const enteredValue = r2(sales.reduce((a, s) => a + Number(s.total || 0), 0));
    const enteredPaid = r2(sales.reduce((a, s) => a + ((s.paymentMethod || 'CASH') === 'CASH' ? Number(s.paidAmount || 0) : 0), 0));
    const enteredNonCash = r2(sales.reduce((a, s) => a + ((s.paymentMethod || 'CASH') === 'CASH' ? 0 : Number(s.paidAmount || 0)), 0));
    const received = Number(r.receivedCash || 0);
    const other = Number(r.otherCollections || 0);
    const cashDiff = r2(received - other - enteredPaid);
    const allMatched = perItem.every(x => Math.abs(x.left) < 0.001) && Math.abs(cashDiff) < 0.01 && sales.length > 0;

    const patchRoute = (p: Partial<DistRoute>) => saveRoute({ ...r, ...p });

    // ---- طباعة / واتساب / PDF لكشف تسليم الموزع ----
    const [pBusy, setPBusy] = useState<'' | 'wa' | 'pdf'>('');
    const buildSettlement = (): RouteSettlementOptions => {
      const rowsS = [...sales].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      const oweSum = r2(rowsS.reduce((a, x) => a + (x.kind === 'COLLECTION' ? 0 : Math.max(0, x.total - x.paidAmount)), 0));
      const totalSum = r2(rowsS.reduce((a, x) => a + (x.kind === 'COLLECTION' ? 0 : x.total), 0));
      const paidSum = r2(rowsS.reduce((a, x) => a + x.paidAmount, 0));
      const money2: RouteSettlementOptions['money'] = [
        { label: 'قيمة المباع المفروض (خرج − رجع)', value: expectedValue },
        { label: 'قيمة الفواتير المسجلة', value: enteredValue, tone: Math.abs(expectedValue - enteredValue) < 0.01 ? 'good' : 'warn' },
        { label: 'المدفوع كاش (مسجل)', value: enteredPaid },
        ...(enteredNonCash > 0 ? [{ label: 'المدفوع تحويلات / حسابات', value: enteredNonCash }] : []),
        { label: 'الآجل على العملاء', value: oweSum, tone: oweSum > 0 ? 'bad' as const : undefined },
        ...(received > 0 ? [{ label: 'الفلوس اللي سلّمها الموزع', value: received }] : []),
        ...(other > 0 ? [{ label: 'تحصيل ديون قديمة (مسجل في التحصيل)', value: other }] : []),
        ...(received > 0 ? [{ label: 'فرق الكاش (مسلّم − مسجّل)', value: cashDiff, tone: Math.abs(cashDiff) < 0.01 ? 'good' as const : 'bad' as const, text: Math.abs(cashDiff) < 0.01 ? 'مطابق' : cashDiff > 0 ? `زيادة ${money(cashDiff)}` : `عجز ${money(-cashDiff)}` }] : []),
      ];
      // جدول العملاء (حسب الميدان): سطر لكل عميل بالكميات والحساب القديم والمدفوع والباقي
      const fNorm = (t: any) => String(t || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
      const FIELD_COLS = [{ key: fNorm('ابيض كبير'), name: 'أبيض' }, { key: fNorm('احمر كبير'), name: 'أحمر' }, { key: fNorm('بلدي كبير'), name: 'بلدي' }, { key: fNorm('ابيض وسط'), name: 'أبيض وسط' }];
      const fmap = new Map<string, { customer: string; qty: Record<string, number>; total: number; paid: number; cash: number; other: number; labels: Set<string>; draftNet: number }>();
      rowsS.forEach(x => {
        let g = fmap.get(x.customerCode);
        if (!g) { g = { customer: x.customerName, qty: {}, total: 0, paid: 0, cash: 0, other: 0, labels: new Set<string>(), draftNet: 0 }; fmap.set(x.customerCode, g); }
        const isCol = x.kind === 'COLLECTION';
        if (!isCol) { x.items.forEach(it => { const k = fNorm(it.itemName); g!.qty[k] = (g!.qty[k] || 0) + Number(it.quantity || 0); }); g.total = r2(g.total + Number(x.total || 0)); }
        const pd = Number(x.paidAmount || 0); g.paid = r2(g.paid + pd);
        if ((x.paymentMethod || 'CASH') === 'CASH') g.cash = r2(g.cash + pd); else if (pd > 0) { g.other = r2(g.other + pd); g.labels.add(PM_SHORT[x.paymentMethod as string] || String(x.paymentMethod)); }
        if (x.status === 'DRAFT') g.draftNet = r2(g.draftNet + pd - (isCol ? 0 : Number(x.total || 0)));
      });
      const field = {
        cols: FIELD_COLS,
        rows: Array.from(fmap.entries()).map(([code, g]) => {
          const cu = customerList.find(c => c.code === code);
          const after = r2((cu ? Number(customerBalanceOf(cu)) : 0) + g.draftNet);
          const before = r2(after + g.total - g.paid);
          return { customer: g.customer, qty: g.qty, before, cash: g.cash, other: g.other, otherLabel: Array.from(g.labels).join('، '), after };
        })
      };
      return {
        distributor: r.distributorName, branchLabel: BR_LABEL[r.branchId] || r.branchId, areaLabel: routeAreasOf(r).join('، ') || 'كل المناطق', dateLabel: r.date,
        statusLabel: r.status === 'SETTLED' ? 'تم التسليم' : 'مفتوحة',
        plates: perItem.map(x => ({ name: x.itemName, out: x.qty, ret: x.returned, expected: x.expected, entered: x.entered, left: x.left })),
        money: money2,
        rows: rowsS.map(x => {
          const a = x.status === 'DRAFT' ? draftAfter[x.id] : undefined;
          return {
            time: x.time, customer: x.customerName,
            items: x.kind === 'COLLECTION' ? 'تحصيل فقط (من غير بضاعة)' : x.items.map(it => `${it.quantity} ${it.itemName}`).join('، '),
            total: x.kind === 'COLLECTION' ? 0 : x.total, paid: x.paidAmount,
            method: x.paidAmount > 0 && (x.paymentMethod || 'CASH') !== 'CASH' ? (PM_SHORT[x.paymentMethod as string] || String(x.paymentMethod)) : '',
            owe: x.kind === 'COLLECTION' ? 0 : r2(x.total - x.paidAmount),
            status: x.status === 'APPROVED' ? 'معتمدة' : 'غير معتمدة',
            after: a !== undefined ? (a < 0 ? `الرصيد بعدها: عليه ${money(-a)}` : a > 0 ? `الرصيد بعدها: له ${money(a)}` : 'الرصيد بعدها: صفر') : undefined
          };
        }),
        totals: { total: totalSum, paid: paidSum, owe: oweSum, count: rowsS.length },
        note: 'الأرقام للفواتير غير المعتمدة تقديرية لحد ما يتم الاعتماد.',
        field
      };
    };
    const doPrintS = () => { try { printRouteSettlement(buildSettlement(), companyLogo); } catch (e) { console.error(e); alert('حصل خطأ في الطباعة'); } };
    const doPdfS = async (mode: 'wa' | 'pdf') => {
      if (pBusy) return; setPBusy(mode);
      try {
        const o = buildSettlement(); const fn = getRouteSettlementFileName(r.id, r.date);
        if (mode === 'wa') await shareRouteSettlementViaWhatsApp(o, fn, companyLogo); else await downloadRouteSettlementPdf(o, fn, companyLogo);
      } catch (e: any) { if (e?.name !== 'AbortError') { console.error(e); alert('حصل خطأ في تجهيز الـ PDF'); } }
      finally { setPBusy(''); }
    };

    // ---- فاتورة المسودة للعميل (PDF / صورة) من غير ما تتعتمد ----
    const [shareBusy, setShareBusy] = useState('');
    const shareDraft = async (x: RouteSale, kind: 'pdf' | 'img') => {
      if (shareBusy) return; setShareBusy(x.id + kind);
      let syncTab: Window | null = null;
      const isNative = typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && typeof navigator.share === 'function';
      if (!isNative) { try { syncTab = window.open('about:blank', '_blank'); } catch {} }
      try {
        const cu = customerList.find(c => c.code === x.customerCode);
        const after = draftAfter[x.id] !== undefined ? draftAfter[x.id] : (cu ? Number(customerBalanceOf(cu)) : 0);
        const before = r2(after + Number(x.total || 0) - Number(x.paidAmount || 0));
        const paid = Number(x.paidAmount || 0);
        const inv: any = {
          id: String(x.id).replace(/\D/g, '').slice(-6), branchId: x.branchId, date: x.date, time: x.time,
          customerCode: x.customerCode, customerName: x.customerName, customerPhone: cu?.phone,
          items: x.items, total: x.total, paidAmount: paid, remainingAmount: Math.max(0, r2(Number(x.total || 0) - paid)),
          paymentMethod: x.paymentMethod || 'CASH', previousBalance: before, currentBalance: after, liveCustomerBalance: after,
          distributorName: x.distributorName
        };
        if (kind === 'pdf') await shareSalesInvoicePdfViaWhatsApp(inv, companyLogo, cu?.phone, null, syncTab);
        else await shareSalesInvoiceImageViaWhatsApp(inv, companyLogo, cu?.phone, syncTab);
      } catch (e: any) {
        if (syncTab && !syncTab.closed) syncTab.close();
        if (e?.name !== 'AbortError') { console.error(e); alert('حصل خطأ في تجهيز الفاتورة'); }
      } finally { setShareBusy(''); }
    };

    // ---- شريط الإدخال السريع ----
    const [custText, setCustText] = useState('');
    const [cust, setCust] = useState<{ code: string; name: string } | null>(null);
    const [qtys, setQtys] = useState<Record<string, string>>({});
    const [prices, setPrices] = useState<Record<string, string>>({});
    const [showPrices, setShowPrices] = useState(false);
    const [paidStr, setPaidStr] = useState<string | null>(null);
    const [method, setMethod] = useState<PaymentMethod>('CASH');
    const [mode, setMode] = useState<'SALE' | 'COLLECTION'>('SALE');
    const [showEditLoad, setShowEditLoad] = useState(false);
    const [showAreaDebt, setShowAreaDebt] = useState(false);
    const [showDetails, setShowDetails] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [err, setErr] = useState('');
    const custRef = useRef<HTMLInputElement>(null);
    const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
    const methodRef = useRef<HTMLSelectElement | null>(null);
    const paidRef = useRef<HTMLInputElement>(null);

    const priceOf = (code: string, base: number) => (prices[code] !== undefined && prices[code] !== '' ? num(prices[code]) : base);
    const rowItems: InvoiceItem[] = mode === 'COLLECTION' ? [] : r.loaded
      .filter(li => num(qtys[li.itemCode]) > 0)
      .map(li => { const q = num(qtys[li.itemCode]); const pr = priceOf(li.itemCode, li.price); return { itemCode: li.itemCode, itemName: li.itemName, quantity: q, price: pr, total: r2(q * pr) }; });
    const rowTotal = r2(rowItems.reduce((a, i) => a + i.total, 0));
    const paid = paidStr === null ? rowTotal : num(paidStr);

    const resolveCustomer = (text: string): { code: string; name: string } | null | 'MANY' => {
      const t = text.trim(); if (!t) return null;
      const byCode = pickList.find(c => String(c.code).toLowerCase() === t.toLowerCase());
      if (byCode) return { code: byCode.code, name: byCode.name };
      const sep = t.lastIndexOf(' — ');
      if (sep > 0) { const code = t.slice(sep + 3).trim(); const c = pickList.find(x => String(x.code).toLowerCase() === code.toLowerCase()); if (c) return { code: c.code, name: c.name }; }
      const byName = pickList.filter(c => String(c.name).trim() === t);
      if (byName.length === 1) return { code: byName[0].code, name: byName[0].name };
      if (byName.length > 1) return 'MANY';
      return null;
    };

    const lastForCustomer = useMemo(() => {
      if (!cust) return null;
      const list = (routeSales as RouteSale[]).filter(s => s.customerCode === cust.code && s.id !== editingId && s.kind !== 'COLLECTION');
      return list.length ? list[list.length - 1] : null;
    }, [cust, routeSales, editingId]);

    const onCustEnter = () => {
      const res = resolveCustomer(custText);
      if (res === 'MANY') { setErr('في أكتر من عميل بنفس الاسم. اختار من القائمة (الاسم — الكود).'); return; }
      if (!res) { setErr('العميل مش موجود. اختاره من القائمة أو دوس "عميل جديد".'); return; }
      setErr(''); setCust(res);
      const first = r.loaded[0]; if (mode === 'COLLECTION') paidRef.current?.focus(); else if (first) qtyRefs.current[first.itemCode]?.focus();
    };

    const [showAddCust, setShowAddCust] = useState(false);
    const canAddCust = canDo(currentUser, 'customer.add');
    const nextCustCode = () => {
      const maxN = (rawCustomers as any[]).reduce((m, c) => { const n = parseInt(String(c.code).replace(/\D/g, '')); return !isNaN(n) && n > m ? n : m; }, 0);
      return `C${String(maxN + 1).padStart(3, '0')}`;
    };
    const createCustomer = async (d: NewCustData) => {
      const history = d.balance !== 0 ? [{ date: new Date().toISOString().split('T')[0], description: d.reason || 'رصيد افتتاحي', amount: d.balance }] : [];
      const finalCode = (await addCustomer({ code: d.code, name: d.name, phone: d.phone, branchId: d.branchId, area: d.area, balance: d.balance, customerType: d.customerType, history } as any)) || d.code;
      for (let k = 0; k < 60; k++) { if ((latest.current.rawCustomers as any[]).some(c => c.code === finalCode)) break; await new Promise(res => setTimeout(res, 50)); }
      setCust({ code: finalCode, name: d.name }); setCustText(`${d.name} — ${finalCode}`); setErr(''); setShowAddCust(false);
      const first = r.loaded[0]; if (mode === 'COLLECTION') paidRef.current?.focus(); else if (first) qtyRefs.current[first.itemCode]?.focus();
    };
    const addNewCustomer = () => { if (!canAddCust) { setErr('مفيش صلاحية إضافة عميل.'); return; } setShowAddCust(true); };

    const resetRow = () => { setCustText(''); setCust(null); setQtys({}); setPrices({}); setShowPrices(false); setPaidStr(null); setMethod('CASH'); setEditingId(null); setErr(''); setTimeout(() => custRef.current?.focus(), 30); };

    const saveRow = async () => {
      if (ro) { setErr(roMsg); return; }
      let c = cust;
      if (!c) { const res = resolveCustomer(custText); if (res && res !== 'MANY') c = res; }
      if (!c) { setErr('اختار العميل الأول.'); custRef.current?.focus(); return; }
      if (mode === 'COLLECTION') { if (!(paid > 0)) { setErr('اكتب مبلغ التحصيل.'); paidRef.current?.focus(); return; } }
      else if (rowItems.length === 0) { setErr('اكتب كمية لصنف واحد على الأقل.'); return; }
      const old = editingId ? sales.find(x => x.id === editingId) : null;
      const ts = old?.timestamp || Date.now();
      const s: RouteSale = {
        id: old?.id || `RS${Date.now()}`,
        routeId: r.id, distributorName: r.distributorName, branchId: r.branchId,
        date: old?.date || nowLocalDate(), time: old?.time || nowLocalTime(),
        customerCode: c.code, customerName: c.name,
        items: rowItems, total: rowTotal, paidAmount: Math.max(0, r2(paid)),
        ...(paid > 0 ? { paymentMethod: method } : {}),
        kind: mode,
        status: 'DRAFT', createdAt: old?.createdAt || new Date().toISOString(), timestamp: ts,
        createdBy: old?.createdBy || String(currentUser?.username || ''), createdByName: old?.createdByName || String(currentUser?.fullName || currentUser?.username || '')
      };
      await saveRouteSale(s);
      resetRow();
    };

    const startEdit = (s: RouteSale) => {
      if (ro) { alert(roMsg); return; }
      if (s.status !== 'DRAFT') return;
      setEditingId(s.id); setCust({ code: s.customerCode, name: s.customerName }); setCustText(`${s.customerName} — ${s.customerCode}`);
      const q: Record<string, string> = {}; const p: Record<string, string> = {};
      s.items.forEach(i => { q[i.itemCode] = String(i.quantity); p[i.itemCode] = String(i.price); });
      setQtys(q); setPrices(p); setShowPrices(true); setPaidStr(String(s.paidAmount)); setMethod((s.paymentMethod as PaymentMethod) || 'CASH'); setMode(s.kind === 'COLLECTION' ? 'COLLECTION' : 'SALE'); setErr('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const removeRow = async (s: RouteSale) => {
      if (ro) { alert(roMsg); return; }
      if (s.status !== 'DRAFT') return;
      if (!confirm(`حذف فاتورة ${s.customerName}؟`)) return;
      await deleteRouteSale(s.id);
      if (editingId === s.id) resetRow();
    };

    const keyNext = (e: React.KeyboardEvent, next: () => void) => { if (e.key === 'Enter') { e.preventDefault(); next(); } };

    // ---- تعديل / حذف فاتورة بعد اعتمادها (للأدمن أو صلاحية route.delete) ----
    const [apBusy, setApBusy] = useState('');
    const undoApproved = async (x: RouteSale, action: 'edit' | 'delete') => {
      if (apBusy || x.status !== 'APPROVED') return;
      const what = x.kind === 'COLLECTION' ? 'التحصيل' : `الفاتورة${x.invoiceId ? ' #' + x.invoiceId : ''}`;
      const msg = action === 'delete'
        ? `حذف ${what} الخاصة بـ ${x.customerName} نهائياً؟\nهيتشال أثرها من حساب العميل والمخزن والخزنة، وتتنقل لسلة المهملات.`
        : `تعديل ${what} الخاصة بـ ${x.customerName}؟\nهيتلغي اعتمادها وأثرها (حساب العميل والمخزن والخزنة)، وترجع فاتورة غير معتمدة تعدّلها وتعتمدها تاني (هتاخد رقم جديد).`;
      if (!confirm(msg)) return;
      setApBusy(x.id);
      const waitFor = async (cond: () => boolean) => { for (let k = 0; k < 80; k++) { if (cond()) return true; await new Promise(res => setTimeout(res, 50)); } return cond(); };
      try {
        const L = latest.current;
        if (x.kind === 'COLLECTION') {
          let tid = x.collectionId;
          if (!tid) {
            const ref = Date.parse(x.approvedAt || '') || x.timestamp;
            const cands = (L.treasury as any[]).filter(t => t.source === 'COLLECTION' && String(t.description || '').includes(`(${x.customerCode})`) && String(t.description || '').includes(`عن طريق الموزع ${r.distributorName}`) && Math.abs(Number(t.credit || 0) - Number(x.paidAmount || 0)) < 0.01)
              .sort((a, b) => Math.abs((Number(a.timestamp) || 0) - ref) - Math.abs((Number(b.timestamp) || 0) - ref));
            tid = cands[0]?.id;
          }
          if (tid && (L.treasury as any[]).some(t => t.id === tid)) {
            await L.deleteTransfer(tid);
            if (!(await waitFor(() => !(latest.current.treasury as any[]).some(t => t.id === tid)))) { alert('التحصيل ما اتحذفش (راجع صلاحية حذف التحويلات). مفيش حاجة اتغيرت.'); return; }
          }
        } else if (x.invoiceId) {
          const id = x.invoiceId;
          if ((L.rawInvoices as any[]).some(i => i.id === id)) {
            await L.deleteInvoice(id);
            if (!(await waitFor(() => !(latest.current.rawInvoices as any[]).some(i => i.id === id)))) { alert('الفاتورة ما اتحذفتش (راجع صلاحية حذف الفواتير). مفيش حاجة اتغيرت.'); return; }
          }
        }
        await purgeRouteSale(x.id);
        if (action === 'edit') {
          const nd: RouteSale = { ...x, id: 'RS' + Date.now(), status: 'DRAFT' } as any;
          delete (nd as any).invoiceId; delete (nd as any).collectionId; delete (nd as any).approvedAt; delete (nd as any).approvedBy;
          await saveRouteSale(nd);
          startEdit(nd);
        }
      } catch (e) { console.error(e); alert('حصل خطأ. راجع حالة الفاتورة في سجل الفواتير قبل ما تعيد المحاولة.'); }
      finally { setApBusy(''); }
    };

    // ---- الاعتماد ----
    const [approving, setApproving] = useState(false);
    const [progress, setProgress] = useState('');
    // الخزنة اللي هيتحصّل فيها عند الاعتماد (عهد المرج بس): الافتراضي = الرئيسية لكل الفلوس
    const [payTo, setPayTo] = useState<'MAIN' | 'SUB' | 'MG'>('MAIN');
    const canPickTreasury = r.branchId === 'MARG' && canDo(erp.currentUser, 'treasury.subChoose');
    // خزنة إجبارية للمستخدم (من صلاحياته): بتتفرض على اعتماد عهد المرج ومبتتغيّرش من هنا
    const forcedPay = r.branchId === 'MARG' ? forcedBoxOf(erp.currentUser) : null;
    const payToEff: 'MAIN' | 'SUB' | 'MG' = forcedPay ? (forcedPay === 'WS' ? 'SUB' : 'MG') : (canPickTreasury ? payTo : 'MAIN');
    const payToLabel = r.branchId !== 'MARG' ? '' : payToEff === 'SUB' ? 'الخزنة الفرعية للمرج (كل الدفعات والتحصيلات)' : payToEff === 'MG' ? 'خزنة المرج (كل الدفعات والتحصيلات)' : 'تلقائي حسب نوع العميل';
    const busyIds = useRef<Set<string>>(new Set());
    const approve = async (list: RouteSale[]) => {
      if (approving) return;
      if (approveRunning) { alert('فيه اعتماد شغال دلوقتي (ممكن تكون بدأته قبل ما تخرج من الصفحة). استنى لما يخلص وتظهر رسالة النتيجة، وبعدها راجع الفواتير.'); return; }
      const todo = list.filter(s => s.status === 'DRAFT');
      if (todo.length === 0) return;
      const sum = r2(todo.reduce((a, s) => a + s.total, 0));
      if (!allMatched && !confirm('لسه فيه فرق في الأطباق أو الكاش. تعتمد برضو؟')) return;
      const saleRows = todo.filter(s => s.kind !== 'COLLECTION');
      const colRows = todo.filter(s => s.kind === 'COLLECTION');
      const isCash = (s: RouteSale) => (s.paymentMethod || 'CASH') === 'CASH';
      const cashIn = r2(todo.reduce((a, s) => a + (isCash(s) ? Number(s.paidAmount || 0) : 0), 0));
      const nonCashIn = r2(todo.reduce((a, s) => a + (isCash(s) ? 0 : Number(s.paidAmount || 0)), 0));
      const creditOn = r2(saleRows.reduce((a, s) => a + Math.max(0, Number(s.total || 0) - Number(s.paidAmount || 0)), 0));
      const colSum = r2(colRows.reduce((a, s) => a + Number(s.paidAmount || 0), 0));
      if (!confirm(`اعتماد ${todo.length} عملية (${saleRows.length} فاتورة + ${colRows.length} تحصيل)\n\nقيمة الفواتير (المباع): ${money(sum)}\nمنها آجل على العملاء: ${money(creditOn)}\nتحصيلات من غير بضاعة: ${money(colSum)}\n\nالكاش اللي هيدخل الخزنة: ${money(cashIn)}${nonCashIn > 0 ? `\nمحوّل (فودافون/إنستا..): ${money(nonCashIn)}` : ''}\n${payToLabel ? `\n\nالخزنة: ${payToLabel}` : ''}\n\nهتتسجل في حسابات العملاء والمخزن والخزنة.`)) return;
      setApproving(true); approveRunning = true;
      let ok = 0; const fails: string[] = []; let stalled = '';
      for (let i = 0; i < todo.length; i++) {
        const s = todo[i];
        setProgress(`جاري الاعتماد ${i + 1} من ${todo.length}...`);
        if (busyIds.current.has(s.id)) continue;
        busyIds.current.add(s.id);
        try {
          const L = latest.current;
          const cur = (L.routeSales as RouteSale[]).find(x => x.id === s.id);
          if (!cur || cur.status !== 'DRAFT') continue;
          const cu = (L.rawCustomers as any[]).find(c => c.code === cur.customerCode && !c.isDeleted);
          if (!cu) { fails.push(`${cur.customerName}: العميل مش موجود`); continue; }
          if (cur.kind === 'COLLECTION') {
            const alreadyCol = (L.treasury as any[]).find(t => t.routeSaleId === cur.id);
            if (alreadyCol) { await markRouteSaleApproved(cur.id, 'COL', alreadyCol.id); ok++; continue; }
            const before = Number(cu.balance || 0);
            const beforeIds = new Set((L.treasury as any[]).map(t => t.id));
            await L.addCollection({
              customerCode: cur.customerCode, customerName: cur.customerName, amount: Math.max(0, Number(cur.paidAmount || 0)),
              date: cur.date, paymentMethod: cur.paymentMethod || 'CASH', notes: `عن طريق الموزع ${r.distributorName}`, routeSaleId: cur.id,
              ...(((cu.branchId || 'MARG') !== r.branchId) ? { crossBranch: true, branchId: r.branchId } : {}),
              // عهد المرج: التحصيل بعد الاعتماد ينزل في الخزنة الفرعية للمرج مش الرئيسية
              ...((r.branchId === 'MARG' && payToEff === 'SUB') ? { subForce: true } : { forceMain: true, ...((r.branchId === 'MARG' && payToEff === 'MG') ? { box: 'MG' } : {}) })
            });
            let moved = false;
            for (let k = 0; k < 80; k++) { const c2 = (latest.current.rawCustomers as any[]).find(c => c.code === cur.customerCode); if (c2 && Number(c2.balance || 0) !== before) { moved = true; break; } await new Promise(res2 => setTimeout(res2, 50)); }
            if (!moved) { fails.push(`${cur.customerName}: التحصيل ما اتسجلش (ممكن يكون مكرر خلال ثواني). راجع صفحة التحصيل`); continue; }
            const findFresh = () => (latest.current.treasury as any[]).filter(t => t.routeSaleId === cur.id || (!beforeIds.has(t.id) && t.source === 'COLLECTION' && String(t.description || '').includes(`(${cur.customerCode})`))).sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))[0];
            let fresh = findFresh();
            // نتأكد إن حركة الخزنة اتسجلت فعلاً (مش بس حساب العميل)
            for (let k = 0; k < 40 && !fresh; k++) { await new Promise(res2 => setTimeout(res2, 200)); fresh = findFresh(); }
            await markRouteSaleApproved(cur.id, 'COL', fresh?.id);
            if (!fresh) {
              // التحصيل لازم ينزل الخزنة: نسجّله بنفس رقم الحركة اللي في حساب العميل (مفيش تكرار لو وصلت متأخرة)
              const c3: any = (latest.current.rawCustomers as any[]).find(c => c.code === cur.customerCode);
              const hh = c3 && [...(c3.history || [])].reverse().find((h: any) => /^T_COL_/.test(String(h.paymentId || '')) && Math.abs(Number(h.amount) - Number(cur.paidAmount || 0)) < 0.01);
              if (hh) {
                const toSub2 = r.branchId === 'MARG' && payToEff === 'SUB';
                const toMg2 = r.branchId === 'MARG' && payToEff === 'MG';
                await L.addTreasuryTransaction({
                  id: String(hh.paymentId), ...boxFields(toSub2 ? 'WS' : toMg2 ? 'MG' : defaultBox((((cu.branchId || 'MARG') !== r.branchId) ? r.branchId : (cu.branchId || 'MARG')) as any, customerKind(cu)), 'MARG'),
                  type: 'INCOME', amount: Number(cur.paidAmount || 0), credit: Number(cur.paidAmount || 0), debit: 0, source: 'COLLECTION', paymentMethod: (cur.paymentMethod || 'CASH') as any,
                  description: `تحصيل من عميل: ${cur.customerName} (${cur.customerCode}) - عن طريق الموزع ${r.distributorName} [اعتماد عهدة]`, date: `${cur.date} ${new Date().toTimeString().split(' ')[0]}`, routeSaleId: cur.id
                } as any);
              } else fails.push(`${cur.customerName}: التحصيل اتسجل في حساب العميل لكن حركة الخزنة ما ظهرتش. افتح الخزنة ← «فحص دفعات فواتير البيع الناقصة» وسجّله منها`);
            }
            else {
              const wantSub = r.branchId === 'MARG' && payToEff === 'SUB';
              const wantMg = r.branchId === 'MARG' && payToEff === 'MG';
              if (boxOfTx(fresh) !== (wantSub ? 'WS' : wantMg ? 'MG' : defaultBox(r.branchId as any, customerKind((latest.current.rawCustomers as any[]).find(c => c.code === cur.customerCode))))) fails.push(`${cur.customerName}: التحصيل نزل في خزنة ${({ MAIN: 'الرئيسية', MG: 'المرج', WS: 'الفرعية للمرج', NOZHA: 'النزهة' } as any)[boxOfTx(fresh)]} غير المتوقعة. صلّحه من الخزنة ← «مطابقة تحصيلات عميل معيّن»`);
            }
            ok++;
            await new Promise(res2 => setTimeout(res2, 80));
            continue;
          }
          // لو الفاتورة دي اتسجلت قبل كده (مثلاً اعتماد اتقطع) نربطها بس من غير ما نكررها
          const already = (L.rawInvoices as any[]).find(inv => inv.routeSaleId === cur.id && !inv.isDeleted);
          if (already) { await markRouteSaleApproved(cur.id, already.id); ok++; continue; }
          const nIds = (L.rawInvoices as any[]).filter(inv => String(inv.id).startsWith('N')).map(inv => parseInt(String(inv.id).replace(/\D/g, ''))).filter(n => !isNaN(n));
          const nextNum = Math.max(nIds.length ? Math.max(...nIds) : 0, usedInvNums.size ? Math.max(...Array.from(usedInvNums)) : 0) + 1; usedInvNums.add(nextNum);
          const nextId = `N${nextNum.toString().padStart(3, '0')}`;
          const isCross = (cu.branchId || 'MARG') !== r.branchId;
          const paidAmt = Math.max(0, Number(cur.paidAmount || 0));
          const data: any = {
            id: nextId, date: cur.date, time: cur.time, branchId: r.branchId,
            area: isCross ? '' : (cu.area || ''),
            ...(isCross ? { crossBranch: true } : {}),
            customerCode: cur.customerCode, customerName: cur.customerName, customerPhone: cu.phone || '',
            items: cur.items, total: cur.total,
            paidAmount: paidAmt, remainingAmount: Math.max(0, cur.total - paidAmt),
            ...(paidAmt > 0 ? { paymentMethod: cur.paymentMethod || 'CASH' } : {}),
            ...((r.branchId === 'MARG' && payToEff === 'SUB' && paidAmt > 0) ? { paySub: true } : {}),
            ...((r.branchId === 'MARG' && payToEff === 'MG' && paidAmt > 0) ? { payBox: 'MG' } : {}),
            skipBoxClamp: true,
            ...(paidAmt > 0 ? { treasuryId: `T_INV_${nextId}_${Date.now()}` } : {}),
            routeId: r.id, routeSaleId: cur.id, distributorName: r.distributorName
          };
          const res = await L.addInvoice(data);
          const finalId = typeof res === 'string' && res ? res : nextId;
          // نستنى الفاتورة تظهر فعلاً قبل ما نعتبرها معتمدة
          let appeared = false;
          for (let k = 0; k < 600; k++) { if ((latest.current.rawInvoices as any[]).some(inv => inv.routeSaleId === cur.id && !inv.isDeleted)) { appeared = true; break; } await new Promise(res2 => setTimeout(res2, 50)); }
          if (!appeared) { stalled = cur.customerName; break; }
          // دفعة الفاتورة لازم تنزل في الخزنة: نتأكد، ولو ما ظهرتش نسجّلها بنفس رقم الحركة (مفيش تكرار)
          if (paidAmt > 0) {
            const hasTx = () => (latest.current.treasury as any[]).some(t => t.id === data.treasuryId || (String(t.invoiceNumber || '') === finalId && !(t.source === 'COLLECTION')));
            for (let k = 0; k < 50 && !hasTx(); k++) await new Promise(res2 => setTimeout(res2, 200));
            if (!hasTx()) {
              const toSub = r.branchId === 'MARG' && data.paySub;
              const toMg = r.branchId === 'MARG' && (data as any).payBox === 'MG';
              await L.addTreasuryTransaction({
                id: data.treasuryId, ...boxFields(toSub ? 'WS' : toMg ? 'MG' : defaultBox(r.branchId as any, customerKind((latest.current.rawCustomers as any[]).find(c => c.code === cur.customerCode))), r.branchId as any), invoiceNumber: finalId, date: cur.date,
                credit: paidAmt, debit: 0, amount: paidAmt, type: 'INCOME', paymentMethod: (cur.paymentMethod || 'CASH') as any,
                description: `تحصيل ${paidAmt >= cur.total ? 'كلي' : 'دفعة من'} فاتورة بيع #${finalId} - العميل (${cur.customerName}) [اعتماد عهدة]`
              } as any);
            }
          }
          // تأكيد نهائي من السيرفر إن حركة الخزنة اتكتبت فعلاً (مش بس ظاهرة على الجهاز)، ولو ناقصة بنعيد كتابتها
          if (paidAmt > 0) {
            const txNow = (latest.current.treasury as any[]).find(t => t.id === data.treasuryId || (String(t.invoiceNumber || '') === finalId && !(t.source === 'COLLECTION')));
            const st = txNow ? await (L as any).ensureTreasuryOnServer(txNow) : 'failed';
            if (st === 'failed') fails.push(`${cur.customerName}: فاتورة ${finalId} اتسجلت لكن دفعتها (${paidAmt.toLocaleString()}) ما اتأكدتش في الخزنة. افتح الخزنة واعمل "فحص دفعات فواتير البيع الناقصة"`);
          }
          // حساب العميل لازم يشيل الفاتورة: لو ما ظهرتش ننبّه (من غير ما نكرر حاجة)
          const inLedger = () => { const c4: any = (latest.current.rawCustomers as any[]).find(c => c.code === cur.customerCode); return !!c4 && (c4.history || []).some((h: any) => String(h.description || '').includes(`#${finalId}`) || String(h.invoiceId || h.invoiceNo || '') === finalId); };
          for (let k = 0; k < 30 && !inLedger(); k++) await new Promise(res2 => setTimeout(res2, 200));
          if (!inLedger()) fails.push(`${cur.customerName}: فاتورة ${finalId} اتسجلت لكن لسه ما ظهرتش في حساب العميل. راجع كشف حسابه`);
          await markRouteSaleApproved(cur.id, finalId);
          ok++;
          await new Promise(res2 => setTimeout(res2, 80));
        } catch (e: any) {
          fails.push(`${s.customerName}: تعذّر الحفظ`);
          console.error(e);
        } finally { busyIds.current.delete(s.id); }
      }
      approveRunning = false; setApproving(false); setProgress('');
      alert(`تم اعتماد ${ok} عملية${fails.length ? `\nلم تتم:\n${fails.join('\n')}` : ''}${stalled ? `\n\n⚠ الاعتماد اتأخر عند "${stalled}" وتوقف. متضغطش اعتماد تاني دلوقتي؛ استنى دقيقة وراجع سجل الفواتير. أي فاتورة ظهرت هتتربط بالعهدة تلقائياً ومش هتتكرر.` : ''}`);
    };

    const [deleting, setDeleting] = useState(false);
    const delRoute = async () => {
      if (deleting) return;
      const dr = sales.filter(x => x.status === 'DRAFT').length;
      const ap = sales.filter(x => x.status === 'APPROVED');
      const msg = sales.length === 0
        ? 'حذف العهدة دي؟'
        : `هتتحذف عهدة ${r.distributorName} بكل فواتيرها:\n• ${dr} فاتورة (لسه ما اتعتمدتش)\n• ${ap.length} معتمدة: هتتحذف الفواتير والتحصيلات من النظام، وهيتشال أثرها من حسابات العملاء والمخزن والخزنة (نسخة الفواتير بتروح سلة المهملات).\n\nتكمل الحذف؟`;
      if (!confirm(msg)) return;
      setDeleting(true);
      const fails: string[] = [];
      const waitFor = async (cond: () => boolean) => { for (let k = 0; k < 80; k++) { if (cond()) return true; await new Promise(res => setTimeout(res, 50)); } return cond(); };
      const approvedList = [...ap].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      for (const x of approvedList) {
        try {
          const L = latest.current;
          if (x.kind === 'COLLECTION') {
            let tid = x.collectionId;
            if (!tid) {
              const ref = Date.parse(x.approvedAt || '') || x.timestamp;
              const cands = (L.treasury as any[]).filter(t => t.source === 'COLLECTION' && String(t.description || '').includes(`(${x.customerCode})`) && String(t.description || '').includes(`عن طريق الموزع ${r.distributorName}`) && Math.abs(Number(t.credit || 0) - Number(x.paidAmount || 0)) < 0.01)
                .sort((a, b) => Math.abs((Number(a.timestamp) || 0) - ref) - Math.abs((Number(b.timestamp) || 0) - ref));
              tid = cands[0]?.id;
            }
            if (tid && (L.treasury as any[]).some(t => t.id === tid)) {
              await L.deleteTransfer(tid);
              const gone = await waitFor(() => !(latest.current.treasury as any[]).some(t => t.id === tid));
              if (!gone) { fails.push(`${x.customerName}: التحصيل ما اتحذفش (راجع صلاحية حذف التحويلات)`); continue; }
            }
          } else if (x.invoiceId) {
            const id = x.invoiceId;
            if ((L.rawInvoices as any[]).some(i => i.id === id)) {
              await L.deleteInvoice(id);
              const gone = await waitFor(() => !(latest.current.rawInvoices as any[]).some(i => i.id === id));
              if (!gone) { fails.push(`${x.customerName}: الفاتورة #${id} ما اتحذفتش (راجع صلاحية حذف الفواتير)`); continue; }
            }
          }
          await purgeRouteSale(x.id);
          await new Promise(res => setTimeout(res, 150));
        } catch (e) { console.error(e); fails.push(`${x.customerName}: حصل خطأ`); }
      }
      if (fails.length) {
        setDeleting(false);
        alert(`العهدة ما اتحذفتش بالكامل. اللي ما اتحذفش:\n${fails.join('\n')}\nاللي اتحذف قبله خلاص اتشال من الحسابات. صلّح السبب وجرّب الحذف تاني.`);
        return;
      }
      await deleteRoute(r.id, true);
      setDeleting(false);
      onBack();
    };

    const diffCls = (d: number) => Math.abs(d) < 0.001 ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : d > 0 ? 'text-amber-800 bg-amber-50 border-amber-300' : 'text-red-700 bg-red-50 border-red-300';

    return (
      <div className="space-y-3" dir="rtl">
        <div className="bg-white rounded-xl border border-brand-100 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <button onClick={() => onBack()} className="flex items-center gap-1 text-sm font-bold text-brand-700 py-2 pl-2"><ArrowRight size={18} />رجوع</button>
            <h2 className="font-black text-brand-900 text-xl truncate">{r.distributorName}</h2>
            <span className={`mr-auto text-xs rounded-full px-3 py-1 font-bold whitespace-nowrap ${r.status === 'SETTLED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{r.status === 'SETTLED' ? 'تم التسليم' : 'مفتوحة'}</span>
          </div>
          <div className="flex flex-wrap gap-2 text-xs text-gray-600"><span className="bg-gray-100 rounded-full px-3 py-1">{r.date}</span><span className="bg-gray-100 rounded-full px-3 py-1">{BR_LABEL[r.branchId]}</span>{routeAreasOf(r).length > 0 && <span className="bg-amber-100 text-amber-800 font-bold rounded-full px-3 py-1">مناطق: {routeAreasOf(r).join('، ')}</span>}</div>
          <div className="grid grid-cols-2 sm:flex gap-2">
            <button onClick={() => setShowAreaDebt(true)} className="text-sm font-bold px-3 py-3 rounded-xl border border-red-300 text-red-700 bg-red-50/40 active:bg-red-50">سجل المديونية للمنطقة</button>
            {canDo(currentUser, 'route.editLoad') && !ro && <button onClick={() => setShowEditLoad(true)} className="text-sm font-bold px-3 py-3 rounded-xl border border-brand-300 text-brand-700 active:bg-brand-50">تعديل العهدة</button>}
            {canWrite && (!locked || canReopen) && <button onClick={() => patchRoute({ status: r.status === 'SETTLED' ? 'OPEN' : 'SETTLED' })} className="text-sm font-bold px-3 py-3 rounded-xl border active:bg-gray-50">{r.status === 'SETTLED' ? 'إعادة فتح' : 'تم تسليم العهدة'}</button>}
            {canWrite && (sales.length === 0 || canDeleteRoute) && <button onClick={delRoute} disabled={deleting} className="disabled:opacity-60 col-span-2 sm:col-span-1 text-sm font-bold px-3 py-3 rounded-xl border border-red-300 text-red-700 active:bg-red-50">حذف العهدة</button>}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={doPrintS} className="flex items-center justify-center gap-1.5 py-3 rounded-xl bg-gray-800 text-white text-sm font-bold active:bg-black"><Printer size={16} />طباعة</button>
          <button type="button" disabled={!!pBusy} onClick={() => doPdfS('wa')} className="flex items-center justify-center gap-1.5 py-3 rounded-xl bg-[#25D366] text-white text-sm font-bold disabled:opacity-60"><MessageCircle size={16} />{pBusy === 'wa' ? 'جاري...' : 'واتساب'}</button>
          <button type="button" disabled={!!pBusy} onClick={() => doPdfS('pdf')} className="flex items-center justify-center gap-1.5 py-3 rounded-xl bg-brand-600 text-white text-sm font-bold disabled:opacity-60"><FileDown size={16} />{pBusy === 'pdf' ? 'جاري...' : 'PDF'}</button>
        </div>

        {/* شريط الحالة: الباقي تسجيله */}
        <div className="sticky top-0 z-20 -mx-1 px-1 py-2 bg-gray-50/95 backdrop-blur">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {perItem.map(x => (
              <div key={x.itemCode} className={`shrink-0 rounded-xl border px-3 py-1.5 text-center ${diffCls(x.left)}`}>
                <div className="text-[11px] font-bold opacity-80 whitespace-nowrap">{x.itemName}</div>
                <div className="font-black text-base leading-tight">{x.left === 0 ? '✓' : x.left > 0 ? `باقي ${x.left}` : `زيادة ${-x.left}`}</div>
              </div>
            ))}
            {perItem.length > 1 && (() => { const tl = r2(perItem.reduce((a, x) => a + x.left, 0)); const tOut = r2(perItem.reduce((a, x) => a + x.qty, 0)); return (
              <div className={`shrink-0 rounded-xl border-2 px-3 py-1.5 text-center ${diffCls(tl)}`}>
                <div className="text-[11px] font-bold opacity-80 whitespace-nowrap">إجمالي الأطباق · خرج {tOut}</div>
                <div className="font-black text-base leading-tight whitespace-nowrap">{tl === 0 ? '✓' : tl > 0 ? `باقي ${tl}` : `زيادة ${-tl}`}</div>
              </div>
            ); })()}
            {received > 0 ? (
              <div className={`shrink-0 rounded-xl border px-3 py-1.5 text-center ${diffCls(Math.abs(cashDiff) < 0.01 ? 0 : cashDiff)}`}>
                <div className="text-[11px] font-bold opacity-80 whitespace-nowrap">الكاش</div>
                <div className="font-black text-base leading-tight whitespace-nowrap">{Math.abs(cashDiff) < 0.01 ? '✓' : cashDiff > 0 ? `زيادة ${money(cashDiff)}` : `عجز ${money(-cashDiff)}`}</div>
              </div>
            ) : (
              <div className="shrink-0 rounded-xl border px-3 py-1.5 text-center bg-gray-100 border-gray-200 text-gray-700">
                <div className="text-[11px] font-bold opacity-80 whitespace-nowrap">كاش مسجل</div>
                <div className="font-black text-base leading-tight whitespace-nowrap">{money(enteredPaid)}</div>
              </div>
            )}
          </div>
        </div>

        {/* الإدخال السريع */}
        {!canWrite && <div className="rounded-xl border-2 border-sky-300 bg-sky-50 text-sky-900 font-bold text-sm p-3">👁 عهدة {r.ownerName || r.createdByName || 'مستخدم تاني'}: عرض فقط. مينفعش تسجّل أو تعدّل فيها.</div>}
        {canWrite && locked && <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 text-emerald-900 font-bold text-sm p-3">🔒 العهدة دي متسلّمة ومقفولة: مفيش بيع ولا تعديل ولا حذف.{canReopen ? ' اضغط «إعادة فتح» فوق لو محتاج تعدّل.' : ' لو محتاج تعدّل، اطلب من الأدمن يعيد فتحها.'}</div>}
        {!ro && <div className={`rounded-xl border p-3 ${editingId ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50 border-emerald-200'}`}>
          <div className="flex flex-wrap items-center gap-2 font-bold text-sm mb-2"><Users size={16} />{editingId ? 'تعديل فاتورة' : mode === 'SALE' ? 'تسجيل فاتورة جديدة' : 'تسجيل تحصيل (من غير بضاعة)'}
            <span className="inline-flex rounded-lg overflow-hidden border border-gray-300 bg-white mr-2">
              <button type="button" onClick={() => { setMode('SALE'); setErr(''); }} className={`px-4 py-2 text-sm font-bold ${mode === 'SALE' ? 'bg-emerald-600 text-white' : 'text-gray-600'}`}>فاتورة بضاعة</button>
              <button type="button" onClick={() => { setMode('COLLECTION'); setQtys({}); setPrices({}); setErr(''); }} className={`px-4 py-2 text-sm font-bold ${mode === 'COLLECTION' ? 'bg-indigo-600 text-white' : 'text-gray-600'}`}>تحصيل فقط</button>
            </span> <span className="hidden sm:inline text-[11px] font-normal text-gray-500">Enter للانتقال للحقل اللي بعده، وآخر Enter يحفظ</span></div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-x-3 gap-y-7 pb-5">
            <div className="col-span-2 sm:flex-1 sm:min-w-[200px]">
              <div className="flex items-center justify-between mb-0.5"><span className="text-[11px] text-gray-600 font-bold">العميل</span>{canAddCust && <button type="button" onClick={() => setShowAddCust(true)} className="flex items-center gap-1 text-[11px] font-bold text-brand-700 border border-brand-300 rounded-lg px-2 py-0.5 active:bg-brand-50"><UserPlus size={12} />عميل جديد</button>}</div>
              <input ref={custRef} list="route-customers" value={custText} onChange={e => { setCustText(e.target.value); setCust(null); setErr(''); }} onKeyDown={e => keyNext(e, onCustEnter)} onBlur={() => { if (!cust) { const res = resolveCustomer(custText); if (res && res !== 'MANY') setCust(res); } }} className="w-full border rounded-xl px-3 py-3 text-base bg-white" placeholder="اكتب اسم أو كود العميل" />
              <datalist id="route-customers">{pickList.map(c => <option key={c.code} value={`${c.name} — ${c.code}`} label={(() => { const b = Number(customerBalanceOf(c)); return b < 0 ? `عليه ${money(-b)}` : b > 0 ? `له ${money(b)}` : ''; })()} />)}</datalist>
            </div>
            {mode === 'SALE' && r.loaded.map((li, idx) => (
              <div key={li.itemCode} className="sm:w-24 relative">
                <div className="text-[11px] text-gray-600 font-bold mb-0.5 truncate text-center" title={li.itemName}>{li.itemName}</div>
                <input ref={el => { qtyRefs.current[li.itemCode] = el; }} inputMode="decimal" value={qtys[li.itemCode] || ''} onChange={e => setQtys({ ...qtys, [li.itemCode]: e.target.value.replace(/[^0-9.]/g, '') })} onFocus={e => e.target.select()}
                  onKeyDown={e => keyNext(e, () => { const nx = r.loaded[idx + 1]; if (nx) qtyRefs.current[nx.itemCode]?.focus(); else paidRef.current?.focus(); })}
                  className="w-full border rounded-xl px-2 py-3 text-center text-lg font-bold bg-white" placeholder="0" />
                <div dir="ltr" className="absolute inset-x-0 top-full pt-0.5 text-[11px] leading-none font-bold text-gray-600 text-center whitespace-nowrap">{money(priceOf(li.itemCode, li.price))} ×{num(qtys[li.itemCode]) > 0 ? ` ${num(qtys[li.itemCode])} = ${money(r2(num(qtys[li.itemCode]) * priceOf(li.itemCode, li.price)))}` : ""}</div>
              </div>
            ))}
            <div className="col-span-2 sm:col-span-1 sm:w-32">
              <div className="text-[11px] text-gray-600 font-bold mb-0.5 text-center">{mode === 'COLLECTION' ? 'مبلغ التحصيل' : `المدفوع (الإجمالي ${money(rowTotal)})`}</div>
              <input ref={paidRef} inputMode="decimal" value={paidStr === null ? (rowTotal ? String(rowTotal) : '') : paidStr} onChange={e => setPaidStr(e.target.value.replace(/[^0-9.]/g, ''))} onFocus={e => e.target.select()} onKeyDown={e => keyNext(e, mode === 'COLLECTION' ? () => methodRef.current?.focus() : saveRow)} className="w-full border rounded-xl px-2 py-3 text-center text-lg bg-white font-black" placeholder="0" />
            </div>
            {(paid > 0 || mode === 'COLLECTION') && (
              <div className="col-span-2 sm:col-span-1 sm:w-56">
                <div className="text-[11px] text-gray-600 font-bold mb-0.5">{mode === 'COLLECTION' ? 'التحصيل على (أي حساب)' : 'الدفع على'}</div>
                <select ref={methodRef} onKeyDown={e => keyNext(e, saveRow)} value={method} onChange={e => setMethod(e.target.value as PaymentMethod)} className={`w-full border rounded-xl px-2 py-3 text-base font-bold bg-white ${method === 'CASH' ? '' : 'border-amber-400 text-amber-800'}`}>
                  {PM_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </div>
            )}
            <div className="col-span-2 sm:col-span-1 grid grid-cols-3 sm:flex gap-2">
              {mode === 'SALE' && <button onClick={() => setPaidStr(null)} className="px-2 py-3 text-sm font-bold rounded-xl border bg-white active:bg-gray-100" title="المدفوع = الإجمالي كله">كله مدفوع</button>}
              {mode === 'SALE' && <button onClick={() => setPaidStr('0')} className="px-2 py-3 text-sm font-bold rounded-xl border bg-white active:bg-gray-100" title="آجل بالكامل">آجل</button>}
              {canEditPrices && mode === 'SALE' && <button onClick={() => setShowPrices(v => !v)} className="px-2 py-3 text-sm font-bold rounded-xl border bg-white active:bg-gray-100">أسعار</button>}
              <button onClick={saveRow} className="col-span-3 sm:col-span-1 order-first sm:order-none px-4 py-3.5 text-base font-black rounded-xl bg-emerald-600 active:bg-emerald-800 text-white flex items-center justify-center gap-2"><Check size={20} />{editingId ? 'تحديث' : 'حفظ'}</button>
              {(editingId || custText) && <button onClick={resetRow} className="col-span-3 sm:col-span-1 px-2 py-3 text-sm font-bold rounded-xl border bg-white active:bg-gray-100">مسح</button>}
            </div>
          </div>
          {showPrices && canEditPrices && mode === 'SALE' && (
            <div className="flex flex-wrap gap-2 mt-2">
              {r.loaded.map(li => (
                <label key={li.itemCode} className="text-[11px] font-bold text-gray-600">سعر {li.itemName}
                  <input inputMode="decimal" value={prices[li.itemCode] ?? String(li.price)} onChange={e => setPrices({ ...prices, [li.itemCode]: e.target.value.replace(/[^0-9.]/g, '') })} className="block w-24 border rounded-lg px-2 py-1 text-center bg-white" />
                </label>
              ))}
            </div>
          )}
          {mode === 'SALE' && rowTotal > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-white border px-3 py-2 text-sm font-bold">
              <span>الإجمالي: {money(rowTotal)}</span>
              <span className="text-emerald-700">مدفوع: {money(paid)}</span>
              <span className={paid < rowTotal ? 'text-red-700' : 'text-gray-500'}>آجل (على العميل): {money(Math.max(0, r2(rowTotal - paid)))}</span>
              {paid > rowTotal && <span className="text-amber-700 text-xs">المدفوع أكبر من الإجمالي، الزيادة بتتحسب سداد من حسابه القديم</span>}
            </div>
          )}
          {cust && (() => {
            const cu = customerList.find(c => c.code === cust.code);
            const bal = cu ? Number(customerBalanceOf(cu)) : 0;
            const pend = (routeSales as RouteSale[]).filter(s => s.customerCode === cust.code && s.status === 'DRAFT' && s.id !== editingId && routeIds.has(s.routeId));
            const pendEffect = r2(pend.reduce((a, s) => a + (Number(s.paidAmount || 0) - Number(s.total || 0)), 0));
            const before = r2(bal + pendEffect);
            const after = r2(before - rowTotal + paid);
            const lbl = (v: number) => v < 0 ? `عليه ${money(-v)}` : v > 0 ? `له ${money(v)}` : 'صفر';
            const cls = (v: number) => v < 0 ? 'text-red-700' : v > 0 ? 'text-emerald-700' : 'text-gray-600';
            const hasRow = rowTotal > 0 || paid > 0;
            return (
              <div className="mt-2 rounded-lg bg-white border px-3 py-2 text-sm space-y-1">
                <div className="font-bold">{cust.name}</div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  <span>الحساب في الكشف (المعتمد): <b className={cls(bal)}>{lbl(bal)}</b></span>
                  {pend.length > 0 && <span className="text-amber-700">+ فواتير سابقة لسه ما اتعتمدتش ({pend.length}): <b>{pendEffect > 0 ? `له ${money(pendEffect)}` : pendEffect < 0 ? `عليه ${money(-pendEffect)}` : 'صفر'}</b></span>}
                  {pend.length > 0 && <span>= قبل الفاتورة دي: <b className={cls(before)}>{lbl(before)}</b></span>}
                </div>
                {hasRow && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    {mode === 'SALE' && <span>+ الفاتورة: <b className="text-red-700">{money(rowTotal)}</b></span>}
                    <span>− {mode === 'COLLECTION' ? 'التحصيل' : 'المدفوع'}: <b className="text-emerald-700">{money(paid)}</b></span>
                    <span className="rounded-lg border px-3 py-1 font-black bg-gray-50">هيبقى بعد كده: <span className={cls(after)}>{lbl(after)}</span></span>
                  </div>
                )}
                <div className="text-[10px] text-gray-400">الأرقام دي تقدير قبل الاعتماد. مفيش حاجة بتتسجل في كشف حساب العميل إلا بعد اعتماد المدير.</div>
              </div>
            );
          })()}
          <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
            {canAddCust && custText.trim() && !cust && resolveCustomer(custText) === null && (
              <button onClick={addNewCustomer} className="flex items-center gap-1 px-4 py-3 rounded-xl bg-brand-700 text-white font-bold text-sm"><UserPlus size={14} />عميل جديد باسم «{custText.trim()}»</button>
            )}
            {lastForCustomer && (
              <button onClick={() => { const q: Record<string, string> = {}; lastForCustomer.items.forEach(i => { if (r.loaded.some(li => li.itemCode === i.itemCode)) q[i.itemCode] = String(i.quantity); }); setQtys(q); }} className="px-4 py-3 rounded-xl border bg-white font-bold text-gray-700 text-sm text-right">
                آخر مرة: {lastForCustomer.items.map(i => `${i.quantity} ${i.itemName}`).join('، ')} — تعبئة
              </button>
            )}
            {err && <span className="text-red-700 font-bold flex items-center gap-1"><AlertTriangle size={14} />{err}</span>}
          </div>
        </div>}

        {/* فواتير الموزع */}
        <div className="bg-white rounded-xl border border-brand-100 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-brand-50">
            <ClipboardList size={16} />
            <span className="font-bold text-brand-900 text-sm">فواتير {r.distributorName} ({sales.length}) — غير معتمدة {drafts.length} · معتمدة {sales.length - drafts.length}</span>
            {canApprove && canWrite && drafts.length > 0 && forcedPay && (
              <span className="mr-auto text-[11px] font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-2 py-1">الدفعات والتحصيل بتنزل في: {forcedPay === 'WS' ? 'الخزنة الفرعية للمرج' : 'خزنة المرج'} (إجباري)</span>
            )}
            {canApprove && canWrite && drafts.length > 0 && canPickTreasury && !forcedPay && (
              <label className="mr-auto flex items-center gap-1 text-[11px] font-bold text-gray-700">الدفعات والتحصيل تنزل في:
                <select value={payTo} onChange={e => setPayTo(e.target.value as any)} disabled={approving} className="border rounded-lg px-2 py-1 text-xs bg-white">
                  <option value="MAIN">تلقائي (حسب نوع العميل)</option>
                  <option value="MG">خزنة المرج (الكل)</option>
                  <option value="SUB">الخزنة الفرعية للمرج (الكل)</option>
                </select>
              </label>
            )}
            {canApprove && canWrite && drafts.length > 0 && (
              <button onClick={() => approve(drafts)} disabled={approving} className={`${(canPickTreasury || forcedPay) ? "" : "mr-auto "}flex items-center gap-1 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold`}><CheckCircle2 size={14} />{approving ? progress : `اعتماد كل الفواتير (${drafts.length})`}</button>
            )}
            {!canApprove && drafts.length > 0 && <span className="mr-auto text-[11px] text-gray-500">الاعتماد من المدير</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-center min-w-[760px] whitespace-nowrap">
              <thead className="bg-gray-50 text-[11px] text-gray-600"><tr><th className="p-2">#</th><th className="text-right">العميل</th><th>الوقت</th><th className="text-right">الأصناف</th><th>الإجمالي</th><th>المدفوع</th><th>الآجل</th><th>الرصيد بعدها</th><th>الحالة</th><th></th></tr></thead>
              <tbody>
                {sales.length === 0 && <tr><td colSpan={10} className="p-6 text-gray-400">لسه مفيش فواتير للموزع ده</td></tr>}
                {[...sales].reverse().map((s, i) => (
                  <tr key={s.id} className={`border-t ${s.status === 'APPROVED' ? 'bg-emerald-50/40' : ''} ${editingId === s.id ? 'bg-amber-50' : ''}`}>
                    <td className="p-2 text-gray-400">{sales.length - i}</td>
                    <td className="text-right font-semibold">{s.customerName}</td>
                    <td className="text-gray-500">{s.time}</td>
                    <td className="text-right text-xs">{s.kind === 'COLLECTION' ? <span className="font-bold text-indigo-700">تحصيل فقط (من غير بضاعة)</span> : <table className="border-collapse text-center whitespace-nowrap"><tbody>
                      <tr>{s.items.map((it, k) => <td key={k} className="border border-gray-300 bg-white/70 px-2 py-0.5 font-bold text-gray-800">{it.itemName.replace(/^طبق\s*/, '')} <span className="text-brand-900">×{it.quantity}</span></td>)}</tr>
                      <tr>{s.items.map((it, k) => <td key={k} className="border border-gray-300 bg-white/40 px-2 py-0.5 text-[11px] font-bold text-gray-600">{money(it.price)}</td>)}</tr>
                    </tbody></table>}</td>
                    <td className="font-bold">{s.kind === 'COLLECTION' ? '—' : money(s.total)}</td>
                    <td>{money(s.paidAmount)}{s.paidAmount > 0 && (s.paymentMethod || 'CASH') !== 'CASH' ? <div className="text-[10px] font-bold text-amber-700">{PM_SHORT[s.paymentMethod as string] || s.paymentMethod}</div> : null}</td>
                    <td className="font-bold text-red-700">{s.kind === 'COLLECTION' || s.total - s.paidAmount <= 0.005 ? '' : money(r2(s.total - s.paidAmount))}</td>
                    <td className="text-xs font-bold">{s.status === 'DRAFT' && draftAfter[s.id] !== undefined ? <span className={draftAfter[s.id] < 0 ? 'text-red-700' : draftAfter[s.id] > 0 ? 'text-emerald-700' : 'text-gray-500'}>{draftAfter[s.id] < 0 ? `عليه ${money(-draftAfter[s.id])}` : draftAfter[s.id] > 0 ? `له ${money(draftAfter[s.id])}` : 'صفر'}</span> : ''}</td>
                    <td>{s.status === 'APPROVED' ? <span className="text-[11px] font-bold text-emerald-700">معتمد {s.kind === 'COLLECTION' ? '(تحصيل)' : s.invoiceId ? `#${s.invoiceId}` : ''}</span> : <span className="text-[11px] font-bold text-amber-700">غير معتمدة</span>}</td>
                    <td className="whitespace-nowrap">
                      {s.status === 'DRAFT' && s.kind !== 'COLLECTION' && <>
                        <button onClick={() => shareDraft(s, 'pdf')} disabled={!!shareBusy} className="p-1.5 text-sky-700 hover:bg-sky-50 rounded disabled:opacity-40" title="إرسال فاتورة للعميل PDF (واتساب)"><FileDown size={14} /></button>
                        <button onClick={() => shareDraft(s, 'img')} disabled={!!shareBusy} className="p-1.5 text-green-700 hover:bg-green-50 rounded disabled:opacity-40" title="إرسال فاتورة للعميل كصورة (واتساب)"><MessageCircle size={14} /></button>
                      </>}
                      {s.status === 'DRAFT' && <>
                        {!ro && <button onClick={() => startEdit(s)} className="p-1.5 text-brand-700 hover:bg-gray-100 rounded" title="تعديل"><Pencil size={14} /></button>}
                        {!ro && <button onClick={() => removeRow(s)} className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="حذف"><Trash2 size={14} /></button>}
                        {canApprove && canWrite && <button onClick={() => approve([s])} disabled={approving} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded" title="اعتماد الفاتورة"><CheckCircle2 size={14} /></button>}
                      </>}
                      {s.status === 'APPROVED' && canDeleteRoute && canWrite && <>
                        <button onClick={() => undoApproved(s, 'edit')} disabled={!!apBusy} className="p-1.5 text-brand-700 hover:bg-gray-100 rounded disabled:opacity-40" title="تعديل (يلغي الاعتماد ويرجعها للتعديل)"><Pencil size={14} /></button>
                        <button onClick={() => undoApproved(s, 'delete')} disabled={!!apBusy} className="p-1.5 text-red-600 hover:bg-red-50 rounded disabled:opacity-40" title="حذف نهائي"><Trash2 size={14} /></button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* تفاصيل التسليم: الأطباق والفلوس */}
        <div className="bg-white rounded-xl border border-brand-100 overflow-hidden">
          <button onClick={() => setShowDetails(v => !v)} className="w-full flex items-center gap-2 px-3 py-3 bg-brand-50 font-bold text-brand-900 text-sm">
            <Package size={16} />تسليم الموزع (الراجع والفلوس)
            <span className="mr-auto text-xs text-brand-700">{showDetails ? 'إخفاء ▲' : 'عرض ▼'}</span>
          </button>
          {showDetails && <div className="p-2 space-y-3">
        {/* الأطباق */}
        <div className="bg-white rounded-xl border border-brand-100 overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 bg-brand-50 font-bold text-brand-900 text-sm"><Package size={16} />الأطباق</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-center">
              <thead className="bg-gray-50 text-[11px] text-gray-600"><tr><th className="p-2 text-right">الصنف</th><th>خرج</th><th>رجع</th><th>المباع المفروض</th><th>اللي اتسجل</th><th>الباقي تسجيله</th></tr></thead>
              <tbody>
                {perItem.map(x => (
                  <tr key={x.itemCode} className="border-t">
                    <td className="p-2 text-right font-semibold">{x.itemName}</td>
                    <td>{x.qty}</td>
                    <td><input inputMode="decimal" defaultValue={x.returned || ''} key={`${x.itemCode}-${x.returned}`} placeholder="0" onBlur={e => { const v = num(e.target.value); if (v !== x.returned) patchRoute({ returned: { ...(r.returned || {}), [x.itemCode]: v } }); }} readOnly={ro} className={`w-20 border rounded-lg px-2 py-1 text-center ${ro ? 'bg-gray-100 text-gray-500' : ''}`} /></td>
                    <td className="font-bold">{x.expected}</td>
                    <td>{x.entered}</td>
                    <td><span className={`inline-block min-w-[3rem] rounded-lg border px-2 py-1 font-black ${diffCls(x.left)}`}>{x.left === 0 ? '✓' : x.left > 0 ? `باقي ${x.left}` : `زيادة ${-x.left}`}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* الفلوس */}
        <div className="bg-white rounded-xl border border-brand-100 p-3">
          <div className="flex items-center gap-2 font-bold text-brand-900 text-sm mb-2"><Wallet size={16} />الفلوس</div>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 text-sm">
            <div className="rounded-lg bg-gray-50 border p-2"><div className="text-[11px] text-gray-500">قيمة المباع المفروض</div><div className="font-black">{money(expectedValue)}</div></div>
            <div className="rounded-lg bg-gray-50 border p-2"><div className="text-[11px] text-gray-500">قيمة اللي اتسجل</div><div className="font-black">{money(enteredValue)}</div><div className={`text-[11px] font-bold ${Math.abs(expectedValue - enteredValue) < 0.01 ? 'text-emerald-700' : 'text-amber-700'}`}>فرق {money(r2(expectedValue - enteredValue))}</div></div>
            <label className="rounded-lg bg-white border p-2"><div className="text-[11px] text-gray-500">الفلوس اللي سلّمها الموزع</div>
              <input inputMode="decimal" defaultValue={r.receivedCash || ''} key={`rc-${r.receivedCash}`} placeholder="0" onBlur={e => { const v = num(e.target.value); if (v !== (r.receivedCash || 0)) patchRoute({ receivedCash: v }); }} readOnly={ro} className={`w-full border rounded px-2 py-1 font-black ${ro ? 'bg-gray-100 text-gray-500' : ''}`} /></label>
            <label className="rounded-lg bg-white border p-2"><div className="text-[11px] text-gray-500">منها تحصيل ديون قديمة (سُجلت في التحصيل)</div>
              <input inputMode="decimal" defaultValue={r.otherCollections || ''} key={`oc-${r.otherCollections}`} placeholder="0" onBlur={e => { const v = num(e.target.value); if (v !== (r.otherCollections || 0)) patchRoute({ otherCollections: v }); }} readOnly={ro} className={`w-full border rounded px-2 py-1 font-black ${ro ? 'bg-gray-100 text-gray-500' : ''}`} /></label>
            <div className={`rounded-lg border p-2 ${diffCls(cashDiff)}`}><div className="text-[11px] opacity-80">فرق الكاش (مسلّم − كاش مسجّل {money(enteredPaid)}){enteredNonCash > 0 ? ` · تحويلات ${money(enteredNonCash)}` : ''}</div><div className="font-black text-base">{Math.abs(cashDiff) < 0.01 ? 'مطابق ✓' : cashDiff > 0 ? `زيادة ${money(cashDiff)}` : `عجز ${money(-cashDiff)}`}</div></div>
          </div>
        </div>

          </div>}
        </div>

        {showAddCust && <AddCustomerModal branchId={r.branchId} initialName={custText.trim() && !cust ? custText.trim() : ''} initialCode={nextCustCode()} allCustomers={rawCustomers as any[]} allowedAreas={routeAreasOf(r)} restricted={!!erp.userScope?.restricted} onClose={() => setShowAddCust(false)} onSave={createCustomer} />}
        {showAreaDebt && <RouteAreaDebt route={r} customers={customerList} balanceOf={customerBalanceOf} sales={sales} companyLogo={companyLogo || undefined} onClose={() => setShowAreaDebt(false)} />}
        {showEditLoad && !ro && canDo(currentUser, 'route.editLoad') && <EditLoad r={r} used={Object.fromEntries(r.loaded.map(li => [li.itemCode, perItem.find(x => x.itemCode === li.itemCode)?.entered || 0]))} onClose={() => setShowEditLoad(false)} />}
      </div>
    );
  };

export const Routes: React.FC = () => {
  const erp: any = useERP();
  const { routes, routeSales, purgeRouteSale } = erp;

  const [day, setDay] = useState<string>(() => { try { return currentBusinessDay(); } catch { return nowLocalDate(); } });
  const [viewMode, setViewMode] = useState<'DAY' | 'RANGE' | 'ALL'>('DAY');
  const todayBD = (() => { try { return currentBusinessDay(); } catch { return nowLocalDate(); } })();
  const [rangeFrom, setRangeFrom] = useState<string>(() => { const d = new Date(); d.setDate(d.getDate() - 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const [rangeTo, setRangeTo] = useState<string>(todayBD);
  const shiftDay = (d: string, n: number) => { const t = new Date(`${d}T12:00:00`); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const [distFilter, setDistFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState<'' | 'MARG' | 'NOZHA'>('');
  const [routeId, setRouteId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showSalesRep, setShowSalesRep] = useState(false);

  // المستخدم اللي مقفول عليه "رؤية كل العُهد" مبيشوف ولا يسجّل غير على العُهد المسجّلة باسمه
  const seeAll = canDo(erp.currentUser, 'route.viewAll');
  const myUser = String(erp.currentUser?.username || '');
  const seeBranch = !seeAll && canDo(erp.currentUser, 'route.viewBranch');
  const myFixedBranch = String((erp.currentUser as any)?.allowedBranch || '');
  const visibleRoutes: DistRoute[] = useMemo(
    () => {
      if (seeAll) return routes as DistRoute[];
      const isMineR = (r: DistRoute) => (r.ownerUsername ?? r.createdBy ?? '') === myUser && myUser !== '';
      if (!seeBranch) return (routes as DistRoute[]).filter(isMineR);
      const branches = new Set<string>(myFixedBranch ? [myFixedBranch] : (routes as DistRoute[]).filter(isMineR).map(r => r.branchId));
      return (routes as DistRoute[]).filter(r => isMineR(r) || branches.has(r.branchId));
    },
    [routes, seeAll, seeBranch, myUser, myFixedBranch]
  );
  const route: DistRoute | undefined = useMemo(() => visibleRoutes.find(r => r.id === routeId), [visibleRoutes, routeId]);
  const distNames: string[] = useMemo(() => Array.from(new Set(visibleRoutes.map(r => r.distributorName).filter(Boolean))), [visibleRoutes]);

  const listRoutes: DistRoute[] = useMemo(
    () => visibleRoutes.filter(r => (viewMode === 'ALL' || (viewMode === 'DAY' ? r.date === day : (r.date >= rangeFrom && r.date <= rangeTo))) && (!distFilter || r.distributorName === distFilter) && (!branchFilter || r.branchId === branchFilter)).sort((a, b) => (b.date.localeCompare(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt))),
    [visibleRoutes, day, viewMode, rangeFrom, rangeTo, distFilter, branchFilter]
  );

  // ===================== قائمة العهد =====================
  // ---- ترميم تلقائي: سجل لسه "غير معتمد" وله فاتورة/تحصيل متسجل فعلاً (بسبب اعتماد اتقطع) → نربطه من غير تكرار ----
  const healed = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (approveRunning) return;
    const t = setTimeout(async () => {
      if (approveRunning) return;
      const invs: any[] = (erp.rawInvoices as any[]) || [];
      const trs: any[] = (erp.treasury as any[]) || [];
      for (const x of (routeSales as RouteSale[])) {
        if (x.status !== 'DRAFT' || healed.current.has(x.id)) continue;
        if (x.kind === 'COLLECTION') {
          const t2 = trs.find(t => t.routeSaleId === x.id);
          if (t2) { healed.current.add(x.id); try { await erp.markRouteSaleApproved(x.id, 'COL', t2.id); } catch {} }
        } else {
          const inv = invs.find(i => i.routeSaleId === x.id && !i.isDeleted);
          if (inv) { healed.current.add(x.id); try { await erp.markRouteSaleApproved(x.id, inv.id); } catch {} }
        }
      }
    }, 2500);
    return () => clearTimeout(t);
  }, [routeSales, erp.rawInvoices, erp.treasury]);
  // ---- تنبيه فواتير مكررة لنفس سجل العهدة ----
  const dupInvoices = useMemo(() => {
    const g: Record<string, any[]> = {};
    ((erp.rawInvoices as any[]) || []).forEach(i => { if (i.routeSaleId && !i.isDeleted) (g[i.routeSaleId] = g[i.routeSaleId] || []).push(i); });
    return Object.values(g).filter(a => a.length > 1);
  }, [erp.rawInvoices]);
  const dupBanner = dupInvoices.length > 0 ? (
    <div className="mb-2 rounded-xl border-2 border-red-400 bg-red-50 px-3 py-2 text-xs font-bold text-red-800" dir="rtl">
      <div className="flex items-center gap-2 text-sm"><AlertTriangle size={16} />تنبيه: فيه {dupInvoices.length} فاتورة اتسجلت أكتر من مرة من العهدة</div>
      <ul className="mt-1 list-disc pr-5 space-y-0.5">{dupInvoices.map(a => <li key={a[0].routeSaleId}>{a[0].customerName} — {a[0].distributorName || ''}: الفواتير {a.map(i => i.id).join(' و ')} ({Number(a[0].total).toLocaleString()} ج.م). احذف الزيادة من "سجل الفواتير" وسيب واحدة بس.</li>)}</ul>
    </div>
  ) : null;
  const orphans: RouteSale[] = useMemo(() => {
    const ids = new Set((routes as DistRoute[]).map(x => x.id));
    return (routeSales as RouteSale[]).filter(x => !ids.has(x.routeId));
  }, [routes, routeSales]);
  const cleanOrphans = async () => {
    const dr = orphans.filter(x => x.status === 'DRAFT');
    if (!confirm(`فيه ${orphans.length} سجل فاضل من عهد اتحذفت (منهم ${dr.length} غير معتمدة). أمسحهم؟\n(الفواتير المعتمدة في النظام مش هتتأثر)`)) return;
    for (const x of orphans) await purgeRouteSale(x.id);
  };
  const renderList = () => (
    <div className="space-y-3" dir="rtl">
      {orphans.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
          <AlertTriangle size={16} />فيه {orphans.length} سجل فاضل من عهد اتحذفت قبل كده.
          <button onClick={cleanOrphans} className="mr-auto px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold">مسحهم</button>
        </div>
      )}
      <div className="bg-white rounded-xl border border-brand-100 px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg overflow-hidden border border-gray-300">
            {([['DAY', 'يوم'], ['RANGE', 'فترة'], ['ALL', 'الكل']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setViewMode(k)} className={`px-4 py-2 text-sm font-bold ${viewMode === k ? 'bg-brand-600 text-white' : 'bg-white text-gray-600'}`}>{l}</button>
            ))}
          </div>
          <select value={branchFilter} onChange={e => setBranchFilter(e.target.value as any)} className="border rounded-lg px-2 py-2 text-sm bg-white font-bold">
            <option value="">كل الفروع</option>
            <option value="MARG">عهد المرج</option>
            <option value="NOZHA">عهد النزهة</option>
          </select>
          <select value={distFilter} onChange={e => setDistFilter(e.target.value)} className="border rounded-lg px-2 py-2 text-sm bg-white">
            <option value="">كل الموزعين</option>
            {distNames.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          {(isFullAdmin(erp.currentUser) || canDo(erp.currentUser, 'route.salesReport')) && <button onClick={() => setShowSalesRep(true)} className="mr-auto flex items-center gap-1 px-3 py-2.5 rounded-lg border border-amber-400 bg-amber-50 text-amber-800 text-sm font-bold">📊 حصر مبيعات الموزعين</button>}
          <button onClick={() => setShowNew(true)} className="flex items-center gap-1 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"><Plus size={16} />عهدة جديدة</button>
        </div>
        {viewMode === 'DAY' && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setDay(shiftDay(day, 1))} className="px-3 py-2 rounded-lg border text-sm font-bold" title="اليوم اللي بعده">›</button>
            <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} className="border rounded-lg px-2 py-2 text-sm" />
            <button type="button" onClick={() => setDay(shiftDay(day, -1))} className="px-3 py-2 rounded-lg border text-sm font-bold" title="اليوم اللي قبله">‹</button>
            {day !== todayBD && <button type="button" onClick={() => setDay(todayBD)} className="px-3 py-2 rounded-lg bg-brand-50 text-brand-700 text-sm font-bold border border-brand-200">النهاردة</button>}
            <span className="text-[11px] text-gray-500">يوم العمل: من 8 الصبح {day} لحد 8 الصبح {shiftDay(day, 1)}</span>
          </div>
        )}
        {viewMode === 'RANGE' && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-bold text-gray-600">من</span><input type="date" value={rangeFrom} onChange={e => e.target.value && setRangeFrom(e.target.value)} className="border rounded-lg px-2 py-2 text-sm" />
            <span className="font-bold text-gray-600">إلى</span><input type="date" value={rangeTo} onChange={e => e.target.value && setRangeTo(e.target.value)} className="border rounded-lg px-2 py-2 text-sm" />
            <span className="text-[11px] text-gray-500">{listRoutes.length} عهدة</span>
          </div>
        )}
        {viewMode === 'ALL' && <div className="text-[11px] text-gray-500">كل العهد القديمة والجديدة ({listRoutes.length}) — الأحدث فوق.</div>}
      </div>
      {listRoutes.length === 0 && <div className="bg-white rounded-xl border p-10 text-center text-gray-400 font-bold space-y-3">
        <div>مفيش عهد {viewMode === 'DAY' ? 'في اليوم ده' : viewMode === 'RANGE' ? 'في الفترة دي' : ''}.{viewMode === 'DAY' ? ' دوس «عهدة جديدة» لما الموزع يطلع الصبح.' : ''}</div>
        {viewMode === 'DAY' && <div className="flex justify-center gap-2"><button onClick={() => setViewMode('ALL')} className="px-4 py-2 rounded-lg border text-sm text-brand-700">عرض كل العهد القديمة</button></div>}
      </div>}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {listRoutes.map(r => {
          const sales = (routeSales as RouteSale[]).filter(s => s.routeId === r.id);
          const dr = sales.filter(s => s.status === 'DRAFT').length;
          const left = r.loaded.reduce((a, li) => a + (li.qty - Number(r.returned?.[li.itemCode] || 0) - sales.reduce((b, s) => b + s.items.filter(i => i.itemCode === li.itemCode).reduce((c, i) => c + Number(i.quantity || 0), 0), 0)), 0);
          // العهدة اللي كل فواتيرها اتعتمدت بس (بغض النظر عن زرار «تم التسليم») بتتنوّر بالأحمر من برا عشان تتميّز عن اللي لسه شغالة — عرض بس
          const done = sales.length > 0 && dr === 0;
          return (
            <button key={r.id} onClick={() => setRouteId(r.id)} className={`text-right rounded-xl border p-3 space-y-1 hover:shadow ${done ? 'bg-red-50 border-red-400 border-r-[8px] border-r-red-600 hover:border-red-500' : 'bg-white border-brand-100 hover:border-brand-400'}`}>
              <div className="flex items-center gap-2"><span className="font-bold text-brand-900 text-base">{r.distributorName}</span><span className="text-[11px] bg-gray-100 rounded px-2 py-0.5">{BR_LABEL[r.branchId]}</span>{done && <span className="text-[11px] bg-red-600 text-white font-black rounded px-2 py-0.5">✔ اتسلّمت واتعتمدت</span>}{routeAreasOf(r).length > 0 && <span className="text-[11px] bg-amber-100 text-amber-800 font-bold rounded px-2 py-0.5">{routeAreasOf(r).join('، ')}</span>}{r.ownerName && seeAll && <span className="text-[11px] bg-purple-50 text-purple-700 border border-purple-200 rounded px-2 py-0.5">👤 {r.ownerName}</span>}<span className="text-[11px] text-gray-500 mr-auto">{r.date}</span></div>
              <div className="text-xs text-gray-600">{r.loaded.map(li => `${li.qty} ${li.itemName}`).join(' · ')}</div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold pt-1">
                <span className="rounded px-2 py-0.5 bg-gray-100">{sales.length} فاتورة</span>
                {dr > 0 && <span className="rounded px-2 py-0.5 bg-amber-100 text-amber-800">{dr} غير معتمدة</span>}
                {sales.length - dr > 0 && <span className="rounded px-2 py-0.5 bg-emerald-100 text-emerald-800">{sales.length - dr} معتمدة</span>}
                {Math.abs(left) > 0.001 && r.status === 'OPEN' ? <span className="rounded px-2 py-0.5 bg-red-50 text-red-700">باقي {left} طبق</span> : sales.length > 0 ? <span className="rounded px-2 py-0.5 bg-emerald-50 text-emerald-700">الأطباق مظبوطة</span> : null}
                <span className={`rounded px-2 py-0.5 ${done ? 'bg-red-600 text-white' : r.status === 'SETTLED' ? 'bg-sky-100 text-sky-800' : 'bg-amber-50 text-amber-800'}`}>{done ? 'تم التسليم' : r.status === 'SETTLED' ? 'بانتظار اعتماد الفواتير' : 'مفتوحة'}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="p-1" dir="rtl">
      {dupBanner}
      {route ? <RouteView key={route.id} r={route} onBack={() => setRouteId(null)} /> : renderList()}
      {showSalesRep && <DistSalesReport routes={visibleRoutes} routeSales={routeSales as RouteSale[]} users={(erp.users || []) as any[]} onClose={() => setShowSalesRep(false)} />}
      {showNew && <NewRoute day={day} distNames={distNames} onClose={() => setShowNew(false)} onCreated={(id) => { setShowNew(false); setRouteId(id); }} />}
    </div>
  );
};
