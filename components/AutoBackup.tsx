import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Database, FolderOpen, CheckCircle2, AlertTriangle, Download } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { fsSupported, getSavedDir, dirPermission, pickBackupFolder, runFullBackup, getLastBackup, isBackupDueToday, LastBackup } from '../utils/fullBackup';

type Dir = 'none' | 'granted' | 'prompt' | 'unsupported';

// بيشغّل النسخة اليومية الكاملة أوتوماتيك (أول ما التطبيق يتفتح بعد 8ص) ولو محتاج تصريح بيظهر زرار.
const useAutoBackup = (enabled: boolean) => {
  const { currentUser, companyLogo } = useERP() as any;
  const [dir, setDir] = useState<Dir>('none');
  const [last, setLast] = useState<LastBackup | null>(getLastBackup());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const running = useRef(false);
  // رسالة النجاح (من غير تحذيرات) بتختفي لوحدها بعد 8 ثواني؛ التحذيرات والأخطاء بتفضل لحد ما تتقفل
  useEffect(() => {
    if (!msg || !msg.ok) return;
    const id = setTimeout(() => setMsg(null), 8000);
    return () => clearTimeout(id);
  }, [msg]);

  const refresh = useCallback(async () => {
    setLast(getLastBackup());
    if (!fsSupported()) { setDir('unsupported'); return 'unsupported' as Dir; }
    const h = await getSavedDir();
    if (!h) { setDir('none'); return 'none' as Dir; }
    const p = await dirPermission(h, false);
    const d: Dir = p === 'granted' ? 'granted' : 'prompt';
    setDir(d); return d;
  }, []);

  const run = useCallback(async (opts: { askPermission?: boolean; allowDownload?: boolean }) => {
    if (running.current) return;
    running.current = true; setBusy(true); setMsg(null);
    try {
      const r = await runFullBackup({ exportedBy: currentUser?.fullName || currentUser?.username, companyLogo, ...opts });
      if (r.ok && r.result) {
        const w = r.result.warnings;
        setMsg({ ok: w.length === 0, text: `تم حفظ النسخة (${r.result.total.toLocaleString()} سجل) ${r.where === 'folder' ? 'في الفولدر' : 'كملف تحميل'}${w.length ? ' — ⚠ ' + w.join(' · ') : ''}` });
      } else if (!r.ok && r.message && r.message !== 'الفولدر محتاج تصريح') setMsg({ ok: false, text: `فشلت النسخة: ${r.message}` });
      await refresh();
    } finally { running.current = false; setBusy(false); }
  }, [currentUser, companyLogo, refresh]);

  useEffect(() => {
    if (!enabled) { refresh(); return; }
    let stop = false;
    const tick = async () => {
      if (stop) return;
      const d = await refresh();
      if (isBackupDueToday() && d === 'granted') await run({});
    };
    tick();
    const t = setInterval(tick, 5 * 60 * 1000);
    return () => { stop = true; clearInterval(t); };
  }, [enabled, refresh, run]);

  const choose = async () => {
    try { await pickBackupFolder(); await refresh(); await run({ askPermission: true }); }
    catch (e: any) { if (e?.name !== 'AbortError') setMsg({ ok: false, text: 'تعذّر اختيار الفولدر: ' + (e?.message || e) }); }
  };
  return { dir, last, busy, msg, setMsg, run, choose, due: isBackupDueToday() };
};

const fmtAt = (iso?: string) => { try { return iso ? new Date(iso).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : ''; } catch { return ''; } };

