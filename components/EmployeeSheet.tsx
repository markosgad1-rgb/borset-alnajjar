import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { setDoc } from '../utils/firestoreOffline';
import { businessKey, currentBusinessDay } from '../utils/businessDay';
import { formatWithCommas, parseNumberFromCommas, handleNumericChangeWithCommas } from '../utils/formatters';
import { HandCoins, CreditCard, Camera, Trash2, ChevronRight, ChevronLeft, Plus, X, Download, CalendarX, Palmtree, MinusCircle, Banknote } from 'lucide-react';

// ===== شيت الموظف: صور البطاقة + مرتب الشهر (غياب / أجازات / خصومات / مسحوبات) =====
// مهم: ده شيت منفصل — مبيعدّلش رصيد الموظف ولا الخزنة ولا أي حسابات. التخزين في collections جديدة:
//   employeeMonths/{key}__{YYYY-MM}  ·  employeeFiles/{key}
// key = emp.uid (ثابت حتى لو كود الموظف اتغير) أو الكود لو الموظف قديم.

const DAYS_IN_MONTH_FOR_RATE = 30; // قيمة اليوم = المرتب ÷ 30
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const uidOf = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const fmt = (n: number) => Math.round(n * 100) / 100 === Math.round(n) ? Math.round(n).toLocaleString() : (Math.round(n * 100) / 100).toLocaleString();
const shiftMonth = (m: string, d: number) => { const [y, mo] = m.split('-').map(Number); const x = new Date(y, mo - 1 + d, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };
const monthLabel = (m: string) => { const [y, mo] = m.split('-').map(Number); return `${MONTHS_AR[mo - 1]} ${y}`; };

interface AbsRow { id: string; date: string; days: number; note?: string }
interface LeaveRow { id: string; date: string; days: number; paid: boolean; note?: string }
interface MoneyRow { id: string; date: string; amount: number; note?: string }
interface Loan { id: string; date: string; amount: number; months: number; start: string; note?: string; linkedId?: string }
interface MonthDoc { absences: AbsRow[]; leaves: LeaveRow[]; deductions: MoneyRow[]; withdrawals: MoneyRow[] }
const monthIdx = (m: string) => { const [y, mo] = m.split('-').map(Number); return y * 12 + (mo - 1); };
/** قسط السلفة في شهر معين (null لو الشهر برا مدة السلفة). آخر قسط بياخد الباقي عشان المجموع يطلع مظبوط */
const installmentOf = (l: Loan, month: string): { no: number; amount: number } | null => {
  const k = monthIdx(month) - monthIdx(l.start);
  if (k < 0 || k >= l.months) return null;
  const base = Math.round((l.amount / l.months) * 100) / 100;
  return { no: k + 1, amount: k === l.months - 1 ? Math.round((l.amount - base * (l.months - 1)) * 100) / 100 : base };
};
const EMPTY: MonthDoc = { absences: [], leaves: [], deductions: [], withdrawals: [] };

// ضغط الصورة قبل الحفظ (عشان تفضل خفيفة على Firestore)
const compressImage = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onerror = () => reject(new Error('تعذّر قراءة الصورة'));
  fr.onload = () => {
    const img = new Image();
    img.onerror = () => reject(new Error('الملف مش صورة صالحة'));
    img.onload = () => {
      const tryEnc = (maxSide: number, q: number) => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const ctx = c.getContext('2d'); if (!ctx) throw new Error('canvas');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', q);
      };
      try {
        let out = tryEnc(1200, 0.72);
        if (out.length > 420000) out = tryEnc(1000, 0.6);
        if (out.length > 420000) out = tryEnc(800, 0.5);
        resolve(out);
      } catch (e: any) { reject(new Error('تعذّر معالجة الصورة')); }
    };
    img.src = String(fr.result);
  };
  fr.readAsDataURL(file);
});

