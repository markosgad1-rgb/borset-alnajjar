import { isFullAdmin } from '../utils/permissions';
import { inBusinessRange, businessWindowLabel, entryMs, currentBusinessDay, currentBusinessDayStartMs } from '../utils/businessDay';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { buildRouteLookup, groupRouteRows } from '../utils/routeGroups';
import { customerKind } from '../utils/customerType';
import { useERP, boxFields, boxOfTx, TreasuryBox } from '../context/ERPContext';
import { 
  Wallet, 
  Building2, 
  Banknote, 
  Trash2, 
  AlertTriangle, 
  PlusCircle, 
  X, 
  Save, 
  Smartphone,
  ArrowLeftRight,
  Building,
  RotateCcw,
  Check,
  Printer,
  MessageCircle
} from 'lucide-react';
import { sharePdfViaWhatsApp, generateImageFileFromHtml, buildWhatsAppUrl, printHtmlDocument } from '../utils/whatsapp';
import { getTreasurySummaryHtml } from '../utils/printTemplates';
import { PaymentMethod, BranchId, BRANCHES } from '../types';
import { formatWithCommas, parseNumberFromCommas, handleNumericChangeWithCommas } from '../utils/formatters';
import { useBackHandler } from '../utils/backNavigation';
import { canDo, canViewBox, canTreasuryAct } from '../utils/permissions';
import { TreasuryAccountsPanel } from '../components/TreasuryAccountsPanel';
import { GratuityPanel } from '../components/GratuityPanel';
import { SubTreasuryPanel } from '../components/SubTreasuryPanel';
import { gratuitySummary } from '../utils/gratuity';

