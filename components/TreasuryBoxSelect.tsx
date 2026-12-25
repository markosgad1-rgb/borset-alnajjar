import React from 'react';

export type BoxChoice = '' | 'MG' | 'WS' | 'NOZHA';

// اختيار الخزنة اللي هتستلم (تحصيل / فاتورة / تحويل). الرئيسية مش ضمن الاختيارات.
export const TreasuryBoxSelect: React.FC<{
  value: BoxChoice;
  onChange: (v: BoxChoice) => void;
  canSub: boolean;        // صلاحية الخزنة الفرعية
  restricted: boolean;    // مستخدم مقيَّد على فرع
  restrictedBranch?: string | null;
  forcedSub?: boolean;
  className?: string;
}> = ({ value, onChange, canSub, restricted, restrictedBranch, forcedSub, className }) => {
  if (forcedSub) return <div className="text-sm font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-3">بينزل في الخزنة الفرعية للمرج تلقائيًا.</div>;
  const showNozha = !restricted;
  const showMg = !(restricted && restrictedBranch === 'NOZHA');
  if (restricted && !canSub) return null;
  return (
    <select value={value} onChange={e => onChange(e.target.value as BoxChoice)} className={className || 'w-full p-2.5 border border-gray-300 rounded-lg text-sm font-bold bg-white'}>
      <option value="">تلقائي (حسب فرع العميل)</option>
      {showMg && <option value="MG">خزنة المرج</option>}
      {canSub && showMg && <option value="WS">الخزنة الفرعية للمرج</option>}
      {showNozha && <option value="NOZHA">خزنة النزهة</option>}
    </select>
  );
};
