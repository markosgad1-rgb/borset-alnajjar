// Central permission catalogue.
// Every page and every sensitive action has its own key. A user's explicit choice is stored in
// user.permissions.perms[key]. If a key was never set (accounts created before this feature) the OLD
// flags decide, so nobody gains or loses access by upgrading. The admin account is never restricted.
import type { User, UserPermissions } from '../types';

type Legacy = Partial<UserPermissions>;
type Def = { key: string; label: string; legacy: (p: Legacy) => boolean };

const pg = (key: string, label: string, legacy: (p: Legacy) => boolean): Def => ({ key: `view.${key}`, label, legacy });

export const PAGE_DEFS: Def[] = [
  pg('dashboard', 'الرئيسية', () => true),
  pg('sales', 'فواتير البيع', p => !!p.canViewSales),
  pg('routes', 'عهدة الموزعين', () => false),
  pg('sales-history', 'سجل الفواتير', p => !!p.canViewInvoicesLog),
  pg('purchases', 'المشتريات', p => !!p.canViewPurchases),
  pg('warehouse', 'المخزن', p => !!p.canViewInventory),
  pg('customers', 'العملاء', p => !!p.canViewCustomers),
  pg('suppliers', 'الموردين', p => !!p.canViewSuppliers),
  pg('employees', 'الموظفين', p => !!p.canViewTreasury),
  pg('collections', 'التحصيل', p => !!p.canViewTreasury),
  pg('transfers', 'التحويلات', p => !!p.canViewTreasury),
  pg('expenses', 'المصروفات', p => !!p.canViewTreasury),
  pg('treasury', 'الخزنة', p => !!p.canViewTreasury),
  pg('reports', 'التقارير', p => !!p.canViewReports),
  pg('trash', 'سلة المهملات', p => !!(p.canDeleteInvoices || p.canDeleteCustomers || p.canDeleteSuppliers)),
  pg('attendance', 'الحضور والانصراف', () => false),
  pg('retail', 'القطاعي (شاشة الكاشير)', () => false),
  pg('activity', 'سجل النشاط', () => false),
  pg('assistant', 'المساعد الذكي (تنبيهات ومتابعة العملاء)', () => false),
];

export interface ActionGroup { title: string; items: Def[] }

const ac = (key: string, label: string, legacy: (p: Legacy) => boolean): Def => ({ key, label, legacy });
const open = () => true;

