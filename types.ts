
export type BranchId = 'MARG' | 'NOZHA';

export const BRANCHES: { id: BranchId; name: string; nameShort: string }[] = [
  { id: 'MARG', name: 'إدارة المرج', nameShort: 'المرج' },
  { id: 'NOZHA', name: 'إدارة النزهة', nameShort: 'النزهة' }
];

export const BRANCH_AREAS: Record<BranchId, string[]> = {
  MARG: [
    'المرج القديمة',
    'المرج الجديدة',
    'مؤسسة الزكاة',
    '23 يوليو',
    'بركة الحاج',
    'كفر الشرفا',
    'القلج',
    'الخانكة',
    'الخصوص',
    'أخرى'
  ],
  NOZHA: [
    'النزهة الجديدة',
    'مساكن الشيراتون',
    'الحجاز',
    'الألف مسكن',
    'ميدان الحجاز',
    'جسر السويس',
    'مصر الجديدة',
    'عين شمس',
    'أخرى'
  ]
};

// Returns default areas combined with any custom user-entered areas for that branch
export const getBranchAreas = (branchId: BranchId, customersList: { branchId?: BranchId; area?: string }[] = []): string[] => {
  const defaultList = BRANCH_AREAS[branchId] || [];
  const used = new Set<string>();
  customersList.forEach(c => {
    if ((c.branchId || 'MARG') === branchId && c.area && c.area.trim()) used.add(c.area.trim());
  });
  const set = new Set<string>(defaultList.filter(a => !hiddenAreaKeys.has(`${branchId}|${a}`) || used.has(a)));
  used.forEach(a => set.add(a));
  return Array.from(set);
};

// مناطق المدير مخبّيها (بتتحدّث من الإعدادات). المنطقة المخفية بترجع تظهر لو فيه عميل لسه عليها.
export const hiddenAreaKeys = new Set<string>();
export const setHiddenAreaKeys = (keys: string[]) => { hiddenAreaKeys.clear(); (keys || []).forEach(k => hiddenAreaKeys.add(String(k))); };

export enum TransactionType {
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE',
}

export interface Product {
  code: string;
  name: string;
  quantity: number; // Global / total quantity
  quantityMarg?: number; // Quantity in MARG branch
  quantityNozha?: number; // Quantity in NOZHA branch
  branchQuantities?: {
    MARG: number;
    NOZHA: number;
  };
  avgCost: number;
  cost?: number; // Cost alias
  price: number; // Selling price
}

export interface ManualCustomerTransaction {
  id: string;
  date: string;
  type: 'DEBIT' | 'CREDIT';
  amount: number;
  description: string;
  createdAt: string;
  createdBy?: string;
}

export interface ManualSupplierTransaction {
  id: string;
  date: string;
  type: 'DEBIT' | 'CREDIT';
  amount: number;
  description: string;
  createdAt: string;
  createdBy?: string;
}

export interface Customer {
  code: string;
  name: string;
  phone?: string;
  branchId: BranchId; // Mandatory branch ('MARG' | 'NOZHA')
  area: string; // Mandatory area under branch
  customerType?: 'WHOLESALE' | 'MEDIUM' | 'RETAIL'; // جملة / متوسط / قطاعي (الافتراضي قطاعي)
  balance: number; // Negative = Debt (Owes us), Positive = Credit (We owe him)
  currentBalance?: number;
  history: CustomerHistory[];
  /** كشوف قديمة اتّرحّلت (بدء كشف جديد) - بتتحفظ ويمكن إلغاء الترحيل */
  archives?: { at: string; balance: number; history: CustomerHistory[]; invoiceIds: string[] }[];
  manualTransactions?: ManualCustomerTransaction[];
  isDeleted?: boolean;
  deletedAt?: string;
}

export interface Supplier {
  code: string;
  name: string;
  phone?: string; // New Field
  balance: number; // Negative = We Owe Him (Liability), Positive = He Owes Us (Asset)
  openingBalance?: number; // Opening balance upon creation (negative = debt to supplier / له علينا, positive = advance payment / لنا عليه)
  /** كشوف قديمة اتّرحّلت (بدء كشف جديد) - ممكن إلغاء الترحيل */
  archives?: { at: string; balance: number; openingBalance: number; history: CustomerHistory[]; purchaseIds: string[] }[];
  createdAt?: string; // Creation date for opening movement
  history: CustomerHistory[];
  manualTransactions?: ManualSupplierTransaction[];
  isDeleted?: boolean;
  deletedAt?: string;
}

