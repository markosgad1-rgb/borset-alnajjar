// ملاحظات المتابعة للمساعد الذكي (تم الاتصال / أجّل / وعد بالدفع).
// بتتحفظ في مجموعة جديدة منفصلة "assistantNotes" ومفيش أي ارتباط بالفواتير أو الأرصدة أو الخزنة.
// لو الحفظ في السيرفر اترفض لأي سبب بنحفظ على الجهاز نفسه، ومفيش حاجة في البرنامج بتتأثر.
import { collection, doc, onSnapshot, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';

export const NOTES_COLLECTION = 'assistantNotes';
const LOCAL_KEY = 'assistant_notes_v1';

export interface AssistantNote {
  key: string;
  status: 'called' | 'snooze' | 'promise';
  until: string;       // YYYY-MM-DD: لحد امتى يتخبّى
  amount?: number;     // مبلغ الوعد
  note?: string;
  by?: string;
  at: number;
}

const readLocal = (): Record<string, AssistantNote> => {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}') || {}; } catch { return {}; }
};
const writeLocal = (m: Record<string, AssistantNote>) => {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(m)); } catch { /* ignore */ }
};

export const watchNotes = (cb: (m: Record<string, AssistantNote>) => void): (() => void) => {
  cb(readLocal());
  try {
    return onSnapshot(collection(db, NOTES_COLLECTION), (snap) => {
      const m: Record<string, AssistantNote> = {};
      snap.docs.forEach(d => { m[d.id] = d.data() as AssistantNote; });
      writeLocal(m);
      cb(m);
    }, () => { cb(readLocal()); });
  } catch { return () => {}; }
};

export const saveNote = async (n: AssistantNote) => {
  const local = readLocal(); local[n.key] = n; writeLocal(local);
  try { await setDoc(doc(db, NOTES_COLLECTION, n.key), JSON.parse(JSON.stringify(n))); } catch { /* محفوظ على الجهاز */ }
};

export const removeNote = async (key: string) => {
  const local = readLocal(); delete local[key]; writeLocal(local);
  try { await deleteDoc(doc(db, NOTES_COLLECTION, key)); } catch { /* ignore */ }
};