export const Treasury: React.FC = () => {
  const { 
    treasury: treasuryRaw, 
    currentTreasuryBalance, 
    currentTreasuryBalanceMarg,
    currentTreasuryBalanceNozha,
    transferCashBetweenBranches,
    balances, 
    clearTreasury, 
    currentUser, 
    addOpeningBalance,
    findDuplicateTreasury,
    removeTreasuryTransactions,
    moveTreasuryEntryBranch,
    closeTreasuryDay,
    undoTreasuryClose,
    adjustTreasuryClose,
    adminDeleteTreasuryEntry,
    restoreTreasuryTrash,
    treasuryTrash,
    companyLogo,
    invoices,
    addTreasuryTransaction,
    gratuityStart,
    customers: allCustomersForCheck
  } = useERP();
  const { userScope, routes: __routes, routeSales: __routeSales } = useERP() as any;
  // الخزن اللي المستخدم يقدر يشوفها (صلاحيات الخزن). باقي الصفحة بتشتغل على الحركات المسموحة بس
  const visMain = canViewBox(currentUser, 'MAIN');
  const visMg = canViewBox(currentUser, 'MG');
  const visWs = canViewBox(currentUser, 'WS');
  const visNozha = canViewBox(currentUser, 'NOZHA');
  const allBoxesVisible = visMain && visMg && visWs && visNozha;
  const treasury = useMemo(() => allBoxesVisible ? treasuryRaw : (treasuryRaw as any[]).filter(t => { const b = (t.subId === 'WS') ? 'WS' : t.subId === 'MG' ? 'MG' : ((t.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MAIN'); return b === 'WS' ? visWs : b === 'MG' ? visMg : b === 'NOZHA' ? visNozha : visMain; }), [treasuryRaw, allBoxesVisible, visMain, visMg, visWs, visNozha]) as typeof treasuryRaw;
  const sumBox = (f: (t: any) => boolean) => Math.round((treasury as any[]).filter(f).reduce((a, x) => a + (Number(x.credit) || 0) - (Number(x.debit) || 0), 0) * 100) / 100;

  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [selectedBranchFilter, setSbf] = useState<'ALL' | BranchId>('ALL');
  const [mgLog, setMgLog] = useState(false); // فلتر سجل المعاملات على خزنة المرج (subId MG)
  const setSelectedBranchFilter = (v: 'ALL' | BranchId) => { setSbf(v); setMgLog(false); };
  const [selectedFilter, setSelectedFilter] = useState<'ALL' | PaymentMethod>('ALL');
  const [showAccountsPanel, setShowAccountsPanel] = useState(false);
  // ===== طباعة ملخص الخزنة: أرصدة كل الخزن × كل الحسابات (عرض فقط) =====
  const [sumBusy, setSumBusy] = useState(false);
  const printTreasurySummary = async (mode: 'print' | 'pdf' | 'image' = 'print') => {
    const METHODS: [string, string][] = [['CASH', 'كاش (الدرج)'], ['BANK_AHLY', 'البنك الأهلي'], ['BANK_MISR', 'بنك مصر'], ['VF_CASH_AYMAN', 'فودافون كاش أيمن'], ['VF_CASH_KYRILLOS', 'فودافون كاش كيرلس'], ['INSTA_AYMAN', 'انستا أيمن'], ['INSTA_KYRILLOS', 'انستا كيرلس']];
    const BOXES: [string, string, boolean][] = [['MAIN', 'الخزنة الرئيسية (المرج)', visMain], ['MG', 'خزنة المرج', visMg], ['WS', 'الخزنة الفرعية', visWs], ['NOZHA', 'خزنة النزهة', visNozha]];
    const boxOf = (x: any) => x.subId === 'WS' ? 'WS' : x.subId === 'MG' ? 'MG' : ((x.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MAIN');
    const cell: Record<string, number> = {};
    (treasury as any[]).forEach(x => { const k = `${boxOf(x)}|${x.paymentMethod || 'CASH'}`; cell[k] = (cell[k] || 0) + (Number(x.credit) || 0) - (Number(x.debit) || 0); });
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const f = (n: number) => r2(n).toLocaleString('en-US');
    const boxes = BOXES.filter(b => b[2]);
    const known = new Set(METHODS.map(m => m[0]));
    const extra = Array.from(new Set(Object.keys(cell).map(k => k.split('|')[1]).filter(m => !known.has(m))));
    const methods = [...METHODS, ...extra.map(m => [m, m] as [string, string])].filter(m => m[0] === 'CASH' || boxes.some(b => Math.abs(cell[`${b[0]}|${m[0]}`] || 0) > 0.004));
    const rowTot = (b: string) => methods.reduce((a, m) => a + (cell[`${b}|${m[0]}`] || 0), 0);
    const colTot = (m: string) => boxes.reduce((a, b) => a + (cell[`${b[0]}|${m}`] || 0), 0);
    const grand = boxes.reduce((a, b) => a + rowTot(b[0]), 0);
    const cls = (n: number) => n < 0 ? 'neg' : n === 0 ? 'zero' : '';
    const cashAll = colTot('CASH'); const otherAll = grand - cashAll;
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const html = getTreasurySummaryHtml({
      stamp: `وقت الطباعة: ${stamp}`, partial: !allBoxesVisible,
      methods: methods.map(m => ({ id: m[0], name: m[1] })),
      boxes: boxes.map(b => ({ key: b[0], name: b[1], vals: methods.map(m => r2(cell[`${b[0]}|${m[0]}`] || 0)), total: r2(rowTot(b[0])) })),
      colTotals: methods.map(m => r2(colTot(m[0]))), grand: r2(grand), cash: r2(cashAll), other: r2(otherAll)
    }, companyLogo || undefined);
    const day = stamp.slice(0, 10);
    if (mode === 'pdf') {
      setSumBusy(true);
      try { await sharePdfViaWhatsApp({ htmlContent: html, fileName: `ملخص_الخزنة_${day}.pdf`, title: 'ملخص الخزنة', text: `ملخص الخزنة - ${stamp}`, orientation: 'landscape' }); }
      catch (e) { alert('تعذّر تجهيز الـ PDF.'); }
      finally { setSumBusy(false); }
      return;
    }
    if (mode === 'image') {
      setSumBusy(true);
      try {
        const { file } = await generateImageFileFromHtml(html, `ملخص_الخزنة_${day}.png`);
        const nav: any = navigator;
        if (typeof nav.canShare === 'function' && typeof nav.share === 'function' && nav.canShare({ files: [file] })) {
          try { await nav.share({ files: [file], title: 'ملخص الخزنة', text: `ملخص الخزنة - ${stamp}` }); return; } catch (e: any) { if (e?.name === 'AbortError') return; }
        }
        // مفيش مشاركة مباشرة (كمبيوتر): نزّل الصورة وافتح واتساب تبعتها
        const url = URL.createObjectURL(file);
        const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        window.open(buildWhatsAppUrl('', `ملخص الخزنة - ${stamp}`), '_blank');
        alert('الصورة اتنزّلت على الجهاز. اضغط إرفاق في واتساب وابعتها.');
      } catch (e) { alert('تعذّر تجهيز الصورة.'); }
      finally { setSumBusy(false); }
      return;
    }
    printHtmlDocument(html);
  };
  const [showGrat, setShowGrat] = useState(false);
  // الخزنة الفرعية (جوه خزنة المرج): حركات عليها subId. بتفضل محسوبة في إجمالي المرج، وبتتعرض/تتقفل لوحدها
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'MAIN' | 'SUB'>('ALL');
  // الخزنة الفرعية للمرج = subId 'WS' · خزنة المرج = subId 'MG' (بتستقبل مبيعات/تحصيلات المرج). الرئيسية = حركات المرج من غير subId
  const subTxs = useMemo(() => (treasury as any[]).filter(t => t.subId === 'WS'), [treasury]);
  const mgTxs = useMemo(() => (treasury as any[]).filter(t => t.subId === 'MG'), [treasury]);
  const mgBal = useMemo(() => Math.round(mgTxs.reduce((a, t) => a + (Number(t.credit) || 0) - (Number(t.debit) || 0), 0) * 100) / 100, [mgTxs]);
  const [showMgPanel, setShowMgPanel] = useState(false);
  const subBal = useMemo(() => Math.round(subTxs.reduce((a, t) => a + (Number(t.credit) || 0) - (Number(t.debit) || 0), 0) * 100) / 100, [subTxs]);
  // الخزنة الفرعية بتظهر لمن عنده صلاحية «رؤية الخزنة الفرعية» أو «اختيار الخزنة» أو الإجبار. غيرهم بيشوفوا الرئيسية بس (من غير فلوس الفرعية)
  const showSub = visWs;
  const margShown = !visMain ? 0 : (userScope?.restricted && userScope.branch !== 'MARG') ? 0 : Math.round((currentTreasuryBalanceMarg - subBal - mgBal) * 100) / 100; // الخزنة الرئيسية
  const nozhaShown = !visNozha ? 0 : currentTreasuryBalanceNozha;
  const totalShown = allBoxesVisible ? currentTreasuryBalance : sumBox(() => true);
  const [closeSub, setCloseSub] = useState(false);
  const [closeSubKey, setCloseSubKey] = useState<'WS' | 'MG'>('WS'); // أي خزنة فرعية بتتقفل: الفرعية (WS) أو خزنة المرج (MG)
  const [showSubPanel, setShowSubPanel] = useState(false);
  const canGrat = canDo(currentUser, 'treasury.gratuity');
  const [searchText, setSearchText] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [opFilter, setOpFilter] = useState('ALL');
  const [dupGroups, setDupGroups] = useState<ReturnType<typeof findDuplicateTreasury> | null>(null);
  const [dupBusy, setDupBusy] = useState(false);
  
  // فحص دفعات فواتير البيع اللي مالهاش حركة في الخزنة
  const [showMissing, setShowMissing] = useState(false);
  const [missingFrom, setMissingFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 7); return d.toISOString().split('T')[0]; });
  const [missingPicked, setMissingPicked] = useState<Record<string, boolean>>({});
  const [missingBusy, setMissingBusy] = useState(false);
  const missingPayments = useMemo(() => {
    if (!showMissing) return [] as any[];
    return (invoices as any[]).filter(inv => {
      const paid = Number(inv.paidAmount || 0);
      if (!(paid > 0) || inv.archivedAt) return false;
      if (missingFrom && String(inv.date || '').slice(0, 10) < missingFrom) return false;
      const id = String(inv.id).replace(/^#/, '');
      const re = new RegExp(`#${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`);
      return !(treasury as any[]).some(t => String(t.invoiceNumber || '').replace(/^#/, '') === id || re.test(String(t.description || '')));
    }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [showMissing, invoices, treasury, missingFrom]);
  // تحصيلات اتسجلت في حساب العميل (دفعة) ومالهاش حركة في الخزنة
  const [colPm, setColPm] = useState<Record<string, string>>({});
  const missingCols = useMemo(() => {
    if (!showMissing) return [] as any[];
    const tIds = new Set((treasury as any[]).map(t => String(t.id)));
    const out: any[] = [];
    (allCustomersForCheck as any[]).forEach(c => {
      if (c.isDeleted) return;
      (c.history || []).forEach((h: any) => {
        const pid = String(h.paymentId || '');
        if (!/^T_COL_\d+_/.test(pid) || tIds.has(pid)) return;
        if (!(Number(h.amount) > 0)) return;
        const day = String(h.date || '').slice(0, 10);
        if (missingFrom && day < missingFrom) return;
        out.push({ pid, code: c.code, name: c.name, branchId: c.branchId || 'MARG', amount: Number(h.amount), day, desc: String(h.description || ''), ms: Number(pid.split('_')[2]) });
      });
    });
    return out.sort((a, b) => b.ms - a.ms);
  }, [showMissing, allCustomersForCheck, treasury, missingFrom]);
  // مطابقة تحصيلات عميل معيّن مع حركات الخزنة (بتدوّر في كل السجل حتى المخفي بعد الإقفال)
  const [chkQ, setChkQ] = useState('');
  const [chkCode, setChkCode] = useState('');
  const [chkBranch, setChkBranch] = useState<Record<string, string>>({});
  const chkCands = useMemo(() => {
    const q = chkQ.trim().toLowerCase();
    if (!showMissing || q.length < 2) return [] as any[];
    return (allCustomersForCheck as any[]).filter(c => !c.isDeleted && (String(c.code || '').toLowerCase().includes(q) || String(c.name || '').toLowerCase().includes(q))).slice(0, 6);
  }, [showMissing, chkQ, allCustomersForCheck]);
  const chkRows = useMemo(() => {
    if (!showMissing || !chkCode) return [] as any[];
    const c: any = (allCustomersForCheck as any[]).find(x => x.code === chkCode);
    if (!c) return [] as any[];
    const tr = treasury as any[];
    return [...(c.history || [])].filter((h: any) => h.type === 'payment' && Number(h.amount) > 0).slice(-12).reverse().map((h: any) => {
      const pid = String(h.paymentId || '');
      const ms = Number(pid.split('_')[2]) || 0;
      const byId = pid ? tr.find(t => String(t.id) === pid) : undefined;
      const fuzzy = byId ? undefined : tr.find(t => Math.abs(Number(t.credit || 0) - Number(h.amount)) < 0.01 && String(t.description || '').includes(`(${c.code})`) && (!ms || Math.abs((Number(t.timestamp) || 0) - ms) < 3 * 864e5));
      return { h, pid, ms, found: byId || fuzzy, how: byId ? 'id' : fuzzy ? 'amount' : '', cust: c };
    });
  }, [showMissing, chkCode, allCustomersForCheck, treasury]);
  const boxLabel = (t: any) => t?.subId === 'WS' ? 'الفرعية للمرج' : t?.subId === 'MG' ? 'خزنة المرج' : t?.branchId === 'NOZHA' ? 'النزهة' : 'الرئيسية';
  const moveOne = async (r: any, to: 'MARG' | 'NOZHA') => {
    const f = r.found; if (!f) return;
    if (!window.confirm(`نقل ${Number(r.h.amount).toLocaleString()} ج.م (${r.cust.name}) من ${boxLabel(f)} إلى خزنة ${to === 'NOZHA' ? 'النزهة' : 'المرج'}؟ (رصيد العميل مش هيتغيّر)`)) return;
    const res = await moveTreasuryEntryBranch(String(f.id), to as any);
    alert(res.success ? 'تم النقل.' : (res.message || 'حصل خطأ'));
  };
  const fixOne = async (r: any) => {
    const x = r;
    if (!window.confirm(`تسجيل ${Number(x.h.amount).toLocaleString()} ج.م من حساب ${x.cust.name} في الخزنة؟ (رصيد العميل مش هيتغيّر)`)) return;
    const ms = x.ms || Date.now(); const d = new Date(ms);
    const note = (String(x.h.description || '').match(/\((.*)\)/) || [])[1] || '';
    await addTreasuryTransaction({
      id: x.pid || `T_COL_${ms}_fix`, branchId: (chkBranch[x.pid || 'n'] || x.cust.branchId || 'MARG') as any, type: 'INCOME', amount: Number(x.h.amount), credit: Number(x.h.amount), debit: 0, source: 'COLLECTION',
      paymentMethod: (colPm[x.pid || 'n'] || 'CASH') as any,
      description: `تحصيل من عميل: ${x.cust.name} (${x.cust.code})${note ? ' - ' + note : ''} [تسجيل ناقص]`,
      date: `${String(x.h.date).slice(0, 10)} ${d.toTimeString().split(' ')[0]}`, createdAt: d.toISOString(), timestamp: ms
    } as any);
    alert('تم تسجيل التحصيل في الخزنة.');
  };
  const [colBusy, setColBusy] = useState(false);
  const addMissingCols = async () => {
    if (colBusy) return;
    const chosen = missingCols.filter(x => missingPicked[x.pid] !== false);
    if (!chosen.length) return;
    if (!window.confirm(`تسجيل ${chosen.length} تحصيل في الخزنة؟ (رصيد العميل مش هيتغيّر، بيزيد رصيد الخزنة بس)`)) return;
    setColBusy(true);
    try {
      for (const x of chosen) {
        const d = new Date(x.ms);
        const note = (x.desc.match(/\((.*)\)/) || [])[1] || '';
        await addTreasuryTransaction({
          id: x.pid, branchId: x.branchId, type: 'INCOME', amount: x.amount, credit: x.amount, debit: 0, source: 'COLLECTION',
          paymentMethod: (colPm[x.pid] || 'CASH') as any,
          description: `تحصيل من عميل: ${x.name} (${x.code})${note ? ' - ' + note : ''} [تسجيل ناقص]`,
          date: `${x.day} ${d.toTimeString().split(' ')[0]}`, createdAt: d.toISOString(), timestamp: x.ms
        } as any);
      }
      alert(`تم تسجيل ${chosen.length} تحصيل في الخزنة.`);
    } finally { setColBusy(false); }
  };
  const addMissingPayments = async () => {
    if (missingBusy) return;
    const chosen = missingPayments.filter(inv => missingPicked[inv.id] !== false);
    if (chosen.length === 0) return;
    setMissingBusy(true);
    try {
      let i = 0;
      for (const inv of chosen) {
        const paid = Number(inv.paidAmount || 0);
        const rem = Math.max(0, Number(inv.total || 0) - paid);
        await addTreasuryTransaction({
          id: `T_INV_${inv.id}_${Date.now() + (i++)}`,
          ...boxFields(((inv as any).payBox as TreasuryBox) || ((inv as any).paySub ? 'WS' : 'MAIN'), ((inv.branchId as any) || 'MARG')),
          invoiceNumber: inv.id,
          // وقت الفاتورة الحقيقي (مش 12 بالليل) عشان الحركة تقع في يوم التشغيل الصح
          date: String(inv.date || '').includes(':') ? inv.date : `${String(inv.date || '').slice(0, 10)} ${(() => { const tm = String((inv as any).time || '').match(/(\d{1,2}):(\d{2})/); return tm ? `${tm[1].padStart(2, '0')}:${tm[2]}:00` : '12:00:00'; })()}`,
          credit: paid,
          debit: 0,
          amount: paid,
          type: 'INCOME',
          paymentMethod: (inv.paymentMethod as any) || 'CASH',
          description: paid >= Number(inv.total || 0)
            ? `تحصيل كلي فاتورة بيع #${inv.id} - العميل (${inv.customerName || inv.customerCode}) [تسجيل ناقص]`
            : `تحصيل دفعة من فاتورة بيع #${inv.id} - العميل (${inv.customerName || inv.customerCode}) [تسجيل ناقص - متبقي: ${rem.toLocaleString()}]`
        } as any);
      }
      alert(`تم تسجيل ${chosen.length} دفعة في الخزنة.`);
    } finally { setMissingBusy(false); }
  };

  // إقفال اليوم
  const PM_LIST: { id: PaymentMethod; label: string }[] = [
    { id: 'CASH', label: 'خزنة كاش' }, { id: 'BANK_AHLY', label: 'البنك الأهلي' }, { id: 'BANK_MISR', label: 'بنك مصر' },
    { id: 'VF_CASH_AYMAN', label: 'فودافون أيمن' }, { id: 'VF_CASH_KYRILLOS', label: 'فودافون كيرلس' },
    { id: 'INSTA_AYMAN', label: 'انستا أيمن' }, { id: 'INSTA_KYRILLOS', label: 'انستا كيرلس' }
  ];
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeScope, setCloseScope] = useState<'ALL' | 'CASH' | 'OTHERS' | PaymentMethod>('ALL');
  const [closeBranch, setCloseBranch] = useState<'ALL' | BranchId>('ALL');
  const [closeOpenBranch, setCloseOpenBranch] = useState<BranchId>('MARG');
  const [closeOpenings, setCloseOpenings] = useState<Record<string, string>>({});
  const [closeDate, setCloseDate] = useState(new Date().toISOString().split('T')[0]);
  const [closeNotes, setCloseNotes] = useState('');
  const [closeBusy, setCloseBusy] = useState(false);
  useBackHandler(() => setShowCloseModal(false), showCloseModal, 'treasury-close-modal');
  const closeAccounts: PaymentMethod[] = closeScope === 'ALL' ? PM_LIST.map(x => x.id)
    : closeScope === 'CASH' ? ['CASH'] : closeScope === 'OTHERS' ? PM_LIST.filter(x => x.id !== 'CASH').map(x => x.id) : [closeScope as PaymentMethod];
  const lastClose = useMemo(() => {
    const rows = treasury.filter((t: any) => t.source === 'DAY_CLOSE' || t.source === 'DAY_OPEN');
    if (rows.length === 0) return null;
    const latest = rows.reduce((a: any, b: any) => ((b.timestamp || 0) > (a.timestamp || 0) ? b : a));
    const g = rows.filter((t: any) => t.groupId === latest.groupId);
    return { groupId: latest.groupId as string, date: String(latest.date || '').slice(0, 16), count: g.length, closes: g.filter((t: any) => t.source === 'DAY_CLOSE') };
  }, [treasury]);
  const [fixId, setFixId] = useState<string | null>(null);
  const [fixVal, setFixVal] = useState('');
  const handleCloseDay = async () => {
    if (closeBusy) return;
    const openings: any = {};
    closeAccounts.forEach(a => { const v = parseNumberFromCommas(closeOpenings[a] || ''); if (v > 0) openings[a] = v; });
    setCloseBusy(true);
    try {
      const r = await closeTreasuryDay({ sub: closeSub, box: closeSub ? closeSubKey : undefined, scopeBranch: closeSub ? 'MARG' : closeBranch, accounts: closeAccounts, openings, openingBranch: closeSub ? 'MARG' : (closeBranch === 'ALL' ? closeOpenBranch : closeBranch), date: closeDate, notes: closeNotes.trim() || undefined });
      if (r && r.groupId && (r.closed + r.opened) > 0) {
        alert(`تم الإقفال: ${r.closed} حساب اتصفّر${r.opened ? `، و${r.opened} رصيد افتتاحي اتسجل` : ''}. السجلات والكشوفات زي ما هي.`);
        setShowCloseModal(false); setCloseOpenings({}); setCloseNotes('');
      } else if (r && r.groupId) {
        alert('كل الحسابات المختارة رصيدها صفر بالفعل ومفيش رصيد افتتاحي مكتوب، فمفيش حاجة اتسجلت.');
      }
    } finally { setCloseBusy(false); }
  };

  // Opening Balance Modal State
  const [showOpeningModal, setShowOpeningModal] = useState(false);
  const [openingForm, setOpeningForm] = useState<{
    amount: string;
    branchId: BranchId;
    paymentMethod: PaymentMethod;
    date: string;
    notes: string;
  }>({
    amount: '',
    branchId: 'MARG',
    paymentMethod: 'CASH',
    date: new Date().toISOString().split('T')[0],
    notes: ''
  });

  // Inter-branch Cash Transfer Modal State
  const [showCashTransferModal, setShowCashTransferModal] = useState(false);
  const [cashTransferFrom, setCashTransferFrom] = useState<TreasuryBox>('MG');
  const [cashTransferTo, setCashTransferTo] = useState<TreasuryBox>('MAIN');
  useEffect(() => {
    const vis: TreasuryBox[] = ([visMain && 'MAIN', visMg && 'MG', visWs && 'WS', visNozha && 'NOZHA'].filter(Boolean)) as TreasuryBox[];
    if (vis.length && !vis.includes(cashTransferFrom)) setCashTransferFrom(vis[0]);
    if (vis.length && !vis.includes(cashTransferTo)) setCashTransferTo(vis.find(x => x !== (vis.includes(cashTransferFrom) ? cashTransferFrom : vis[0])) || vis[0]);
  }, [visMain, visMg, visWs, visNozha]);
  const [cashTransferAmount, setCashTransferAmount] = useState('');
  const [cashTransferMethod, setCashTransferMethod] = useState<PaymentMethod>('CASH');
  const [cashTransferNotes, setCashTransferNotes] = useState('');
  const [isTransferringCash, setIsTransferringCash] = useState(false);

  // Hardware Back button handlers
  useBackHandler(() => setShowOpeningModal(false), showOpeningModal, 'treasury-opening-modal');
  useBackHandler(() => setShowCashTransferModal(false), showCashTransferModal, 'treasury-cash-transfer-modal');
  useBackHandler(() => setShowClearConfirm(false), showClearConfirm, 'treasury-clear-confirm');

  const classifyTx = (t: any): string => {
    const d = String(t.description || '');
    if (t.source === 'DAY_CLOSE') return 'CLOSING';
    if (t.source === 'DAY_OPEN') return 'OPENING';
    if (t.source === 'COLLECTION' || d.includes('تحصيل')) return 'COLLECTION';
    if (t.source === 'TRANSFER' || d.includes('تحويل')) return 'TRANSFER';
    if (t.source === 'DAY_CLOSE') return 'CLOSING';
    if (t.source === 'DAY_OPEN' || d.includes('رصيد افتتاحي')) return 'OPENING';
    if (t.source === 'PURCHASE' || d.includes('للمورد') || d.includes('مشتريات')) return 'SUPPLIER';
    if (d.includes('مصروف')) return 'EXPENSE';
    if (d.includes('فاتورة')) return 'SALE';
    return 'OTHER';
  };
  // أرصدة الحسابات حسب الفرع المختار (عرض فقط). على "كل الخزائن" بنستخدم نفس الأرصدة الأصلية بدون أي تغيير.
  const viewBalances = useMemo(() => {
    if (selectedBranchFilter === 'ALL' && !mgLog && subTxs.length === 0 && mgTxs.length === 0) return balances;
    const sum = (pm: string) => (treasury as any[])
      .filter(t => (selectedBranchFilter === 'ALL' || (t.branchId || 'MARG') === selectedBranchFilter) && (mgLog ? t.subId === 'MG' : !t.subId) && ((t.paymentMethod || 'CASH') === pm))
      .reduce((a, t) => a + (Number(t.credit) || 0) - (Number(t.debit) || 0), 0);
    return { cash: sum('CASH'), bankMisr: sum('BANK_MISR'), bankAhly: sum('BANK_AHLY'), vfCashAyman: sum('VF_CASH_AYMAN'), vfCashKyrillos: sum('VF_CASH_KYRILLOS'), instaAyman: sum('INSTA_AYMAN'), instaKyrillos: sum('INSTA_KYRILLOS') };
  }, [treasury, balances, selectedBranchFilter, subTxs, mgTxs, mgLog]);
  const isIncomeTx = (t: any) => (t.credit > 0 || t.type === 'INCOME' || (t.amount && t.amount > 0 && t.type !== 'EXPENSE'));

  // Filter transactions by selected branch and payment method
  const allSortedTransactions = useMemo(() => {
    return [...treasury]
      .filter(t => {
        const itemBranch = t.branchId || 'MARG';
        const branchMatch = selectedBranchFilter === 'ALL' || itemBranch === selectedBranchFilter;
        if (mgLog ? t.subId !== 'MG' : !!t.subId) return false; // الفرعية بتظهر في تابتها بس؛ خزنة المرج بتظهر على فلترها
        const normalizedMethod = t.paymentMethod || 'CASH';
        const methodMatch = selectedFilter === 'ALL' || normalizedMethod === selectedFilter;
        if (!(branchMatch && methodMatch)) return false;
        if (!inBusinessRange(t, dateFrom, dateTo)) return false;
        if (opFilter === 'IN' && !isIncomeTx(t)) return false;
        if (opFilter === 'OUT' && isIncomeTx(t)) return false;
        if (!['ALL', 'IN', 'OUT'].includes(opFilter) && classifyTx(t) !== opFilter) return false;
        const q = searchText.trim().toLowerCase();
        if (q) {
          const hay = `${t.description || ''} ${t.invoiceNumber || ''} ${t.entityName || ''} ${t.entityCode || ''} ${t.id || ''} ${t.date || ''} ${t.credit || t.debit || t.amount || ''}`.toLowerCase();
          if (!q.split(/\s+/).every(w => hay.includes(w))) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const getTimestamp = (item: any) => {
          if (item.timestamp && typeof item.timestamp === 'number') return item.timestamp;
          if (item.createdAt) {
            const parsed = Date.parse(item.createdAt);
            if (!isNaN(parsed)) return parsed;
          }
          // وقت الإنشاء من الـ id (T_INV_N395_1764412345678) للحركات اللي مالهاش timestamp، قبل ما نرجع لتاريخ اليوم (الساعة 12 بالليل)
          const idm = String(item.id || '').match(/(\d{13})(?!\d)/);
          if (idm && Number(idm[1]) > 1.4e12 && Number(idm[1]) < 4e12) return Number(idm[1]);
          if (item.date) {
            const parsed = Date.parse(item.date);
            if (!isNaN(parsed)) return parsed;
          }
          const match = (item.id || '').match(/\d{10,}/);
          return match ? Number(match[0]) : 0;
        };
        // الترتيب الأساسي بتاريخ العملية نفسه (الأحدث فوق)، وجوه اليوم الواحد بوقت التسجيل
        // اليوم = تاريخ العملية، لكن لو اتسجلت في يوم أحدث (فاتورة بتاريخ قديم مثلاً) بتتحسب في يوم تسجيلها
        // عشان الحركة الجديدة تظهر فوق زي التحصيل بالظبط.
        const dayOf = (item: any) => {
          const d = (String(item.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
          const ts = getTimestamp(item);
          const created = ts > 1.4e12 && ts < 4e12 ? new Date(ts).toLocaleDateString('en-CA') : '';
          return created && created > d ? created : d;
        };
        const dA = dayOf(a), dB = dayOf(b);
        if (dA !== dB) return dB.localeCompare(dA);
        const tA = getTimestamp(a);
        const tB = getTimestamp(b);
        if (tA && tB && tA !== tB) return tB - tA;
        const dateDiff = (b.date || '').localeCompare(a.date || '');
        if (dateDiff !== 0) return dateDiff;
        return (b.id || '').localeCompare(a.id || '');
      });
  }, [treasury, selectedBranchFilter, mgLog, selectedFilter, searchText, dateFrom, dateTo, opFilter]);

  // ---- العرض الافتراضي: من آخر إقفال لكل (فرع، حساب) — للعرض فقط، مفيش بيانات بتتغير ----
  const [showSinceClose, setShowSinceClose] = useState(true);
  const creationMs = (t: any): number => {
    if (typeof t.timestamp === 'number' && t.timestamp > 1.4e12 && t.timestamp < 4e12) return t.timestamp;
    const m = String(t.id || '').match(/(\d{13})(?!\d)/);
    if (m && Number(m[1]) > 1.4e12 && Number(m[1]) < 4e12) return Number(m[1]);
    if (t.createdAt) { const p = Date.parse(t.createdAt); if (!isNaN(p)) return p; }
    return entryMs(t);
  };
  const closeCuts = useMemo(() => {
    const cuts: Record<string, { ms: number; groupId: any }> = {};
    treasury.forEach((t: any) => {
      if (t.source !== 'DAY_CLOSE') return;
      const k = `${t.branchId || 'MARG'}|${t.paymentMethod || 'CASH'}|${t.subId === 'WS' ? 'S' : t.subId === 'MG' ? 'G' : 'M'}`;
      const ms = creationMs(t);
      if (!cuts[k] || ms > cuts[k].ms) cuts[k] = { ms, groupId: t.groupId };
    });
    return cuts;
  }, [treasury]);
  const hasCloseCuts = Object.keys(closeCuts).length > 0;
  useEffect(() => { setShowSinceClose(true); }, [lastClose?.groupId]);
  const sinceCloseActive = showSinceClose && !searchText.trim() && !dateFrom && !dateTo && opFilter === 'ALL';
  const sortedTransactions = useMemo(() => {
    if (!sinceCloseActive) return allSortedTransactions;
    // العرض الافتراضي: يوم العمل الحالي بس (من 8 ص)، أو من آخر إقفال لو الإقفال حصل النهاردة — للعرض فقط
    const dayStart = currentBusinessDayStartMs();
    return allSortedTransactions.filter((t: any) => {
      const cut = closeCuts[`${t.branchId || 'MARG'}|${t.paymentMethod || 'CASH'}|${t.subId === 'WS' ? 'S' : t.subId === 'MG' ? 'G' : 'M'}`];
      if (cut && t.source === 'DAY_CLOSE') return false; // حركة الإقفال نفسها بتتخفي من العرض الافتراضي (بتظهر في «عرض كل السجل»)
      if (cut && cut.ms >= dayStart && t.source === 'DAY_OPEN' && t.groupId === cut.groupId) return true;
      return creationMs(t) >= Math.max(dayStart, cut ? cut.ms : 0);
    });
  }, [allSortedTransactions, sinceCloseActive, closeCuts]);

  // ===== تجميع حركات عهد الموزعين في سطر واحد (عرض بس — مفيش أي تغيير في الأرصدة ولا في الحركات نفسها) =====
  const [groupRoutes, setGroupRoutes] = useState(true);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const routeLookup = useMemo(() => buildRouteLookup(__routes, __routeSales), [__routes, __routeSales]);
  // وضع ضبط الرصيد (للمدير العام بس): مسح حركة من سجل الخزنة فقط، من غير أي تأثير على العملاء/الموردين/الفواتير
  const [delMode, setDelMode] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [trashBusy, setTrashBusy] = useState('');
  const restoreOne = async (id: string, desc: string) => {
    if (trashBusy) return;
    if (!window.confirm(`استرجاع الحركة دي للخزنة؟\n${desc}\nرصيد الخزنة هيتغيّر.`)) return;
    setTrashBusy(id);
    try { const res = await restoreTreasuryTrash(id); if (!res.success) alert(res.message || 'تعذّر الاسترجاع'); } finally { setTrashBusy(''); }
  };
  const isAdminDel = isFullAdmin(currentUser);
  const delEntry = async (t: any) => {
    const amt = Number(t.credit || t.debit || t.amount || 0);
    const kind = Number(t.credit || 0) > 0 ? 'وارد' : 'صادر';
    if (!window.confirm(`مسح الحركة دي من سجل الخزنة بس؟\n\n${t.date}\n${t.description || ''}\n${kind}: ${amt.toLocaleString()} ج.م\n\nرصيد الخزنة هيتغيّر. مفيش أي تأثير على العملاء أو الموردين أو الفواتير أو الكشوف، والمسح مش بيترجع.`)) return;
    const res = await adminDeleteTreasuryEntry(String(t.id));
    if (!res.success) alert(res.message || 'تعذّر المسح');
  };
  const renderTxRow = (t: any, nested: boolean, routeName?: string) => {
    const bId = t.branchId || 'MARG';
    return (
                    <tr key={t.id} className={`hover:bg-gray-50 transition-colors ${nested ? 'bg-amber-100 border-r-[10px] border-amber-500' : ''}`}>
                      <td className="p-3.5 text-gray-600 whitespace-nowrap font-mono">{delMode && isAdminDel && <button type="button" onClick={() => delEntry(t)} className="ml-2 inline-flex p-1 rounded bg-red-50 text-red-600 hover:bg-red-100 align-middle" title="مسح من الخزنة فقط"><Trash2 size={14} /></button>}{t.date}{(() => { if (/\d{2}:\d{2}/.test(String(t.date || ''))) return null; const m = String(t.id || '').match(/(\d{13})(?!\d)/); const n = typeof t.timestamp === 'number' ? t.timestamp : (m ? Number(m[1]) : 0); return n > 1.4e12 && n < 4e12 ? <div className="text-[10px] text-gray-400">{new Date(n).toLocaleTimeString('en-GB')}</div> : null; })()}</td>
                      <td className="p-3.5">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                          bId === 'NOZHA'
                            ? 'bg-purple-100 text-purple-800 border border-purple-200'
                            : 'bg-blue-100 text-blue-800 border border-blue-200'
                        }`}>
                          <Building size={11} /> {bId === 'NOZHA' ? 'النزهة' : 'الرئيسية'}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${getMethodColor(t.paymentMethod)}`}>
                            {getMethodLabel(t.paymentMethod)}
                        </span>
                      </td>
                      <td className="p-3.5 text-gray-800 font-medium">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {t.source === 'COLLECTION' || t.description?.includes('تحصيل') ? (
                            <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-1.5 py-0.5 rounded border border-emerald-200 shrink-0">
                              تحصيل
                            </span>
                          ) : null}
                          {nested && <span className="bg-amber-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded shrink-0">ضمن عهدة {routeName}</span>}
                          <span>{t.description}</span>
                        </div>
                      </td>
                      <td className="p-3.5 font-bold text-green-600 font-mono">
                        {(t.credit > 0 || t.type === 'INCOME' || (t.amount && t.amount > 0 && t.type !== 'EXPENSE')) 
                          ? `${(t.credit || t.amount || 0).toLocaleString()} ج.م` 
                          : '-'}
                      </td>
                      <td className="p-3.5 font-bold text-red-500 font-mono">
                        {(t.debit > 0 || t.type === 'EXPENSE') 
                          ? `${(t.debit || (t.type === 'EXPENSE' ? t.amount : 0) || 0).toLocaleString()} ج.م` 
                          : '-'}
                      </td>
                    </tr>
    );
  };

  const logRows = useMemo(() => groupRouteRows(sortedTransactions as any[], routeLookup, groupRoutes), [sortedTransactions, groupRoutes, routeLookup]);
  const hiddenBeforeClose = allSortedTransactions.length - sortedTransactions.length;

  const shownTotals = useMemo(() => {
    let inc = 0, out = 0;
    sortedTransactions.forEach((t: any) => {
      if (t.source === 'DAY_CLOSE' || t.source === 'DAY_OPEN' || String(t.description || '').startsWith('رصيد افتتاحي')) return; // الإقفال والافتتاحي مش إيراد ولا مصروف
      if (isIncomeTx(t)) inc += Number(t.credit || t.amount || 0);
      else out += Number(t.debit || t.amount || 0);
    });
    return { inc, out };
  }, [sortedTransactions]);

  const runDupCheck = () => setDupGroups(findDuplicateTreasury());
  const removeDups = async () => {
    if (!dupGroups || dupBusy) return;
    const ids = dupGroups.flatMap(g => g.extras.map(e => e.id));
    if (!ids.length) return;
    setDupBusy(true);
    const n = await removeTreasuryTransactions(ids);
    setDupBusy(false);
    setDupGroups(null);
    alert(`تم حذف ${n} حركة مكررة وإبقاء الحركة الأصلية لكل فاتورة.`);
  };

  const handleClearTreasury = async () => {
    const success = await clearTreasury();
    if (success) {
      setShowClearConfirm(false);
      alert("تم تصفير الخزنة وحذف جميع المعاملات بنجاح.");
    }
  };

  const handleOpeningSubmitLock = useRef(false);
  const handleOpeningSubmit = async (e: React.FormEvent) => {
    if (handleOpeningSubmitLock.current) { e?.preventDefault?.(); return; }
    handleOpeningSubmitLock.current = true;
    try { await _handleOpeningSubmit(e); } finally { setTimeout(() => { handleOpeningSubmitLock.current = false; }, 1000); }
  };
  const _handleOpeningSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseNumberFromCommas(openingForm.amount);
    if (amount <= 0) return alert("الرجاء إدخال مبلغ صحيح");

    await addOpeningBalance({
      amount: amount,
      branchId: openingForm.branchId,
      date: openingForm.date,
      paymentMethod: openingForm.paymentMethod,
      notes: openingForm.notes
    });

    setShowOpeningModal(false);
    setOpeningForm({ amount: '', branchId: 'MARG', paymentMethod: 'CASH', date: new Date().toISOString().split('T')[0], notes: '' });
    alert(`تم إضافة الرصيد الافتتاحي لخزينة ${openingForm.branchId === 'NOZHA' ? 'النزهة' : 'الرئيسية'} بنجاح`);
  };

  const handleExecuteCashTransferLock = useRef(false);
  const handleExecuteCashTransfer = async (e: React.FormEvent) => {
    if (handleExecuteCashTransferLock.current) { e?.preventDefault?.(); return; }
    handleExecuteCashTransferLock.current = true;
    try { await _handleExecuteCashTransfer(e); } finally { setTimeout(() => { handleExecuteCashTransferLock.current = false; }, 1000); }
  };
  const _handleExecuteCashTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isTransferringCash) return;

    if (cashTransferFrom === cashTransferTo) {
      alert("لا يمكن التحويل لنفس الإدارة");
      return;
    }

    const amt = parseNumberFromCommas(cashTransferAmount);
    if (amt <= 0) {
      alert("يرجى إدخال مبلغ صحيح للتحويل");
      return;
    }

    setIsTransferringCash(true);
    try {
      const success = await transferCashBetweenBranches({
        fromBranch: cashTransferFrom === 'NOZHA' ? 'NOZHA' : 'MARG',
        toBranch: cashTransferTo === 'NOZHA' ? 'NOZHA' : 'MARG',
        fromBox: cashTransferFrom,
        toBox: cashTransferTo,
        amount: amt,
        paymentMethod: cashTransferMethod,
        notes: cashTransferNotes
      });

      if (success) {
        alert("تم تحويل النقدية بين الخزائن وتسجيل حركتي الصرف والإيداع بنجاح");
        setShowCashTransferModal(false);
        setCashTransferAmount('');
        setCashTransferNotes('');
      }
    } catch (err: any) {
      alert(err?.message || "حدث خطأ أثناء تحويل النقدية");
    } finally {
      setIsTransferringCash(false);
    }
  };

  const getMethodLabel = (method?: string) => {
    if (method === 'BANK_AHLY') return 'البنك الأهلي';
    if (method === 'BANK_MISR') return 'بنك مصر';
    if (method === 'VF_CASH_AYMAN') return 'فودافون كاش أيمن';
    if (method === 'VF_CASH_KYRILLOS') return 'فودافون كاش كيرلس';
    if (method === 'INSTA_AYMAN') return 'انستا أيمن';
    if (method === 'INSTA_KYRILLOS') return 'انستا كيرلس';
    return 'خزنة (كاش)';
  };

  const getMethodColor = (method?: string) => {
    if (method === 'BANK_AHLY') return 'text-green-700 bg-green-50';
    if (method === 'BANK_MISR') return 'text-red-700 bg-red-50';
    if (method === 'VF_CASH_AYMAN' || method === 'VF_CASH_KYRILLOS') return 'text-red-800 bg-red-100';
    if (method === 'INSTA_AYMAN' || method === 'INSTA_KYRILLOS') return 'text-purple-800 bg-purple-100';
    return 'text-emerald-700 bg-emerald-50';
  };

  const gratSum = useMemo(() => canGrat ? gratuitySummary(invoices, treasury, gratuityStart || {}) : { MARG: { collected: 0, paid: 0, remaining: 0 }, NOZHA: { collected: 0, paid: 0, remaining: 0 } }, [canGrat, invoices, treasury, gratuityStart]);

  return (
    <div className="space-y-6">
      
      {/* Header Row */}
      <div className="flex flex-col md:flex-row justify-between items-center gap-4 bg-white p-5 rounded-xl shadow-sm border border-brand-100">
        <div>
          <h2 className="text-xl font-bold text-brand-800 flex items-center gap-2">
            <Wallet className="text-brand-600" /> إدارة الخزينة وفصل الإدارات
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">فصل التدفقات النقدية والأرصدة بين خزينة المرج وخزينة النزهة مع إمكانية التحويل بينهما</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canTreasuryAct(currentUser, 'treasury.transfer') && (
            <button 
              onClick={() => setShowCashTransferModal(true)}
              className="flex items-center gap-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold hover:bg-indigo-100 transition-colors shadow-xs"
            >
              <ArrowLeftRight size={16} /> تحويل نقدية بين الخزن
            </button>
          )}

          {(canTreasuryAct(currentUser, 'treasury.opening') || canDo(currentUser, 'treasury.close')) && (
            <button 
              onClick={() => {
                // نفتح على الفرع والحساب اللي واقف عليهم دلوقتي علشان تضيف الرصيد بسرعة
                setOpeningForm(f => ({
                  ...f,
                  branchId: selectedBranchFilter !== 'ALL' ? (selectedBranchFilter as BranchId) : f.branchId,
                  paymentMethod: selectedFilter !== 'ALL' ? (selectedFilter as PaymentMethod) : f.paymentMethod,
                  date: currentBusinessDay()
                }));
                setShowOpeningModal(true);
              }}
              className="flex items-center gap-1.5 bg-blue-600 text-white px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold hover:bg-blue-700 transition-colors shadow-xs"
            >
              <PlusCircle size={16} /> رصيد افتتاحي
            </button>
          )}

          {canDo(currentUser, 'treasury.close') && (
            <button
              onClick={() => setShowCloseModal(true)}
              className="flex items-center gap-1.5 bg-amber-500 text-white px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold hover:bg-amber-600 transition-colors shadow-xs"
            >
              <Wallet size={16} /> إقفال اليوم / تصفير الرصيد
            </button>
          )}

          {canDo(currentUser, 'treasury.clear') && (
            showClearConfirm ? (
               <div className="flex items-center gap-2 bg-red-50 p-1.5 rounded-lg border border-red-200 animate-fade-in">
                 <AlertTriangle size={16} className="text-red-500" />
                 <span className="text-xs font-bold text-red-600">تأكيد تصفير الخزنة؟</span>
                 <button 
                   onClick={handleClearTreasury}
                   className="bg-red-600 text-white px-3 py-1 rounded text-xs font-bold hover:bg-red-700"
                 >
                   نعم
                 </button>
                 <button 
                   onClick={() => setShowClearConfirm(false)}
                   className="bg-white text-gray-600 px-3 py-1 rounded border text-xs font-bold hover:bg-gray-100"
                 >
                   إلغاء
                 </button>
               </div>
            ) : (
              <button 
                onClick={() => setShowClearConfirm(true)}
                className="flex items-center gap-1.5 bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors shadow-xs"
              >
                <Trash2 size={16} className="text-red-600" /> تصفير الخزنة
              </button>
            )
          )}
        </div>
      </div>

      {showSubPanel && <SubTreasuryPanel onClose={() => setShowSubPanel(false)} onCloseDay={canDo(currentUser, 'treasury.close') ? () => { setShowSubPanel(false); setCloseSub(true); setCloseSubKey('WS'); setCloseBranch('MARG'); setShowCloseModal(true); } : undefined} />}
      {showGrat && canGrat && <GratuityPanel onClose={() => setShowGrat(false)} />}
      {showMgPanel && <SubTreasuryPanel subKey="MG" title="خزنة المرج" onClose={() => setShowMgPanel(false)} onCloseDay={canDo(currentUser, 'treasury.close') ? () => { setShowMgPanel(false); setCloseSub(true); setCloseSubKey('MG'); setCloseBranch('MARG'); setShowCloseModal(true); } : undefined} />}
      {/* Primary Branch Treasury Balances */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${(() => { const n = 1 + (visMain ? 1 : 0) + (visMg ? 1 : 0) + (visNozha ? 1 : 0) + (canGrat ? 1 : 0) + (showSub ? 1 : 0); return n >= 6 ? 'xl:grid-cols-6' : n === 5 ? 'xl:grid-cols-5' : n === 4 ? 'xl:grid-cols-4' : n === 3 ? 'xl:grid-cols-3' : 'xl:grid-cols-2'; })()} gap-3`}>
        {/* الخزنة الرئيسية (مشتريات ومصروفات ومرتبات) */}
        {visMain && <div onClick={() => setSelectedBranchFilter('MARG')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col ${selectedBranchFilter === 'MARG' ? 'bg-blue-50 border-blue-400 ring-2 ring-blue-300 shadow-sm' : 'bg-white border-gray-200 hover:border-blue-200 hover:bg-blue-50/30'}`}>
          <div className="flex justify-between items-center">
            <span className="text-sm font-black text-blue-900 flex items-center gap-1.5"><Building size={16} className="text-blue-600" /> الخزنة الرئيسية</span>
            <span className="text-[10px] font-mono bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-bold">MAIN</span>
          </div>
          <div className={`mt-3 text-3xl xl:text-[2rem] leading-tight font-black font-mono tabular-nums ${margShown < 0 ? 'text-red-600' : 'text-blue-800'}`} dir="ltr">{margShown.toLocaleString()}<span className="text-xs text-gray-400 font-sans font-bold mr-1"> ج.م</span></div>
          <div className="mt-auto pt-3 text-xs font-bold text-gray-500 min-h-[2.25rem]">المشتريات والمصروفات والمرتبات</div>
        </div>}

        {/* خزنة المرج (بتستقبل مبيعات وتحصيلات المرج) */}
        {visMg && <div onClick={() => setShowMgPanel(true)} className="p-4 rounded-2xl border transition-all cursor-pointer flex flex-col bg-white border-sky-200 hover:bg-sky-50/40">
          <div className="flex justify-between items-center">
            <span className="text-sm font-black text-sky-900 flex items-center gap-1.5"><Building size={16} className="text-sky-600" /> خزنة المرج</span>
            <span className="text-[10px] font-mono bg-sky-100 text-sky-800 px-2 py-0.5 rounded-full font-bold">MARG</span>
          </div>
          <div className={`mt-3 text-3xl xl:text-[2rem] leading-tight font-black font-mono tabular-nums ${mgBal < 0 ? 'text-red-600' : 'text-sky-800'}`} dir="ltr">{mgBal.toLocaleString()}<span className="text-xs text-gray-400 font-sans font-bold mr-1"> ج.م</span></div>
          <div className="mt-auto pt-3 text-xs font-bold text-gray-500 min-h-[2.25rem]">دوس لفتح التفاصيل</div>
        </div>}

        {/* خزينة النزهة */}
        {visNozha && <div onClick={() => setSelectedBranchFilter('NOZHA')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col ${selectedBranchFilter === 'NOZHA' ? 'bg-purple-50 border-purple-400 ring-2 ring-purple-300 shadow-sm' : 'bg-white border-gray-200 hover:border-purple-200 hover:bg-purple-50/30'}`}>
          <div className="flex justify-between items-center">
            <span className="text-sm font-black text-purple-900 flex items-center gap-1.5"><Building size={16} className="text-purple-600" /> خزينة النزهة</span>
            <span className="text-[10px] font-mono bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full font-bold">NOZHA</span>
          </div>
          <div className={`mt-3 text-3xl xl:text-[2rem] leading-tight font-black font-mono tabular-nums ${nozhaShown < 0 ? 'text-red-600' : 'text-purple-800'}`} dir="ltr">{currentTreasuryBalanceNozha.toLocaleString()}<span className="text-xs text-gray-400 font-sans font-bold mr-1"> ج.م</span></div>
          <div className="mt-auto pt-3 text-xs font-bold text-gray-500 min-h-[2.25rem]">الرصيد الفعلي للخزينة</div>
        </div>}

        {/* الخزنة الفرعية */}
        {showSub && (
          <div onClick={() => setShowSubPanel(true)} className="p-4 rounded-2xl border transition-all cursor-pointer flex flex-col bg-white border-teal-200 hover:bg-teal-50/40">
            <div className="flex justify-between items-center">
              <span className="text-sm font-black text-teal-900 flex items-center gap-1.5"><Building size={16} className="text-teal-600" /> الخزنة الفرعية للمرج</span>
              <span className="text-[10px] font-mono bg-teal-100 text-teal-800 px-2 py-0.5 rounded-full font-bold">SUB</span>
            </div>
            <div className={`mt-3 text-3xl xl:text-[2rem] leading-tight font-black font-mono tabular-nums ${subBal < 0 ? 'text-red-600' : 'text-teal-800'}`} dir="ltr">{subBal.toLocaleString()}<span className="text-xs text-gray-400 font-sans font-bold mr-1"> ج.م</span></div>
            <div className="mt-auto pt-3 text-xs font-bold text-gray-500 min-h-[2.25rem]">محاسب الجملة · دوس لفتح التفاصيل</div>
          </div>
        )}

        {/* إكرامية العمال */}
        {canGrat && (
          <div onClick={() => setShowGrat(true)} className="p-4 rounded-2xl border transition-all cursor-pointer flex flex-col bg-amber-50 border-amber-300 hover:bg-amber-100/70">
            <div className="flex justify-between items-center">
              <span className="text-sm font-black text-amber-900 flex items-center gap-1.5"><Banknote size={16} className="text-amber-600" /> إكرامية العمال</span>
              <span className="text-[10px] font-mono bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full font-bold">116</span>
            </div>
            <div className="mt-3 text-3xl xl:text-[2rem] leading-tight font-black font-mono tabular-nums text-amber-800" dir="ltr">{(gratSum.MARG.remaining + gratSum.NOZHA.remaining).toLocaleString()}<span className="text-xs text-gray-400 font-sans font-bold mr-1"> ج.م</span></div>
            <div className="mt-auto pt-3 text-xs font-bold text-gray-500 min-h-[2.25rem]">المستحق للعمال (الفرعين)</div>
          </div>
        )}

        {/* إجمالي السيولة: أقصى الشمال */}
        <div onClick={() => setSelectedBranchFilter('ALL')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col bg-gray-900 text-white hover:bg-gray-800 ${selectedBranchFilter === 'ALL' ? 'ring-2 ring-gray-400 shadow-md' : ''}`}>
          <div className="flex justify-between items-center">
            <span className="text-sm font-black text-gray-100 flex items-center gap-1.5"><Wallet size={16} className="text-emerald-400" /> إجمالي السيولة</span>
            <span className="text-[10px] font-bold bg-white/20 text-white px-2 py-0.5 rounded-full">إجمالي</span>
          </div>
          <div className={`mt-3 text-3xl xl:text-[2rem] leading-tight font-black font-mono tabular-nums ${totalShown < 0 ? 'text-red-400' : 'text-emerald-400'}`} dir="ltr">{totalShown.toLocaleString()}<span className="text-xs text-gray-400 font-sans font-bold mr-1"> ج.م</span></div>
          <div className="mt-auto pt-3 text-xs font-bold text-gray-400 min-h-[2.25rem]">مجموع كل الخزن{showSub ? ' (شامل الفرعية)' : ''}</div>
        </div>
      </div>

      {/* Account Sub-Balances */}
      <div className="flex flex-wrap items-center justify-between gap-2 -mb-1">
        <div className="text-xs font-bold text-gray-600">
          أرصدة الحسابات: <span className={selectedBranchFilter === 'MARG' ? 'text-blue-700' : selectedBranchFilter === 'NOZHA' ? 'text-purple-700' : 'text-gray-800'}>{selectedBranchFilter === 'ALL' ? 'إجمالي الفرعين' : selectedBranchFilter === 'MARG' ? 'الخزنة الرئيسية فقط' : 'خزينة النزهة فقط'}</span>{showSub && <span className="text-gray-400 font-normal"> (من غير الخزنة الفرعية)</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => printTreasurySummary('print')} className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50">
          <Printer size={14} /> طباعة ملخص الخزنة
        </button>
        <button type="button" disabled={sumBusy} onClick={() => printTreasurySummary('pdf')} className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-green-300 bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-50">
          <MessageCircle size={14} /> واتساب PDF
        </button>
        <button type="button" disabled={sumBusy} onClick={() => printTreasurySummary('image')} className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-green-300 bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-50">
          <MessageCircle size={14} /> واتساب صورة
        </button>
        <button type="button" onClick={() => setShowAccountsPanel(true)} className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100">
          <Wallet size={14} /> أرصدة الحسابات بالفروع والتفاصيل
        </button>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl p-3.5 shadow-xs border border-emerald-100 flex items-center gap-3">
          <div className="bg-emerald-50 text-emerald-600 p-2 rounded-lg"><Banknote size={20}/></div>
          <div>
            <p className="text-gray-500 text-[11px] font-bold">خزنة كاش</p>
            <h4 className="text-sm font-bold text-emerald-700 font-mono">{viewBalances.cash.toLocaleString()}</h4>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3.5 shadow-xs border border-green-100 flex items-center gap-3">
          <div className="bg-green-50 text-green-700 p-2 rounded-lg"><Building2 size={20}/></div>
          <div>
             <p className="text-gray-500 text-[11px] font-bold">البنك الأهلي</p>
             <h4 className="text-sm font-bold text-green-800 font-mono">{viewBalances.bankAhly.toLocaleString()}</h4>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3.5 shadow-xs border border-red-100 flex items-center gap-3">
          <div className="bg-red-50 text-red-700 p-2 rounded-lg"><Building2 size={20}/></div>
          <div>
             <p className="text-gray-500 text-[11px] font-bold">بنك مصر</p>
             <h4 className="text-sm font-bold text-red-800 font-mono">{viewBalances.bankMisr.toLocaleString()}</h4>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3.5 shadow-xs border border-red-100 flex items-center gap-3">
          <div className="bg-red-50 text-red-700 p-2 rounded-lg"><Smartphone size={20}/></div>
          <div>
             <p className="text-gray-500 text-[11px] font-bold">فودافون أيمن</p>
             <h4 className="text-sm font-bold text-red-800 font-mono">{viewBalances.vfCashAyman.toLocaleString()}</h4>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3.5 shadow-xs border border-red-100 flex items-center gap-3">
          <div className="bg-red-50 text-red-700 p-2 rounded-lg"><Smartphone size={20}/></div>
          <div>
             <p className="text-gray-500 text-[11px] font-bold">فودافون كيرلس</p>
             <h4 className="text-sm font-bold text-red-800 font-mono">{viewBalances.vfCashKyrillos.toLocaleString()}</h4>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3.5 shadow-xs border border-purple-100 flex items-center gap-3">
          <div className="bg-purple-50 text-purple-700 p-2 rounded-lg"><Smartphone size={20}/></div>
          <div>
             <p className="text-gray-500 text-[11px] font-bold">انستا أيمن</p>
             <h4 className="text-sm font-bold text-purple-800 font-mono">{viewBalances.instaAyman.toLocaleString()}</h4>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3.5 shadow-xs border border-purple-100 flex items-center gap-3">
          <div className="bg-purple-50 text-purple-700 p-2 rounded-lg"><Smartphone size={20}/></div>
          <div>
             <p className="text-gray-500 text-[11px] font-bold">انستا كيرلس</p>
             <h4 className="text-sm font-bold text-purple-800 font-mono">{viewBalances.instaKyrillos.toLocaleString()}</h4>
          </div>
        </div>
      </div>

      {/* Transactions Table Section */}
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-gray-100 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-brand-800">سجل المعاملات والتدفقات المالية</h3>
              <p className="text-xs text-gray-500 mt-0.5">تتبع الإيرادات والمصروفات والتحويلات لكل إدارة</p>
            </div>

            {/* Branch Filter Switcher Tabs */}
            <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-lg self-start sm:self-auto">
              <button 
                type="button"
                onClick={() => setSelectedBranchFilter('ALL')}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                  selectedBranchFilter === 'ALL' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                كل الخزائن
              </button>
              {visMain && <button 
                type="button"
                onClick={() => setSelectedBranchFilter('MARG')}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 ${
                  selectedBranchFilter === 'MARG' && !mgLog ? 'bg-blue-600 text-white shadow-xs' : 'text-blue-700 hover:text-blue-900'
                }`}
              >
                <Building size={12} /> الخزنة الرئيسية
              </button>}
              {visMg && <button 
                type="button"
                onClick={() => { setSbf('MARG'); setMgLog(true); }}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 ${
                  mgLog ? 'bg-sky-600 text-white shadow-xs' : 'text-sky-700 hover:text-sky-900'
                }`}
              >
                <Building size={12} /> خزنة المرج
              </button>}
              {visNozha && <button 
                type="button"
                onClick={() => setSelectedBranchFilter('NOZHA')}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 ${
                  selectedBranchFilter === 'NOZHA' ? 'bg-purple-600 text-white shadow-xs' : 'text-purple-700 hover:text-purple-900'
                }`}
              >
                <Building size={12} /> خزينة النزهة
              </button>}
            </div>
          </div>

          {/* Search / date / operation filters */}
          <div className="flex flex-wrap gap-2 items-end pt-1 border-t border-gray-100">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] text-gray-500 mb-1">بحث (اسم / بيان / رقم فاتورة / مبلغ)</label>
              <input type="text" value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="مثال: R054 أو عبد العليم أو 500000" className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-brand-300" />
            </div>
            <div>
              <label className="block text-[11px] text-gray-500 mb-1">من تاريخ</label>
              <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-[11px] text-gray-500 mb-1">إلى تاريخ</label>
              <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-[11px] text-gray-500 mb-1">نوع العملية</label>
              <select value={opFilter} onChange={e => setOpFilter(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white">
                <option value="ALL">كل العمليات</option>
                <option value="IN">وارد فقط</option>
                <option value="OUT">صادر فقط</option>
                <option value="COLLECTION">تحصيل</option>
                <option value="SUPPLIER">سداد موردين / مشتريات</option>
                <option value="SALE">فواتير بيع</option>
                <option value="TRANSFER">تحويلات</option>
                <option value="EXPENSE">مصروفات</option>
                <option value="OPENING">رصيد افتتاحي</option>
                <option value="CLOSING">إقفال يوم</option>
              </select>
            </div>
            {(dateFrom || dateTo) && <span className="text-[11px] text-gray-500 pb-2">{businessWindowLabel(dateFrom, dateTo)}</span>}
            {(searchText || dateFrom || dateTo || opFilter !== 'ALL') && (
              <button onClick={() => { setSearchText(''); setDateFrom(''); setDateTo(''); setOpFilter('ALL'); }} className="px-3 py-1.5 rounded-lg border text-xs font-bold text-gray-600 bg-gray-50 hover:bg-gray-100">مسح الفلاتر</button>
            )}
          </div>
          {sinceCloseActive && hiddenBeforeClose > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2">
              <span>السجل معروض ليوم العمل الحالي فقط (من 8 ص)، أو من آخر إقفال لو حصل النهاردة. فيه {hiddenBeforeClose} حركة أقدم مخفية من العرض فقط، والأرصدة مش متأثرة.</span>
              <button type="button" onClick={() => setShowSinceClose(false)} className="font-bold underline">عرض كل السجل</button>
              <span className="text-amber-700">أو اختر من/إلى تاريخ / ابحث وهتظهر لك الأيام القديمة.</span>
            </div>
          )}
          {!showSinceClose && !searchText.trim() && !dateFrom && !dateTo && opFilter === 'ALL' && (
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span>معروض كل السجل.</span>
              <button type="button" onClick={() => setShowSinceClose(true)} className="font-bold underline">الرجوع لعرض اليوم الحالي</button>
            </div>
          )}
          <div className="flex flex-wrap gap-3 text-xs font-bold">
            <span className="text-gray-500">المعروض: {sortedTransactions.length} حركة{sinceCloseActive && hiddenBeforeClose > 0 ? ' (اليوم الحالي)' : ''}</span>
            <span className="text-gray-300 text-[10px]">ترتيب v95</span>
            <span className="text-green-700">إجمالي الوارد: {shownTotals.inc.toLocaleString()} ج.م</span>
            <span className="text-red-600">إجمالي الصادر: {shownTotals.out.toLocaleString()} ج.م</span>
          </div>

          {canTreasuryAct(currentUser, 'treasury.checks') && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-100">
              <button onClick={() => setShowMissing(v => !v)} className="px-3 py-1.5 rounded-lg border text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100">🔎 فحص دفعات فواتير البيع الناقصة من الخزنة</button>
              {showMissing && (
                <div className="w-full bg-emerald-50/60 border border-emerald-200 rounded-lg p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-emerald-900">فواتير بيع فيها مدفوع ومالهاش حركة في الخزنة، من تاريخ:</span>
                    <input type="date" value={missingFrom} onChange={e => setMissingFrom(e.target.value)} className="border rounded-lg px-2 py-1 text-xs" />
                  </div>
                  {missingPayments.length === 0 ? (
                    <div className="font-bold text-green-700">كل الفواتير اللي فيها مدفوع في الفترة دي ليها حركة في الخزنة ✓</div>
                  ) : (
                    <>
                      <div className="max-h-52 overflow-auto divide-y divide-emerald-100">
                        {missingPayments.map(inv => (
                          <label key={inv.id} className="py-1 flex flex-wrap items-center gap-x-3 cursor-pointer">
                            <input type="checkbox" checked={missingPicked[inv.id] !== false} onChange={e => setMissingPicked(m => ({ ...m, [inv.id]: e.target.checked }))} />
                            <span className="font-mono font-bold">{inv.id}</span>
                            <span>{String(inv.date).slice(0, 10)}</span>
                            <span>{inv.customerName}</span>
                            <span className="font-bold text-green-700">{Number(inv.paidAmount).toLocaleString()} ج.م</span>
                            <span className="text-gray-500">{getMethodLabel(inv.paymentMethod || 'CASH')}</span>
                          </label>
                        ))}
                      </div>
                      <p className="text-[11px] text-emerald-900">راجع القايمة: لو حاجة منها اتسددت برا الخزنة شيل علامتها. التسجيل بيزوّد رصيد الخزنة بالمبلغ.</p>
                      <button disabled={missingBusy} onClick={addMissingPayments} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50">{missingBusy ? 'جاري التسجيل...' : 'تسجيل المحدد في الخزنة'}</button>
                                        </>
                  )}
                  <div className="pt-2 mt-2 border-t border-emerald-200 space-y-1">
                    <div className="font-bold text-emerald-900">مطابقة تحصيلات عميل معيّن مع الخزنة (بتدوّر في كل السجل):</div>
                    <input value={chkQ} onChange={e => { setChkQ(e.target.value); setChkCode(''); }} placeholder="اكتب اسم أو كود العميل (مثلاً كيان)" className="w-full border rounded-lg px-2 py-1.5 text-xs bg-white" />
                    {chkCands.length > 0 && !chkCode && <div className="flex flex-wrap gap-1">{chkCands.map(c => <button key={c.code} onClick={() => setChkCode(c.code)} className="px-2 py-1 rounded border bg-white hover:bg-emerald-100 text-[11px] font-bold">{c.name} ({c.code}) · {c.branchId === 'NOZHA' ? 'نزهة' : 'مرج'}</button>)}</div>}
                    {chkRows.length > 0 && (
                      <div className="divide-y divide-emerald-100 bg-white rounded-lg border border-emerald-100">
                        {chkRows.map((r, i) => (
                          <div key={i} className="px-2 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span>{String(r.h.date).slice(0, 10)}</span>
                            <span className="font-bold text-green-700">{Number(r.h.amount).toLocaleString()} ج.م</span>
                            <span className="text-gray-500 text-[11px] max-w-[260px] truncate">{String(r.h.description || '')}</span>
                            {r.found ? (
                              <span className="flex flex-wrap items-center gap-2">
                              <span className="text-green-700 font-bold">✓ في الخزنة: {boxLabel(r.found)} · {getMethodLabel(r.found.paymentMethod || 'CASH')} · {String(r.found.date || '').slice(0, 16)}{r.how === 'amount' ? ' (بالمبلغ)' : ''}</span>
                              {(boxOfTx(r.found) === 'WS' && customerKind(r.cust) !== 'RETAIL' || (r.found.branchId || 'MARG') !== (r.cust.branchId || 'MARG')) && <button onClick={() => moveOne(r, (r.cust.branchId || 'MARG') as any)} className="px-2 py-0.5 rounded bg-amber-500 text-white font-bold">انقلها لخزنة {(r.cust.branchId || 'MARG') === 'NOZHA' ? 'النزهة' : 'المرج'}</button>}
                              </span>
                            ) : (
                              <span className="flex flex-wrap items-center gap-1">
                                <span className="text-red-600 font-bold">✗ مش في الخزنة</span>
                                <select value={chkBranch[r.pid || 'n'] || r.cust.branchId || 'MARG'} onChange={e => setChkBranch(m => ({ ...m, [r.pid || 'n']: e.target.value }))} className="border rounded px-1 py-0.5 text-[11px] bg-white"><option value="MARG">المرج</option><option value="NOZHA">النزهة</option></select>
                                <select value={colPm[r.pid || 'n'] || 'CASH'} onChange={e => setColPm(m => ({ ...m, [r.pid || 'n']: e.target.value }))} className="border rounded px-1 py-0.5 text-[11px] bg-white">{PM_LIST.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
                                <button onClick={() => fixOne(r)} className="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold">سجّل في الخزنة</button>
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="pt-2 mt-2 border-t border-emerald-200">
                    <div className="font-bold text-emerald-900 mb-1">تحصيلات عملاء اتسجلت في حساب العميل ومالهاش حركة في الخزنة:</div>
                    {missingCols.length === 0 ? (
                      <div className="font-bold text-green-700">كل التحصيلات في الفترة دي ليها حركة في الخزنة ✓</div>
                    ) : (
                      <>
                        <div className="max-h-52 overflow-auto divide-y divide-emerald-100">
                          {missingCols.map(x => (
                            <div key={x.pid} className="py-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                              <input type="checkbox" checked={missingPicked[x.pid] !== false} onChange={e => setMissingPicked(m => ({ ...m, [x.pid]: e.target.checked }))} />
                              <span>{x.day}</span><span className="font-bold">{x.name}</span><span className="text-gray-500">{x.branchId === 'NOZHA' ? 'النزهة' : 'المرج'}</span>
                              <span className="font-bold text-green-700">{x.amount.toLocaleString()} ج.م</span>
                              <select value={colPm[x.pid] || 'CASH'} onChange={e => setColPm(m => ({ ...m, [x.pid]: e.target.value }))} className="border rounded px-1 py-0.5 text-[11px] bg-white">
                                {PM_LIST.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                              </select>
                            </div>
                          ))}
                        </div>
                        <p className="text-[11px] text-emerald-900">اختار الحساب اللي اتسلّمت فيه الفلوس فعلاً (الافتراضي كاش). رصيد العميل مش هيتغيّر.</p>
                        <button disabled={colBusy} onClick={addMissingCols} className="mt-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50">{colBusy ? 'جاري التسجيل...' : 'تسجيل التحصيلات المحددة في الخزنة'}</button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {canDo(currentUser, 'treasury.clear') && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-100">
              <button onClick={runDupCheck} className="px-3 py-1.5 rounded-lg border text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100">🔍 فحص الحركات المكررة</button>
              {dupGroups && dupGroups.length === 0 && <span className="text-xs font-bold text-green-700">لا توجد حركات مكررة ✓</span>}
              {dupGroups && dupGroups.length > 0 && (
                <div className="w-full bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs space-y-2">
                  <div className="font-bold text-amber-900">
                    تم العثور على {dupGroups.length} فاتورة فيها تكرار ({dupGroups.reduce((a, g) => a + g.extras.length, 0)} حركة زائدة، بقيمة {dupGroups.reduce((a, g) => a + g.extras.reduce((x, e) => x + Number(e.debit || e.credit || 0), 0), 0).toLocaleString()} ج.م). هيتم إبقاء الأقدم وحذف الباقي.
                  </div>
                  <div className="max-h-48 overflow-auto divide-y divide-amber-100">
                    {dupGroups.map(g => (
                      <div key={g.key} className="py-1 flex flex-wrap gap-x-3">
                        <span className="font-mono font-bold">{g.keep.invoiceNumber}</span>
                        <span>{Number(g.keep.debit || g.keep.credit || 0).toLocaleString()} ج.م</span>
                        <span className="text-gray-600">{g.keep.description}</span>
                        <span className="text-red-600 font-bold">زيادة: {g.extras.length}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button disabled={dupBusy} onClick={removeDups} className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold hover:bg-red-700 disabled:opacity-50">{dupBusy ? 'جارٍ الحذف...' : 'حذف الحركات الزائدة'}</button>
                    <button onClick={() => setDupGroups(null)} className="px-3 py-1.5 rounded-lg border bg-white font-bold">إلغاء</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Account Filter Pills */}
          <div className="flex flex-wrap gap-1.5 text-xs font-bold pt-1 border-t border-gray-100">
            <span className="text-xs text-gray-500 self-center ml-2">طريقة الدفع:</span>
            <button 
              onClick={() => setSelectedFilter('ALL')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'ALL' ? 'bg-brand-600 text-white border-brand-600 shadow-xs' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'}`}
            >
              الكل ({sortedTransactions.length})
            </button>
            <button 
              onClick={() => setSelectedFilter('CASH')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'CASH' ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'}`}
            >
              كاش
            </button>
            <button 
              onClick={() => setSelectedFilter('BANK_AHLY')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'BANK_AHLY' ? 'bg-green-700 text-white border-green-700 shadow-xs' : 'bg-green-50 text-green-800 hover:bg-green-100'}`}
            >
              الأهلي
            </button>
            <button 
              onClick={() => setSelectedFilter('BANK_MISR')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'BANK_MISR' ? 'bg-red-700 text-white border-red-700 shadow-xs' : 'bg-red-50 text-red-800 hover:bg-red-100'}`}
            >
              بنك مصر
            </button>
            <button 
              onClick={() => setSelectedFilter('VF_CASH_AYMAN')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'VF_CASH_AYMAN' ? 'bg-red-700 text-white border-red-700 shadow-xs' : 'bg-red-50 text-red-800 hover:bg-red-100'}`}
            >
              فودافون أيمن
            </button>
            <button 
              onClick={() => setSelectedFilter('VF_CASH_KYRILLOS')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'VF_CASH_KYRILLOS' ? 'bg-red-700 text-white border-red-700 shadow-xs' : 'bg-red-50 text-red-800 hover:bg-red-100'}`}
            >
              فودافون كيرلس
            </button>
            <button 
              onClick={() => setSelectedFilter('INSTA_AYMAN')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'INSTA_AYMAN' ? 'bg-purple-700 text-white border-purple-700 shadow-xs' : 'bg-purple-50 text-purple-800 hover:bg-purple-100'}`}
            >
              انستا أيمن
            </button>
            <button 
              onClick={() => setSelectedFilter('INSTA_KYRILLOS')}
              className={`px-2.5 py-1 rounded-lg border transition-all text-xs ${selectedFilter === 'INSTA_KYRILLOS' ? 'bg-purple-700 text-white border-purple-700 shadow-xs' : 'bg-purple-50 text-purple-800 hover:bg-purple-100'}`}
            >
              انستا كيرلس
            </button>
          </div>
        </div>

        {isAdminDel && (
          <div className="px-3 pt-2 flex items-center gap-2 flex-wrap text-xs">
            <button type="button" onClick={() => setDelMode(v => !v)} className={`px-3 py-1.5 rounded-lg border font-bold ${delMode ? 'bg-red-600 text-white border-red-600' : 'bg-white text-red-700 border-red-300 hover:bg-red-50'}`}>{delMode ? 'إيقاف وضع ضبط الرصيد' : 'ضبط الرصيد (مسح حركات من الخزنة فقط)'}</button>
            <button type="button" onClick={() => setShowTrash(true)} className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 font-bold hover:bg-gray-50">سلة محذوفات الخزنة ({(treasuryTrash || []).length})</button>
            {delMode && <span className="text-red-700 font-bold">وضع المدير: زرار المسح ظاهر جنب كل حركة. المسح من الخزنة بس ومش بيأثر على العملاء/الموردين/الفواتير.</span>}
          </div>
        )}
        {showTrash && isAdminDel && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setShowTrash(false)}>
            <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-4 space-y-3" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between"><h3 className="font-black text-gray-800">سلة محذوفات الخزنة</h3><button type="button" onClick={() => setShowTrash(false)} className="px-2 text-gray-500 font-black">✕</button></div>
              <p className="text-[11px] text-gray-500">الحركات اللي مسحتها بوضع «ضبط الرصيد». الاسترجاع بيرجّعها للخزنة بنفس بياناتها، ومش بيلمس العملاء أو الموردين أو الفواتير.</p>
              {(treasuryTrash || []).length === 0 ? <div className="p-6 text-center text-gray-400 text-sm">السلة فاضية</div> : (treasuryTrash || []).map((it: any) => {
                const e = it.entry || {};
                const inc = Number(e.credit || 0) > 0;
                const amt = Number(e.credit || e.debit || e.amount || 0);
                return (
                  <div key={it.id} className="border rounded-lg p-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold text-gray-800 break-words">{e.description || '—'}</div>
                      <div className="text-[11px] text-gray-500">{e.date} · {inc ? 'وارد' : 'صادر'} <span className={inc ? 'text-green-700 font-bold' : 'text-red-600 font-bold'}>{amt.toLocaleString()} ج.م</span> · اتمسحت {String(it.deletedAt || '').slice(0, 16).replace('T', ' ')}</div>
                    </div>
                    <button type="button" disabled={!!trashBusy} onClick={() => restoreOne(String(it.id), String(e.description || ''))} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">{trashBusy === it.id ? '...' : 'استرجاع'}</button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="px-3 pt-2 flex items-center gap-2 text-xs"><label className="flex items-center gap-1.5 font-bold text-gray-700 cursor-pointer"><input type="checkbox" checked={groupRoutes} onChange={e => setGroupRoutes(e.target.checked)} /> تجميع عمليات عهد الموزعين في سطر واحد (اضغط على السطر للتفاصيل)</label></div>
        <div className="overflow-x-auto">
          {sortedTransactions.length === 0 ? (
            <div className="p-8 text-center text-gray-400">
              <p>لا توجد معاملات مسجلة تطابق الفلاتر المحددة</p>
            </div>
          ) : (
            <table className="w-full text-right text-xs sm:text-sm">
              <thead className="bg-brand-50 text-brand-700">
                <tr>
                  <th className="p-3.5">التاريخ</th>
                  <th className="p-3.5">الإدارة / الفرع</th>
                  <th className="p-3.5">طريقة الدفع / الحساب</th>
                  <th className="p-3.5 w-1/3">البيان</th>
                  <th className="p-3.5 text-green-700">دائن (وارد)</th>
                  <th className="p-3.5 text-red-700">مدين (صادر)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logRows.map((row: any) => {
                  if (row.kind === 'group') {
                    const g = row; const t0 = g.first; const bId = t0.branchId || 'MARG'; const open = openGroups.has(g.key);
                    const toggle = () => setOpenGroups(prev => { const n = new Set(prev); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; });
                    return (
                      <React.Fragment key={'g_' + g.key}>
                        <tr className="bg-amber-50/70 hover:bg-amber-100/70 cursor-pointer transition-colors" onClick={toggle}>
                          <td className="p-3.5 text-gray-600 whitespace-nowrap font-mono">{String(t0.date || '').slice(0, 10)}</td>
                          <td className="p-3.5"><span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${bId === 'NOZHA' ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-blue-100 text-blue-800 border border-blue-200'}`}><Building size={11} /> {bId === 'NOZHA' ? 'النزهة' : 'الرئيسية'}</span></td>
                          <td className="p-3.5"><span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${getMethodColor(t0.paymentMethod)}`}>{getMethodLabel(t0.paymentMethod)}</span></td>
                          <td className="p-3.5 text-gray-800 font-bold"><span className="bg-amber-200 text-amber-900 text-[10px] font-black px-1.5 py-0.5 rounded border border-amber-300 ml-1.5">عهدة</span>{g.route?.distributorName || ''} — {g.members.length} عملية <span className="text-[11px] text-amber-800 font-bold mr-1">{open ? '▲ إخفاء التفاصيل' : '▼ اضغط للتفاصيل'}</span></td>
                          <td className="p-3.5 font-black text-green-700 font-mono">{g.credit > 0 ? `${g.credit.toLocaleString()} ج.م` : '-'}</td>
                          <td className="p-3.5 font-black text-red-600 font-mono">{g.debit > 0 ? `${g.debit.toLocaleString()} ج.م` : '-'}</td>
                        </tr>
                        {open && g.members.map((m: any) => renderTxRow(m, true, g.route?.distributorName || ''))}
                        {open && <tr className="bg-amber-200"><td colSpan={4} className="p-2 text-xs font-black text-amber-900 border-r-[10px] border-amber-500">▲ نهاية عهدة {g.route?.distributorName || ''} ({g.members.length} عملية)</td><td className="p-2 font-black text-green-800 font-mono">{g.credit > 0 ? `${g.credit.toLocaleString()} ج.م` : '-'}</td><td className="p-2 font-black text-red-700 font-mono">{g.debit > 0 ? `${g.debit.toLocaleString()} ج.م` : '-'}</td></tr>}
                      </React.Fragment>
                    );
                  }
                  return renderTxRow(row.t, false);
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Close Day Modal */}
      {showAccountsPanel && (
        <TreasuryAccountsPanel
          companyLogo={companyLogo || undefined}
          treasury={treasury as any[]}
          invoices={invoices as any[]}
          routes={__routes as any[]}
          routeSales={__routeSales as any[]}
          initialBranch={selectedBranchFilter as any}
          onClose={() => setShowAccountsPanel(false)}
          onShowInLog={(method, branch, from, to) => {
            setSelectedFilter(method as any);
            setSelectedBranchFilter(branch as any);
            setDateFrom(from); setDateTo(to);
            setSearchText(''); setOpFilter('ALL');
            setShowAccountsPanel(false);
          }}
        />
      )}

      {showCloseModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-lg shadow-2xl overflow-hidden border border-amber-200 max-h-[92vh] flex flex-col">
            <div className="bg-amber-500 p-4 text-white flex justify-between items-center">
              <h3 className="font-bold flex items-center gap-2"><Wallet size={18}/> إقفال اليوم وبدء رصيد جديد</h3>
              <button onClick={() => setShowCloseModal(false)}><X size={18}/></button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto">
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
                الإقفال بيسجّل حركة تصفّر رصيد الحساب من غير ما يمسح أي سجل. العملاء والموردين والفواتير والكشوفات والتحصيلات والتحويلات كلها زي ما هي. وتقدر تتراجع عنه.
              </p>
              {(showSub || visMg) && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">الخزنة</label>
                  <div className="grid grid-cols-3 gap-2">
                    {visMain && <button type="button" onClick={() => setCloseSub(false)} className={`p-2 rounded-lg text-xs font-bold border ${!closeSub ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-gray-700 border-gray-200'}`}>الخزنة الرئيسية</button>}
                    {visMg && <button type="button" onClick={() => { setCloseSub(true); setCloseSubKey('MG'); setCloseBranch('MARG'); }} className={`p-2 rounded-lg text-xs font-bold border ${closeSub && closeSubKey === 'MG' ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-gray-700 border-gray-200'}`}>خزنة المرج</button>}
                    {showSub && <button type="button" onClick={() => { setCloseSub(true); setCloseSubKey('WS'); setCloseBranch('MARG'); }} className={`p-2 rounded-lg text-xs font-bold border ${closeSub && closeSubKey === 'WS' ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-gray-700 border-gray-200'}`}>الخزنة الفرعية (المرج)</button>}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">إيه اللي يتصفّر؟</label>
                <div className="grid grid-cols-2 gap-2">
                  {([['ALL','كل الحسابات'],['CASH','الكاش بس'],['OTHERS','البنوك والفودافون بس']] as const).map(([k,l]) => (
                    <button key={k} type="button" onClick={() => setCloseScope(k)} className={`p-2 rounded-lg text-xs font-bold border ${closeScope === k ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}>{l}</button>
                  ))}
                  <select value={['ALL','CASH','OTHERS'].includes(closeScope) ? '' : closeScope} onChange={e => e.target.value && setCloseScope(e.target.value as PaymentMethod)} className="p-2 rounded-lg text-xs font-bold border border-gray-200 bg-white">
                    <option value="">حساب واحد...</option>
                    {PM_LIST.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">الإدارة</label>
                <div className="grid grid-cols-3 gap-2">
                  {([['ALL','الاتنين'],['MARG','الرئيسية'],['NOZHA','النزهة']] as const).map(([k,l]) => (
                    <button key={k} type="button" onClick={() => setCloseBranch(k as any)} className={`p-2 rounded-lg text-xs font-bold border ${closeBranch === k ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}>{l}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">الرصيد الحالي ورصيد بداية اليوم (اختياري - سيبه فاضي يبدأ من صفر)</label>
                <div className="space-y-1.5">
                  {PM_LIST.filter(x => closeAccounts.includes(x.id)).map(x => {
                    const cur = treasury.filter((t: any) => (closeBranch === 'ALL' || (t.branchId || 'MARG') === closeBranch) && (closeSub ? t.subId === closeSubKey : !t.subId) && (t.paymentMethod || 'CASH') === x.id).reduce((a: number, t: any) => a + (Number(t.credit) || 0) - (Number(t.debit) || 0), 0);
                    return (
                      <div key={x.id} className="flex items-center gap-2 text-xs">
                        <span className="w-28 font-bold text-gray-700">{x.label}</span>
                        <span className="w-24 font-mono text-gray-500" dir="ltr">{Math.round(cur * 100) / 100 === 0 ? '0' : (Math.round(cur * 100) / 100).toLocaleString()}</span>
                        <span className="text-gray-400">←</span>
                        <input type="text" dir="ltr" inputMode="decimal" placeholder="0" value={closeOpenings[x.id] || ''}
                          onFocus={e => e.target.select()}
                          onChange={e => handleNumericChangeWithCommas(e.target.value, val => setCloseOpenings(o => ({ ...o, [x.id]: val })))}
                          className="flex-1 min-w-0 border rounded-lg p-1.5 text-center font-mono font-bold outline-none focus:ring-2 focus:ring-amber-400" />
                      </div>
                    );
                  })}
                </div>
                {closeBranch === 'ALL' && (
                  <div className="mt-2 flex items-center gap-2 text-xs">
                    <span className="text-gray-600">الرصيد الافتتاحي يتسجل على:</span>
                    {(['MARG','NOZHA'] as BranchId[]).map(b => (
                      <button key={b} type="button" onClick={() => setCloseOpenBranch(b)} className={`px-2.5 py-1 rounded-md font-bold border ${closeOpenBranch === b ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-200'}`}>{b === 'MARG' ? 'الرئيسية' : 'النزهة'}</button>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">التاريخ</label>
                  <input type="date" value={closeDate} onChange={e => setCloseDate(e.target.value)} className="w-full p-2 border rounded-lg text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">ملاحظة</label>
                  <input type="text" value={closeNotes} onChange={e => setCloseNotes(e.target.value)} placeholder="اختياري" className="w-full p-2 border rounded-lg text-xs" />
                </div>
              </div>
              <button type="button" disabled={closeBusy} onClick={handleCloseDay} className="w-full bg-amber-500 text-white py-2.5 rounded-lg font-bold hover:bg-amber-600 disabled:opacity-60 text-sm">
                {closeBusy ? 'جاري الحفظ...' : 'تنفيذ الإقفال'}
              </button>
              {lastClose && (
                <div className="flex items-center justify-between gap-2 text-xs bg-gray-50 border rounded-lg p-2">
                  <span className="text-gray-600">آخر إقفال: {lastClose.date} ({lastClose.count} حركة)</span>
                  <button type="button" onClick={async () => { if (!window.confirm('التراجع عن آخر إقفال؟ الأرصدة هترجع زي ما كانت.')) return; const n = await undoTreasuryClose(lastClose.groupId); if (n) alert('تم التراجع عن آخر إقفال.'); }} className="px-2.5 py-1 rounded-md bg-red-50 text-red-700 border border-red-200 font-bold">تراجع</button>
                </div>
              )}
              {lastClose && lastClose.closes.length > 0 && (
                <div className="text-xs bg-amber-50 border border-amber-200 rounded-lg p-2 space-y-1.5">
                  <div className="font-bold text-amber-800">تصحيح مبلغ الإقفال (لو حركة اتحذفت أو اتعدلت بعد الإقفال)</div>
                  {lastClose.closes.map((c: any) => {
                    const amt = Number(c.debit) || Number(c.credit) || 0;
                    return (
                      <div key={c.id} className="flex items-center justify-between gap-2 flex-wrap">
                        <span>{boxLabel(c)} - {(PM_LIST.find(x => x.id === (c.paymentMethod || 'CASH')) as any)?.label || c.paymentMethod}: <b>{amt.toLocaleString('en-US')}</b></span>
                        {fixId === c.id ? (
                          <span className="flex items-center gap-1">
                            <input type="text" inputMode="decimal" value={fixVal} onChange={e => setFixVal(e.target.value)} placeholder="المبلغ الصح" className="w-24 p-1 border rounded text-xs" />
                            <button type="button" onClick={async () => { const v = parseNumberFromCommas(fixVal); if (!(v >= 0) || fixVal.trim() === '') { alert('اكتب مبلغ صحيح'); return; } if (!window.confirm(`تغيير مبلغ الإقفال من ${amt.toLocaleString('en-US')} إلى ${v.toLocaleString('en-US')}؟ رصيد الخزنة هيتغيّر بفرق ${(amt - v).toLocaleString('en-US')}.`)) return; const ok = await adjustTreasuryClose(c.id, v); if (ok) { setFixId(null); setFixVal(''); alert('تم تصحيح مبلغ الإقفال.'); } }} className="px-2 py-1 rounded bg-emerald-600 text-white font-bold">حفظ</button>
                            <button type="button" onClick={() => { setFixId(null); setFixVal(''); }} className="px-2 py-1 rounded bg-gray-100 border">إلغاء</button>
                          </span>
                        ) : (
                          <button type="button" onClick={() => { setFixId(c.id); setFixVal(''); }} className="px-2.5 py-1 rounded-md bg-white text-amber-700 border border-amber-300 font-bold">تصحيح المبلغ</button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Opening Balance Modal */}
      {showOpeningModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-md shadow-2xl overflow-hidden animate-fade-in border border-blue-100">
            <div className="bg-blue-600 p-4 text-white flex justify-between items-center">
              <h3 className="font-bold flex items-center gap-2"><PlusCircle size={18}/> إضافة رصيد افتتاحي للخزينة</h3>
              <button onClick={() => setShowOpeningModal(false)}><X size={18}/></button>
            </div>
            <div className="p-6">
              <form onSubmit={handleOpeningSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">الإدارة / الفرع</label>
                  <div className="grid grid-cols-2 gap-2">
                    {BRANCHES.map(b => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setOpeningForm({...openingForm, branchId: b.id})}
                        className={`p-2 rounded-lg text-xs font-bold border transition-all flex items-center justify-center gap-1 ${
                          openingForm.branchId === b.id
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        <Building size={14} /> {b.id === 'MARG' ? 'الخزنة الرئيسية' : b.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">المبلغ</label>
                  <input 
                    type="text" 
                    dir="ltr" 
                    required 
                    placeholder="0"
                    className="w-full p-2.5 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none font-bold text-base text-center font-mono"
                    value={openingForm.amount} 
                    onFocus={e => e.target.select()}
                    onChange={e => handleNumericChangeWithCommas(e.target.value, val => setOpeningForm({...openingForm, amount: val}))}
                  />
                  {parseNumberFromCommas(openingForm.amount) > 0 && (
                    <p className="text-xs font-bold text-blue-700 bg-blue-50 p-1.5 rounded mt-1 flex justify-between">
                      <span>المبلغ:</span>
                      <span dir="ltr">{parseNumberFromCommas(openingForm.amount).toLocaleString()} ج.م</span>
                    </p>
                  )}
                </div>
                
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">الحساب (إلى أين؟)</label>
                  <select 
                    className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white text-xs font-bold"
                    value={openingForm.paymentMethod} 
                    onChange={e => setOpeningForm({...openingForm, paymentMethod: e.target.value as PaymentMethod})}
                  >
                    <option value="CASH">خزنة كاش</option>
                    <option value="BANK_AHLY">البنك الأهلي</option>
                    <option value="BANK_MISR">بنك مصر</option>
                    <option value="VF_CASH_AYMAN">فودافون كاش أيمن</option>
                    <option value="VF_CASH_KYRILLOS">فودافون كاش كيرلس</option>
<option value="INSTA_AYMAN">انستا أيمن</option>
<option value="INSTA_KYRILLOS">انستا كيرلس</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">التاريخ</label>
                  <input 
                    type="date" required 
                    className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-xs"
                    value={openingForm.date} onChange={e => setOpeningForm({...openingForm, date: e.target.value})}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">ملاحظات</label>
                  <input 
                    type="text" 
                    placeholder="مثال: رصيد افتتاحي لبداية العام"
                    className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-xs"
                    value={openingForm.notes} onChange={e => setOpeningForm({...openingForm, notes: e.target.value})}
                  />
                </div>

                <div className="pt-2">
                  <button type="submit" className="w-full bg-blue-600 text-white py-2.5 rounded-lg font-bold hover:bg-blue-700 flex justify-center items-center gap-2 shadow-sm text-sm cursor-pointer">
                    <Save size={16}/> حفظ الرصيد الافتتاحي
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Inter-branch Cash Transfer Modal */}
      {showCashTransferModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-md shadow-2xl overflow-hidden animate-fade-in border border-indigo-100">
            <div className="bg-indigo-600 p-4 text-white flex justify-between items-center">
              <h3 className="font-bold flex items-center gap-2 text-sm sm:text-base">
                <ArrowLeftRight size={18}/> تحويل نقدية بين الخزن
              </h3>
              <button onClick={() => setShowCashTransferModal(false)}><X size={18}/></button>
            </div>
            <div className="p-6">
              <form onSubmit={handleExecuteCashTransfer} className="space-y-4">
                {/* From / To Box */}
                <div className="grid grid-cols-2 gap-3 bg-indigo-50/60 p-3 rounded-xl border border-indigo-100">
                  {([['from', 'من خزنة (صرف)', cashTransferFrom], ['to', 'إلى خزنة (إيداع)', cashTransferTo]] as const).map(([k, label, val]) => (
                    <div key={k}>
                      <label className="block text-xs font-bold text-indigo-900 mb-1">{label}</label>
                      <select
                        className="w-full p-2 border border-indigo-200 rounded-lg text-xs font-bold bg-white"
                        value={val}
                        onChange={e => { const v = e.target.value as TreasuryBox; if (k === 'from') { setCashTransferFrom(v); if (v === cashTransferTo) setCashTransferTo(v === 'MAIN' ? 'MG' : 'MAIN'); } else { setCashTransferTo(v); if (v === cashTransferFrom) setCashTransferFrom(v === 'MAIN' ? 'MG' : 'MAIN'); } }}
                      >
                        {visMain && <option value="MAIN">الخزنة الرئيسية</option>}
                        {visMg && <option value="MG">خزنة المرج</option>}
                        {visWs && <option value="WS">الخزنة الفرعية للمرج</option>}
                        {visNozha && <option value="NOZHA">خزنة النزهة</option>}
                      </select>
                    </div>
                  ))}
                </div>
                {(() => {
                  const fromBal = Math.round((treasury as any[]).filter(t => boxOfTx(t) === cashTransferFrom && (t.paymentMethod || 'CASH') === cashTransferMethod).reduce((a, t) => a + (Number(t.credit) || 0) - (Number(t.debit) || 0), 0) * 100) / 100;
                  return (
                    <div className="flex items-center justify-between text-xs font-bold bg-gray-50 border rounded-lg p-2">
                      <span className="text-gray-600">المتاح في الخزنة المصروف منها ({PM_LIST.find(p => p.id === cashTransferMethod)?.label || cashTransferMethod}):</span>
                      <button type="button" onClick={() => setCashTransferAmount(fromBal > 0 ? String(fromBal) : '')} className="font-mono text-indigo-700 underline" dir="ltr">{fromBal.toLocaleString()} ج.م — حوّل الكل</button>
                    </div>
                  );
                })()}

                {/* Amount */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">المبلغ المراد تحويله</label>
                  <input 
                    type="text" 
                    dir="ltr" 
                    required 
                    placeholder="0"
                    className="w-full p-2.5 border rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none font-bold text-base text-center font-mono"
                    value={cashTransferAmount} 
                    onFocus={e => e.target.select()}
                    onChange={e => handleNumericChangeWithCommas(e.target.value, val => setCashTransferAmount(val))}
                  />
                  {parseNumberFromCommas(cashTransferAmount) > 0 && (
                    <p className="text-xs font-bold text-indigo-700 bg-indigo-50 p-1.5 rounded mt-1 flex justify-between">
                      <span>المبلغ بالأرقام:</span>
                      <span dir="ltr">{parseNumberFromCommas(cashTransferAmount).toLocaleString()} ج.م</span>
                    </p>
                  )}
                </div>

                {/* Payment Method */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">طريقة النقل / الحساب</label>
                  <select 
                    className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none bg-white text-xs font-bold"
                    value={cashTransferMethod} 
                    onChange={e => setCashTransferMethod(e.target.value as PaymentMethod)}
                  >
                    <option value="CASH">خزنة كاش</option>
                    <option value="BANK_AHLY">البنك الأهلي</option>
                    <option value="BANK_MISR">بنك مصر</option>
                    <option value="VF_CASH_AYMAN">فودافون كاش أيمن</option>
                    <option value="VF_CASH_KYRILLOS">فودافون كاش كيرلس</option>
<option value="INSTA_AYMAN">انستا أيمن</option>
<option value="INSTA_KYRILLOS">انستا كيرلس</option>
                  </select>
                </div>

                {/* Notes */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">ملاحظات / سبب التحويل (اختياري)</label>
                  <input 
                    type="text" 
                    placeholder="مثال: تمويل سيولة بناء على طلب الإدارة"
                    className="w-full p-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-xs"
                    value={cashTransferNotes} 
                    onChange={e => setCashTransferNotes(e.target.value)}
                  />
                </div>

                <div className="pt-2 flex gap-2">
                  <button 
                    type="submit" 
                    disabled={isTransferringCash || parseNumberFromCommas(cashTransferAmount) <= 0}
                    className="flex-1 bg-indigo-600 text-white py-2.5 rounded-lg font-bold hover:bg-indigo-700 disabled:bg-gray-400 flex justify-center items-center gap-2 shadow-sm text-xs sm:text-sm cursor-pointer"
                  >
                    {isTransferringCash ? (
                      <>
                        <RotateCcw size={16} className="animate-spin" />
                        <span>جاري التحويل...</span>
                      </>
                    ) : (
                      <>
                        <Check size={16}/>
                        <span>تأكيد تحويل النقدية</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowCashTransferModal(false)}
                    disabled={isTransferringCash}
                    className="py-2.5 px-4 bg-white border border-gray-300 hover:bg-gray-100 text-gray-700 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