export interface SupplierStatementRow {
  id?: string;
  num: number;
  date: string;
  ref: string;
  itemName: string;
  quantity: number | string;
  price: number | string;
  lineTotal: number | string;
  credit: number; // دائن (علينا / توريدات)
  debit: number;  // مدين (لنا / سدادات)
  runningBalance: number;
  status: 'له (علينا)' | 'لنا (عليه)' | 'متزن';
  isInvoiceItem: boolean;
  purchaseId?: string;
  invoiceId?: string;
  invoiceNo?: string;
  paymentId?: string;
  linkedPayment?: boolean;
  linkedPurchaseId?: string;
  linkedPaymentId?: string;
  linkedHistoryId?: string;
  type?: string;
  isOpeningBalance?: boolean;
  description?: string;
  amount?: number;
  historyIndex?: number;
}

export interface Employee {
  code: string;
  uid?: string; // معرّف ثابت (مفتاح صور البطاقة وشيت المرتب) حتى لو الكود اتغير
  name: string;
  role: string; // Job Title
  salary: number; // Monthly Salary
  balance: number; // Negative = Unpaid Salary (We owe him), Positive = Advance/Solfa (He owes us)
  history: CustomerHistory[];
  isDeleted?: boolean;
  deletedAt?: string;
}

// حركة اتحذفت من كشف حساب (عميل / مورد) ومحفوظة في سلة المهملات عشان تتسترجع بأثرها الكامل
export interface LedgerTrashItem {
  id: string;
  kind: 'CUSTOMER' | 'SUPPLIER' | 'TRANSFER' | 'INVOICE';
  entityCode: string;
  entityName: string;
  description: string;
  amount: number;
  date: string;
  deletedAt: string;
  deletedBy: string;
  removedHistory: { index: number; entry: any }[];
  removedManual: any[];
  treasury?: any | null;
  wasOpening?: boolean;
  openingBefore?: number;
  transfer?: any; // بيانات تحويل محذوف عشان يتعاد تسجيله
  invoice?: any;  // نسخة كاملة من فاتورة البيع المحذوفة عشان تتسجل تاني
}

export interface CustomerHistory {
  id?: string;
  date: string;
  description: string;
  amount: number; // Change in balance
  invoiceId?: string;
  invoiceNo?: string;
  purchaseId?: string;
  paymentId?: string;
  linkedPurchaseId?: string;
  type?: string;
  rawDescription?: string;
  historyIndex?: number;
}

export interface Purchase {
  id: string;
  archivedAt?: string; // اتّرحّلت مع كشف مورد (بدء كشف جديد)
  branchId?: BranchId; // Receiving branch (defaults to MARG)
  supplierCode: string; // Linked to Supplier
  supplierName: string;
  date: string;
  total: number;
  items: InvoiceItem[]; // Multiple items support
  pricingStatus?: 'PRICED' | 'PENDING_PRICE'; // Support for pending purchase prices
  paid?: number; // Immediate down payment to supplier
  paidAmount?: number;
  remaining?: number; // Remaining debt on invoice
  remainingAmount?: number;
  paymentMethod?: PaymentMethod; // Treasury account used for payment
  previousBalance?: number; // Snapshot of balance before this invoice
  currentBalance?: number; // Snapshot of balance after this invoice
  createdAt?: string;
  createdBy?: string;       // رقم المستخدم اللي سجّل الفاتورة
  createdByName?: string;   // اسم المستخدم اللي سجّل الفاتورة
  // مراجعة فواتير المشتريات: الجديدة PENDING_REVIEW لحين الاعتماد. القديمة بدون الحقل تُعتبر مراجَعة.
  reviewStatus?: 'PENDING_REVIEW' | 'REVIEWED';
  reviewedBy?: string;
  reviewedAt?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  supplierPhone?: string;
  // Deprecated single-item fields (kept optional for backward compatibility if needed)
  itemCode?: string;
  itemName?: string;
  quantity?: number;
  price?: number;
}

export interface InvoiceItem {
  itemCode: string;
  itemName: string;
  quantity: number;
  price: number;
  total: number;
}

