import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit as qLimit, orderBy, query, where } from 'firebase/firestore';
import {
  Sparkles, Phone, MessageCircle, Check, Clock, HandCoins, ChevronDown, ChevronUp, Users, TrendingDown, Package,
  Wallet, Settings2, RefreshCw, UserX, EyeOff, Eye, Activity, AlertTriangle, PhoneCall
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { db } from '../firebaseConfig';
import { AUDIT_COLLECTION } from '../utils/auditLog';
import { canDo } from '../utils/permissions';
import {
  analyze, computeUsage, dayLabel, todayNum, DEFAULT_SETTINGS, AssistantSettings, BranchScope,
  LapsedItem, DebtItem, DeclineItem, ProductAlert, AuditLite
} from '../utils/assistantEngine';
import { AssistantNote, watchNotes, saveNote, removeNote } from '../utils/assistantNotes';

const SETTINGS_KEY = 'assistant_settings_v1';
const fmt = (n: number) => Math.round(n || 0).toLocaleString('en-US');
const branchName = (b: string) => (b === 'NOZHA' ? 'النزهة' : 'المرج');
const addDays = (n: number) => dayLabel(todayNum() + n);

const waLink = (phone: string | undefined, msg: string) => {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '2' + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(msg)}`;
};

const loadSettings = (): AssistantSettings => {
  try { return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}) }; } catch { return DEFAULT_SETTINGS; }
};

type Tab = 'today' | 'usage';

export const Assistant: React.FC = () => {
  const { customers, invoices, treasury, products, suppliers, employees, purchases, users, currentUser, customerBalanceOf } = useERP() as any;
  const fixedBranch: BranchScope | '' = (currentUser?.allowedBranch as any) || '';
  const [branch, setBranch] = useState<BranchScope>(fixedBranch || 'ALL');
  const [tab, setTab] = useState<Tab>('today');
  const [settings, setSettings] = useState<AssistantSettings>(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [notes, setNotes] = useState<Record<string, AssistantNote>>({});
  const [showHidden, setShowHidden] = useState(false);
  const canUsage = canDo(currentUser, 'assistant.usage');

  useEffect(() => watchNotes(setNotes), []);
  useEffect(() => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ } }, [settings]);

  const today = useMemo(() => todayNum(), []);
  const todayStr = dayLabel(today);

  const result = useMemo(() => {
    try {
      return analyze({
        customers: customers || [], invoices: invoices || [], treasury: treasury || [], products: products || [],
        suppliers: suppliers || [], employees: employees || [], balanceOf: customerBalanceOf || ((c: any) => Number(c.balance) || 0),
        today, branch, settings,
      });
    } catch (e) {
      console.error('assistant analyze error', e);
      return null;
    }
  }, [customers, invoices, treasury, products, suppliers, employees, customerBalanceOf, today, branch, settings]);

  const isHidden = (key: string) => { const n = notes[key]; return !!n && n.until >= todayStr; };
  const noteOf = (key: string) => notes[key];

  const act = (key: string, status: AssistantNote['status'], days: number, extra: Partial<AssistantNote> = {}) =>
    saveNote({ key, status, until: addDays(days), by: currentUser?.fullName || currentUser?.username, at: Date.now(), ...extra });

  return (
    <div className="space-y-4 pb-10" dir="rtl">
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-brand-100 text-brand-700 p-2.5 rounded-xl"><Sparkles size={22} /></div>
            <div>
              <h2 className="text-lg md:text-xl font-black text-brand-900">المساعد الذكي</h2>
              <p className="text-xs text-gray-500">بيقرا بياناتك بس وبيقولك تعمل إيه النهارده. ما بيغيّرش أي رصيد أو فاتورة.</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {!fixedBranch && (
              <div className="flex bg-gray-100 rounded-lg p-1 text-xs font-bold">
                {(['ALL', 'MARG', 'NOZHA'] as BranchScope[]).map(b => (
                  <button key={b} onClick={() => setBranch(b)} className={`px-3 py-1.5 rounded-md transition-colors ${branch === b ? 'bg-white shadow text-brand-700' : 'text-gray-600'}`}>
                    {b === 'ALL' ? 'الكل' : branchName(b)}
                  </button>
                ))}
              </div>
            )}
            <button onClick={() => setShowSettings(s => !s)} className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border bg-white text-gray-700 hover:bg-gray-50">
              <Settings2 size={14} /> الإعدادات
            </button>
          </div>
        </div>

        {canUsage && (
          <div className="flex gap-2 mt-4 border-t pt-3">
            <button onClick={() => setTab('today')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'today' ? 'bg-brand-600 text-white' : 'bg-gray-100 text-gray-700'}`}>شغل النهارده</button>
            <button onClick={() => setTab('usage')} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 ${tab === 'usage' ? 'bg-brand-600 text-white' : 'bg-gray-100 text-gray-700'}`}><Activity size={14} /> نشاط المستخدمين</button>
          </div>
        )}

        {showSettings && (
          <div className="mt-4 border-t pt-4 grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            <Field label="العميل يعتبر منقطع لو غاب (مرة عادته)" value={settings.lapseFactor} step={0.5} onChange={v => setSettings({ ...settings, lapseFactor: Math.max(1.2, v) })} />
            <Field label="أقل عدد أيام شراء لمعرفة عادته" value={settings.minOrders} onChange={v => setSettings({ ...settings, minOrders: Math.max(2, v) })} />
            <Field label="نسبة نزول المشتريات للتنبيه %" value={settings.dropPct} onChange={v => setSettings({ ...settings, dropPct: Math.max(10, v) })} />
            <Field label="الدين يعتبر متأخر بعد (يوم)" value={settings.overdueDays} onChange={v => setSettings({ ...settings, overdueDays: Math.max(3, v) })} />
            <Field label="حد المديونية العالية (0 = تلقائي)" value={settings.highDebt} onChange={v => setSettings({ ...settings, highDebt: Math.max(0, v) })} />
            <Field label="نسبة مستحقات الموردين اللي هتسددها الأسبوع ده %" value={settings.payoutPct} onChange={v => setSettings({ ...settings, payoutPct: Math.min(100, Math.max(0, v)) })} />
            <div className="col-span-2 md:col-span-3 flex justify-between items-center">
              <span className="text-gray-400">الإعدادات بتتحفظ على الجهاز ده بس. القيم الافتراضية مناسبة لمعظم الحالات.</span>
              <button onClick={() => setSettings(DEFAULT_SETTINGS)} className="text-brand-700 font-bold hover:underline">رجوع للافتراضي</button>
            </div>
          </div>
        )}
      </div>

      {tab === 'usage' && canUsage
        ? <UsagePanel users={users || []} invoices={invoices || []} purchases={purchases || []} />
        : !result
          ? <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm font-bold">حصلت مشكلة وإحنا بنحلل البيانات. باقي البرنامج شغال عادي.</div>
          : (
            <>
              <SummaryCard r={result} branch={branch} />
              <CashSection r={result} branch={branch} />
              <Section
                icon={<HandCoins size={18} />} tone="red" title="اطلب فلوس من مين النهارده"
                subtitle={`عملاء مديونيتهم عالية أو متأخرة (حد المديونية العالية ${fmt(result.highDebtLimit)} ج.م)`}
                items={result.debts} keyOf={(d: DebtItem) => `debt_${d.code}`} isHidden={isHidden} noteOf={noteOf}
                showHidden={showHidden} setShowHidden={setShowHidden} empty="مفيش عملاء متأخرين في السداد. ممتاز."
                render={(d: DebtItem, key: string) => (
                  <ItemCard key={key} c={d} amount={`${fmt(d.debt)} ج.م`} amountTone="red"
                    chips={d.reasons}
                    detail={[
                      d.lastPayDay !== null ? `آخر دفعة: ${fmt(d.lastPayAmount)} ج.م من ${d.daysSincePay} يوم (${dayLabel(d.lastPayDay)})` : 'لا توجد دفعات مسجلة',
                      d.monthlyAvg ? `بيشتري بحوالي ${fmt(d.monthlyAvg)} ج.م في الشهر` : '',
                    ].filter(Boolean).join(' • ')}
                    msg={`أهلاً ${d.name}، بنفكرك بلطف إن على حسابك مبلغ ${fmt(d.debt)} ج.م. لو تقدر تحوّل ولو جزء منه النهارده يبقى جميل. شكراً ليك — بورصة النجار`}
                    note={noteOf(key)} onAct={(s, days, extra) => act(key, s, days, extra)} onClear={() => removeNote(key)} promise
                  />
                )}
              />
              <Section
                icon={<UserX size={18} />} tone="amber" title="عملاء بطّلوا يشتروا"
                subtitle="غابوا أكتر من عادتهم المعتادة (مقارنة بعادة كل عميل مش برقم ثابت)"
                items={result.lapsed} keyOf={(l: LapsedItem) => `lapse_${l.code}`} isHidden={isHidden} noteOf={noteOf}
                showHidden={showHidden} setShowHidden={setShowHidden} empty="كل العملاء المنتظمين بيشتروا في معادهم."
                render={(l: LapsedItem, key: string) => (
                  <ItemCard key={key} c={l} amount={`${l.daysSince} يوم`} amountTone="amber"
                    chips={[`عادته يشتري كل ${l.usualGap} يوم تقريباً`, ...(l.longGone ? ['غايب من زمان'] : []), ...(l.debt > 0 ? [`عليه ${fmt(l.debt)} ج.م`] : [])]}
                    detail={`آخر شراء: ${dayLabel(l.lastDay)} • متوسط مشترياته ${fmt(l.monthlyAvg)} ج.م في الشهر • اشترى في ${l.orders} يوم`}
                    msg={`أهلاً ${l.name}، وحشتنا! عندنا أصناف جديدة وأسعار مناسبة. تحب نجهزلك طلبك؟ — بورصة النجار`}
                    note={noteOf(key)} onAct={(s, days, extra) => act(key, s, days, extra)} onClear={() => removeNote(key)}
                  />
                )}
              />
              <Section
                icon={<TrendingDown size={18} />} tone="orange" title="عملاء مشترياتهم قلّت"
                subtitle={`آخر 30 يوم مقارنة بمتوسط الشهور اللي قبلها (نزول ${settings.dropPct}% فأكتر)`}
                items={result.declines} keyOf={(d: DeclineItem) => `drop_${d.code}`} isHidden={isHidden} noteOf={noteOf}
                showHidden={showHidden} setShowHidden={setShowHidden} empty="مفيش عملاء نزلت مشترياتهم بشكل ملحوظ."
                render={(d: DeclineItem, key: string) => (
                  <ItemCard key={key} c={d} amount={`-${d.dropPct}%`} amountTone="orange"
                    chips={[`كان ${fmt(d.prevMonthly)} ج.م في الشهر`, `آخر 30 يوم: ${fmt(d.lastMonth)} ج.م`]}
                    detail={d.debt > 0 ? `عليه ${fmt(d.debt)} ج.م` : ''}
                    msg={`أهلاً ${d.name}، لاحظنا إن طلباتك قلّت الفترة الأخيرة. في حاجة نقدر نخدمك بيها أو أسعار تحب نراجعها؟ — بورصة النجار`}
                    note={noteOf(key)} onAct={(s, days, extra) => act(key, s, days, extra)} onClear={() => removeNote(key)}
                  />
                )}
              />
              <ProductsSection items={result.products} branch={branch} />
            </>
          )}
    </div>
  );
};

// ---------------- أجزاء الصفحة ----------------

const Field: React.FC<{ label: string; value: number; step?: number; onChange: (v: number) => void }> = ({ label, value, step, onChange }) => (
  <label className="flex flex-col gap-1">
    <span className="text-gray-600 font-bold">{label}</span>
    <input type="number" step={step || 1} value={value} onChange={e => onChange(Number(e.target.value) || 0)} className="border rounded-lg px-3 py-2 text-sm font-mono" />
  </label>
);

const SummaryCard: React.FC<{ r: any; branch: BranchScope }> = ({ r, branch }) => {
  const s = r.summary;
  const lines: string[] = [];
  if (s.debtCount) lines.push(`كلّم ${s.debtCount} عميل للتحصيل (إجمالي ${fmt(s.debtTotal)} ج.م)`);
  if (s.lapsed) lines.push(`${s.lapsed} عميل بطّلوا يشتروا`);
  if (s.declines) lines.push(`${s.declines} عميل مشترياتهم قلّت`);
  if (s.products) lines.push(`${s.products} صنف يحتاج انتباه`);
  if (s.gap > 0) lines.push(`ناقصك حوالي ${fmt(s.gap)} ج.م الأسبوع ده`);
  return (
    <div className="bg-gradient-to-l from-brand-700 to-brand-500 text-white rounded-xl p-4 md:p-5 shadow">
      <div className="flex items-center gap-2 text-sm font-bold opacity-90 mb-2"><PhoneCall size={16} /> ملخص النهارده {branch !== 'ALL' ? `• ${branchName(branch)}` : ''}</div>
      {lines.length === 0
        ? <p className="font-black text-lg">كل حاجة تمام النهارده، مفيش حاجة عاجلة.</p>
        : <ul className="space-y-1 text-sm md:text-base font-bold">{lines.map((l, i) => <li key={i}>• {l}</li>)}</ul>}
    </div>
  );
};

const CashSection: React.FC<{ r: any; branch: BranchScope }> = ({ r }) => {
  const c = r.cash;
  const [open, setOpen] = useState(true);
  return (
    <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between p-4 text-right">
        <div className="flex items-center gap-2 font-black text-brand-900"><span className="text-green-700"><Wallet size={18} /></span> حسبة الفلوس للأسبوع ده <span className="text-[11px] font-normal text-gray-400">(على مستوى الشركة كلها)</span></div>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 text-sm">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Stat label="في الخزنة دلوقتي" value={c.cashNow} tone="green" sub={`المرج ${fmt(c.cashMarg)} • النزهة ${fmt(c.cashNozha)}`} />
            <Stat label="هتحتاج الأسبوع ده" value={c.need} tone="red" sub={`موردين ${fmt(c.payoutAmount)} + مرتبات ${fmt(c.salaries)} + مصروفات ${fmt(c.weeklyExpenses)}`} />
            <Stat label="إجمالي مستحقات الموردين" value={c.payables} tone="gray" sub="مش كلها هتتدفع الأسبوع ده" />
            <Stat label={c.gap > 0 ? 'الفجوة (ناقصك)' : 'الوضع'} value={c.gap} tone={c.gap > 0 ? 'red' : 'green'} sub={c.gap > 0 ? 'محتاج تحصّلها' : 'السيولة تغطي الأسبوع'} />
          </div>
          {c.topSuppliers.length > 0 && (
            <div className="text-xs text-gray-600"><span className="font-bold">أكبر مستحقات للموردين:</span> {c.topSuppliers.map((s: any) => `${s.name} (${fmt(s.owed)})`).join(' • ')}</div>
          )}
          {c.gap > 0 && c.collectFirst.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3">
              <div className="font-bold text-red-800 mb-1.5">ابدأ بالتحصيل من الناس دي لتغطية الفجوة (إجمالي ديونهم {fmt(c.collectTotal)} ج.م):</div>
              <div className="flex flex-wrap gap-2">
                {c.collectFirst.map((d: DebtItem) => <span key={d.code} className="bg-white border border-red-200 rounded-full px-3 py-1 text-xs font-bold text-red-800">{d.name} • {fmt(d.debt)}</span>)}
              </div>
            </div>
          )}
          <p className="text-[11px] text-gray-400">الحسبة تقديرية: المصروفات من متوسط آخر 4 أسابيع، ونسبة سداد الموردين من الإعدادات. مفيش تواريخ استحقاق مسجلة للموردين.</p>
        </div>
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: number; tone: 'green' | 'red' | 'gray'; sub?: string }> = ({ label, value, tone, sub }) => (
  <div className={`rounded-lg border p-3 ${tone === 'green' ? 'bg-green-50 border-green-200' : tone === 'red' ? 'bg-red-50 border-red-200' : 'bg-gray-50 border-gray-200'}`}>
    <div className="text-[11px] font-bold text-gray-600">{label}</div>
    <div className={`font-mono font-black text-lg ${tone === 'green' ? 'text-green-700' : tone === 'red' ? 'text-red-700' : 'text-gray-800'}`}>{fmt(value)}</div>
    {sub && <div className="text-[10px] text-gray-500 leading-tight">{sub}</div>}
  </div>
);

const TONES: Record<string, string> = {
  red: 'text-red-700 bg-red-50', amber: 'text-amber-700 bg-amber-50', orange: 'text-orange-700 bg-orange-50', blue: 'text-blue-700 bg-blue-50',
};

interface SectionProps<T> {
  icon: React.ReactNode; tone: string; title: string; subtitle: string; items: T[]; empty: string;
  keyOf: (x: T) => string; isHidden: (k: string) => boolean; noteOf: (k: string) => AssistantNote | undefined;
  showHidden: boolean; setShowHidden: (b: boolean) => void; render: (x: T, key: string) => React.ReactNode;
}
function Section<T>(p: SectionProps<T>) {
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const visible = p.items.filter(x => !p.isHidden(p.keyOf(x)));
  const hidden = p.items.filter(x => p.isHidden(p.keyOf(x)));
  const list = (p.showHidden ? [...visible, ...hidden] : visible);
  const shown = all ? list : list.slice(0, 8);
  return (
    <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-2 p-4 text-right">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`p-1.5 rounded-lg ${TONES[p.tone]}`}>{p.icon}</span>
          <div className="min-w-0">
            <div className="font-black text-brand-900 flex items-center gap-2">{p.title} <span className={`text-xs px-2 py-0.5 rounded-full font-mono ${TONES[p.tone]}`}>{visible.length}</span></div>
            <div className="text-[11px] text-gray-500 truncate">{p.subtitle}</div>
          </div>
        </div>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-2">
          {list.length === 0 && <div className="text-center text-sm text-gray-400 py-4 font-bold">{p.empty}</div>}
          {shown.map(x => p.render(x, p.keyOf(x)))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {list.length > 8 && <button onClick={() => setAll(a => !a)} className="text-xs font-bold text-brand-700 hover:underline">{all ? 'عرض أقل' : `عرض الكل (${list.length})`}</button>}
            {hidden.length > 0 && (
              <button onClick={() => p.setShowHidden(!p.showHidden)} className="text-xs font-bold text-gray-500 hover:text-gray-700 flex items-center gap-1">
                {p.showHidden ? <EyeOff size={13} /> : <Eye size={13} />} {p.showHidden ? 'إخفاء المؤجلين' : `عرض المؤجلين (${hidden.length})`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface CardProps {
  c: { code: string; name: string; phone?: string; branchId: string; area?: string };
  amount: string; amountTone: string; chips: string[]; detail: string; msg: string;
  note?: AssistantNote; promise?: boolean;
  onAct: (status: AssistantNote['status'], days: number, extra?: Partial<AssistantNote>) => void; onClear: () => void;
}
const ItemCard: React.FC<CardProps> = ({ c, amount, amountTone, chips, detail, msg, note, promise, onAct, onClear }) => {
  const [promiseOpen, setPromiseOpen] = useState(false);
  const [pDate, setPDate] = useState(addDays(3));
  const [pAmount, setPAmount] = useState('');
  const todayStr = dayLabel(todayNum());
  const active = !!note && note.until >= todayStr;
  const expiredPromise = !!note && note.status === 'promise' && note.until < todayStr;
  const wa = waLink(c.phone, msg);
  return (
    <div className={`border rounded-xl p-3 flex flex-col gap-2 ${active ? 'bg-gray-50 opacity-70' : 'bg-white'} ${expiredPromise ? 'border-red-300' : 'border-gray-200'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-black text-gray-900 truncate">{c.name} <span className="text-[11px] text-gray-400 font-mono font-normal">{c.code}</span></div>
          <div className="text-[11px] text-gray-500 flex flex-wrap gap-1.5 items-center">
            <span className={`px-1.5 py-0.5 rounded border ${c.branchId === 'NOZHA' ? 'bg-purple-50 border-purple-200 text-purple-800' : 'bg-blue-50 border-blue-200 text-blue-800'}`}>{branchName(c.branchId)}</span>
            {c.area && <span>{c.area}</span>}
            {c.phone && <span className="font-mono" dir="ltr">{c.phone}</span>}
          </div>
        </div>
        <div className={`shrink-0 font-mono font-black text-base px-2 py-1 rounded-lg ${TONES[amountTone]}`}>{amount}</div>
      </div>
      <div className="flex flex-wrap gap-1.5">{chips.map((x, i) => <span key={i} className="text-[11px] bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full font-bold">{x}</span>)}</div>
      {detail && <div className="text-xs text-gray-600 leading-relaxed">{detail}</div>}
      {expiredPromise && <div className="text-xs font-bold text-red-700 bg-red-50 rounded-lg px-2 py-1">وعد بالدفع يوم {note!.until}{note!.amount ? ` (${fmt(note!.amount)} ج.م)` : ''} ولسه ما دفعش. كلمه تاني.</div>}
      {active && note && (
        <div className="text-xs text-gray-600 flex items-center justify-between gap-2">
          <span>{note.status === 'promise' ? `وعد بالدفع يوم ${note.until}${note.amount ? ` (${fmt(note.amount)} ج.م)` : ''}` : note.status === 'called' ? `تم الاتصال، هيرجع يظهر يوم ${note.until}` : `مؤجل لحد ${note.until}`}{note.by ? ` • ${note.by}` : ''}</span>
          <button onClick={onClear} className="text-brand-700 font-bold hover:underline shrink-0">إلغاء التأجيل</button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200"><Phone size={13} /> اتصال</a>}
        {wa && <a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-green-50 text-green-700 border border-green-200"><MessageCircle size={13} /> واتساب</a>}
        <button onClick={() => onAct('called', 2)} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 border"><Check size={13} /> تم الاتصال</button>
        <button onClick={() => onAct('snooze', 1)} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 border"><Clock size={13} /> بكرة</button>
        <button onClick={() => onAct('snooze', 7)} className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 border">أسبوع</button>
        {promise && <button onClick={() => setPromiseOpen(o => !o)} className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200"><HandCoins size={13} /> وعد بالدفع</button>}
      </div>
      {promiseOpen && (
        <div className="flex flex-wrap items-end gap-2 bg-amber-50 border border-amber-200 rounded-lg p-2">
          <label className="text-[11px] font-bold text-gray-600 flex flex-col gap-0.5">يوم<input type="date" value={pDate} onChange={e => setPDate(e.target.value)} className="border rounded px-2 py-1 text-xs bg-white" /></label>
          <label className="text-[11px] font-bold text-gray-600 flex flex-col gap-0.5">المبلغ (اختياري)<input type="number" value={pAmount} onChange={e => setPAmount(e.target.value)} className="border rounded px-2 py-1 text-xs w-28 bg-white font-mono" /></label>
          <button onClick={() => { const d = Math.max(0, Math.round((new Date(pDate).getTime() - new Date(todayStr).getTime()) / 86400000)); onAct('promise', d, { amount: Number(pAmount) || undefined }); setPromiseOpen(false); }} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-600 text-white">حفظ</button>
        </div>
      )}
    </div>
  );
};

const ProductsSection: React.FC<{ items: ProductAlert[]; branch: BranchScope }> = ({ items, branch }) => {
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 10);
  const kind = (k: string) => k === 'RUNOUT' ? { t: 'هيخلص قريب', c: 'bg-red-100 text-red-800' } : k === 'DECLINE' ? { t: 'مبيعاته قلّت', c: 'bg-orange-100 text-orange-800' } : { t: 'راكد في المخزن', c: 'bg-gray-200 text-gray-700' };
  return (
    <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-2 p-4 text-right">
        <div className="flex items-center gap-2">
          <span className="p-1.5 rounded-lg text-blue-700 bg-blue-50"><Package size={18} /></span>
          <div>
            <div className="font-black text-brand-900 flex items-center gap-2">أصناف تحتاج انتباه <span className="text-xs px-2 py-0.5 rounded-full font-mono text-blue-700 bg-blue-50">{items.length}</span></div>
            <div className="text-[11px] text-gray-500">هيخلص قريب • مبيعاته قلّت • راكد {branch !== 'ALL' ? `(مخزن ${branchName(branch)})` : ''}</div>
          </div>
        </div>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && (
        <div className="px-4 pb-4">
          {items.length === 0 ? <div className="text-center text-sm text-gray-400 py-4 font-bold">مفيش أصناف محتاجة انتباه.</div> : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs sm:text-sm">
                <thead className="bg-gray-50 text-gray-600 font-bold"><tr>
                  <th className="p-2">الصنف</th><th className="p-2">الحالة</th><th className="p-2 text-center">المخزون</th><th className="p-2 text-center">آخر 14 يوم</th><th className="p-2 text-center">المعتاد لكل 14 يوم</th><th className="p-2 text-center">يكفي كام يوم</th>
                </tr></thead>
                <tbody className="divide-y">
                  {shown.map(a => (
                    <tr key={a.code}>
                      <td className="p-2 font-bold">{a.name} <span className="text-[10px] text-gray-400 font-mono font-normal">{a.code}</span></td>
                      <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${kind(a.kind).c}`}>{kind(a.kind).t}{a.kind === 'DECLINE' ? ` ${a.dropPct}%` : ''}</span></td>
                      <td className="p-2 text-center font-mono">{fmt(a.stock)}</td>
                      <td className="p-2 text-center font-mono">{fmt(a.recent)}</td>
                      <td className="p-2 text-center font-mono">{fmt(a.prev)}</td>
                      <td className="p-2 text-center font-mono">{a.coverDays === null ? '—' : a.coverDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {items.length > 10 && <button onClick={() => setAll(a => !a)} className="text-xs font-bold text-brand-700 hover:underline mt-2">{all ? 'عرض أقل' : `عرض الكل (${items.length})`}</button>}
        </div>
      )}
    </div>
  );
};

// ---------------- نشاط المستخدمين ----------------

type URange = 'today' | '7d' | '30d';
const rangeFrom = (r: URange) => {
  if (r === 'today') { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  return Date.now() - (r === '7d' ? 7 : 30) * 86400000;
};
const hm = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} س ${min % 60} د` : `${min} د`);

const UsagePanel: React.FC<{ users: any[]; invoices: any[]; purchases: any[] }> = ({ users, invoices, purchases }) => {
  const [range, setRange] = useState<URange>('7d');
  const [audit, setAudit] = useState<AuditLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true); setErr('');
    const q = query(collection(db, AUDIT_COLLECTION), where('ts', '>=', rangeFrom(range)), orderBy('ts', 'desc'), qLimit(5000));
    getDocs(q).then(s => { if (alive) { setAudit(s.docs.map(d => d.data() as AuditLite)); setLoading(false); } })
      .catch(e => { console.error(e); if (alive) { setErr('تعذر تحميل سجل النشاط. تأكد من الاتصال بالإنترنت.'); setLoading(false); } });
    return () => { alive = false; };
  }, [range, tick]);

  const rows = useMemo(() => computeUsage(users, audit, invoices, purchases, rangeFrom(range), Date.now()), [users, audit, invoices, purchases, range]);
  const days = useMemo(() => {
    const n = range === 'today' ? 1 : range === '7d' ? 7 : 30;
    return Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86400000).toLocaleDateString('en-CA'));
  }, [range]);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-brand-100 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-black text-brand-900 flex items-center gap-2"><Users size={18} /> نشاط كل مستخدم</div>
        <div className="flex items-center gap-2">
          <div className="flex bg-gray-100 rounded-lg p-1 text-xs font-bold">
            {([['today', 'النهارده'], ['7d', '7 أيام'], ['30d', '30 يوم']] as [URange, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setRange(k)} className={`px-3 py-1.5 rounded-md ${range === k ? 'bg-white shadow text-brand-700' : 'text-gray-600'}`}>{l}</button>
            ))}
          </div>
          <button onClick={() => setTick(t => t + 1)} className="p-2 rounded-lg border bg-white text-gray-600" title="تحديث"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /></button>
        </div>
      </div>
      {err && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm font-bold flex items-center gap-2"><AlertTriangle size={16} /> {err}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs sm:text-sm">
          <thead className="bg-gray-50 text-gray-600 font-bold"><tr>
            <th className="p-2">المستخدم</th><th className="p-2 text-center">فواتير بيع</th><th className="p-2 text-center">إجمالي المبيعات</th><th className="p-2 text-center">فواتير شراء</th>
            <th className="p-2 text-center">عمليات</th><th className="p-2 text-center">مدة الاستخدام</th><th className="p-2 text-center">جلسات</th><th className="p-2 text-center">آخر نشاط</th><th className="p-2">النشاط اليومي</th>
          </tr></thead>
          <tbody className="divide-y">
            {rows.map(r => {
              const max = Math.max(1, ...days.map(d => r.byDay[d] || 0));
              return (
                <tr key={r.key}>
                  <td className="p-2 font-bold">{r.name}<div className="text-[10px] text-gray-400 font-mono font-normal">{r.username}{r.devices.length ? ` • ${r.devices[0]}` : ''}</div></td>
                  <td className="p-2 text-center font-mono font-bold">{r.salesCount}</td>
                  <td className="p-2 text-center font-mono">{fmt(r.salesTotal)}</td>
                  <td className="p-2 text-center font-mono">{r.purchasesCount}</td>
                  <td className="p-2 text-center font-mono">{r.actions}</td>
                  <td className="p-2 text-center font-mono font-bold text-brand-700">{r.activeMinutes ? hm(r.activeMinutes) : '—'}</td>
                  <td className="p-2 text-center font-mono">{r.sessions || '—'}</td>
                  <td className="p-2 text-center whitespace-nowrap text-gray-600">{r.lastSeen ? new Date(r.lastSeen).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                  <td className="p-2"><div className="flex items-end gap-[2px] h-7">{days.map(d => <div key={d} title={`${d}: ${r.byDay[d] || 0}`} className="w-1.5 bg-brand-400 rounded-sm" style={{ height: `${Math.max(2, ((r.byDay[d] || 0) / max) * 100)}%`, opacity: r.byDay[d] ? 1 : 0.2 }} />)}</div></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-gray-400 font-bold">لا توجد بيانات</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-gray-400 leading-relaxed">
        مدة الاستخدام تقديرية من سجل النشاط: أي عمليتين بينهم أقل من 20 دقيقة بتتحسب جلسة واحدة. الوقت اللي المستخدم بيقعد فيه يتفرج من غير ما يعمل أي عملية مش بيتحسب. عدد الفواتير والمبيعات من الفواتير نفسها.
        البيانات مبنية على آخر 5000 حركة في السجل.
      </p>
    </div>
  );
};

export default Assistant;