// تنبيه صغير بيظهر بس لما النسخة اليومية محتاجة خطوة منك
export const AutoBackupBanner: React.FC = () => {
  const { dir, busy, msg, setMsg, run, choose, due } = useAutoBackup(true);
  const [hide, setHide] = useState(false);
  const needs = due && dir !== 'granted' && !busy;
  if (hide && !msg) return null;
  if (!needs && !busy && !msg) return null;
  return (
    <div className="fixed bottom-20 left-3 z-[60] max-w-sm bg-white border border-amber-300 shadow-xl rounded-xl p-3 text-sm space-y-2" dir="rtl">
      {busy && <div className="font-bold text-amber-700 flex items-center gap-2"><Database size={16} className="animate-pulse" /> جاري أخذ النسخة الاحتياطية الكاملة...</div>}
      {msg && <div className={`font-bold flex items-start gap-2 ${msg.ok ? 'text-emerald-700' : 'text-amber-700'}`}>{msg.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}<span>{msg.text}</span>{!msg.ok && <button type="button" onClick={() => setMsg(null)} className="ml-auto text-gray-500 font-black px-1">×</button>}</div>}
      {needs && (
        <>
          <div className="font-bold text-gray-800">نسخة النهارده لسه ما اتاخدتش</div>
          <div className="flex flex-wrap gap-2">
            {dir === 'none' && <button type="button" onClick={choose} className="px-3 py-1.5 rounded-lg bg-brand-700 text-white font-bold text-xs flex items-center gap-1"><FolderOpen size={14} /> اختار فولدر النسخ</button>}
            {dir === 'prompt' && <button type="button" onClick={() => run({ askPermission: true })} className="px-3 py-1.5 rounded-lg bg-brand-700 text-white font-bold text-xs flex items-center gap-1"><FolderOpen size={14} /> اسمح وخد النسخة</button>}
            {dir === 'unsupported' && <button type="button" onClick={() => run({ allowDownload: true })} className="px-3 py-1.5 rounded-lg bg-brand-700 text-white font-bold text-xs flex items-center gap-1"><Download size={14} /> حمّل نسخة النهارده</button>}
            <button type="button" onClick={() => setHide(true)} className="px-3 py-1.5 rounded-lg border text-xs font-bold text-gray-600">بعدين</button>
          </div>
        </>
      )}
    </div>
  );
};

// كارت الحالة جوه نافذة النسخ الاحتياطي
export const AutoBackupPanel: React.FC = () => {
  const { dir, last, busy, msg, run, choose } = useAutoBackup(false);
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2" dir="rtl">
      <div className="font-black text-emerald-900 flex items-center gap-2"><Database size={18} /> النسخة التلقائية اليومية (كل يوم عمل 8ص)</div>
      <div className="text-xs text-gray-700">
        {dir === 'unsupported' ? 'المتصفح ده مش بيدعم الحفظ التلقائي في فولدر. استخدم Chrome أو Edge على الكمبيوتر.' :
          dir === 'granted' ? 'الفولدر متفعّل، والنسخة بتتاخد أوتوماتيك أول ما التطبيق يتفتح بعد 8ص.' :
          dir === 'prompt' ? 'الفولدر محفوظ بس محتاج تصريح (دوس "اسمح وخد النسخة").' :
          'لسه ما اخترتش فولدر. اختاره مرة واحدة والباقي أوتوماتيك.'}
      </div>
      {last && <div className="text-xs font-bold text-gray-800">آخر نسخة: {fmtAt(last.at)} · {last.total.toLocaleString()} سجل · {last.where === 'folder' ? 'في الفولدر' : 'تحميل'}{last.warnings?.length ? ` · ⚠ ${last.warnings.join(' · ')}` : ''}</div>}
      {msg && <div className={`text-xs font-bold ${msg.ok ? 'text-emerald-700' : 'text-amber-700'}`}>{msg.text}</div>}
      <div className="flex flex-wrap gap-2 pt-1">
        {dir !== 'unsupported' && <button type="button" onClick={choose} disabled={busy} className="px-3 py-2 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-bold text-xs flex items-center gap-1 disabled:opacity-60"><FolderOpen size={14} /> {dir === 'none' ? 'اختار فولدر النسخ' : 'تغيير الفولدر'}</button>}
        {dir === 'prompt' && <button type="button" onClick={() => run({ askPermission: true })} disabled={busy} className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold text-xs disabled:opacity-60">اسمح وخد النسخة</button>}
        {dir === 'granted' && <button type="button" onClick={() => run({})} disabled={busy} className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold text-xs disabled:opacity-60">{busy ? 'جاري...' : 'خد نسخة في الفولدر دلوقتي'}</button>}
      </div>
    </div>
  );
};
