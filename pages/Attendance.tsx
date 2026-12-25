import React, { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, deleteField } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { setDoc, updateDoc } from '../utils/firestoreOffline';
import { useERP } from '../context/ERPContext';
import { canDo, isFullAdmin } from '../utils/permissions';
import { BUSINESS_DAY_START_HOUR } from '../utils/businessDay';
import { Fingerprint, MapPin, Plus, Trash2, Crosshair, LogIn, LogOut, Pencil, X } from 'lucide-react';

// ===== الحضور والانصراف: مهمات لها موقع ونطاق بالمتر. الموظف يبصم (حضور/انصراف) بس لو جوه النطاق =====
// التخزين: settings/attTasks (المهمات) · settings/attEnroll (البصمات المفعّلة) · settings/att_YYYY-MM (بصمات الشهر)

type Period = 'OPEN' | 'DAY' | 'WEEK' | 'MONTH' | 'CUSTOM';
interface AttPlace { id: string; name: string; lat: number; lng: number; radius: number }
interface AttTask { id: string; name: string; lat: number; lng: number; radius: number; userIds: string[]; active: boolean; notes?: string; placeId?: string; period?: Period; startDate?: string; endDate?: string }
const PERIOD_LABEL: Record<Period, string> = { OPEN: 'مفتوحة (دايمًا)', DAY: 'يوم واحد', WEEK: 'أسبوع (7 أيام)', MONTH: 'شهر', CUSTOM: 'فترة محددة' };
const addDaysStr = (day: string, n: number) => { const [y, m, d] = day.split('-').map(Number); const x = new Date(y, m - 1, d + n, 12); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const addMonthStr = (day: string) => { const [y, m, d] = day.split('-').map(Number); const x = new Date(y, m, d - 1, 12); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const periodEnd = (mode: Period, start: string, cur?: string) => mode === 'DAY' ? start : mode === 'WEEK' ? addDaysStr(start, 6) : mode === 'MONTH' ? addMonthStr(start) : mode === 'CUSTOM' ? (cur || start) : '';
// المهمة سارية النهارده؟ (بتتحسب بيوم العمل 8ص→8ص)
const inPeriod = (t: AttTask, day: string) => (!t.startDate || day >= t.startDate) && (!t.endDate || day <= t.endDate);
interface Punch { id: string; taskId: string; taskName: string; userId: string; userName: string; type: 'IN' | 'OUT'; ts: number; lat: number; lng: number; acc: number; dist: number }
interface Enroll { userId: string; credId: string; label: string; at: number }

const MAX_ACCURACY = 100; // دقة الـ GPS المقبولة بالمتر (أضعف من كده بنرفض عشان القياس مايبقاش تخمين)

const toRad = (d: number) => (d * Math.PI) / 180;
export const distanceMeters = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
};

const b64u = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s: string) => { const p = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4); const bin = atob(p); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));