export interface SalesInvoice {
  id: string; // Invoice Number
  archivedAt?: string; // اتّرحّلت مع كشف عميل (بدء كشف جديد) - لا تتأثر المبيعات ولا المخزن ولا الخزنة
  /** خصم الفاتورة (اختياري). total = مجموع الأصناف - discount (يعني total هو الصافي) */
  discount?: number;
  discountPct?: number; // لو الخصم اتحدد بنسبة (للعرض فقط)
  paySub?: boolean; // دفعة الفاتورة اتسجّلت في الخزنة الفرعية (المرج)
  /** السواق / المندوب اللي وصّل الفاتورة (اختياري). TRIP = جملة (بالنقلة) ، PLATE = قطاعي (بالطبق). للحصر في التقارير فقط */
  driverCode?: string;
  driverName?: string;
  driverKind?: 'TRIP' | 'PLATE';
  branchId: BranchId; // Sales branch ('MARG' | 'NOZHA')
  area?: string; // Geographical area
  date: string;
  time: string;
  customerCode: string;
  customerName: string;
  customerPhone?: string;
  /** فاتورة بيعت من فرع غير فرع تسجيل العميل (العميل يفضل على فرعه الأصلي، والفاتورة والمخزن والخزنة على فرع البيع) */
  crossBranch?: boolean;
  customerBranchId?: BranchId;
  /** وقت التسجيل الحقيقي (للفواتير الجديدة) */
  createdAt?: string;
  timestamp?: number;
  items: InvoiceItem[];
  total: number;
  paid?: number;
  paidAmount?: number; // Amount paid immediately
  remaining?: number;
  remainingAmount?: number; // Total - paidAmount
  paymentMethod?: PaymentMethod; // Treasury account where payment was deposited
  previousBalance: number;
  currentBalance: number;
  isDeleted?: boolean;
  deletedAt?: string;
  // مراجعة الفواتير: الفاتورة الجديدة تبقى PENDING_REVIEW لحين اعتمادها. الفواتير القديمة بدون هذا الحقل تُعتبر مراجَعة.
  reviewStatus?: 'PENDING_REVIEW' | 'REVIEWED';
  createdBy?: string;
  createdByName?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  /** لو الفاتورة جت من عهدة موزع (بعد اعتماد مسودته) */
  routeId?: string;
  routeSaleId?: string;
  distributorName?: string;
}

export type PaymentMethod = 'CASH' | 'BANK_MISR' | 'BANK_AHLY' | 'VF_CASH_AYMAN' | 'VF_CASH_KYRILLOS' | 'INSTA_AYMAN' | 'INSTA_KYRILLOS';