export const ACTION_GROUPS: ActionGroup[] = [
  { title: 'فواتير البيع', items: [
    ac('invoice.edit', 'تعديل الفواتير السابقة', p => !!p.canEditInvoices),
    ac('invoice.delete', 'حذف فاتورة بيع', p => !!p.canDeleteInvoices),
    ac('invoice.crossBranch', 'بيع لعميل مسجّل في الفرع التاني (الفاتورة على فرعي)', open),
    ac('alerts.unpaidToday', 'تنبيه: عملاء اشتروا النهارده ومدفعوش حاجة (بادج + شريط تنبيه)', () => false),
    ac('invoice.review', 'مراجعة واعتماد الفواتير الجديدة (والتنبيه بها)', () => false),
    ac('invoice.clearAll', 'مسح كل الفواتير', p => !!p.canDeleteLedgers),
    ac('price.edit', 'تعديل السعر داخل الفاتورة', p => !!p.canEditPrices),
  ]},
  { title: 'عهدة الموزعين', items: [
    ac('route.viewAll', 'رؤية كل عُهد الموزعين والتسجيل عليها (لو مقفولة: المستخدم يشوف ويسجّل على العُهد المسجّلة باسمه بس)', open),
    ac('route.salesReport', 'حصر مبيعات الموزعين بعدد الأطباق (لحساب العمولة)', () => false),
    ac('route.viewBranch', 'رؤية عُهد فرعه بس (بدون عُهد الفرع التاني) — لو «رؤية كل العُهد» مقفولة. الفرع بيتحدد من «الفرع المسموح» في المستخدم، ولو مش محدد بياخد فرع عُهده هو', () => false),
    ac('route.writeAll', 'التسجيل والتعديل في عُهد المستخدمين التانيين (لو مقفولة: المستخدم يشوفها بس ويسجّل في عهدته هو)', () => false),
    ac('route.editLoad', 'تعديل العهدة (الكميات والأسعار والفرع والمسؤول عن العهدة)', () => false),
    ac('route.reopen', 'إعادة فتح عهدة متسلّمة (العهدة المتسلّمة مقفولة: مفيش بيع ولا تعديل لحد ما تتفتح)', () => false),
    ac('route.delete', 'حذف عهدة موزع (حتى لو فيها فواتير غير معتمدة)', () => false),
    ac('route.approve', 'اعتماد فواتير الموزعين (ترحيلها لحسابات العملاء والمخزن والخزنة)', () => false),
  ]},
  { title: 'القطاعي', items: [
    ac('retail.manage', 'إدارة القطاعي: المخزن والأسعار والخزنة وقفل الوردية وتقرير اليوم (من غيرها: شاشة البيع بس)', () => false),
    ac('retail.void', 'إلغاء إيصال قطاعي أو حركة خزنة قطاعي', () => false),
  ]},
  { title: 'المشتريات', items: [
    ac('purchase.edit', 'تعديل فاتورة مشتريات (وتسعير المعلّق)', p => !!p.canEditPurchases),
    ac('purchase.review', 'مراجعة واعتماد فواتير المشتريات الجديدة (والتنبيه بها)', () => false),
    ac('purchase.delete', 'حذف فاتورة مشتريات', p => !!(p.canDeletePurchases || p.canEditPurchases)),
  ]},
  { title: 'العملاء', items: [
    ac('customer.add', 'إضافة عميل', open),
    ac('customer.edit', 'تعديل بيانات عميل', open),
    ac('customer.delete', 'حذف عميل', p => !!p.canDeleteCustomers),
  ]},
  { title: 'الموردين', items: [
    ac('supplier.add', 'إضافة مورد', open),
    ac('supplier.edit', 'تعديل بيانات مورد', open),
    ac('supplier.delete', 'حذف مورد', p => !!p.canDeleteSuppliers),
  ]},
  { title: 'المخزن والأصناف', items: [
    ac('product.add', 'إضافة صنف', p => !!p.canEditWarehouse),
    ac('product.edit', 'تعديل صنف', p => !!p.canEditWarehouse),
    ac('product.delete', 'حذف صنف', p => !!p.canEditWarehouse),
    ac('product.clearAll', 'مسح كل الأصناف / دمج التكرار', p => !!p.canEditWarehouse),
    ac('stock.transfer', 'تحويل بضاعة بين المخازن', p => !!p.canEditWarehouse),
  ]},
  { title: 'الموظفين', items: [
    ac('employee.add', 'إضافة موظف', open),
    ac('employee.edit', 'تعديل بيانات موظف', open),
    ac('employee.delete', 'حذف موظف', open),
    ac('employee.sheet', 'شيت مرتب الموظف: غياب / أجازات / خصومات / مسحوبات (تسجيل وحذف)', open),
    ac('employee.docs', 'رؤية وإضافة صورة بطاقة الموظف', () => false),
  ]},
  { title: 'كشوف الحساب والخزنة والتحويلات', items: [
    ac('ledger.deleteMovement', 'حذف حركة من كشف حساب (عميل / مورد)', open),
    ac('ledger.clear', 'تصفير كشف حساب كامل', p => !!p.canDeleteLedgers),
    ac('transfer.review', 'مراجعة واعتماد التحويلات الجديدة (والتنبيه بها)', () => false),
    ac('transfer.delete', 'حذف تحويل', open),
    ac('expenses.mgBox', 'المصروفات: إظهار خيار الخصم من خزنة المرج (بجانب الرئيسية والفرعية للمرج والنزهة)', () => false),
    ac('expenses.delete', 'حذف مصروف مسجل (بيرجع مبلغه للخزنة، ونسخته بتتحفظ في سلة محذوفات الخزنة)', () => false),
    ac('expenses.edit', 'تعديل مصروف مسجل (المبلغ، التاريخ، البيان) — بيعدّل حركته في الخزنة', () => false),
    ac('treasury.editEntry', 'تعديل تحصيل / تحويل (المبلغ، الحساب، التاريخ، الملاحظات)', () => false),
    ac('treasury.manage', 'عام: تحويل نقدية بين الخزن / رصيد افتتاحي / فحص الدفعات (الخيارات المفصّلة تحت بتغلبه)', p => !!p.canManageTreasury),
    ac('treasury.transfer', 'زرار «تحويل نقدية بين الخزن»', p => !!p.canManageTreasury),
    ac('treasury.opening', 'زرار «رصيد افتتاحي»', p => !!p.canManageTreasury),
    ac('treasury.checks', 'اختصارات الفحص: فحص الدفعات الناقصة / مطابقة تحصيلات عميل / التكرار', p => !!p.canManageTreasury),
    ac('treasury.box.main', 'رؤية الخزنة الرئيسية (كارت + حركات + إجمالي)', () => true),
    ac('treasury.box.mg', 'رؤية خزنة المرج (كارت + حركات + إجمالي) والتحصيل فيها', () => true),
    ac('treasury.box.ws', 'رؤية الخزنة الفرعية للمرج والتحصيل فيها', () => false),
    ac('treasury.box.nozha', 'رؤية خزنة النزهة والتحصيل فيها', () => true),
    ac('treasury.clear', 'تصفير الخزنة', p => !!p.canDeleteLedgers),
    ac('treasury.gratuity', 'إكرامية العمال (بند 116): رؤية الرصيد والتفاصيل وصرفها ومسح الرصيد', () => false),
    ac('treasury.subView', 'رؤية الخزنة الفرعية (الكارت ورصيدها وحركاتها) في صفحة الخزنة', () => false),
    ac('treasury.subChoose', 'اختيار الخزنة (رئيسية / فرعية) عند التحصيل في صفحة التحصيل', () => false),
    ac('treasury.subOnly', 'خزنة إجبارية: كل تحصيلات ودفعات واعتمادات المستخدم (عملاء المرج) تنزل في الخزنة الفرعية للمرج', () => false),
    ac('treasury.mgOnly', 'خزنة إجبارية: كل تحصيلات ودفعات واعتمادات المستخدم (عملاء المرج) تنزل في خزنة المرج', () => false),
    ac('treasury.close', 'إقفال الخزنة وبدء يوم جديد برصيد افتتاحي (من غير مسح سجلات)', () => false),
  ]},
  { title: 'الحضور والانصراف', items: [
    ac('attendance.tasks', 'إضافة مهمة وتعديل موقعها/نطاقها وتحديد الموظفين (للمشرفين)', () => false),
    ac('attendance.delete', 'حذف مهمة حضور وانصراف (حتى لو بدأت) وحذف أي سطر من التقرير — للأدمن أو اللي تدّيله الصلاحية', () => false),
    ac('attendance.manage', 'تقرير الحضور والانصراف والبصمات المفعّلة (للمشرفين)', () => false),
  ]},
  { title: 'المساعد الذكي', items: [
    ac('assistant.usage', 'متابعة نشاط المستخدمين (مدة الاستخدام وعدد الفواتير)', () => false),
  ]},
  { title: 'سلة المهملات والنسخ الاحتياطي', items: [
    ac('trash.restore', 'استرجاع من سلة المهملات', p => !!(p.canDeleteInvoices || p.canDeleteCustomers || p.canDeleteSuppliers)),
    ac('trash.purge', 'حذف نهائي من سلة المهملات', p => !!(p.canDeleteInvoices || p.canDeleteCustomers || p.canDeleteSuppliers)),
    ac('backup', 'النسخ الاحتياطي والاسترجاع', p => !!p.canManageBackup),
  ]},
];