export const EmployeeSheet: React.FC<{ emp: any; canEdit: boolean; canDocs: boolean }> = ({ emp, canEdit, canDocs }) => {
  const key = String(emp.uid || emp.code);
  const salary = Number(emp.salary) || 0;
  const dayRate = salary / DAYS_IN_MONTH_FOR_RATE;

  // ---------- صور البطاقة ----------
  const [files, setFiles] = useState<{ front?: string; back?: string }>({});
  const [filesBusy, setFilesBusy] = useState('');
  const [filesErr, setFilesErr] = useState('');
  const [zoom, setZoom] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<'front' | 'back' | null>(null);
  const frontRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setFiles({}); setFilesErr(''); setConfirmDel(null);
    if (!canDocs) return;
    const un = onSnapshot(doc(db, 'employeeFiles', key), (s: any) => { const d = s.exists() ? s.data() : {}; setFiles({ front: d.front, back: d.back }); }, () => {});
    return () => un();
  }, [key, canDocs]);

  const saveFiles = async (next: { front?: string; back?: string }) => {
    await setDoc(doc(db, 'employeeFiles', key), { front: next.front || '', back: next.back || '', updatedAt: Date.now() });
    setFiles(next);
  };
  const pickFile = async (side: 'front' | 'back', f?: File | null) => {
    if (!f || !canEdit) return;
    setFilesBusy(side); setFilesErr('');
    try { const data = await compressImage(f); await saveFiles({ ...files, [side]: data }); }
    catch (e: any) { setFilesErr(e?.message || 'تعذّر حفظ الصورة'); }
    finally { setFilesBusy(''); }
  };
  const delFile = async (side: 'front' | 'back') => {
    setFilesBusy(side); setFilesErr('');
    try { await saveFiles({ ...files, [side]: '' }); } catch { setFilesErr('تعذّر الحذف'); }
    finally { setFilesBusy(''); setConfirmDel(null); }
  };

  const idBox = (side: 'front' | 'back', label: string, inputRef: React.RefObject<HTMLInputElement>) => {
    const src = files[side];
    return (
      <div className="flex-1 min-w-[180px]">
        <p className="text-xs font-bold text-gray-600 mb-1">{label}</p>
        <div className="border-2 border-dashed border-gray-200 rounded-xl bg-gray-50 h-36 flex items-center justify-center overflow-hidden relative">
          {src ? (
            <img src={src} alt={label} className="w-full h-full object-contain cursor-zoom-in" onClick={() => setZoom(src)} />
          ) : (
            <span className="text-xs text-gray-400">{filesBusy === side ? 'جاري الحفظ...' : 'لا توجد صورة'}</span>
          )}
        </div>
        <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={e => { pickFile(side, e.target.files?.[0]); e.target.value = ''; }} />
        <div className="flex gap-1.5 mt-1.5 flex-wrap">
          {canEdit && (
            <button type="button" disabled={!!filesBusy} onClick={() => inputRef.current?.click()} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50">
              <Camera size={13} /> {src ? 'تغيير' : 'إضافة صورة'}
            </button>
          )}
          {src && <a href={src} download={`${emp.code}_${side === 'front' ? 'front' : 'back'}.jpg`} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"><Download size={13} /> تنزيل</a>}
          {src && canEdit && (confirmDel === side ? (
            <span className="flex items-center gap-1 text-xs bg-red-50 border border-red-200 rounded-lg px-2 py-1">
              <button type="button" onClick={() => delFile(side)} className="font-bold text-red-600">تأكيد الحذف</button>
              <button type="button" onClick={() => setConfirmDel(null)} className="text-gray-500">إلغاء</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmDel(side)} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg text-red-500 hover:bg-red-50"><Trash2 size={13} /> حذف</button>
          ))}
        </div>
      </div>
    );
  };

  // ---------- شيت الشهر ----------
  const [month, setMonth] = useState(() => currentBusinessDay().slice(0, 7));
  const [data, setData] = useState<MonthDoc>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const docId = `${key}__${month}`;

  useEffect(() => {
    setLoaded(false); setData(EMPTY); setErr('');
    const un = onSnapshot(doc(db, 'employeeMonths', docId), (s: any) => {
      const d: any = s.exists() ? s.data() : {};
      setData({ absences: d.absences || [], leaves: d.leaves || [], deductions: d.deductions || [], withdrawals: d.withdrawals || [] });
      setLoaded(true);
    }, () => { setLoaded(true); });
    return () => un();
  }, [docId]);

  const persist = async (next: MonthDoc) => {
    if (!canEdit) return;
    setErr('');
    const prev = data;
    setData(next);
    try { await setDoc(doc(db, 'employeeMonths', docId), { key, code: emp.code, month, ...next, updatedAt: Date.now() }); }
    catch { setData(prev); setErr('تعذّر الحفظ، حاول تاني.'); }
  };

  const defDate = () => { const t = currentBusinessDay(); return t.slice(0, 7) === month ? t : `${month}-01`; };
  const [kind, setKind] = useState<'abs' | 'leave' | 'ded' | 'wd' | null>(null);
  const [fDate, setFDate] = useState('');
  const [fDays, setFDays] = useState('1');
  const [fAmount, setFAmount] = useState('');
  const [fNote, setFNote] = useState('');
  const [fPaid, setFPaid] = useState(true);
  const openForm = (k: 'abs' | 'leave' | 'ded' | 'wd') => { setKind(k); setFDate(defDate()); setFDays('1'); setFAmount(''); setFNote(''); setFPaid(true); };
  const submitForm = async () => {
    if (!kind) return;
    const date = fDate || defDate();
    const note = fNote.trim();
    if (kind === 'abs' || kind === 'leave') {
      const days = Number(fDays);
      if (!(days > 0)) { setErr('اكتب عدد الأيام.'); return; }
      if (kind === 'abs') await persist({ ...data, absences: [...data.absences, { id: uidOf(), date, days, ...(note ? { note } : {}) }] });
      else await persist({ ...data, leaves: [...data.leaves, { id: uidOf(), date, days, paid: fPaid, ...(note ? { note } : {}) }] });
    } else {
      const amount = parseNumberFromCommas(fAmount);
      if (!(amount > 0)) { setErr('اكتب المبلغ.'); return; }
      const row = { id: uidOf(), date, amount, ...(note ? { note } : {}) };
      if (kind === 'ded') await persist({ ...data, deductions: [...data.deductions, row] });
      else await persist({ ...data, withdrawals: [...data.withdrawals, row] });
    }
    setKind(null);
  };
  const remove = (list: keyof MonthDoc, id: string) => persist({ ...data, [list]: (data[list] as any[]).filter(r => r.id !== id) } as MonthDoc);

  // ---------- السلف (أقساط بتتخصم تلقائي كل شهر) ----------
  const [loans, setLoans] = useState<Loan[]>([]);
  useEffect(() => {
    setLoans([]);
    const un = onSnapshot(doc(db, 'employeeLoans', key), (s: any) => { const d: any = s.exists() ? s.data() : {}; setLoans(Array.isArray(d.loans) ? d.loans : []); }, () => {});
    return () => un();
  }, [key]);
  const saveLoans = async (next: Loan[]) => {
    if (!canEdit) return;
    setErr('');
    const prev = loans; setLoans(next);
    try { await setDoc(doc(db, 'employeeLoans', key), { key, code: emp.code, loans: next, updatedAt: Date.now() }); }
    catch { setLoans(prev); setErr('تعذّر حفظ السلفة، حاول تاني.'); }
  };
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [lDate, setLDate] = useState('');
  const [lAmount, setLAmount] = useState('');
  const [lMonths, setLMonths] = useState('3');
  const [lStart, setLStart] = useState('');
  const [lNote, setLNote] = useState('');
  const [lLink, setLLink] = useState('');
  const linkedIds = useMemo(() => new Set(loans.map(l => l.linkedId).filter(Boolean) as string[]), [loans]);
  const histId = (h: any) => String(h.id || h.paymentId || h.transferId || '');
  const linkable = useMemo(() => (emp.history || []).filter((h: any) => Number(h.amount) > 0 && histId(h) && !linkedIds.has(histId(h))).slice(-15).reverse(), [emp.history, linkedIds]);
  const openLoanForm = () => { const d = currentBusinessDay(); setLDate(d); setLAmount(''); setLMonths('3'); setLStart(shiftMonth(d.slice(0, 7), 1)); setLNote(''); setLLink(''); setShowLoanForm(true); };
  const pickLink = (id: string) => {
    setLLink(id);
    const h: any = (emp.history || []).find((x: any) => histId(x) === id);
    if (h) { setLAmount(formatWithCommas(Number(h.amount))); const d = String(businessKey(h)); setLDate(d); setLStart(shiftMonth(d.slice(0, 7), 1)); }
  };
  const submitLoan = async () => {
    const amount = parseNumberFromCommas(lAmount); const months = Math.floor(Number(lMonths));
    if (!(amount > 0)) { setErr('اكتب مبلغ السلفة.'); return; }
    if (!(months >= 1 && months <= 60)) { setErr('اكتب مدة السلفة بالشهور (1 إلى 60).'); return; }
    if (!/^\d{4}-\d{2}$/.test(lStart)) { setErr('اختار الشهر اللي يبدأ منه الخصم.'); return; }
    await saveLoans([...loans, { id: uidOf(), date: lDate || currentBusinessDay(), amount, months, start: lStart, ...(lNote.trim() ? { note: lNote.trim() } : {}), ...(lLink ? { linkedId: lLink } : {}) }]);
    setShowLoanForm(false);
  };
  const dueLoans = loans.map(l => ({ l, inst: installmentOf(l, month) })).filter(x => x.inst) as { l: Loan; inst: { no: number; amount: number } }[];
  const loanAmt = dueLoans.reduce((s, x) => s + x.inst.amount, 0);
  const paidSoFar = (l: Loan) => { let s = 0; for (let i = 0; i < l.months; i++) { const m = shiftMonth(l.start, i); if (monthIdx(m) <= monthIdx(month)) s += installmentOf(l, m)!.amount; } return Math.round(s * 100) / 100; };

  // مسحوبات تلقائية من كشف حساب الموظف (التحويلات) — قراءة فقط
  const autoWd = useMemo(() => (emp.history || []).filter((h: any) => Number(h.amount) !== 0 && String(businessKey(h)).slice(0, 7) === month && !linkedIds.has(histId(h))), [emp.history, month, linkedIds]);
  const autoTotal = autoWd.reduce((s: number, h: any) => s + (Number(h.amount) || 0), 0);

  const absDays = data.absences.reduce((s, r) => s + (Number(r.days) || 0), 0);
  const unpaidLeaveDays = data.leaves.filter(l => !l.paid).reduce((s, r) => s + (Number(r.days) || 0), 0);
  const paidLeaveDays = data.leaves.filter(l => l.paid).reduce((s, r) => s + (Number(r.days) || 0), 0);
  const absAmt = Math.round(absDays * dayRate);
  const unpaidAmt = Math.round(unpaidLeaveDays * dayRate);
  const dedAmt = data.deductions.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const manualWd = data.withdrawals.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const wdTotal = autoTotal + manualWd;
  const net = salary - absAmt - unpaidAmt - dedAmt - loanAmt - wdTotal;
  const earned = salary - absAmt - unpaidAmt - dedAmt - loanAmt; // المستحق بعد الخصومات والأقساط قبل المسحوبات

  const kindTitle = { abs: 'تسجيل غياب', leave: 'تسجيل أجازة', ded: 'تسجيل خصم', wd: 'تسجيل مسحوب يدوي' } as const;
  const Sec: React.FC<{ title: string; icon: React.ReactNode; tone: string; k: 'abs' | 'leave' | 'ded' | 'wd'; children: React.ReactNode; total?: string }> = ({ title, icon, tone, k, children, total }) => (
    <div className={`rounded-xl border ${tone} overflow-hidden`}>
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white/60">
        <h5 className="font-bold text-sm flex items-center gap-1.5">{icon} {title}</h5>
        <div className="flex items-center gap-2">
          {total && <span className="text-xs font-black font-mono" dir="ltr">{total}</span>}
          {canEdit && <button type="button" onClick={() => openForm(k)} className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-lg bg-white border hover:bg-gray-50"><Plus size={13} /> إضافة</button>}
        </div>
      </div>
      <div className="px-3 pb-2 text-sm divide-y divide-black/5">{children}</div>
    </div>
  );
  const Row: React.FC<{ left: React.ReactNode; right?: React.ReactNode; onDel?: () => void; tag?: string }> = ({ left, right, onDel, tag }) => (
    <div className="flex items-center justify-between gap-2 py-1.5">
      <div className="min-w-0">{left}{tag && <span className="mr-2 text-[10px] font-bold bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{tag}</span>}</div>
      <div className="flex items-center gap-2 shrink-0">{right}{onDel && canEdit && <button type="button" onClick={onDel} className="text-red-400 hover:text-red-600 p-1" title="حذف"><Trash2 size={14} /></button>}</div>
    </div>
  );
  const none = <p className="py-2 text-xs text-gray-400">لا يوجد</p>;

  return (
    <div className="space-y-5">
      {/* صور البطاقة */}
      {canDocs && (
        <div className="rounded-xl border border-gray-200 p-4">
          <h4 className="font-bold text-gray-700 flex items-center gap-2 mb-3"><CreditCard size={18} /> صورة البطاقة (وش وظهر)</h4>
          <div className="flex gap-4 flex-wrap">
            {idBox('front', 'وش البطاقة', frontRef)}
            {idBox('back', 'ظهر البطاقة', backRef)}
          </div>
          {filesErr && <p className="text-xs text-red-600 mt-2">{filesErr}</p>}
        </div>
      )}

      {/* شيت الشهر */}
      <div className="rounded-xl border border-gray-200 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold text-gray-700">مرتب الشهر</h4>
          <div className="flex items-center gap-1 bg-gray-50 border rounded-lg px-1 py-0.5">
            <button type="button" onClick={() => setMonth(m => shiftMonth(m, -1))} className="p-1.5 hover:bg-white rounded" title="الشهر اللي قبله"><ChevronRight size={16} /></button>
            <span className="font-bold text-sm min-w-[110px] text-center">{monthLabel(month)}</span>
            <button type="button" onClick={() => setMonth(m => shiftMonth(m, 1))} className="p-1.5 hover:bg-white rounded" title="الشهر اللي بعده"><ChevronLeft size={16} /></button>
          </div>
        </div>

        {salary <= 0 && <p className="text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-2">الراتب الشهري للموظف ده مش مكتوب (0). عدّله من «تعديل» عشان الخصومات تتحسب.</p>}

        {/* الملخص */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-center">
          <div className="bg-blue-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">الراتب الشهري</p><p className="font-black text-blue-800 font-mono" dir="ltr">{fmt(salary)}</p></div>
          <div className="bg-gray-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">قيمة اليوم (÷ {DAYS_IN_MONTH_FOR_RATE})</p><p className="font-black text-gray-800 font-mono" dir="ltr">{fmt(dayRate)}</p></div>
          <div className="bg-red-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">إجمالي الخصم (غياب + خصومات + أقساط)</p><p className="font-black text-red-700 font-mono" dir="ltr">{fmt(absAmt + unpaidAmt + dedAmt + loanAmt)}</p></div>
          <div className="bg-amber-50 rounded-lg p-2"><p className="text-[11px] text-gray-500">إجمالي المسحوب</p><p className="font-black text-amber-700 font-mono" dir="ltr">{fmt(wdTotal)}</p></div>
        </div>

        {kind && (
          <div className="rounded-xl border-2 border-brand-200 bg-brand-50/50 p-3 space-y-2">
            <div className="flex items-center justify-between"><h5 className="font-bold text-sm text-brand-800">{kindTitle[kind]}</h5><button type="button" onClick={() => setKind(null)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button></div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
              <div><label className="block text-[11px] text-gray-500 mb-0.5">التاريخ</label><input type="date" value={fDate} onChange={e => setFDate(e.target.value)} className="w-full p-2 border rounded-lg text-sm bg-white" /></div>
              {(kind === 'abs' || kind === 'leave') ? (
                <div><label className="block text-[11px] text-gray-500 mb-0.5">عدد الأيام (ينفع 0.5)</label><input type="number" min="0.5" step="0.5" value={fDays} onChange={e => setFDays(e.target.value)} className="w-full p-2 border rounded-lg text-sm bg-white font-mono" dir="ltr" /></div>
              ) : (
                <div><label className="block text-[11px] text-gray-500 mb-0.5">المبلغ (ج.م)</label><input type="text" dir="ltr" placeholder="0" value={fAmount} onChange={e => handleNumericChangeWithCommas(e.target.value, setFAmount)} className="w-full p-2 border rounded-lg text-sm bg-white font-mono font-bold text-center" /></div>
              )}
              {kind === 'leave' && (
                <div><label className="block text-[11px] text-gray-500 mb-0.5">نوع الأجازة</label>
                  <select value={fPaid ? 'P' : 'U'} onChange={e => setFPaid(e.target.value === 'P')} className="w-full p-2 border rounded-lg text-sm bg-white"><option value="P">بمرتب (مش بتتخصم)</option><option value="U">بدون مرتب (بتتخصم)</option></select></div>
              )}
              <div className={kind === 'leave' ? 'col-span-2 md:col-span-4' : 'col-span-2'}><label className="block text-[11px] text-gray-500 mb-0.5">ملاحظة (اختياري)</label><input type="text" value={fNote} onChange={e => setFNote(e.target.value)} className="w-full p-2 border rounded-lg text-sm bg-white" placeholder="السبب / تفاصيل" /></div>
            </div>
            {(kind === 'abs' || kind === 'leave') && (kind === 'abs' || !fPaid) && Number(fDays) > 0 && <p className="text-xs text-red-600">هيتخصم: {fmt(Math.round(Number(fDays) * dayRate))} ج.م</p>}
            <div className="flex gap-2"><button type="button" onClick={submitForm} className="px-4 py-1.5 rounded-lg bg-brand-600 text-white text-sm font-bold hover:bg-brand-700">حفظ</button><button type="button" onClick={() => setKind(null)} className="px-4 py-1.5 rounded-lg border bg-white text-sm text-gray-600">إلغاء</button></div>
          </div>
        )}
        {err && <p className="text-xs text-red-600">{err}</p>}
        {!loaded && <p className="text-xs text-gray-400">جاري التحميل...</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Sec title="الغياب" icon={<CalendarX size={15} className="text-red-500" />} tone="border-red-200 bg-red-50/40" k="abs" total={absDays ? `${absDays} يوم = −${fmt(absAmt)}` : undefined}>
            {data.absences.length === 0 ? none : data.absences.map(r => <Row key={r.id} left={<span><b className="font-mono">{r.date}</b> <span className="text-gray-500">{r.note}</span></span>} right={<span className="font-bold text-red-600 font-mono" dir="ltr">{r.days} يوم · −{fmt(Math.round(r.days * dayRate))}</span>} onDel={() => remove('absences', r.id)} />)}
          </Sec>
          <Sec title="الأجازات" icon={<Palmtree size={15} className="text-emerald-600" />} tone="border-emerald-200 bg-emerald-50/40" k="leave" total={(paidLeaveDays || unpaidLeaveDays) ? `بمرتب ${paidLeaveDays} · بدون ${unpaidLeaveDays}` : undefined}>
            {data.leaves.length === 0 ? none : data.leaves.map(r => <Row key={r.id} left={<span><b className="font-mono">{r.date}</b> <span className="text-gray-500">{r.note}</span></span>} tag={r.paid ? 'بمرتب' : 'بدون مرتب'} right={<span className={`font-bold font-mono ${r.paid ? 'text-emerald-700' : 'text-red-600'}`} dir="ltr">{r.days} يوم{r.paid ? '' : ` · −${fmt(Math.round(r.days * dayRate))}`}</span>} onDel={() => remove('leaves', r.id)} />)}
          </Sec>
          <Sec title="الخصومات" icon={<MinusCircle size={15} className="text-orange-600" />} tone="border-orange-200 bg-orange-50/40" k="ded" total={dedAmt ? `−${fmt(dedAmt)}` : undefined}>
            {data.deductions.length === 0 ? none : data.deductions.map(r => <Row key={r.id} left={<span><b className="font-mono">{r.date}</b> <span className="text-gray-500">{r.note}</span></span>} right={<span className="font-bold text-orange-700 font-mono" dir="ltr">−{fmt(r.amount)}</span>} onDel={() => remove('deductions', r.id)} />)}
          </Sec>
          <Sec title="المسحوبات" icon={<Banknote size={15} className="text-amber-600" />} tone="border-amber-200 bg-amber-50/40" k="wd" total={wdTotal ? fmt(wdTotal) : undefined}>
            {autoWd.length === 0 && data.withdrawals.length === 0 ? none : (<>
              {autoWd.map((h: any, i: number) => <Row key={`a${i}`} tag="من التحويلات" left={<span><b className="font-mono">{String(h.date).slice(0, 10)}</b> <span className="text-gray-500">{h.description}</span></span>} right={<span className={`font-bold font-mono ${h.amount > 0 ? 'text-amber-700' : 'text-green-700'}`} dir="ltr">{h.amount > 0 ? '' : '−'}{fmt(Math.abs(h.amount))}</span>} />)}
              {data.withdrawals.map(r => <Row key={r.id} tag="يدوي" left={<span><b className="font-mono">{r.date}</b> <span className="text-gray-500">{r.note}</span></span>} right={<span className="font-bold text-amber-700 font-mono" dir="ltr">{fmt(r.amount)}</span>} onDel={() => remove('withdrawals', r.id)} />)}
            </>)}
          </Sec>
        </div>

        {/* السلف */}
        <div className="rounded-xl border border-violet-200 bg-violet-50/40 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white/60">
            <h5 className="font-bold text-sm flex items-center gap-1.5"><HandCoins size={15} className="text-violet-600" /> السلف (بتتخصم أقساط كل شهر تلقائي)</h5>
            <div className="flex items-center gap-2">
              {loanAmt > 0 && <span className="text-xs font-black font-mono" dir="ltr">قسط الشهر: −{fmt(loanAmt)}</span>}
              {canEdit && <button type="button" onClick={openLoanForm} className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-lg bg-white border hover:bg-gray-50"><Plus size={13} /> سلفة جديدة</button>}
            </div>
          </div>
          {showLoanForm && (
            <div className="mx-3 mb-2 rounded-xl border-2 border-violet-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between"><h5 className="font-bold text-sm text-violet-800">تسجيل سلفة</h5><button type="button" onClick={() => setShowLoanForm(false)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button></div>
              {linkable.length > 0 && (
                <div><label className="block text-[11px] text-gray-500 mb-0.5">ربطها بصرف اتسجل في التحويلات (اختياري — عشان ما تتحسبش مرتين: مسحوب وقسط)</label>
                  <select value={lLink} onChange={e => e.target.value ? pickLink(e.target.value) : setLLink('')} className="w-full p-2 border rounded-lg text-sm bg-white">
                    <option value="">من غير ربط (سلفة اتدفعت بره)</option>
                    {linkable.map((h: any) => <option key={histId(h)} value={histId(h)}>{String(h.date).slice(0, 10)} · {h.description} · {fmt(Number(h.amount))}</option>)}
                  </select></div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
                <div><label className="block text-[11px] text-gray-500 mb-0.5">مبلغ السلفة (ج.م)</label><input type="text" dir="ltr" placeholder="0" value={lAmount} onChange={e => handleNumericChangeWithCommas(e.target.value, setLAmount)} className="w-full p-2 border rounded-lg text-sm bg-white font-mono font-bold text-center" /></div>
                <div><label className="block text-[11px] text-gray-500 mb-0.5">المدة (شهور)</label><input type="number" min="1" max="60" step="1" value={lMonths} onChange={e => setLMonths(e.target.value)} className="w-full p-2 border rounded-lg text-sm bg-white font-mono" dir="ltr" /></div>
                <div><label className="block text-[11px] text-gray-500 mb-0.5">يبدأ الخصم من شهر</label><input type="month" value={lStart} onChange={e => setLStart(e.target.value)} className="w-full p-2 border rounded-lg text-sm bg-white" /></div>
                <div><label className="block text-[11px] text-gray-500 mb-0.5">تاريخ السلفة</label><input type="date" value={lDate} onChange={e => setLDate(e.target.value)} className="w-full p-2 border rounded-lg text-sm bg-white" /></div>
                <div className="col-span-2 md:col-span-4"><label className="block text-[11px] text-gray-500 mb-0.5">ملاحظة (اختياري)</label><input type="text" value={lNote} onChange={e => setLNote(e.target.value)} className="w-full p-2 border rounded-lg text-sm bg-white" placeholder="سبب السلفة" /></div>
              </div>
              {parseNumberFromCommas(lAmount) > 0 && Number(lMonths) >= 1 && <p className="text-xs text-violet-700">القسط الشهري: {fmt(parseNumberFromCommas(lAmount) / Math.floor(Number(lMonths)))} ج.م × {Math.floor(Number(lMonths))} شهر</p>}
              <div className="flex gap-2"><button type="button" onClick={submitLoan} className="px-4 py-1.5 rounded-lg bg-violet-600 text-white text-sm font-bold hover:bg-violet-700">حفظ السلفة</button><button type="button" onClick={() => setShowLoanForm(false)} className="px-4 py-1.5 rounded-lg border bg-white text-sm text-gray-600">إلغاء</button></div>
            </div>
          )}
          <div className="px-3 pb-2 text-sm divide-y divide-black/5">
            {loans.length === 0 ? <p className="py-2 text-xs text-gray-400">مفيش سلف مسجلة</p> : loans.map(l => {
              const inst = installmentOf(l, month); const paid = paidSoFar(l); const left = Math.round((l.amount - paid) * 100) / 100;
              const endM = shiftMonth(l.start, l.months - 1);
              return (
                <div key={l.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="font-bold text-gray-800">سلفة {fmt(l.amount)} ج.م <span className="text-xs font-normal text-gray-500">· {l.date}{l.note ? ` · ${l.note}` : ''}</span>{l.linkedId && <span className="mr-2 text-[10px] font-bold bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">مربوطة بتحويل</span>}</p>
                    <p className="text-[11px] text-gray-500">{l.months} شهر · من {monthLabel(l.start)} لحد {monthLabel(endM)} · القسط {fmt(l.amount / l.months)}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-left">
                    <div>
                      {inst ? <p className="text-xs font-bold text-violet-700">قسط {inst.no} من {l.months}: −{fmt(inst.amount)}</p> : <p className="text-xs text-gray-400">{monthIdx(month) < monthIdx(l.start) ? 'لسه ما بدأتش' : 'خلصت'}</p>}
                      <p className={`text-[11px] font-bold ${left <= 0 ? 'text-emerald-600' : 'text-gray-500'}`}>{left <= 0 ? 'اتسددت بالكامل' : `الباقي بعد الشهر ده: ${fmt(left)}`}</p>
                    </div>
                    {canEdit && <button type="button" onClick={() => saveLoans(loans.filter(x => x.id !== l.id))} className="text-red-400 hover:text-red-600 p-1" title="حذف السلفة"><Trash2 size={14} /></button>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* الحساب النهائي */}
        <div className="rounded-xl bg-gray-900 text-white p-4 text-sm space-y-1.5">
          <div className="flex justify-between"><span className="text-gray-300">الراتب الشهري</span><span className="font-mono" dir="ltr">{fmt(salary)}</span></div>
          <div className="flex justify-between text-red-300"><span>غياب ({absDays} يوم)</span><span className="font-mono" dir="ltr">−{fmt(absAmt)}</span></div>
          <div className="flex justify-between text-red-300"><span>أجازات بدون مرتب ({unpaidLeaveDays} يوم)</span><span className="font-mono" dir="ltr">−{fmt(unpaidAmt)}</span></div>
          <div className="flex justify-between text-orange-300"><span>خصومات</span><span className="font-mono" dir="ltr">−{fmt(dedAmt)}</span></div>
          <div className="flex justify-between text-orange-300"><span>أقساط السلف ({dueLoans.length})</span><span className="font-mono" dir="ltr">−{fmt(loanAmt)}</span></div>
          <div className="flex justify-between border-t border-white/20 pt-1.5"><span className="text-gray-300">المستحق بعد الخصم</span><span className="font-mono font-bold" dir="ltr">{fmt(earned)}</span></div>
          <div className="flex justify-between text-amber-300"><span>المسحوب (تحويلات {fmt(autoTotal)} + يدوي {fmt(manualWd)})</span><span className="font-mono" dir="ltr">−{fmt(wdTotal)}</span></div>
          <div className="flex justify-between items-center border-t border-white/30 pt-2 text-base"><span className="font-black">{net >= 0 ? 'المتبقي له من المرتب' : 'زيادة مسحوبة عن المرتب (عليه)'}</span><span className={`font-black font-mono text-xl ${net >= 0 ? 'text-emerald-300' : 'text-red-300'}`} dir="ltr">{fmt(Math.abs(net))} ج.م</span></div>
          <p className="text-[11px] text-gray-400 pt-1">ده شيت مرتب شهري منفصل: مبيغيّرش رصيد الموظف ولا الخزنة.</p>
        </div>
      </div>

      {zoom && (
        <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4" onClick={() => setZoom(null)}>
          <img src={zoom} alt="" className="max-w-full max-h-full object-contain rounded-lg" />
          <button type="button" className="absolute top-4 left-4 bg-white/90 rounded-full p-2" onClick={() => setZoom(null)}><X size={20} /></button>
        </div>
      )}
    </div>
  );
};