export interface TreasuryTransaction {
  id: string;
  routeSaleId?: string; // تحصيل جه من عهدة موزع (لمنع التكرار)
  subId?: string; // الخزنة الفرعية (جوه خزنة المرج): 'WS' = تحصيل محاسب الجملة. الحركة بتفضل في خزنة المرج وبتتعرض منفصلة
  branchId?: BranchId; // Branch ('MARG' | 'NOZHA', defaults to 'MARG')
  invoiceNumber?: string;
  date: string;
  credit: number; // Incoming
  debit: number; // Outgoing
  balance: number; // Running balance (Global)
  paymentMethod: PaymentMethod; // Treasury account
  description: string;
  type?: 'INCOME' | 'EXPENSE' | TransactionType;
  amount?: number;
  source?: string;
  createdAt?: string;
  timestamp?: number;
  entityType?: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE';
  entityCode?: string;
  entityName?: string;
  transferType?: 'IN' | 'OUT';
  groupId?: string;
  // مراجعة التحويلات: التحويل الجديد PENDING_REVIEW لحين اعتماده. القديم بدون الحقل يُعتبر مراجَع.
  reviewStatus?: 'PENDING_REVIEW' | 'REVIEWED';
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface UserPermissions {
  // القسم الأول: صلاحيات الوصول للصفحات
  canViewSales: boolean;
  canViewInvoicesLog: boolean;
  canViewPurchases: boolean;
  canViewInventory: boolean;
  canViewCustomers: boolean;
  canViewSuppliers: boolean;
  canViewTreasury: boolean;
  canViewReports: boolean;

  // القسم الثاني: صلاحيات الإجراءات الحساسة (الحذف والتعديل)
  canDeleteInvoices: boolean;
  canDeleteCustomers: boolean;
  canDeleteSuppliers: boolean;
  canEditPrices: boolean;
  canEditInvoices: boolean;
  canManageBackup?: boolean;

  // الحقول السابقة للتوافق الكامل
  dashboard?: boolean;
  sales?: boolean;
  warehouse?: boolean;
  financial?: boolean;
  admin?: boolean;
  canDeleteLedgers?: boolean;
  canEditWarehouse?: boolean;
  canManageTreasury?: boolean;
  canEditPurchases?: boolean;
  canDeletePurchases?: boolean;
  // التحكم التفصيلي (مفتاح لكل صفحة ولكل إجراء) - انظر utils/permissions.ts
  perms?: Record<string, boolean>;
}

export interface User {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: 'ADMIN' | 'USER';
  permissions: UserPermissions;
  /** نطاق الفرع للمستخدم (فاضي = كل الفروع) */
  allowedBranch?: 'MARG' | 'NOZHA' | '';
  /** مناطق مسموحة داخل الفرع (فاضي = كل المناطق) */
  allowedAreas?: string[];
  /** للمدير الكامل: السماح بصفحة إدارة السيستم (الأدمن الأساسي دايماً مسموح) */
  allowSystemPage?: boolean;
  /** مزايا اختيارية في كشف العميل (الأدمن الأساسي دايماً مسموح له) */
  features?: { clearStatement?: boolean; archiveStatement?: boolean; invoiceDiscount?: boolean; voiceAssistant?: boolean };
}

export type PageView = 'routes' | 'dashboard' | 'reports' | 'purchases' | 'warehouse' | 'sales' | 'sales-history' | 'customers' | 'suppliers' | 'employees' | 'treasury' | 'collections' | 'transfers' | 'expenses' | 'users' | 'trash' | 'activity' | 'assistant' | 'system' | 'attendance' | 'retail';

export interface SystemBackup {
  version: string;
  systemName: string;
  exportedAt: string;
  exportedBy: string;
  stats: {
    customersCount: number;
    suppliersCount: number;
    invoicesCount: number;
    purchasesCount: number;
    productsCount: number;
    treasuryCount: number;
    employeesCount: number;
    usersCount: number;
  };
  data: {
    customers: Customer[];
    suppliers: Supplier[];
    products: Product[];
    employees: Employee[];
    invoices: SalesInvoice[];
    purchases: Purchase[];
    treasury: TreasuryTransaction[];
    users?: User[];
    companyLogo?: string | null;
  };
}


// ===== عهدة الموزعين =====
export interface RouteLoadItem { itemCode: string; itemName: string; qty: number; price: number; }
export interface DistRoute {
  id: string;
  date: string;
  branchId: BranchId;
  distributorName: string;
  /** منطقة العهدة (اختياري): لو متحددة الموزع مايشوف ويسجل غير عملاء المنطقة دي */
  area?: string;
  /** مناطق العهدة (اختياري، أكتر من منطقة) */
  areas?: string[];
  /** المستخدم المسؤول عن العهدة (لو المستخدم مقفول عليه "رؤية كل العُهد" مبيشوف غير عُهده) */
  ownerUsername?: string;
  ownerName?: string;
  loaded: RouteLoadItem[];
  returned: Record<string, number>;
  receivedCash?: number;
  otherCollections?: number;
  status: 'OPEN' | 'SETTLED';
  note?: string;
  createdAt: string;
  createdBy?: string;
  createdByName?: string;
}
export interface RouteSale {
  id: string;
  routeId: string;
  distributorName: string;
  branchId: BranchId;
  date: string;
  time: string;
  customerCode: string;
  customerName: string;
  items: InvoiceItem[];
  total: number;
  paidAmount: number;
  paymentMethod?: PaymentMethod;
  /** SALE = فاتورة بضاعة (الافتراضي) — COLLECTION = تحصيل فلوس بس من غير بضاعة */
  kind?: 'SALE' | 'COLLECTION';
  status: 'DRAFT' | 'APPROVED';
  invoiceId?: string;
  collectionId?: string;
  createdAt: string;
  timestamp: number;
  createdBy?: string;
  createdByName?: string;
  approvedAt?: string;
  approvedBy?: string;
}

/** مناطق العهدة (بيدعم الحقل القديم area) */
export const routeAreasOf = (r: { area?: string; areas?: string[] } | null | undefined): string[] => {
  if (!r) return [];
  if (Array.isArray(r.areas) && r.areas.length) return r.areas.map(a => String(a).trim()).filter(Boolean);
  return r.area && String(r.area).trim() ? [String(r.area).trim()] : [];
};