const ALL_DEFS: Def[] = [...PAGE_DEFS, ...ACTION_GROUPS.flatMap(g => g.items)];
const DEF_BY_KEY: Record<string, Def> = Object.fromEntries(ALL_DEFS.map(d => [d.key, d]));

export const isFullAdmin = (u?: Partial<User> | null) => !!u && (u.role === 'ADMIN' || u.username === 'admin');

// ===== صلاحيات الخزن: رؤية كل خزنة + اختيارها عند التحصيل =====
export type BoxKey = 'MAIN' | 'MG' | 'WS' | 'NOZHA';
const BOX_PERM: Record<BoxKey, string> = { MAIN: 'treasury.box.main', MG: 'treasury.box.mg', WS: 'treasury.box.ws', NOZHA: 'treasury.box.nozha' };
const explicitPerm = (user: any, key: string): boolean | undefined => { const v = user?.permissions?.perms?.[key]; return typeof v === 'boolean' ? v : undefined; };
/** الخزنة اتمنعت صراحةً (الأدمن قفّل الخيار ده للمستخدم) */
export const boxDenied = (user: any, box: BoxKey): boolean => !!user && !isFullAdmin(user) && explicitPerm(user, BOX_PERM[box]) === false;
/** يقدر يشوف الخزنة؟ (الفرعية: لها صلاحياتها القديمة كمان) */
export const canViewBox = (user: any, box: BoxKey): boolean => {
  if (!user) return false;
  if (isFullAdmin(user)) return true;
  if (boxDenied(user, box)) return false;
  if (box === 'WS') return explicitPerm(user, BOX_PERM.WS) === true || permValue(user.permissions, 'treasury.subView') || permValue(user.permissions, 'treasury.subChoose') || permValue(user.permissions, 'treasury.subOnly');
  return permValue(user.permissions, BOX_PERM[box]);
};
/** أزرار الخزنة المفصّلة: الاختيار الصريح يغلب، وإلا تتبع الصلاحية العامة treasury.manage */
export const canTreasuryAct = (user: any, key: 'treasury.transfer' | 'treasury.opening' | 'treasury.checks'): boolean => {
  if (!user) return false;
  if (isFullAdmin(user)) return true;
  const e = explicitPerm(user, key);
  return e !== undefined ? e : permValue(user.permissions, 'treasury.manage');
};

