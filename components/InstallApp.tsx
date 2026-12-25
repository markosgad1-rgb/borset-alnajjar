import React, { useEffect, useState } from 'react';
import { Download, X, Share, MoreVertical, Copy } from 'lucide-react';

// شريط «ثبّت التطبيق» للموبايل: أندرويد (زرار تثبيت مباشر) · آيفون (خطوات) · متصفحات داخل التطبيقات (افتح في Chrome)
const DISMISS_KEY = 'install_banner_dismissed_at';
const DISMISS_MS = 3 * 24 * 3600 * 1000;

const isStandalone = () => {
  try { return window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true; } catch { return false; }
};

export const InstallApp: React.FC = () => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator as any).maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const inApp = /FBAN|FBAV|Instagram|Line\/|Snapchat|Messenger|; wv\)|WhatsApp|TikTok|MicroMessenger/i.test(ua);
  const [evt, setEvt] = useState<any>(() => (window as any).__bipEvent || null);
  const [installed, setInstalled] = useState(isStandalone());
  const [hidden, setHidden] = useState(() => { try { const t = Number(localStorage.getItem(DISMISS_KEY) || 0); return !!t && Date.now() - t < DISMISS_MS; } catch { return false; } });
  const [help, setHelp] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onBip = (e: any) => { e.preventDefault(); (window as any).__bipEvent = e; setEvt(e); };
    const onInst = () => { setInstalled(true); (window as any).__bipEvent = null; setEvt(null); };
    window.addEventListener('beforeinstallprompt', onBip);
    window.addEventListener('appinstalled', onInst);
    return () => { window.removeEventListener('beforeinstallprompt', onBip); window.removeEventListener('appinstalled', onInst); };
  }, []);

  if (installed || hidden || !(isIOS || isAndroid)) return null;

  const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { } setHidden(true); };
  const install = async () => {
    if (evt) {
      try { evt.prompt(); const r = await evt.userChoice; if (r?.outcome === 'accepted') setInstalled(true); } catch { }
      (window as any).__bipEvent = null; setEvt(null);
      return;
    }
    setHelp(true);
  };
  const url = typeof location !== 'undefined' ? location.href : '';
  const chromeIntent = `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt('انسخ الرابط:', url); } };

  return (
    <>
      <div className="fixed bottom-0 inset-x-0 z-[60] p-3 pointer-events-none" dir="rtl">
        <div className="pointer-events-auto max-w-md mx-auto bg-white border-2 border-brand-300 shadow-xl rounded-2xl p-3 flex items-center gap-3">
          <div className="bg-brand-600 text-white rounded-xl p-2.5"><Download size={22} /></div>
          <div className="flex-1 min-w-0">
            <div className="font-black text-sm text-gray-800">ثبّت التطبيق على موبايلك</div>
            <div className="text-[11px] text-gray-500">أيقونة على الشاشة الرئيسية وفتح أسرع.</div>
          </div>
          <button onClick={install} className="px-3 py-2 rounded-lg bg-brand-600 text-white text-xs font-bold whitespace-nowrap">{evt ? 'تثبيت' : 'إزاي؟'}</button>
          <button onClick={dismiss} aria-label="إخفاء" className="p-1 text-gray-400"><X size={16} /></button>
        </div>
      </div>

      {help && (
        <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center p-3" dir="rtl" onClick={() => setHelp(false)}>
          <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between"><div className="font-black text-lg">تثبيت التطبيق</div><button onClick={() => setHelp(false)}><X size={18} /></button></div>

            {inApp ? (
              <div className="space-y-3 text-sm">
                <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 font-bold text-amber-900">إنت فاتح الرابط من جوه تطبيق تاني (واتساب / فيسبوك...). المتصفح اللي جوه التطبيقات مبيعملش تثبيت.</div>
                {isAndroid && <a href={chromeIntent} className="block text-center px-4 py-3 rounded-lg bg-brand-600 text-white font-bold">افتح في Chrome</a>}
                <button onClick={copy} className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg border-2 border-brand-300 font-bold"><Copy size={16} />{copied ? 'تم النسخ ✓' : 'انسخ الرابط وافتحه في المتصفح'}</button>
                <div className="text-xs text-gray-500">أو من النقط التلاتة فوق اختار «فتح في المتصفح».</div>
              </div>
            ) : isIOS ? (
              <ol className="space-y-3 text-sm list-decimal pr-5">
                <li>افتح الرابط في <b>Safari</b> (مش من جوه تطبيق تاني).</li>
                <li>دوس على زرار المشاركة <Share size={14} className="inline mx-1" /> اللي تحت.</li>
                <li>اختار <b>«إضافة إلى الشاشة الرئيسية»</b> (Add to Home Screen).</li>
                <li>دوس <b>إضافة</b>، وهتلاقي الأيقونة على الشاشة.</li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm list-decimal pr-5">
                <li>افتح الرابط في <b>Chrome</b>.</li>
                <li>دوس على النقط التلاتة <MoreVertical size={14} className="inline mx-1" /> فوق.</li>
                <li>اختار <b>«تثبيت التطبيق»</b> (Install app)، ولو مش موجودة اختار <b>«إضافة إلى الشاشة الرئيسية»</b>.</li>
                <li>أكّد، وهتلاقي الأيقونة على الشاشة الرئيسية.</li>
                <li className="text-xs text-gray-500 list-none -mr-5 pr-5">لو الخيارين مش ظاهرين: اقفل الصفحة، افتحها من جديد وسيبها نص دقيقة، وبعدين جرّب تاني.</li>
              </ol>
            )}
            <button onClick={() => setHelp(false)} className="w-full py-2.5 rounded-lg bg-gray-100 font-bold text-sm">تمام</button>
          </div>
        </div>
      )}
    </>
  );
};
