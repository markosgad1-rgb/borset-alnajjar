// نسخة احتياطية كاملة: بتتقرا مباشرة من السيرفر (مش من نسخة الجهاز) عشان مفيش حاجة تفوت.
// وبتتحفظ تلقائي كل يوم عمل (8ص) في فولدر بيختاره الأدمن مرة واحدة.
import { collection, getDocs, getDocsFromServer } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { currentBusinessDay } from './businessDay';
import { getPendingCount, isConnected } from './connectionStatus';

const COLLECTIONS = [
  'customers', 'suppliers', 'products', 'employees', 'invoices', 'purchases', 'treasury', 'users',
  'routes', 'routeSales', 'ledgerTrash', 'auditLog', 'invoiceIdLocks', 'purchaseIdLocks', 'settings',
  'retailItems', 'retailSales', 'retailBoxes', 'retailMoves', 'employeeMonths', 'employeeFiles', 'employeeLoans'
];

export interface FullBackupResult {
  json: string;
  fileName: string;
  counts: Record<string, number>;
  total: number;
  fromServer: boolean;      // true = كل الكولكشنز اتقرت من السيرفر
  pendingWrites: number;    // كتابات لسه ما اترفعتش وقت النسخة
  warnings: string[];
}

export const buildFullBackup = async (meta: { exportedBy?: string; companyLogo?: string } = {}): Promise<FullBackupResult> => {
  const warnings: string[] = [];
  const data: Record<string, any> = {};
  const counts: Record<string, number> = {};
  let fromServer = true;
  for (const name of COLLECTIONS) {
    let snap: any;
    try { snap = await getDocsFromServer(collection(db, name)); }
    catch (e) {
      fromServer = false;
      warnings.push(`تعذّر قراءة "${name}" من السيرفر، اتقرت من نسخة الجهاز`);
      try { snap = await getDocs(collection(db, name)); } catch { warnings.push(`فشلت قراءة "${name}" تمامًا`); counts[name] = 0; data[name] = name === 'settings' ? {} : []; continue; }
    }
    if (name === 'settings') {
      const s: Record<string, any> = {};
      snap.docs.forEach((d: any) => { s[d.id] = d.data(); });
      data.settings = s; counts[name] = snap.size;
    } else {
      const codeKeyed = ['customers', 'suppliers', 'products', 'employees'].includes(name);
      data[name] = snap.docs.map((d: any) => { const x = d.data(); return (!codeKeyed && x.id === undefined) ? { id: d.id, ...x } : x; });
      counts[name] = snap.size;
    }
  }
  const pendingWrites = getPendingCount();
  if (pendingWrites > 0) warnings.push(`فيه ${pendingWrites} عملية لسه ما اترفعتش للسيرفر وقت النسخة (مش داخلة فيها)`);
  if (!isConnected()) warnings.push('الجهاز مش متصل بالسيرفر وقت النسخة');
  if (meta.companyLogo) data.companyLogo = meta.companyLogo;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const backup = {
    version: '2.0',
    systemName: 'بورصة النجار لتجارة البيض',
    exportedAt: now.toISOString(),
    exportedBy: meta.exportedBy || 'مستخدم النظام',
    full: true,
    fromServer,
    pendingWrites,
    warnings,
    stats: { ...counts, customersCount: counts.customers, suppliersCount: counts.suppliers, invoicesCount: counts.invoices, purchasesCount: counts.purchases, productsCount: counts.products, treasuryCount: counts.treasury, employeesCount: counts.employees, usersCount: counts.users },
    data
  };
  return { json: JSON.stringify(backup), fileName: `backup_naggar_${stamp}.json`, counts, total, fromServer, pendingWrites, warnings };
};

