// أدوات تعديل التحصيل / التحويل (قراءة فقط — مفيش أي كتابة هنا)

export const isEditableEntry = (t: any): boolean =>
  !!t && (t.source === 'COLLECTION' || /^T_COL_/.test(String(t.id || '')) || t.source === 'TRANSFER');

export const isCollectionEntry = (t: any): boolean =>
  !!t && (t.source === 'COLLECTION' || /^T_COL_/.test(String(t.id || '')));

/** نوع الطرف وكوده من الحركة (نفس منطق الحذف الموجود) */
export function entryEntity(t: any): { entityType?: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE'; entityCode?: string } {
  let entityType: any = t?.entityType;
  let entityCode: string | undefined = t?.entityCode;
  const desc = String(t?.description || '');
  if (isCollectionEntry(t)) entityType = 'CUSTOMER';
  if (!entityType) {
    if (desc.includes('عميل')) entityType = 'CUSTOMER';
    else if (desc.includes('مورد')) entityType = 'SUPPLIER';
    else if (desc.includes('موظف')) entityType = 'EMPLOYEE';
  }
  if (!entityCode) {
    const m = desc.match(/\(([^)]+)\)/);
    if (m && m[1]) entityCode = m[1].trim();
  }
  return { entityType, entityCode };
}

export const entryIsIncoming = (t: any): boolean =>
  isCollectionEntry(t) || t?.transferType === 'IN' || Number(t?.credit) > 0;

export const entryAmount = (t: any): number =>
  Number(t?.amount || (Number(t?.credit) > 0 ? t.credit : t?.debit) || 0);

/** الملاحظات المكتوبة في البيان (بعد اسم الطرف وكوده، وبعد "فاتورة #..." في التحصيل) */
export function parseEntryNotes(t: any): { notes: string; head: string; invPart: string; ok: boolean } {
  const desc = String(t?.description || '');
  const { entityCode } = entryEntity(t);
  if (!entityCode) return { notes: '', head: desc, invPart: '', ok: false };
  const marker = `(${entityCode})`;
  const idx = desc.indexOf(marker);
  if (idx < 0) return { notes: '', head: desc, invPart: '', ok: false };
  const head = desc.slice(0, idx + marker.length);
  let rest = desc.slice(idx + marker.length);
  let invPart = '';
  if (isCollectionEntry(t)) {
    const m = rest.match(/^ - فاتورة #[^\s]+/);
    if (m) { invPart = m[0]; rest = rest.slice(invPart.length); }
  }
  // علامة "باقي عليه ..." بتتضاف تلقائياً في آخر بيان التحصيل — مش جزء من الملاحظات
  rest = rest.replace(/\s*\[(?:باقي عليه|له رصيد|الحساب خالص)[^\]]*\]\s*$/, '');
  const notes = rest.startsWith(' - ') ? rest.slice(3) : '';
  return { notes, head, invPart, ok: true };
}

/** هل الحركة قبل آخر إقفال لنفس (الفرع، الحساب)؟ — للتحذير فقط */
export function isBeforeClose(t: any, treasury: any[]): boolean {
  const key = `${t.branchId || 'MARG'}|${t.paymentMethod || 'CASH'}`;
  const ms = (x: any) => (typeof x.timestamp === 'number' ? x.timestamp : 0);
  const mine = ms(t);
  if (!mine) return false;
  return treasury.some(x => x.source === 'DAY_CLOSE' && `${x.branchId || 'MARG'}|${x.paymentMethod || 'CASH'}` === key && ms(x) > mine);
}
