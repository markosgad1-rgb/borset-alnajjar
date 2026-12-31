
import React, { useState } from 'react';
import { useERP } from '../context/ERPContext';
import { Receipt, Save, Pencil, X, Trash2 } from 'lucide-react';
import { canDo, isFullAdmin } from '../utils/permissions';
import { formatWithCommas, parseNumberFromCommas, handleNumericChangeWithCommas } from '../utils/formatters';

export const Expenses: React.FC = () => {
  const { addExpense, editExpense, deleteExpense, treasury, userScope, currentUser } = useERP() as any;
  const canEditExp = canDo(currentUser, 'expenses.edit');
  const canDelExp = canDo(currentUser, 'expenses.delete');
  const [edBox, setEdBox] = useState<'MARG' | 'SUB' | 'MG' | 'NOZHA'>('MARG');
  const [edPm, setEdPm] = useState<string>('CASH');
  const [showCount, setShowCount] = useState(10);
  const [editing, setEditing] = useState<any>(null);
  const [edForm, setEdForm] = useState({ name: '', notes: '', amount: '', date: '' });
  const [edBusy, setEdBusy] = useState(false);
  const parseDesc = (d: string) => {
    const body = String(d || '').replace(/^مصروفات:\s*/, '').trim();
    const m = body.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    return m ? { name: m[1].trim(), notes: m[2].trim() } : { name: body, notes: '' };
  };
  const openEdit = (exp: any) => {
    const p = parseDesc(exp.description);
    setEditing(exp);
    setEdBox(exp.subId === 'WS' ? 'SUB' : exp.subId === 'MG' ? 'MG' : ((exp.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MARG'));
    setEdPm(exp.paymentMethod || 'CASH');
    setEdForm({ name: p.name, notes: p.notes, amount: formatWithCommas(String(exp.debit)), date: (String(exp.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0] });
  };
  const saveEdit = async () => {
    if (!editing || edBusy) return;
    const amt = parseNumberFromCommas(edForm.amount);
    if (!(amt > 0)) return alert('اكتب مبلغ صحيح.');
    if (!edForm.name.trim()) return alert('اكتب بيان المصروف.');
    const diff = amt - Number(editing.debit);
    const closedAfter = (treasury as any[]).some(c => c.source === 'DAY_CLOSE' && (c.branchId || 'MARG') === (editing.branchId || 'MARG') && (c.subId || '') === (editing.subId || '') && String(c.date) > String(editing.date));
    const curBoxE = editing.subId === 'WS' ? 'SUB' : editing.subId === 'MG' ? 'MG' : ((editing.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MARG');
    const BOX_L: Record<string, string> = { MARG: 'الرئيسية', MG: 'خزنة المرج', SUB: 'الفرعية للمرج', NOZHA: 'النزهة' };
    const moved = edBox !== curBoxE ? `\n\nالمصروف هيتنقل من ${BOX_L[curBoxE]} إلى ${BOX_L[edBox]}: رصيد ${BOX_L[curBoxE]} هيزيد ${Number(editing.debit).toLocaleString()} ورصيد ${BOX_L[edBox]} هيتخصم منه ${amt.toLocaleString()}.` : '';
    const msg = `تعديل المصروف من ${Number(editing.debit).toLocaleString()} إلى ${amt.toLocaleString()} ج.م؟\nرصيد الخزنة هيتغيّر بـ ${(-diff).toLocaleString()} ج.م.${closedAfter ? '\n\n⚠ الخزنة دي اتقفلت بعد المصروف ده. التعديل هيغيّر رصيدها الحالي بنفس الفرق، فراجع الإقفال بعده.' : ''}${moved}`;
    if (!window.confirm(msg)) return;
    setEdBusy(true);
    try {
      const r = await editExpense(editing.id, { name: edForm.name, amount: amt, date: edForm.date, notes: edForm.notes, box: edBox, paymentMethod: edPm });
      if (r && r.success) { setEditing(null); } else alert((r && r.message) || 'تعذّر التعديل');
    } finally { setEdBusy(false); }
  };
  const [delBusy, setDelBusy] = useState('');
  const doDelete = async (exp: any) => {
    if (delBusy) return;
    if (!window.confirm(`حذف المصروف «${exp.description}» بمبلغ ${Number(exp.debit).toLocaleString()} ج.م؟\nالمبلغ هيرجع للخزنة، ونسخة المصروف هتتحفظ في «سلة محذوفات الخزنة» (صفحة الخزنة) لو عايز ترجّعه.`)) return;
    setDelBusy(exp.id);
    try { const r = await deleteExpense(exp.id); if (!(r && r.success)) alert((r && r.message) || 'تعذّر الحذف'); } finally { setDelBusy(''); }
  };
  // الخزنة اللي المصروف هيتخصم منها: مرج / مرج فرعية / نزهة. المقيّد بفرع بيتقفل على فرعه
  const canSub = canDo(currentUser, 'treasury.subChoose') && !(userScope.restricted && userScope.branch !== 'MARG');
  const canMg = canDo(currentUser, 'expenses.mgBox') && !(userScope.restricted && userScope.branch !== 'MARG');
  const [pm, setPm] = useState<string>('CASH');
  const PM_LABELS: Record<string, string> = { CASH: 'كاش', BANK_MISR: 'بنك مصر', BANK_AHLY: 'البنك الأهلي', VF_CASH_AYMAN: 'فودافون كاش أيمن', VF_CASH_KYRILLOS: 'فودافون كاش كيرلس', INSTA_AYMAN: 'انستا باي أيمن', INSTA_KYRILLOS: 'انستا باي كيرلس' };
  const lockedBranch = userScope.restricted ? (userScope.branch as string) : '';
  const [box, setBox] = useState<'MARG' | 'SUB' | 'MG' | 'NOZHA'>(lockedBranch === 'NOZHA' ? 'NOZHA' : 'MARG');
  
  const [formData, setFormData] = useState({
    name: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    notes: ''
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseNumberFromCommas(formData.amount);

    if (!formData.name) {
      alert('الرجاء إدخال اسم الشخص/الجهة');
      return;
    }
    if (amount <= 0) {
      alert('الرجاء إدخال قيمة مصروفات صحيحة');
      return;
    }

    addExpense({
      branchId: box === 'NOZHA' ? 'NOZHA' : 'MARG',
      sub: box === 'SUB',
      mg: box === 'MG',
      paymentMethod: pm as any,
      name: formData.name,
      amount: amount,
      date: formData.date,
      notes: formData.notes
    });

    setFormData({
      name: '',
      amount: '',
      date: new Date().toISOString().split('T')[0],
      notes: ''
    });
    alert(`تم تسجيل المصروف وخصمه من ${box === 'NOZHA' ? 'خزنة النزهة' : box === 'SUB' ? 'الخزنة الفرعية للمرج' : box === 'MG' ? 'خزنة المرج' : 'الخزنة الرئيسية'}${pm !== 'CASH' ? ' (حساب ' + (PM_LABELS[pm] || pm) + ')' : ''} بنجاح`);
  };

  // Filter only expenses from treasury records (Outgoing + Description contains 'مصروفات')
  const recentExpenses = treasury
    .filter((t: any) => t.debit > 0 && t.description.includes('مصروفات'))
    .sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      
      {/* Expense Entry Form */}
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
        <div className="p-6 bg-red-600 text-white flex items-center gap-3">
          <Receipt size={28} />
          <h2 className="text-xl font-bold">تسجيل مصروفات جديدة</h2>
        </div>
        
        <div className="p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="block text-sm font-bold text-gray-700">اسم المستلم (الشخص/الجهة)</label>
                <input 
                  type="text" 
                  required
                  className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none"
                  placeholder="مثال: شركة الكهرباء، أحمد محمد..."
                  value={formData.name}
                  onChange={e => setFormData({...formData, name: e.target.value})}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-bold text-gray-700 text-red-700">قيمة المصروف</label>
                <div className="relative">
                  <input 
                    type="text" 
                    dir="ltr"
                    required
                    className="w-full p-3 border-2 border-red-100 rounded-lg focus:ring-2 focus:ring-red-500 outline-none font-bold text-xl text-center font-mono"
                    placeholder="0"
                    value={formData.amount}
                    onFocus={e => e.target.select()}
                    onChange={e => handleNumericChangeWithCommas(e.target.value, val => setFormData({...formData, amount: val}))}
                  />
                  <span className="absolute left-3 top-4 text-gray-400 font-bold text-sm">ج.م</span>
                </div>
                {parseNumberFromCommas(formData.amount) > 0 && (
                  <p className="text-xs font-bold text-red-700 bg-red-50 p-2 rounded border border-red-100 flex justify-between">
                    <span>المبلغ المحدد:</span>
                    <span dir="ltr">{parseNumberFromCommas(formData.amount).toLocaleString()} ج.م</span>
                  </p>
                )}
                <p className="text-xs text-gray-500">سيتم خصم المبلغ من الخزنة والحساب اللي تختارهم تحت</p>
              </div>

              <div className="space-y-2 md:col-span-2">
                <label className="block text-sm font-bold text-gray-700">اخصم المصروف من أنهي خزنة؟</label>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {([['MARG', 'الخزنة الرئيسية', true], ['MG', 'خزنة المرج', canMg], ['SUB', 'الخزنة الفرعية للمرج', canSub], ['NOZHA', 'خزنة النزهة', !lockedBranch || lockedBranch === 'NOZHA']] as [string, string, boolean][])
                    .filter(([id, , ok]) => ok && (id !== 'MARG' || !lockedBranch || lockedBranch === 'MARG'))
                    .map(([id, label]) => (
                      <button key={id} type="button" onClick={() => setBox(id as any)} className={`p-3 rounded-lg border text-sm font-bold ${box === id ? 'bg-red-50 border-red-500 text-red-800 ring-1 ring-red-500' : 'bg-white border-gray-200 text-gray-600'}`}>{label}</button>
                    ))}
                </div>
              </div>

              <div className="space-y-2 md:col-span-2">
                <label className="block text-sm font-bold text-gray-700">اسحب المصروف من أنهي حساب جوه الخزنة؟</label>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {Object.entries(PM_LABELS).map(([id, label]) => (
                    <button key={id} type="button" onClick={() => setPm(id)} className={`p-2.5 rounded-lg border text-xs font-bold ${pm === id ? 'bg-red-50 border-red-500 text-red-800 ring-1 ring-red-500' : 'bg-white border-gray-200 text-gray-600'}`}>{label}</button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-bold text-gray-700">التاريخ</label>
                <input 
                  type="date" 
                  required
                  className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none"
                  value={formData.date}
                  onChange={e => setFormData({...formData, date: e.target.value})}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-bold text-gray-700">ملاحظات</label>
                <input 
                  type="text" 
                  className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-red-500 outline-none"
                  placeholder="بيان تفصيلي للمصروف..."
                  value={formData.notes}
                  onChange={e => setFormData({...formData, notes: e.target.value})}
                />
              </div>
            </div>

            <div className="pt-4">
              <button 
                type="submit"
                className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-4 px-8 rounded-xl shadow-lg transition-all flex justify-center items-center gap-3"
              >
                <Save size={24} />
                تسجيل المصروف
              </button>
            </div>

          </form>
        </div>
      </div>

      {/* Recent Expenses List */}
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
        <div className="p-6 border-b border-brand-50 flex justify-between items-center">
          <h3 className="text-lg font-bold text-brand-800">سجل أحدث المصروفات</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="p-4">التاريخ</th>
                <th className="p-4">البيان</th>
                <th className="p-4 text-red-600">القيمة</th>
                {canEditExp && <th className="p-4">تعديل</th>}
                {canDelExp && <th className="p-4">حذف</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {recentExpenses.length > 0 ? (
                recentExpenses.slice(0, showCount).map((exp: any) => (
                  <tr key={exp.id} className="hover:bg-gray-50">
                    <td className="p-4 text-gray-600">{exp.date}</td>
                    <td className="p-4 font-medium text-gray-800">{exp.description} <span className="text-[11px] text-gray-500 font-normal">· {(exp.branchId || 'MARG') === 'NOZHA' ? 'خزنة النزهة' : (exp as any).subId === 'WS' ? 'الفرعية للمرج' : (exp as any).subId === 'MG' ? 'خزنة المرج' : 'الخزنة الرئيسية'}{(exp as any).paymentMethod && (exp as any).paymentMethod !== 'CASH' ? ` · ${PM_LABELS[(exp as any).paymentMethod] || (exp as any).paymentMethod}` : ''}</span></td>
                    <td className="p-4 font-bold text-red-600">{exp.debit.toLocaleString()} ج.م</td>
                    {canEditExp && <td className="p-4"><button type="button" onClick={() => openEdit(exp)} className="p-2 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100" title="تعديل المصروف"><Pencil size={16} /></button></td>}
                    {canDelExp && <td className="p-4"><button type="button" disabled={delBusy === exp.id} onClick={() => doDelete(exp)} className="p-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50" title="حذف المصروف (يرجع للخزنة)"><Trash2 size={16} /></button></td>}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3 + (canEditExp ? 1 : 0) + (canDelExp ? 1 : 0)} className="p-8 text-center text-gray-400">لا توجد مصروفات مسجلة</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {recentExpenses.length > showCount && (
          <div className="p-3 text-center border-t border-gray-100"><button type="button" onClick={() => setShowCount(c => c + 40)} className="text-sm font-bold text-brand-700 hover:underline">عرض أكتر ({recentExpenses.length - showCount} مصروف تاني)</button></div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => !edBusy && setEditing(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h3 className="font-black text-gray-800">تعديل مصروف</h3><button type="button" onClick={() => setEditing(null)} className="p-1 text-gray-500"><X size={18} /></button></div>
            <label className="block text-xs font-bold text-gray-700">البيان<input className="mt-1 w-full border rounded-lg p-2.5 text-sm" value={edForm.name} onChange={e => setEdForm({ ...edForm, name: e.target.value })} /></label>
            <label className="block text-xs font-bold text-gray-700">المبلغ (ج.م)<input inputMode="decimal" className="mt-1 w-full border rounded-lg p-2.5 text-sm font-mono" dir="ltr" value={edForm.amount} onChange={e => handleNumericChangeWithCommas(e.target.value, (v: string) => setEdForm({ ...edForm, amount: v }))} /></label>
            <label className="block text-xs font-bold text-gray-700">التاريخ<input type="date" className="mt-1 w-full border rounded-lg p-2.5 text-sm" value={edForm.date} onChange={e => setEdForm({ ...edForm, date: e.target.value })} /></label>
            <label className="block text-xs font-bold text-gray-700">ملاحظات<input className="mt-1 w-full border rounded-lg p-2.5 text-sm" value={edForm.notes} onChange={e => setEdForm({ ...edForm, notes: e.target.value })} /></label>
            <div>
              <div className="text-xs font-bold text-gray-700 mb-1">الخزنة</div>
              <div className="grid grid-cols-2 gap-2">
                {([['MARG', 'الرئيسية', true], ['MG', 'خزنة المرج', canMg], ['SUB', 'الفرعية للمرج', canSub], ['NOZHA', 'النزهة', !lockedBranch || lockedBranch === 'NOZHA']] as [string, string, boolean][])
                  .filter(([id, , ok]) => (ok && (id !== 'MARG' || !lockedBranch || lockedBranch === 'MARG')) || id === edBox)
                  .map(([id, label]) => (
                    <button key={id} type="button" onClick={() => setEdBox(id as any)} className={`p-2 rounded-lg border text-xs font-bold ${edBox === id ? 'bg-blue-50 border-blue-500 text-blue-800 ring-1 ring-blue-500' : 'bg-white border-gray-200 text-gray-600'}`}>{label}</button>
                  ))}
              </div>
            </div>
            <div>
              <div className="text-xs font-bold text-gray-700 mb-1">الحساب جوه الخزنة</div>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(PM_LABELS).map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setEdPm(id)} className={`p-2 rounded-lg border text-xs font-bold ${edPm === id ? 'bg-blue-50 border-blue-500 text-blue-800 ring-1 ring-blue-500' : 'bg-white border-gray-200 text-gray-600'}`}>{label}</button>
                ))}
              </div>
            </div>
            <div className="text-[11px] text-gray-500">لو غيّرت الخزنة أو الحساب، المصروف بيتنقل: الخزنة القديمة بيرجعلها المبلغ والجديدة بتتخصم منه.</div>
            <button type="button" disabled={edBusy} onClick={saveEdit} className="w-full py-3 rounded-lg bg-blue-600 text-white font-bold disabled:opacity-60">{edBusy ? 'جاري الحفظ...' : 'حفظ التعديل'}</button>
          </div>
        </div>
      )}

    </div>
  );
};