export const downloadBlob = (json: string, fileName: string) => {
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click();
  setTimeout(() => { if (document.body.contains(a)) document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
};

// ---------- فولدر الحفظ التلقائي (File System Access API) ----------
const IDB_NAME = 'erp_backup_store', IDB_STORE = 'kv', HANDLE_KEY = 'dir';
const LAST_KEY = 'erp_autobackup_last';
export const fsSupported = () => typeof (window as any).showDirectoryPicker === 'function';

const idb = (): Promise<IDBDatabase> => new Promise((res, rej) => {
  const r = indexedDB.open(IDB_NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore(IDB_STORE); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const idbGet = async (k: string): Promise<any> => { const d = await idb(); return new Promise((res, rej) => { const q = d.transaction(IDB_STORE).objectStore(IDB_STORE).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
const idbSet = async (k: string, v: any) => { const d = await idb(); return new Promise<void>((res, rej) => { const tx = d.transaction(IDB_STORE, 'readwrite'); tx.objectStore(IDB_STORE).put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); };

export const getSavedDir = async (): Promise<any | null> => { try { return (await idbGet(HANDLE_KEY)) || null; } catch { return null; } };
export const pickBackupFolder = async (): Promise<any> => {
  const h = await (window as any).showDirectoryPicker({ mode: 'readwrite', id: 'erp-backup' });
  await idbSet(HANDLE_KEY, h);
  return h;
};
export const dirPermission = async (h: any, ask = false): Promise<'granted' | 'prompt' | 'denied'> => {
  try {
    const o = { mode: 'readwrite' };
    let p = await h.queryPermission(o);
    if (p !== 'granted' && ask) p = await h.requestPermission(o);
    return p;
  } catch { return 'denied'; }
};

export interface LastBackup { day: string; at: string; file: string; total: number; where: 'folder' | 'download'; warnings: string[] }
export const getLastBackup = (): LastBackup | null => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch { return null; } };
const setLastBackup = (b: LastBackup) => { try { localStorage.setItem(LAST_KEY, JSON.stringify(b)); } catch { /* ignore */ } };
export const isBackupDueToday = () => getLastBackup()?.day !== currentBusinessDay();

// بيكتب الملف في الفولدر ويتأكد إن الحجم اللي اتكتب هو نفسه. بيرمي خطأ لو فشل.
export const writeToFolder = async (h: any, json: string, fileName: string) => {
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const fh = await h.getFileHandle(fileName, { create: true });
  const w = await fh.createWritable();
  await w.write(blob); await w.close();
  const f = await fh.getFile();
  if (f.size !== blob.size) throw new Error('حجم الملف المحفوظ مختلف عن النسخة');
};

// نسخة كاملة: لو فيه فولدر مصرّح بيه بتتكتب فيه، وإلا بتتنزّل كملف عادي (لو allowDownload)
export const runFullBackup = async (opts: { exportedBy?: string; companyLogo?: string; allowDownload?: boolean; askPermission?: boolean }): Promise<{ ok: boolean; where?: 'folder' | 'download'; result?: FullBackupResult; message?: string }> => {
  try {
    let h: any = fsSupported() ? await getSavedDir() : null;
    let canFolder = false;
    if (h) canFolder = (await dirPermission(h, !!opts.askPermission)) === 'granted';
    if (!canFolder && !opts.allowDownload) return { ok: false, message: 'الفولدر محتاج تصريح' };
    const r = await buildFullBackup({ exportedBy: opts.exportedBy, companyLogo: opts.companyLogo });
    if (canFolder) {
      await writeToFolder(h, r.json, r.fileName);
      setLastBackup({ day: currentBusinessDay(), at: new Date().toISOString(), file: r.fileName, total: r.total, where: 'folder', warnings: r.warnings });
      return { ok: true, where: 'folder', result: r };
    }
    downloadBlob(r.json, r.fileName);
    setLastBackup({ day: currentBusinessDay(), at: new Date().toISOString(), file: r.fileName, total: r.total, where: 'download', warnings: r.warnings });
    return { ok: true, where: 'download', result: r };
  } catch (e: any) {
    return { ok: false, message: String(e?.message || e) };
  }
};