const getPos = (): Promise<GeolocationPosition> => new Promise((res, rej) => {
  if (!navigator.geolocation) return rej(new Error('الجهاز ده مش بيدعم تحديد الموقع.'));
  navigator.geolocation.getCurrentPosition(res, err => {
    rej(new Error(err.code === 1 ? 'لازم تسمح للمتصفح بالوصول للموقع (Location) من الإعدادات.' : err.code === 3 ? 'تحديد الموقع أخد وقت طويل. اطلع مكان مفتوح وجرّب تاني.' : 'مش قادر أحدد موقعك. تأكد إن الـ GPS شغال.'));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});

const monthKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const dayStr = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// يوم العمل: من 8 ص لـ 8 ص اليوم التالي. أي بصمة قبل 8 ص بتتحسب على يوم العمل اللي قبله
const bizDay = (ms: number) => dayStr(ms - BUSINESS_DAY_START_HOUR * 3600000);
const bizStartMs = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, BUSINESS_DAY_START_HOUR, 0, 0, 0).getTime(); };
const bizEndMs = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + 1, BUSINESS_DAY_START_HOUR, 0, 0, 0).getTime(); };
const fmtTime = (ms: number) => new Date(ms).toLocaleString('en-GB', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtDur = (ms: number) => { const m = Math.max(0, Math.round(ms / 60000)); return `${Math.floor(m / 60)} س ${m % 60} د`; };
const monthsBetween = (fromMs: number, toMs: number) => {
  const out: string[] = []; const d = new Date(fromMs); d.setDate(1); d.setHours(0, 0, 0, 0);
  while (d.getTime() <= toMs && out.length < 24) { out.push(monthKey(d.getTime())); d.setMonth(d.getMonth() + 1); }
  return out;
};

export const Attendance: React.FC = () => {
  const { currentUser, users } = useERP() as any;
  const me = currentUser as any;
  const canManage = isFullAdmin(me) || canDo(me, 'attendance.manage');
  const canTasks = isFullAdmin(me) || canDo(me, 'attendance.tasks');
  const canDelTask = isFullAdmin(me) || canDo(me, 'attendance.delete');
  const [tab, setTab] = useState<'mine' | 'tasks' | 'report' | 'enroll'>('mine');
  const [tasks, setTasks] = useState<AttTask[]>([]);
  const [places, setPlaces] = useState<AttPlace[]>([]);
  const [enroll, setEnroll] = useState<Record<string, Enroll>>({});
  const [enrollLoaded, setEnrollLoaded] = useState(false);
  const [punchByMonth, setPunchByMonth] = useState<Record<string, Punch[]>>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // فلاتر التقرير
  const todayMs = Date.now();
  const [from, setFrom] = useState(() => { const d = new Date(bizDay(todayMs) + 'T12:00:00'); d.setDate(1); return dayStr(d.getTime()); });
  const [to, setTo] = useState(() => bizDay(todayMs));
  const [fTask, setFTask] = useState('');
  const [fUser, setFUser] = useState('');

  const fromMs = useMemo(() => bizStartMs(from), [from]);
  const toMs = useMemo(() => bizEndMs(to) - 1, [to]);
  // الشهور المحمّلة: الحالي والسابق (عشان انصراف بعد حضور في آخر الشهر) + شهور التقرير
  const monthKeys = useMemo(() => {
    const set = new Set<string>([monthKey(todayMs), monthKey(todayMs - 31 * 864e5)]);
    if (canManage && tab === 'report') monthsBetween(fromMs - 864e5, toMs).forEach(k => set.add(k));
    return Array.from(set).sort();
  }, [canManage, tab, fromMs, toMs, todayMs]);

  useEffect(() => {
    const u1 = onSnapshot(doc(db, 'settings', 'attTasks'), s => setTasks((s.exists() ? (s.data() as any).list : []) || []), () => { });
    const u2 = onSnapshot(doc(db, 'settings', 'attEnroll'), s => { setEnroll((s.exists() ? (s.data() as any).e : {}) || {}); setEnrollLoaded(true); }, () => setEnrollLoaded(true));
    const u3 = onSnapshot(doc(db, 'settings', 'attPlaces'), s => setPlaces((s.exists() ? (s.data() as any).list : []) || []), () => { });
    return () => { u1(); u2(); u3(); };
  }, []);
  useEffect(() => {
    const unsubs = monthKeys.map(k => onSnapshot(doc(db, 'settings', `att_${k}`), s => {
      const p = s.exists() ? Object.values(((s.data() as any).p || {}) as Record<string, Punch>) : [];
      setPunchByMonth(prev => ({ ...prev, [k]: p }));
    }, () => { }));
    return () => unsubs.forEach(u => u());
  }, [monthKeys.join('|')]);

  const allPunches = useMemo(() => Object.values(punchByMonth).flat().sort((a, b) => a.ts - b.ts), [punchByMonth]);
  const userList: any[] = (users || []) as any[];
  const nameOf = (id: string) => userList.find(u => String(u.id) === String(id))?.fullName || id;

  // حالة الموظف في المهمة: آخر بصمة IN من غير OUT = شغال
  const openIn = (taskId: string, userId: string): Punch | null => {
    const mine = allPunches.filter(p => p.taskId === taskId && p.userId === userId);
    const last = mine[mine.length - 1];
    // الحضور المفتوح بس لو لسه في نفس يوم العمل؛ لو عدّى 8 ص اليوم اللي بعده بيتحسب «حضور من غير انصراف»
    return last && last.type === 'IN' && Date.now() < bizEndMs(bizDay(last.ts)) ? last : null;
  };
  const forgotten = (taskId: string, userId: string): Punch | null => {
    const mine = allPunches.filter(p => p.taskId === taskId && p.userId === userId);
    const last = mine[mine.length - 1];
    return last && last.type === 'IN' && Date.now() >= bizEndMs(bizDay(last.ts)) ? last : null;
  };

  // ===== البصمة (WebAuthn: بصمة/وش/قفل الجهاز) =====
  const credKeyLocal = `att_cred_${me?.id}`;
  const hasWebAuthn = typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
  const enrolledHere = () => {
    const local = localStorage.getItem(credKeyLocal);
    if (!local) return false;
    if (!enrollLoaded) return true;
    return Object.values(enroll).some(e => e.userId === String(me.id) && e.credId === local);
  };
  const enrollDevice = async () => {
    const cred: any = await navigator.credentials.create({
      publicKey: {
        challenge: rand(32), rp: { name: 'بورصة النجار', id: location.hostname },
        user: { id: new TextEncoder().encode(String(me.id)), name: String(me.username), displayName: String(me.fullName || me.username) },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000, attestation: 'none'
      }
    });
    if (!cred) throw new Error('التفعيل اتلغى.');
    const credId = b64u(cred.rawId);
    localStorage.setItem(credKeyLocal, credId);
    const label = `${navigator.platform || 'جهاز'} · ${new Date().toLocaleDateString('en-GB')}`;
    await setDoc(doc(db, 'settings', 'attEnroll'), { e: { [`${me.id}_${credId.slice(0, 24)}`]: { userId: String(me.id), credId, label, at: Date.now() } } }, { merge: true });
  };
  const verifyFingerprint = async () => {
    if (!hasWebAuthn || !window.isSecureContext) throw new Error('الجهاز أو المتصفح ده مش بيدعم البصمة. افتح البرنامج من Chrome على الموبايل.');
    if (!enrolledHere()) {
      if (!window.confirm('لازم تفعّل البصمة على الجهاز ده الأول (مرة واحدة). هيطلب منك بصمتك أو قفل الجهاز. نكمل؟')) throw new Error('لازم تفعّل البصمة عشان تسجّل الحضور.');
      await enrollDevice(); // التفعيل نفسه بيطلب بصمة المستخدم
      return;
    }
    const id = fromB64u(localStorage.getItem(credKeyLocal) as string);
    const a = await navigator.credentials.get({ publicKey: { challenge: rand(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id, transports: ['internal'] as any }], userVerification: 'required', timeout: 60000 } });
    if (!a) throw new Error('البصمة ما اتأكدتش.');
  };

  const punch = async (task: AttTask, type: 'IN' | 'OUT') => {
    if (busy) return;
    setMsg(null); setBusy(task.id + type);
    try {
      const open = openIn(task.id, String(me.id));
      if (type === 'IN' && !(task.active && inPeriod(task, bizDay(Date.now())))) throw new Error('المهمة دي مش سارية النهارده (خارج فترتها أو موقوفة).');
      if (type === 'IN' && open) throw new Error(`إنت مسجّل حضور بالفعل من ${fmtTime(open.ts)}. سجّل انصراف الأول.`);
      if (type === 'OUT' && !open) throw new Error('مفيش حضور مفتوح للمهمة دي. سجّل حضور الأول.');
      const pos = await getPos();
      const { latitude, longitude, accuracy } = pos.coords;
      if (accuracy > Math.min(MAX_ACCURACY, Math.max(25, task.radius * 2))) throw new Error(`إشارة الموقع ضعيفة (دقة ${Math.round(accuracy)} متر). اطلع مكان مفتوح وشغّل الـ GPS وجرّب تاني.`);
      const dist = distanceMeters(latitude, longitude, task.lat, task.lng);
      if (dist > task.radius) throw new Error(`إنت خارج نطاق المهمة: على بعد ${Math.round(dist)} متر، والمسموح ${task.radius} متر. البصمة ما اتسجلتش.`);
      await verifyFingerprint();
      const ts = Date.now();
      const p: Punch = { id: `P${ts}_${Math.random().toString(36).slice(2, 6)}`, taskId: task.id, taskName: task.name, userId: String(me.id), userName: String(me.fullName || me.username), type, ts, lat: latitude, lng: longitude, acc: Math.round(accuracy), dist: Math.round(dist) };
      await setDoc(doc(db, 'settings', `att_${monthKey(ts)}`), { p: { [p.id]: p } }, { merge: true });
      setPunchByMonth(prev => { const k = monthKey(ts); return { ...prev, [k]: [...(prev[k] || []).filter(x => x.id !== p.id), p] }; });
      setMsg({ ok: true, text: `${type === 'IN' ? 'تم تسجيل الحضور' : 'تم تسجيل الانصراف'} ${fmtTime(ts)} (على بعد ${Math.round(dist)} متر من الموقع)` });
    } catch (e: any) {
      const m = e?.name === 'NotAllowedError' ? 'البصمة اتلغت أو ما اتقبلتش.' : (e?.message || 'حصل خطأ');
      setMsg({ ok: false, text: m });
    } finally { setBusy(''); }
  };

  // ===== إدارة المهمات =====
  const blank: AttTask = { id: '', name: '', lat: 0, lng: 0, radius: 100, userIds: [], active: true, notes: '', period: 'OPEN', startDate: '', endDate: '' };
  // ===== المواقع المسجّلة (فرع المرج، فرع النزهة...) =====
  const blankPlace: AttPlace = { id: '', name: '', lat: 0, lng: 0, radius: 100 };
  const [placeEdit, setPlaceEdit] = useState<AttPlace | null>(null);
  const [placeInfo, setPlaceInfo] = useState('');
  const savePlaces = async (list: AttPlace[]) => { if (!canTasks) return; await setDoc(doc(db, 'settings', 'attPlaces'), { list }); setPlaces(list); };
  const placeMyLocation = async () => {
    setPlaceInfo('بحدد موقعك...');
    try { const p = await getPos(); setPlaceEdit(e => e ? { ...e, lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) } : e); setPlaceInfo(`تم. دقة الموقع ${Math.round(p.coords.accuracy)} متر`); }
    catch (e: any) { setPlaceInfo(e.message); }
  };
  const submitPlace = async () => {
    if (!placeEdit) return;
    if (!placeEdit.name.trim()) return alert('اكتب اسم الموقع.');
    if (!placeEdit.lat && !placeEdit.lng) return alert('حدد الموقع (موقعي الحالي أو الإحداثيات).');
    if (Math.abs(placeEdit.lat) > 90 || Math.abs(placeEdit.lng) > 180) return alert('الإحداثيات غير صحيحة.');
    if (!(placeEdit.radius >= 5)) return alert('النطاق لازم يكون 5 متر على الأقل.');
    const pl = { ...placeEdit, name: placeEdit.name.trim(), id: placeEdit.id || `P${Date.now()}` };
    await savePlaces(placeEdit.id ? places.map(x => x.id === pl.id ? pl : x) : [...places, pl]);
    // المهمات المربوطة بالموقع ده بتاخد الإحداثيات الجديدة
    if (placeEdit.id && tasks.some(x => x.placeId === pl.id)) await saveTasks(tasks.map(x => x.placeId === pl.id ? { ...x, lat: pl.lat, lng: pl.lng, radius: pl.radius } : x));
    setPlaceEdit(null); setPlaceInfo('');
  };
  const delPlace = async (p: AttPlace) => {
    if (!window.confirm(`حذف الموقع «${p.name}»؟ المهمات اللي عليه بتفضل بإحداثياتها.`)) return;
    await savePlaces(places.filter(x => x.id !== p.id));
  };
  const pickPlace = (id: string) => {
    if (!edit) return;
    const pl = places.find(x => x.id === id);
    if (!pl) { setEdit({ ...edit, placeId: '' }); return; }
    setEdit({ ...edit, placeId: pl.id, lat: pl.lat, lng: pl.lng, radius: pl.radius, name: edit.name.trim() ? edit.name : pl.name });
  };
  const setPeriod = (mode: Period, start?: string) => {
    if (!edit) return;
    const st = start ?? (edit.startDate || bizDay(Date.now()));
    if (mode === 'OPEN') return setEdit({ ...edit, period: mode, startDate: '', endDate: '' });
    setEdit({ ...edit, period: mode, startDate: st, endDate: periodEnd(mode, st, edit.endDate) });
  };
  const [edit, setEdit] = useState<AttTask | null>(null);
  const [locInfo, setLocInfo] = useState('');
  const saveTasks = async (list: AttTask[]) => { if (!canTasks) return; await setDoc(doc(db, 'settings', 'attTasks'), { list }); setTasks(list); };
  const useMyLocation = async () => {
    setLocInfo('بحدد موقعك...');
    try { const p = await getPos(); setEdit(e => e ? { ...e, lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) } : e); setLocInfo(`تم. دقة الموقع ${Math.round(p.coords.accuracy)} متر${p.coords.accuracy > MAX_ACCURACY ? ' (ضعيفة، جرّب مكان مفتوح)' : ''}`); }
    catch (e: any) { setLocInfo(e.message); }
  };
  const submitTask = async () => {
    if (!edit) return;
    if (!edit.name.trim()) return alert('اكتب اسم المهمة.');
    if (!edit.lat && !edit.lng) return alert('حدد موقع المهمة (زرار «موقعي الحالي» أو اكتب الإحداثيات).');
    if (Math.abs(edit.lat) > 90 || Math.abs(edit.lng) > 180) return alert('الإحداثيات غير صحيحة.');
    if (!(edit.radius >= 5)) return alert('النطاق لازم يكون 5 متر على الأقل.');
    if ((edit.period || 'OPEN') !== 'OPEN') {
      if (!edit.startDate || !edit.endDate) return alert('حدد تاريخ البداية والنهاية.');
      if (edit.endDate < edit.startDate) return alert('تاريخ النهاية قبل البداية.');
    }
    if (!edit.userIds.length && !window.confirm('محدّدتش موظفين للمهمة دي. تحفظها كده؟')) return;
    const t = { ...edit, name: edit.name.trim(), id: edit.id || `T${Date.now()}` };
    await saveTasks(edit.id ? tasks.map(x => x.id === edit.id ? t : x) : [...tasks, t]);
    setEdit(null); setLocInfo('');
  };
  // حذف سطر من التقرير = مسح بصمة الحضور وبصمة الانصراف بتوعه (بصلاحية الحذف)
  const delSession = async (s: { user: string; task: string; inP?: Punch; outP?: Punch }) => {
    if (!canDelTask) return;
    const ps = [s.inP, s.outP].filter(Boolean) as Punch[];
    if (!ps.length) return;
    if (!window.confirm(`حذف السطر ده من التقرير؟\n${s.user} — ${s.task}\n${s.inP ? 'حضور ' + fmtTime(s.inP.ts) : ''}${s.outP ? ' · انصراف ' + fmtTime(s.outP.ts) : ''}\nمش هينفع ترجعه.`)) return;
    try {
      for (const p of ps) await updateDoc(doc(db, 'settings', `att_${monthKey(p.ts)}`), { [`p.${p.id}`]: deleteField() } as any);
    } catch (e: any) { alert('ما اتحذفش: ' + (e?.message || e)); }
  };
  const delTask = async (t: AttTask) => {
    if (!canDelTask) return;
    const started = !!t.startDate && bizDay(Date.now()) >= t.startDate;
    const hasPunch = allPunches.some(p => p.taskId === t.id);
    if (!window.confirm(`حذف المهمة «${t.name}»؟${started || hasPunch ? '\nالمهمة بدأت' + (hasPunch ? ' وعليها بصمات' : '') + ' ومش هتظهر للموظفين تاني.' : ''}\nالبصمات القديمة بتفضل في التقرير.`)) return;
    await saveTasks(tasks.filter(x => x.id !== t.id));
  };

  // ===== التقرير: كل حضور مع انصرافه =====
  const sessions = useMemo(() => {
    const by: Record<string, Punch[]> = {};
    allPunches.forEach(p => { (by[`${p.taskId}|${p.userId}`] ||= []).push(p); });
    const out: { task: string; taskId: string; userId: string; user: string; inP?: Punch; outP?: Punch }[] = [];
    Object.values(by).forEach(list => {
      let cur: Punch | undefined;
      list.forEach(p => {
        if (p.type === 'IN') { if (cur) out.push({ task: cur.taskName, taskId: cur.taskId, userId: cur.userId, user: cur.userName, inP: cur }); cur = p; }
        else if (cur && bizDay(cur.ts) === bizDay(p.ts)) { out.push({ task: p.taskName, taskId: p.taskId, userId: p.userId, user: p.userName, inP: cur, outP: p }); cur = undefined; }
        else { if (cur) out.push({ task: cur.taskName, taskId: cur.taskId, userId: cur.userId, user: cur.userName, inP: cur }); cur = undefined; out.push({ task: p.taskName, taskId: p.taskId, userId: p.userId, user: p.userName, outP: p }); }
      });
      if (cur) out.push({ task: cur.taskName, taskId: cur.taskId, userId: cur.userId, user: cur.userName, inP: cur });
    });
    return out.filter(s => {
      const t = (s.inP || s.outP)!.ts;
      return t >= fromMs && t <= toMs && (!fTask || s.taskId === fTask) && (!fUser || s.userId === fUser);
    }).sort((a, b) => ((b.inP || b.outP)!.ts) - ((a.inP || a.outP)!.ts));
  }, [allPunches, fromMs, toMs, fTask, fUser]);
  const totals = useMemo(() => {
    const m: Record<string, { name: string; ms: number; days: Set<string>; missing: number }> = {};
    sessions.forEach(s => {
      const r = (m[s.userId] ||= { name: s.user, ms: 0, days: new Set(), missing: 0 });
      if (s.inP && s.outP) { r.ms += s.outP.ts - s.inP.ts; r.days.add(bizDay(s.inP.ts)); }
      else if (s.inP && Date.now() >= bizEndMs(bizDay(s.inP.ts))) r.missing++;
    });
    return Object.values(m);
  }, [sessions]);

  const myTasks = tasks.filter(t => t.userIds.map(String).includes(String(me?.id)) && ((t.active && inPeriod(t, bizDay(Date.now()))) || !!openIn(t.id, String(me?.id))));
  const myPunches = allPunches.filter(p => p.userId === String(me?.id)).slice(-8).reverse();

  const TabBtn = ({ id, label }: { id: typeof tab; label: string }) => (
    <button onClick={() => { setTab(id); setMsg(null); }} className={`px-4 py-2 rounded-lg text-sm font-bold border ${tab === id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-200'}`}>{label}</button>
  );

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 p-5 flex items-center gap-3">
        <Fingerprint className="text-indigo-600" size={30} />
        <div>
          <h2 className="text-xl font-bold text-gray-800">الحضور والانصراف</h2>
          <p className="text-xs text-gray-500">البصمة بتتسجل بس لو إنت جوه نطاق موقع المهمة.</p>
        </div>
      </div>

      <div className={`flex flex-wrap gap-2 ${(canTasks || canManage) ? '' : 'hidden'}`}>
        <TabBtn id="mine" label="مهماتي" />
        {canTasks && <TabBtn id="tasks" label="إدارة المهمات" />}
        {canManage && <TabBtn id="report" label="التقرير" />}
        {canManage && <TabBtn id="enroll" label="البصمات المفعّلة" />}
      </div>

      {msg && <div className={`p-3 rounded-lg text-sm font-bold border ${msg.ok ? 'bg-green-50 border-green-300 text-green-800' : 'bg-red-50 border-red-300 text-red-800'}`}>{msg.text}</div>}

      {tab === 'mine' && (
        <div className="space-y-4">
          {myTasks.length === 0 && <div className="bg-white rounded-xl border p-8 text-center text-gray-400 font-bold">مفيش مهمات متسجّلة عليك دلوقتي.</div>}
          {myTasks.map(t => {
            const open = openIn(t.id, String(me.id));
            return (
              <div key={t.id} className="bg-white rounded-xl shadow-sm border border-brand-100 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-lg text-gray-800 flex items-center gap-2"><MapPin size={18} className="text-red-500" />{t.name}</div>
                  <span className="text-xs text-gray-500">النطاق المسموح: {t.radius} متر</span>
                </div>
                {t.notes && <div className="text-xs text-gray-500">{t.notes}</div>}
                <div className={`text-sm font-bold ${open ? 'text-green-700' : 'text-gray-500'}`}>{open ? `✓ حضور مسجّل من ${fmtTime(open.ts)}` : 'مفيش حضور مفتوح'}</div>
                {!open && forgotten(t.id, String(me.id)) && <div className="text-xs font-bold text-red-600">⚠️ آخر حضور ({fmtTime(forgotten(t.id, String(me.id))!.ts)}) اتسجّل من غير انصراف وهيظهر في التقرير كده. تقدر تسجّل حضور جديد.</div>}
                <div className="grid grid-cols-2 gap-3">
                  <button disabled={!!busy || !!open} onClick={() => punch(t, 'IN')} className="flex items-center justify-center gap-2 py-3 rounded-xl bg-green-600 text-white font-bold disabled:opacity-40"><LogIn size={18} />{busy === t.id + 'IN' ? 'جاري...' : 'بصمة حضور'}</button>
                  <button disabled={!!busy || !open} onClick={() => punch(t, 'OUT')} className="flex items-center justify-center gap-2 py-3 rounded-xl bg-orange-600 text-white font-bold disabled:opacity-40"><LogOut size={18} />{busy === t.id + 'OUT' ? 'جاري...' : 'بصمة انصراف'}</button>
                </div>
              </div>
            );
          })}
          {myPunches.length > 0 && (
            <div className="bg-white rounded-xl border p-4">
              <div className="font-bold text-sm text-gray-700 mb-2">آخر بصماتك</div>
              <div className="divide-y text-sm">
                {myPunches.map(p => <div key={p.id} className="py-1.5 flex flex-wrap gap-x-4"><span className={p.type === 'IN' ? 'text-green-700 font-bold' : 'text-orange-700 font-bold'}>{p.type === 'IN' ? 'حضور' : 'انصراف'}</span><span>{p.taskName}</span><span className="text-gray-500">{fmtTime(p.ts)}</span><span className="text-gray-400 text-xs">{p.dist} م</span></div>)}
              </div>
            </div>
          )}
          {!hasWebAuthn && <div className="text-xs text-red-600 font-bold">المتصفح ده مش بيدعم البصمة. استخدم Chrome على الموبايل.</div>}
        </div>
      )}

      {tab === 'tasks' && canTasks && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-gray-800 flex items-center gap-2"><MapPin size={16} className="text-red-500" />المواقع المسجّلة (مرة واحدة وتفضل محفوظة)</div>
              <button onClick={() => { setPlaceEdit({ ...blankPlace }); setPlaceInfo(''); }} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border-2 border-indigo-500 text-indigo-700 font-bold text-xs"><Plus size={14} />موقع جديد</button>
            </div>
            {placeEdit && (
              <div className="border-2 border-indigo-200 rounded-lg p-3 space-y-3">
                <div className="grid md:grid-cols-4 gap-3">
                  <label className="text-xs font-bold text-gray-700 md:col-span-2">اسم الموقع<input className="mt-1 w-full border rounded-lg p-2 font-normal text-sm" value={placeEdit.name} onChange={e => setPlaceEdit({ ...placeEdit, name: e.target.value })} placeholder="مثال: فرع المرج" /></label>
                  <label className="text-xs font-bold text-gray-700">خط العرض<input type="number" step="any" dir="ltr" className="mt-1 w-full border rounded-lg p-2 font-normal text-sm" value={placeEdit.lat || ''} onChange={e => setPlaceEdit({ ...placeEdit, lat: Number(e.target.value) })} /></label>
                  <label className="text-xs font-bold text-gray-700">خط الطول<input type="number" step="any" dir="ltr" className="mt-1 w-full border rounded-lg p-2 font-normal text-sm" value={placeEdit.lng || ''} onChange={e => setPlaceEdit({ ...placeEdit, lng: Number(e.target.value) })} /></label>
                  <label className="text-xs font-bold text-gray-700">النطاق (متر)<input type="number" min={5} className="mt-1 w-full border rounded-lg p-2 font-normal text-sm" value={placeEdit.radius} onChange={e => setPlaceEdit({ ...placeEdit, radius: Number(e.target.value) })} /></label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button onClick={placeMyLocation} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"><Crosshair size={14} />موقعي الحالي</button>
                  {placeInfo && <span className="text-xs text-gray-600">{placeInfo}</span>}
                  <button onClick={submitPlace} className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold text-xs">حفظ الموقع</button>
                  <button onClick={() => setPlaceEdit(null)} className="px-4 py-1.5 rounded-lg border text-xs font-bold">إلغاء</button>
                </div>
              </div>
            )}
            {places.length === 0 && !placeEdit && <div className="text-xs text-gray-400 font-bold">مفيش مواقع متسجّلة. ضيف فرع المرج وفرع النزهة وأي موقع بتتكرر عليه المهمات.</div>}
            <div className="grid md:grid-cols-2 gap-2">
              {places.map(p => (
                <div key={p.id} className="border rounded-lg p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0"><div className="font-bold text-sm text-gray-800">{p.name}</div><a target="_blank" rel="noreferrer" className="text-[11px] text-blue-700 underline" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`}>{p.lat}, {p.lng}</a> <span className="text-[11px] text-gray-500">· {p.radius} متر</span></div>
                  <div className="flex gap-1.5 shrink-0"><button onClick={() => { setPlaceEdit({ ...p }); setPlaceInfo(''); }} className="p-1.5 rounded-lg border"><Pencil size={14} /></button><button onClick={() => delPlace(p)} className="p-1.5 rounded-lg border text-red-600"><Trash2 size={14} /></button></div>
                </div>
              ))}
            </div>
          </div>
          <button onClick={() => { setEdit({ ...blank }); setLocInfo(''); }} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white font-bold text-sm"><Plus size={16} />مهمة جديدة</button>
          {edit && (
            <div className="bg-white rounded-xl border-2 border-indigo-200 p-5 space-y-4">
              <div className="flex justify-between items-center"><div className="font-bold text-indigo-800">{edit.id ? 'تعديل مهمة' : 'مهمة جديدة'}</div><button onClick={() => setEdit(null)}><X size={18} /></button></div>
              <div className="grid md:grid-cols-2 gap-3">
                <label className="text-sm font-bold text-gray-700">اسم المهمة<input className="mt-1 w-full border rounded-lg p-2.5 font-normal" value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} placeholder="مثال: تركيب كاميرات - موقع العبور" /></label>
                <label className="text-sm font-bold text-gray-700">النطاق المسموح (متر)<input type="number" min={5} className="mt-1 w-full border rounded-lg p-2.5 font-normal" value={edit.radius} onChange={e => setEdit({ ...edit, radius: Number(e.target.value) })} /></label>
                <label className="text-sm font-bold text-gray-700">خط العرض (Latitude)<input type="number" step="any" dir="ltr" className="mt-1 w-full border rounded-lg p-2.5 font-normal" value={edit.lat || ''} onChange={e => setEdit({ ...edit, lat: Number(e.target.value) })} /></label>
                <label className="text-sm font-bold text-gray-700">خط الطول (Longitude)<input type="number" step="any" dir="ltr" className="mt-1 w-full border rounded-lg p-2.5 font-normal" value={edit.lng || ''} onChange={e => setEdit({ ...edit, lng: Number(e.target.value) })} /></label>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button onClick={useMyLocation} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-bold"><Crosshair size={16} />موقعي الحالي</button>
                {!!(edit.lat || edit.lng) && <a target="_blank" rel="noreferrer" className="text-sm text-blue-700 underline font-bold" href={`https://www.google.com/maps?q=${edit.lat},${edit.lng}`}>افتح الموقع على الخرائط</a>}
                {locInfo && <span className="text-xs text-gray-600">{locInfo}</span>}
              </div>
              <div className="grid md:grid-cols-2 gap-3 bg-indigo-50/50 border border-indigo-100 rounded-lg p-3">
                <label className="text-sm font-bold text-gray-700">الموقع المسجّل
                  <select className="mt-1 w-full border rounded-lg p-2.5 font-normal bg-white" value={edit.placeId || ''} onChange={e => pickPlace(e.target.value)}>
                    <option value="">موقع مخصص (اكتب الإحداثيات تحت)</option>
                    {places.map(p => <option key={p.id} value={p.id}>{p.name} ({p.radius} متر)</option>)}
                  </select>
                </label>
                <label className="text-sm font-bold text-gray-700">مدة المهمة
                  <select className="mt-1 w-full border rounded-lg p-2.5 font-normal bg-white" value={edit.period || 'OPEN'} onChange={e => setPeriod(e.target.value as Period)}>
                    {(Object.keys(PERIOD_LABEL) as Period[]).map(k => <option key={k} value={k}>{PERIOD_LABEL[k]}</option>)}
                  </select>
                </label>
                {(edit.period || 'OPEN') !== 'OPEN' && (<>
                  <label className="text-sm font-bold text-gray-700">من تاريخ<input type="date" className="mt-1 w-full border rounded-lg p-2.5 font-normal bg-white" value={edit.startDate || ''} onChange={e => setPeriod(edit.period || 'DAY', e.target.value)} /></label>
                  <label className="text-sm font-bold text-gray-700">لحد تاريخ (شامل)<input type="date" disabled={edit.period !== 'CUSTOM'} className="mt-1 w-full border rounded-lg p-2.5 font-normal bg-white disabled:bg-gray-100" value={edit.endDate || ''} onChange={e => setEdit({ ...edit, endDate: e.target.value })} /></label>
                </>)}
              </div>
              <label className="text-sm font-bold text-gray-700 block">ملاحظات<input className="mt-1 w-full border rounded-lg p-2.5 font-normal" value={edit.notes || ''} onChange={e => setEdit({ ...edit, notes: e.target.value })} /></label>
              <div>
                <div className="text-sm font-bold text-gray-700 mb-1">الموظفين المطلوب منهم البصمة</div>
                <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-1.5 max-h-48 overflow-auto border rounded-lg p-2">
                  {userList.map(u => { const id = String(u.id); const on = edit.userIds.map(String).includes(id); return (
                    <label key={id} className={`flex items-center gap-2 text-sm px-2 py-1.5 rounded cursor-pointer ${on ? 'bg-indigo-50' : ''}`}><input type="checkbox" checked={on} onChange={() => setEdit({ ...edit, userIds: on ? edit.userIds.filter(x => String(x) !== id) : [...edit.userIds, id] })} />{u.fullName || u.username}</label>
                  ); })}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={edit.active} onChange={e => setEdit({ ...edit, active: e.target.checked })} />المهمة شغالة (الموظفين يقدروا يبصموا)</label>
              <div className="flex gap-2"><button onClick={submitTask} className="px-5 py-2 rounded-lg bg-indigo-600 text-white font-bold text-sm">حفظ</button><button onClick={() => setEdit(null)} className="px-5 py-2 rounded-lg border text-sm font-bold">إلغاء</button></div>
            </div>
          )}
          <div className="space-y-3">
            {tasks.length === 0 && !edit && <div className="bg-white rounded-xl border p-8 text-center text-gray-400 font-bold">مفيش مهمات. اضغط «مهمة جديدة».</div>}
            {tasks.map(t => (
              <div key={t.id} className="bg-white rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-gray-800">{t.name} {!t.active && <span className="text-xs text-red-600">(موقوفة)</span>} {t.active && !inPeriod(t, bizDay(Date.now())) && <span className="text-xs text-orange-600">({t.startDate && bizDay(Date.now()) < t.startDate ? 'لسه ما بدأتش' : 'منتهية'})</span>}</div>
                  <div className="text-xs text-indigo-700 font-bold">{PERIOD_LABEL[t.period || 'OPEN']}{t.startDate ? `: ${t.startDate} ← ${t.endDate}` : ''}{t.placeId && places.find(p => p.id === t.placeId) ? ` · ${places.find(p => p.id === t.placeId)!.name}` : ''}</div>
                  <div className="text-xs text-gray-500">النطاق {t.radius} متر · {t.userIds.length} موظف: {t.userIds.map(nameOf).join('، ') || '—'}</div>
                  <a target="_blank" rel="noreferrer" className="text-xs text-blue-700 underline" href={`https://www.google.com/maps?q=${t.lat},${t.lng}`}>{t.lat}, {t.lng}</a>
                </div>
                <div className="flex gap-2"><button title="تكرار لفترة جديدة" onClick={() => { const mode = (t.period && t.period !== 'OPEN') ? t.period : 'DAY'; const st = t.endDate ? addDaysStr(t.endDate, 1) : bizDay(Date.now()); setEdit({ ...t, id: '', period: mode, startDate: st, endDate: periodEnd(mode, st, st) }); setLocInfo(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="px-2.5 rounded-lg border text-xs font-bold text-indigo-700">تكرار</button><button onClick={() => { setEdit({ ...t }); setLocInfo(''); }} className="p-2 rounded-lg border"><Pencil size={16} /></button>{canDelTask && <button title="حذف المهمة" onClick={() => delTask(t)} className="p-2 rounded-lg border text-red-600"><Trash2 size={16} /></button>}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'report' && canManage && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border p-4 grid sm:grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <label className="font-bold">من (يوم عمل)<input type="date" className="mt-1 w-full border rounded-lg p-2 font-normal" value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label className="font-bold">إلى (يوم عمل)<input type="date" className="mt-1 w-full border rounded-lg p-2 font-normal" value={to} onChange={e => setTo(e.target.value)} /></label>
            <label className="font-bold">المهمة<select className="mt-1 w-full border rounded-lg p-2 font-normal" value={fTask} onChange={e => setFTask(e.target.value)}><option value="">الكل</option>{tasks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label className="font-bold">الموظف<select className="mt-1 w-full border rounded-lg p-2 font-normal" value={fUser} onChange={e => setFUser(e.target.value)}><option value="">الكل</option>{userList.map(u => <option key={u.id} value={String(u.id)}>{u.fullName || u.username}</option>)}</select></label>
          </div>
          {totals.length > 0 && (
            <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 text-sm flex flex-wrap gap-x-6 gap-y-1">
              {totals.map(t => <span key={t.name} className="font-bold text-indigo-900">{t.name}: {fmtDur(t.ms)} · {t.days.size} يوم{t.missing ? <span className="text-red-600"> · {t.missing} من غير انصراف</span> : null}</span>)}
            </div>
          )}
          <div className="bg-white rounded-xl border overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-gray-50 text-gray-600"><tr><th className="p-3">يوم العمل</th><th className="p-3">الموظف</th><th className="p-3">المهمة</th><th className="p-3">الحضور</th><th className="p-3">الانصراف</th><th className="p-3">المدة</th><th className="p-3">البعد (م)</th>{canDelTask && <th className="p-3"></th>}</tr></thead>
              <tbody className="divide-y">
                {sessions.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-gray-400">مفيش بصمات في الفترة دي.</td></tr>}
                {sessions.map((s, i) => (
                  <tr key={i}>
                    <td className="p-3 whitespace-nowrap">{bizDay((s.inP || s.outP)!.ts)}</td><td className="p-3 font-bold">{s.user}</td><td className="p-3">{s.task}</td>
                    <td className="p-3">{s.inP ? fmtTime(s.inP.ts) : '—'}</td>
                    <td className="p-3">{s.outP ? fmtTime(s.outP.ts) : !s.inP ? '—' : Date.now() >= bizEndMs(bizDay(s.inP.ts)) ? <span className="text-red-600 font-bold">حضور بس — مبصمش انصراف</span> : <span className="text-green-700 font-bold">شغال دلوقتي</span>}</td>
                    <td className="p-3">{s.inP && s.outP ? fmtDur(s.outP.ts - s.inP.ts) : !s.inP ? <span className="text-red-600 text-xs">انصراف من غير حضور</span> : '—'}</td>
                    <td className="p-3 text-xs text-gray-500">{s.inP ? s.inP.dist : '—'} / {s.outP ? s.outP.dist : '—'}</td>
                    {canDelTask && <td className="p-3"><button title="حذف السطر من التقرير" onClick={() => delSession(s)} className="p-1.5 rounded-lg border text-red-600"><Trash2 size={14} /></button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'enroll' && canManage && (
        <div className="bg-white rounded-xl border p-4 space-y-2">
          <p className="text-xs text-gray-500">كل موظف بيفعّل البصمة مرة على موبايله. لو غيّر الموبايل أو ضاع، امسح تفعيله من هنا وهو يفعّلها تاني.</p>
          {Object.entries(enroll).length === 0 && <div className="text-gray-400 text-center p-6 font-bold">مفيش بصمات مفعّلة لسه.</div>}
          {Object.entries(enroll).map(([k, e]) => (
            <div key={k} className="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3 text-sm">
              <span className="font-bold">{nameOf(e.userId)}</span><span className="text-gray-500 text-xs">{e.label} · {fmtTime(e.at)}</span>
              <button onClick={async () => { if (window.confirm(`مسح تفعيل البصمة لـ ${nameOf(e.userId)}؟`)) await updateDoc(doc(db, 'settings', 'attEnroll'), { [`e.${k}`]: deleteField() } as any); }} className="px-3 py-1 rounded-lg border text-red-600 font-bold text-xs">مسح</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
