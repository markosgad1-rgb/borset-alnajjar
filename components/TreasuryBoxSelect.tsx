import React from 'react';
import { boxDenied } from '../utils/permissions';

export type BoxChoice = '' | 'MG' | 'WS' | 'NOZHA';
const LABEL: Record<string, string> = { MG: 'خزنة المرج', WS: 'الخزنة الفرعية للمرج', NOZHA: 'خزنة النزهة' };

// الخزن اللي المستخدم يقدر يختار منها (حسب فرعه، صلاحية الفرعية، والخزن اللي الأدمن قفلها عليه)
export const boxChoiceList = (user: any, canSub: boolean, restricted: boolean, restrictedBranch?: string | null): ('MG' | 'WS' | 'NOZHA')[] => {
  const out: ('MG' | 'WS' | 'NOZHA')[] = [];
  if (!(restricted && restrictedBranch === 'NOZHA') && !boxDenied(user, 'MG')) out.push('MG');
  if (canSub && !(restricted && restrictedBranch === 'NOZHA') && !boxDenied(user, 'WS')) out.push('WS');
  if (!restricted && !boxDenied(user, 'NOZHA')) out.push('NOZHA');
  return out;
};

// اختيار الخزنة اللي هتستلم (تحصيل / فاتورة / تحويل). الرئيسية مش ضمن الاختيارات.
export const TreasuryBoxSelect: React.FC<{
  value: BoxChoice;
  onChange: (v: BoxChoice) => void;
  user?: any;
  canSub: boolean;        // صلاحية الخزنة الفرعية
  restricted: boolean;    // مستخدم مقيَّد على فرع
  restrictedBranch?: string | null;
  forcedSub?: boolean;
  forced?: 'MG' | 'WS' | null;   // خزنة إجبارية للمستخدم (عملاء المرج)
  className?: string;
}> = ({ value, onChange, user, canSub, restricted, restrictedBranch, forcedSub, forced, className }) => {
  if (forced === 'MG') return <div className="text-sm font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-3">بينزل في خزنة المرج تلقائيًا (عملاء المرج).</div>;
  if (forced === 'WS') return <div className="text-sm font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-3">بينزل في الخزنة الفرعية للمرج تلقائيًا (عملاء المرج).</div>;
  if (forcedSub) return <div className="text-sm font-bold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-3">بينزل في الخزنة الفرعية للمرج تلقائيًا.</div>;
  const list = boxChoiceList(user, canSub, restricted, restrictedBranch);
  if (restricted && !canSub) return null;
  if (list.length <= 1) return list.length === 1 ? <div className="text-xs font-bold text-gray-700 bg-gray-50 border rounded-lg p-2.5">هتتسجّل في: {LABEL[list[0]]}</div> : null;
  return (
    <select value={value} onChange={e => onChange(e.target.value as BoxChoice)} className={className || 'w-full p-2.5 border border-gray-300 rounded-lg text-sm font-bold bg-white'}>
      <option value="">تلقائي (حسب نوع العميل)</option>
      {list.map(k => <option key={k} value={k}>{LABEL[k]}</option>)}
    </select>
  );
};
