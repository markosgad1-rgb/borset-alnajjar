import React, { useState } from 'react';
import { X, Save, AlertTriangle } from 'lucide-react';
import { useBackHandler } from '../utils/backNavigation';
import { entryAmount, entryIsIncoming, isBeforeClose, isCollectionEntry, parseEntryNotes } from '../utils/treasuryEdit';

const PM: { id: string; label: string }[] = [
  { id: 'CASH', label: 'خزنة كاش' },
  { id: 'BANK_AHLY', label: 'البنك الأهلي' },
  { id: 'BANK_MISR', label: 'بنك مصر' },
  { id: 'VF_CASH_AYMAN', label: 'فودافون كاش أيمن' },
  { id: 'VF_CASH_KYRILLOS', label: 'فودافون كاش كيرلس' },
  { id: 'INSTA_AYMAN', label: 'انستا أيمن' },
  { id: 'INSTA_KYRILLOS', label: 'انستا كيرلس' },
];

interface Props {
  entry: any;
  treasury: any[];
  onClose: () => void;
  onSave: (patch: { amount: number; paymentMethod: any; date: string; notes: string }) => Promise<{ success: boolean; message?: string }>;
}

export const EditEntryModal: React.FC<Props> = ({ entry, treasury, onClose, onSave }) => {
  useBackHandler(onClose, true, 'edit-entry-modal');
  const oldAmt = entryAmount(entry);
  const oldDate = (String(entry.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
  const oldPm = entry.paymentMethod || 'CASH';
  const notes0 = parseEntryNotes(entry);
  const grouped = !!entry.groupId;
  const [amount, setAmount] = useState(String(oldAmt));
  const [pm, setPm] = useState(oldPm);
  const [date, setDate] = useState(oldDate);
  const [notes, setNotes] = useState(notes0.notes);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const newAmt = Number(String(amount).replace(/,/g, ''));
  const valid = newAmt > 0;
  const changed = newAmt !== oldAmt || pm !== oldPm || date !== oldDate || (!grouped && notes.trim() !== notes0.notes.trim());
  const diff = valid ? newAmt - oldAmt : 0;
  const before = isBeforeClose(entry, treasury);
  const incoming = entryIsIncoming(entry);

  const submit = async () => {
    if (busy || !valid || !changed) return;
    setBusy(true); setErr('');
    try {
      const res = await onSave({ amount: newAmt, paymentMethod: pm, date, notes });
      if (res && res.success) onClose();
      else setErr(res?.message || 'حصل خطأ، ماتغيرش أي شيء');
    } catch (e: any) {
      setErr(e?.message || 'حصل خطأ، ماتغيرش أي شيء');
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[92vh] overflow-y-auto" dir="rtl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b">
          <h3 className="font-black text-gray-900">تعديل {isCollectionEntry(entry) ? 'تحصيل' : 'تحويل'}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={18} /></button>
        </div>
        <div className="p-4 space-y-3 text-sm">
          <div className="bg-gray-50 border rounded-lg p-2.5 text-xs text-gray-700">{entry.description}</div>
          <label className="block">
            <span className="text-xs font-bold text-gray-600">المبلغ (القديم: {oldAmt.toLocaleString()})</span>
            <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 font-mono font-bold" />
          </label>
          <label className="block">
            <span className="text-xs font-bold text-gray-600">{incoming ? 'حساب الاستلام' : 'حساب الدفع'}</span>
            <select value={pm} onChange={e => setPm(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2 bg-white">
              {PM.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-bold text-gray-600">التاريخ</span>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2" />
          </label>
          {grouped ? (
            <div className="text-[11px] text-gray-500">ده تحويل من عميل لمورد: التعديل بيتطبق على الجزئين (العميل والمورد) مع بعض، والملاحظات مش بتتعدل من هنا.</div>
          ) : (
            <label className="block">
              <span className="text-xs font-bold text-gray-600">الملاحظات / البيان</span>
              <input type="text" value={notes} onChange={e => setNotes(e.target.value)} className="mt-1 w-full border rounded-lg px-3 py-2" placeholder="بدون ملاحظات" />
            </label>
          )}

          {valid && changed && (
            <div className="bg-blue-50 border border-blue-200 text-blue-800 rounded-lg p-2.5 text-xs space-y-0.5">
              {diff !== 0 && <div>فرق المبلغ: <b>{diff > 0 ? 'زيادة' : 'نقص'} {Math.abs(diff).toLocaleString()} ج.م</b> — رصيد الطرف وكشف حسابه والخزنة هيتصححوا تلقائياً.</div>}
              {pm !== oldPm && <div>الحركة هتتنقل من حساب لحساب ثاني في الخزنة (المبلغ كامل).</div>}
            </div>
          )}
          {before && (
            <div className="flex gap-2 items-start bg-amber-50 border border-amber-300 text-amber-800 rounded-lg p-2.5 text-xs">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>الحركة دي قبل آخر إقفال لنفس الحساب. التعديل هيغيّر الرصيد الحالي للحساب بقيمة الفرق، ومش هيغيّر الإقفال القديم.</span>
            </div>
          )}
          {err && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-2.5 text-xs font-bold">{err}</div>}
        </div>
        <div className="flex gap-2 p-4 border-t">
          <button type="button" onClick={submit} disabled={busy || !valid || !changed} className="flex-1 bg-brand-600 text-white rounded-lg py-2.5 font-bold flex items-center justify-center gap-1.5 disabled:opacity-50">
            <Save size={16} /> {busy ? 'جاري الحفظ...' : 'حفظ التعديل'}
          </button>
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-lg border font-bold text-gray-600">إلغاء</button>
        </div>
      </div>
    </div>
  );
};