export const getPermLabel = (key: string) => DEF_BY_KEY[key]?.label || key;

/** Effective value of one key for one user (explicit choice first, old flags as fallback). */
export const permValue = (perms: Legacy | undefined | null, key: string): boolean => {
  const p: any = perms || {};
  const explicit = p.perms && typeof p.perms === 'object' ? p.perms[key] : undefined;
  if (typeof explicit === 'boolean') return explicit;
  const def = DEF_BY_KEY[key];
  return def ? def.legacy(p) : false;
};

export const canDo = (user: Partial<User> | null | undefined, key: string): boolean => {
  if (!user) return false;
  if (isFullAdmin(user)) return true;
  return permValue(user.permissions, key);
};

/** الخزنة الإجبارية للمستخدم (عملاء المرج بس): 'WS' = الفرعية، 'MG' = خزنة المرج، null = بدون إجبار. الأدمن مبيتجبرش. لو الاتنين متعلّمين الفرعية هي الأقوى (زي السلوك القديم). */
export const forcedBoxOf = (user: Partial<User> | null | undefined): 'MG' | 'WS' | null => {
  if (!user || isFullAdmin(user)) return null;
  if (permValue(user.permissions, 'treasury.subOnly')) return 'WS';
  if (permValue(user.permissions, 'treasury.mgOnly')) return 'MG';
  return null;
};

/** مزايا اختيارية: مفيش أحد غير الأدمن الأساسي بيشوفها إلا لو اتفعّلت له صراحةً */
export const canFeature = (user: Partial<User> | null | undefined, f: 'clearStatement' | 'archiveStatement' | 'invoiceDiscount' | 'voiceAssistant'): boolean => {
  if (!user) return false;
  if (user.username === 'admin') return true;
  return (user as any).features?.[f] === true;
};

export const canViewPage = (user: Partial<User> | null | undefined, page: string): boolean => {
  if (page === 'activity') return isFullAdmin(user) || canDo(user, 'view.activity');
  if (page === 'system') return !!user && (user.username === 'admin' || (isFullAdmin(user) && (user as any).allowSystemPage === true));
  if (page === 'users') return isFullAdmin(user) && user?.username === 'admin';
  const def = DEF_BY_KEY[`view.${page}`];
  if (!def) return true;
  return canDo(user, def.key);
};

export const firstAllowedPage = (user: Partial<User> | null | undefined): string | null => {
  for (const d of PAGE_DEFS) {
    const page = d.key.slice(5);
    if (canDo(user, d.key)) return page;
  }
  return null;
};

/** Explicit snapshot of every key for a given permissions object (used to fill the editor form). */
export const effectiveMap = (perms: Legacy | undefined | null): Record<string, boolean> => {
  const out: Record<string, boolean> = {};
  ALL_DEFS.forEach(d => { out[d.key] = permValue(perms, d.key); });
  return out;
};

export const uniformMap = (value: boolean): Record<string, boolean> => {
  const out: Record<string, boolean> = {};
  ALL_DEFS.forEach(d => { out[d.key] = value; });
  return out;
};

/** Keeps the old flags in step with the new map so any older code path still agrees. */
export const syncLegacyFlags = (perms: Record<string, boolean>, base: UserPermissions): UserPermissions => {
  const v = (k: string) => !!perms[k];
  return {
    ...base,
    perms,
    canViewSales: v('view.sales'),
    canViewInvoicesLog: v('view.sales-history'),
    canViewPurchases: v('view.purchases'),
    canViewInventory: v('view.warehouse'),
    canViewCustomers: v('view.customers'),
    canViewSuppliers: v('view.suppliers'),
    canViewTreasury: v('view.treasury') || v('view.collections') || v('view.transfers') || v('view.expenses') || v('view.employees'),
    canViewReports: v('view.reports'),
    canDeleteInvoices: v('invoice.delete'),
    canDeleteCustomers: v('customer.delete'),
    canDeleteSuppliers: v('supplier.delete'),
    canEditPrices: v('price.edit'),
    canEditInvoices: v('invoice.edit'),
    canManageBackup: v('backup'),
    canDeleteLedgers: v('ledger.clear') || v('treasury.clear') || v('invoice.clearAll'),
    canEditWarehouse: v('product.add') || v('product.edit') || v('product.delete') || v('stock.transfer'),
    canManageTreasury: v('treasury.manage'),
    canEditPurchases: v('purchase.edit'),
    canDeletePurchases: v('purchase.delete'),
  };
};
