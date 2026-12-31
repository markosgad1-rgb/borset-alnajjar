
import React, { createContext, useContext, useState, ReactNode, useEffect, useRef, useMemo } from 'react';
import { Product, Customer, CustomerHistory, Supplier, Employee, Purchase, SalesInvoice, TreasuryTransaction, InvoiceItem, User, PaymentMethod, SystemBackup, BranchId, LedgerTrashItem, DistRoute, RouteSale, setHiddenAreaKeys } from '../types';
import { app, db, isFirebaseConfigured, firebaseConfig } from '../firebaseConfig';
import * as XLSX from 'xlsx';
import { getLinkedPaidTotal } from '../utils/linkedPayments';
import { getSupplierStatementTransactions, calculateSupplierBalance, getSupplierBalance } from '../utils/supplierStatement';
import { 
  getFirestore, 
  collection, 
  doc, 
  getDocs, 
  getDocsFromCache, 
  onSnapshot, 
  disableNetwork,
  enableNetwork,
  query, 
  where, 
  orderBy 
} from 'firebase/firestore';
import { setDoc, getDoc, updateDoc, deleteDoc } from '../utils/firestoreOffline';
import { getPendingCount } from '../utils/connectionStatus';
import { getDocsFromServer as fsGetDocsFromServer, getDocFromServer as fsGetDocFromServer, documentId as fsDocumentId, runTransaction as fsRunTransaction } from 'firebase/firestore';
import { logEvent, setAuditUser, runAsSystem, logOp, quietOps, opMoney, opPm, opBranch, opChange, opItemLines, opItemDiff } from '../utils/auditLog';
import { checkDevice, watchDevice, startHeartbeat } from '../utils/deviceGuard';
import { planForeignRepair, RepairInput } from '../utils/invoiceRepair';
import { canDo, getPermLabel, canFeature, isFullAdmin, boxDenied, canTreasuryAct, forcedBoxOf } from '../utils/permissions';
import { customerKind } from '../utils/customerType';
import { businessKey, currentBusinessDay } from '../utils/businessDay';
import { invoiceTotalQty } from '../utils/invoiceQty';
import { statementBalanceOf, safeToAutoAlign, getInvoiceStatementBalances } from '../utils/customerStatement';
import { getUserScope, inScope, customerInScope, UserScope } from '../utils/userScope';
import { isEditableEntry, isCollectionEntry, entryEntity, entryIsIncoming, entryAmount, parseEntryNotes } from '../utils/treasuryEdit';

interface ERPContextType {
  products: Product[];
  customers: Customer[];
  /** كل البيانات بدون تصفية الفرع (للاستخدام الداخلي: توليد الأكواد) */
  rawCustomers: Customer[];
  rawInvoices: SalesInvoice[];
  rawPurchases: Purchase[];
  userScope: UserScope;
  suppliers: Supplier[];
  employees: Employee[];
  purchases: Purchase[];
  invoices: SalesInvoice[];
  treasury: TreasuryTransaction[];
  users: User[];
  currentUser: User | null;
  isOnline: boolean;
  resyncNow: () => Promise<{ pending: number; at: number }>;
  latestApi: React.MutableRefObject<any>;
  repairForeignInvoice: (customerCode: string, oldInvoiceId: string, input: RepairInput) => Promise<{ success: boolean; message: string; newId?: string }>;
  lastSyncAt: number;
  permissionError: boolean;
  companyLogo: string | null;
  gratuityStart: { MARG?: number; NOZHA?: number };
  resetGratuity: (scope: 'ALL' | 'MARG' | 'NOZHA', fromMs?: number) => Promise<void>;
  hiddenAreas: string[];
  driverNames: string[];
  saveDriverNames: (names: string[]) => Promise<void>;
  deleteArea: (branchId: BranchId, area: string, moveTo?: string) => Promise<void>;
  moveTreasuryEntryBranch: (id: string, branchId: BranchId) => Promise<{ success: boolean; message?: string }>;
  restoreArea: (branchId: BranchId, area: string) => Promise<void>;
  
  // Auth
  login: (username: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  logout: () => void;
  
  // CRUD
  addProduct: (product: Product) => Promise<boolean>;
  updateProduct: (product: Product, oldCode?: string) => Promise<boolean>;
  deleteProduct: (code: string) => Promise<boolean>;
  clearAllProducts: () => Promise<boolean>;
  deduplicateProducts: () => Promise<{ duplicatesRemoved: number }>;
  transferStockBetweenBranches: (params: {
    itemCode: string;
    fromBranch: BranchId;
    toBranch: BranchId;
    quantity: number;
    notes?: string;
  }) => Promise<boolean>;
  transferCashBetweenBranches: (params: {
    fromBranch: BranchId;
    toBranch: BranchId;
    fromBox?: TreasuryBox;
    toBox?: TreasuryBox;
    amount: number;
    paymentMethod: PaymentMethod;
    date?: string;
    notes?: string;
  }) => Promise<boolean>;
  addPurchase: (purchase: Omit<Purchase, 'previousBalance' | 'currentBalance'>) => Promise<string | void>;
  updatePurchase: (oldPurchase: Purchase, newPurchaseData: Purchase) => Promise<void>;
  finalizePurchasePrice: (purchaseId: string, updatedItems: InvoiceItem[], newTotal: number) => Promise<boolean>;
  deletePurchase: (id: string) => Promise<void>;
  deletePurchaseInvoice: (id: string) => Promise<void>;
  addInvoice: (invoiceData: {
    id: string;
    branchId?: BranchId;
    area?: string;
    date: string;
    time: string;
    customerCode: string;
    customerName: string;
    items: InvoiceItem[];
    total: number;
    paidAmount?: number;
    remainingAmount?: number;
    paymentMethod?: PaymentMethod;
    discount?: number;
    discountPct?: number;
    crossBranch?: boolean;
    routeId?: string;
    routeSaleId?: string;
    distributorName?: string;
  }) => Promise<string | void>;
  updateInvoice: (oldInvoice: SalesInvoice, newInvoiceData: SalesInvoice) => Promise<void>; 
  markInvoicesReviewed: (ids: string[]) => Promise<void>;
  markPurchasesReviewed: (ids: string[]) => Promise<void>;
  markTransfersReviewed: (ids: string[]) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  deleteInvoicePayment: (id: string) => Promise<void>;
  clearAllInvoices: () => Promise<boolean>; 
  addCollection: (data: {
    customerCode: string;
    customerName?: string;
    invoiceId?: string;
    amount: number;
    date: string;
    paymentMethod: PaymentMethod;
    notes?: string;
    branchId?: BranchId;
    crossBranch?: boolean;
    sub?: boolean;
    subForce?: boolean;
  }) => Promise<void>;
  addTreasuryTransaction: (data: Omit<TreasuryTransaction, 'id' | 'balance'> & { id?: string }) => Promise<TreasuryTransaction>;
  ensureTreasuryOnServer: (tx: any) => Promise<'ok' | 'pending' | 'failed'>;
  addTransfer: (data: {
    branchId?: BranchId;
    entityType: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE';
    entityCode: string;
    amount: number;
    type: 'IN' | 'OUT';
    date: string;
    notes?: string;
    paymentMethod: PaymentMethod;
    idOverride?: string;
    groupId?: string;
    descOverride?: string;
    invoiceId?: string;
    crossBranch?: boolean;
    box?: TreasuryBox;
  }) => Promise<void>;
  addCustomerToSupplierTransfer: (data: { customerCode: string; supplierCode: string; amount: number; date: string; notes?: string; paymentMethod: PaymentMethod }) => Promise<{ success: boolean; message?: string }>;
  deleteTransfer: (id: string) => Promise<{ success: boolean; message?: string }>;
  editExpense: (id: string, patch: { name: string; amount: number; date: string; notes: string }) => Promise<{ success: boolean; message?: string }>;
  editTreasuryEntry: (id: string, patch: { amount: number; paymentMethod: PaymentMethod; date: string; notes: string }) => Promise<{ success: boolean; message?: string }>;
  addExpense: (data: {
    branchId?: BranchId;
    sub?: boolean;
    mg?: boolean;
    paymentMethod?: PaymentMethod;
    name: string;
    amount: number;
    date: string;
    notes?: string;
  }) => Promise<void>;
  addOpeningBalance: (data: {
    branchId?: BranchId;
    amount: number;
    date: string;
    paymentMethod: PaymentMethod;
    notes?: string;
  }) => Promise<void>; 

  addCustomer: (customer: Customer) => Promise<string | undefined>;
  deleteExpense: (entryId: string) => Promise<{ success: boolean; message?: string }>;
  updateCustomer: (code: string, updatedData: Partial<Customer>) => void;
  deleteCustomer: (code: string) => Promise<void>;
  addSupplier: (supplier: Supplier) => void;
  updateSupplier: (code: string, updatedData: Partial<Supplier>) => void;
  deleteSupplier: (code: string) => Promise<{ success: boolean; message?: string }>;
  addEmployee: (employee: Employee) => void;
  updateEmployee: (code: string, updatedData: Partial<Employee>) => void;
  deleteEmployee: (code: string) => Promise<void>;
  deleteCustomerLedgerMovement: (
    customerCode: string, 
    movement: { id?: string; date: string; description: string; amount: number; invoiceId?: string; invoiceNo?: string; isInvoiceItem?: boolean; paymentId?: string; historyIndex?: number }
  ) => Promise<void>;
  deleteSupplierLedgerMovement: (
    supplierCode: string, 
    movement: { id?: string; date: string; description: string; amount?: number; credit?: number; debit?: number; purchaseId?: string; invoiceId?: string; invoiceNo?: string; isInvoiceItem?: boolean; isOpeningBalance?: boolean; paymentId?: string; historyIndex?: number }
  ) => Promise<void>;
  
  // رقم العميل زي ما هو في كشف الحساب بالظبط (الرقم الموحّد اللي بيظهر في كل الصفحات)
  customerBalanceOf: (c: any) => number;
  // Trash and Soft Delete operations
  ledgerTrash: LedgerTrashItem[];
  routes: DistRoute[];
  routeSales: RouteSale[];
  saveRoute: (r: DistRoute) => Promise<void>;
  deleteRoute: (id: string, force?: boolean) => Promise<boolean>;
  saveRouteSale: (r: RouteSale) => Promise<void>;
  deleteRouteSale: (id: string) => Promise<boolean>;
  markRouteSaleApproved: (id: string, invoiceId: string, collectionId?: string) => Promise<void>;
  purgeRouteSale: (id: string) => Promise<void>;
  restoreLedgerMovement: (id: string) => Promise<{ success: boolean; message?: string }>;
  purgeLedgerMovement: (id: string) => Promise<{ success: boolean; message?: string }>;
  restoreEntity: (type: 'customer' | 'supplier' | 'invoice' | 'purchase', id: string) => Promise<{ success: boolean; message?: string }>;
  permanentDeleteEntity: (type: 'customer' | 'supplier' | 'invoice' | 'purchase', id: string) => Promise<{ success: boolean; message?: string }>;
  
  // User Management
  addUser: (user: User) => void;
  updateUser: (id: string, updatedData: Partial<User>) => void;
  deleteUser: (id: string) => Promise<boolean>;
  updateSystemLogo: (base64Image: string) => Promise<void>;

  seedDatabase: () => Promise<void>;
  getSupplierStatementTransactions: typeof getSupplierStatementTransactions;
  calculateSupplierBalance: typeof calculateSupplierBalance;
  getSupplierBalance: typeof getSupplierBalance;
  printInvoice: (invoice: SalesInvoice) => void;
  printPurchaseInvoice: (purchase: Purchase) => void; 
  printLedger: (options: {
    title: string;
    entityName: string;
    entityCode: string;
    entityPhone?: string;
    type: 'CUSTOMER' | 'SUPPLIER';
    rows: Array<{
      num: number;
      date: string;
      ref?: string;
      itemName: string;
      quantity?: number | string;
      price?: number | string;
      lineTotal?: number | string;
      debit: number;
      credit: number;
      runningBalance: number;
    }>;
    totalDebit: number;
    totalCredit: number;
    finalBalance: number;
    dateRange?: { from?: string; to?: string };
  }) => void;
  printConsolidatedLedger: (options: {
    title: string;
    reportType: 'CUSTOMERS' | 'SUPPLIERS' | 'ALL';
    dateRange?: { from?: string; to?: string };
    mode: 'BALANCES' | 'MOVEMENTS';
    balanceRows?: Array<{
      num: number;
      code: string;
      name: string;
      phone?: string;
      entityType?: 'CUSTOMER' | 'SUPPLIER';
      priorBalance: number;
      debit: number;
      credit: number;
      finalBalance: number;
      status: 'مدين' | 'دائن' | 'متزن';
    }>;
    movementRows?: Array<{
      num: number;
      date: string;
      entityName: string;
      entityCode: string;
      ref?: string;
      itemName: string;
      quantity?: number | string;
      price?: number | string;
      lineTotal?: number | string;
      debit: number;
      credit: number;
    }>;
    totalDebit: number;
    totalCredit: number;
    finalBalance: number;
  }) => void;
  exportLedgerToExcel: (entityName: string, entityCode: string, history: any[], currentBalance: number, type: 'CUSTOMER' | 'SUPPLIER', isItemized?: boolean) => void;
  exportAllCustomersToExcel: () => void;
  exportAllSuppliersToExcel: () => void;
  clearLedger: (entityType: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE', code: string) => Promise<boolean>;
  archiveCustomerStatement: (code: string) => Promise<boolean>;
  undoArchiveCustomerStatement: (code: string) => Promise<boolean>;
  archiveSupplierStatement: (code: string) => Promise<boolean>;
  undoArchiveSupplierStatement: (code: string) => Promise<boolean>;
  cleanCorruptedSupplierOpeningBalance: (code: string) => Promise<void>;
  clearTreasury: () => Promise<boolean>;
  findDuplicateTreasury: () => { key: string; keep: TreasuryTransaction; extras: TreasuryTransaction[] }[];
  removeTreasuryTransactions: (ids: string[]) => Promise<number>;
  adminDeleteTreasuryEntry: (id: string) => Promise<{ success: boolean; message?: string }>;
  restoreTreasuryTrash: (id: string) => Promise<{ success: boolean; message?: string }>;
  treasuryTrash: any[];
  closeTreasuryDay: (data: { sub?: boolean; box?: 'WS' | 'MG'; scopeBranch: 'ALL' | BranchId; accounts: PaymentMethod[]; openings: Partial<Record<PaymentMethod, number>>; openingBranch: BranchId; date: string; notes?: string }) => Promise<{ closed: number; opened: number; groupId: string }>;
  undoTreasuryClose: (groupId: string) => Promise<number>;
  adjustTreasuryClose: (id: string, newAmount: number) => Promise<boolean>;
  exportBackupData: () => SystemBackup;
  restoreBackupData: (backup: SystemBackup) => Promise<{ success: boolean; message: string }>;

  currentTreasuryBalance: number;
  currentTreasuryBalanceMarg: number;
  currentTreasuryBalanceNozha: number;
  balances: {
    cash: number;
    bankMisr: number;
    bankAhly: number;
    vfCashAyman: number;
    vfCashKyrillos: number;
    instaAyman: number;
    instaKyrillos: number;
  };
}

const ERPContext = createContext<ERPContextType | undefined>(undefined);

// --- Storage Helpers (Local) ---
const STORAGE_KEYS = {
  USERS: 'erp_users',
  PRODUCTS: 'erp_products',
  CUSTOMERS: 'erp_customers',
  SUPPLIERS: 'erp_suppliers',
  EMPLOYEES: 'erp_employees',
  PURCHASES: 'erp_purchases',
  INVOICES: 'erp_invoices',
  TREASURY: 'erp_treasury',
  CURRENT_USER: 'erp_current_user',
  COMPANY_LOGO: 'erp_logo'
};

// Helper to recursively remove all undefined properties so Firestore never throws unsupported field value error
// تحصيل منفصل (كاش/انستا/فودافون) اتسجّل من صفحة التحصيل ومربوط برقم فاتورة: تعديل الفاتورة ميمسحوش
const isColTx = (t: any) => !!t && (t.source === 'COLLECTION' || /^T_COL_/.test(String(t.id || '')));
const getTreasurySnap = async (q: any) => getDocs(q);

// ===== الخزن: MAIN الرئيسية (مشتريات/مصروفات/مرتبات) · MG خزنة المرج · WS الفرعية للمرج · NOZHA النزهة =====
export type TreasuryBox = 'MAIN' | 'MG' | 'WS' | 'NOZHA';
export const boxOfTx = (t: any): TreasuryBox => t?.subId === 'WS' ? 'WS' : t?.subId === 'MG' ? 'MG' : ((t?.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MAIN');
// الافتراضي لمبيعات/تحصيلات/تحويلات العملاء: عميل المرج -> خزنة المرج، عميل النزهة -> النزهة (الرئيسية مبتستقبلش عملاء)
// عميل المرج: قطاعي ← الفرعية للمرج · مناطق ← خزنة المرج · جملة ← بيختار المستخدم (لو مفيش اختيار ← خزنة المرج). النزهة ← النزهة
export const defaultBox = (branch: BranchId, kind?: string | null): TreasuryBox => branch === 'NOZHA' ? 'NOZHA' : (kind === 'RETAIL' ? 'WS' : 'MG');
// لو الأدمن قفل خزنة لمستخدم، تحصيله/فواتيره/تحويلاته بتروح لأقرب خزنة مسموحة له بدل المقفولة
export const clampBox = (user: any, box: TreasuryBox, branch: BranchId, kind?: string | null): TreasuryBox => {
  if (box === 'MAIN' || !boxDenied(user, box as any)) return box;
  const order: TreasuryBox[] = [defaultBox(branch, kind), 'MG', 'WS', 'NOZHA'];
  return order.find(b => !boxDenied(user, b as any)) || box;
};
export const boxFields = (box: TreasuryBox, fallbackBranch: BranchId): { branchId: BranchId; subId?: string } =>
  box === 'WS' ? { branchId: 'MARG', subId: 'WS' } : box === 'MG' ? { branchId: 'MARG', subId: 'MG' } : box === 'NOZHA' ? { branchId: 'NOZHA' } : { branchId: fallbackBranch };
export const cleanDoc = <T = any>(obj: T): T => {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(cleanDoc) as any;
  if (typeof obj === 'object' && !(obj instanceof Date)) {
    const res: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        res[k] = cleanDoc(v);
      }
    }
    return res as any;
  }
  return obj;
};

// علامة رصيد العميل بعد التحصيل في بيان الخزنة/التحصيل (للعرض فقط)
export const remainingTag = (balanceAfter: number): string => {
  const v = Math.round(balanceAfter * 100) / 100;
  if (v < 0) return ` [باقي عليه: ${Math.abs(v).toLocaleString()}]`;
  if (v > 0) return ` [له رصيد: ${v.toLocaleString()}]`;
  return ' [الحساب خالص]';
};

// Helper to convert PaymentMethod enum to friendly Arabic name
export const getPaymentMethodArabicName = (method?: PaymentMethod): string => {
  if (method === 'BANK_AHLY') return 'البنك الأهلي';
  if (method === 'BANK_MISR') return 'بنك مصر';
  if (method === 'VF_CASH_AYMAN') return 'فودافون كاش أيمن';
  if (method === 'VF_CASH_KYRILLOS') return 'فودافون كاش كيرلس';
  if (method === 'INSTA_AYMAN') return 'انستا أيمن';
  if (method === 'INSTA_KYRILLOS') return 'انستا كيرلس';
  return 'خزنة (كاش)';
};

// Helper to patch user objects with granular permissions
const sanitizeUser = (user: any): User => {
  if (!user) return user;
  
  // If admin or role === 'ADMIN', grant full unrestricted permissions
  if (user.role === 'ADMIN' || user.username === 'admin') {
    return {
      ...user,
      role: 'ADMIN',
      permissions: {
        canViewSales: true,
        canViewInvoicesLog: true,
        canViewPurchases: true,
        canViewInventory: true,
        canViewCustomers: true,
        canViewSuppliers: true,
        canViewTreasury: true,
        canViewReports: true,
        canDeleteInvoices: true,
        canDeleteCustomers: true,
        canDeleteSuppliers: true,
        canEditPrices: true,
        canEditInvoices: true,
        canManageBackup: true,
        dashboard: true,
        sales: true,
        warehouse: true,
        financial: true,
        admin: true,
        canDeleteLedgers: true,
        canEditWarehouse: true,
        canManageTreasury: true,
        canEditPurchases: true,
      }
    };
  }

  const p = user.permissions || {};
  return {
    ...user,
    permissions: {
      canViewSales: Boolean(p.canViewSales ?? p.sales ?? false),
      canViewInvoicesLog: Boolean(p.canViewInvoicesLog ?? p.sales ?? false),
      canViewPurchases: Boolean(p.canViewPurchases ?? p.warehouse ?? false),
      canViewInventory: Boolean(p.canViewInventory ?? p.warehouse ?? false),
      canViewCustomers: Boolean(p.canViewCustomers ?? p.sales ?? false),
      canViewSuppliers: Boolean(p.canViewSuppliers ?? p.warehouse ?? false),
      canViewTreasury: Boolean(p.canViewTreasury ?? p.financial ?? false),
      canViewReports: Boolean(p.canViewReports ?? p.dashboard ?? false),
      canDeleteInvoices: Boolean(p.canDeleteInvoices ?? false),
      canDeleteCustomers: Boolean(p.canDeleteCustomers ?? false),
      canDeleteSuppliers: Boolean(p.canDeleteSuppliers ?? false),
      canEditPrices: Boolean(p.canEditPrices ?? p.canEditWarehouse ?? false),
      canEditInvoices: Boolean(p.canEditInvoices ?? false),
      canManageBackup: Boolean(p.canManageBackup ?? p.admin ?? false),
      dashboard: Boolean(p.dashboard ?? p.canViewReports ?? false),
      sales: Boolean(p.sales ?? p.canViewSales ?? false),
      warehouse: Boolean(p.warehouse ?? p.canViewInventory ?? false),
      financial: Boolean(p.financial ?? p.canViewTreasury ?? false),
      admin: Boolean(p.admin ?? false),
      canDeleteLedgers: Boolean(p.canDeleteLedgers ?? false),
      canEditWarehouse: Boolean(p.canEditWarehouse ?? p.canEditPrices ?? false),
      canManageTreasury: Boolean(p.canManageTreasury ?? false),
      canEditPurchases: Boolean(p.canEditPurchases ?? false),
      canDeletePurchases: Boolean(p.canDeletePurchases ?? false),
      ...(p.perms && typeof p.perms === 'object' ? { perms: p.perms } : {}),
    }
  };
};

// Initial Mock Data
const INITIAL_USERS: User[] = [
  sanitizeUser({ 
    id: '1', 
    username: 'admin', 
    password: 'Mero@2211', 
    fullName: 'المدير العام', 
    role: 'ADMIN', 
    permissions: {} 
  })
];

// وقت إنشاء حركة الخزنة من الـ id (لو الـ id فيه Date.now() زي T_INV_N391_1764412345678)،
// عشان الحركات اللي مالهاش timestamp (دفعات الفواتير) تترتب في السجل بوقتها الحقيقي مش آخر اليوم.
const tsFromTreasuryId = (id: any): number => {
  const m = String(id || '').match(/(\d{13})(?!\d)/);
  const n = m ? Number(m[1]) : 0;
  return n > 1.4e12 && n < 4e12 ? n : 0;
};

/** وصف حركة المورد في كشف حسابه حسب طريقة الدفع: كاش → «دفعة كاش» / «استلام كاش»، وأي حساب تاني → «تحويل بنك مصر» / «استلام تحويل بنك مصر» ... */
/** وصف حركة العميل في كشف حسابه حسب طريقة الدفع: «دفعة كاش» / «دفعة تحويل بنك مصر» / «صرف لعميل كاش» / «صرف لعميل تحويل ...» (بيفضل فيه كلمة دفعة/صرف عشان باقي الكود يتعرف عليه) */
const customerHistDescFor = (isIn: boolean, pm: any, notes?: string): string => {
  const n = notes && String(notes).trim() ? ` (${String(notes).trim()})` : '';
  const m = (pm === 'CASH' || !pm) ? 'كاش' : `تحويل ${opPm(pm)}`;
  return `${isIn ? 'دفعة' : 'صرف لعميل'} ${m}${n}`;
};
const supplierHistDescFor = (isPay: boolean, pm: any, notes?: string): string => {
  const n = notes && String(notes).trim() ? ` (${String(notes).trim()})` : '';
  if (pm === 'CASH' || !pm) return `${isPay ? 'دفعة كاش' : 'استلام كاش'}${n}`;
  return `${isPay ? 'تحويل' : 'استلام تحويل'} ${opPm(pm)}${n}`;
};

export const ERPProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Mode Flag
  const isOnline = !!db;
  const [permissionError, setPermissionError] = useState(false);

  // --- State ---
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    if (typeof window !== 'undefined') {
      // sessionStorage is per window/tab, so a reload keeps THIS window's user even if someone else
      // logged in from another window (localStorage is shared and holds the last login anywhere).
      let saved: string | null = null;
      try { saved = sessionStorage.getItem(STORAGE_KEYS.CURRENT_USER); } catch { /* ignore */ }
      if (!saved) saved = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
      const initial = saved ? sanitizeUser(JSON.parse(saved)) : null;
      setAuditUser(initial);
      return initial;
    }
    return null;
  });
  
  const [users, setUsers] = useState<User[]>(INITIAL_USERS);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [treasury, setTreasury] = useState<TreasuryTransaction[]>([]);
  const [ledgerTrash, setLedgerTrash] = useState<LedgerTrashItem[]>([]);
  const [routes, setRoutes] = useState<DistRoute[]>([]);
  const [routeSales, setRouteSales] = useState<RouteSale[]>([]);
  // الإصلاح الذاتي ما يشتغلش إلا بعد ما الموردين والمشتريات والخزنة يتأكدوا من السيرفر (يمنع تكرار حركات الخزنة)
  const syncedRef = useRef<{ s: boolean; p: boolean; t: boolean }>({ s: false, p: false, t: false });
  const bypassPayDayLock = useRef(false); // حذف دفعة فاتورة صراحةً من كشف الحساب (مش تعديل عادي)
  const healedRef = useRef<Set<string>>(new Set());
  const deletedTreasuryPidsRef = useRef<Set<string>>(new Set());
  const [treasuryTrash, setTreasuryTrash] = useState<any[]>([]);
  // عدد عمليات حفظ فواتير لسه شغالة في الخلفية (تحديث العميل/الخزنة/المخزن)
  const pendingInvoiceWrites = useRef(0);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pendingInvoiceWrites.current > 0) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const [healReady, setHealReady] = useState(false);
  const markSynced = (k: 's' | 'p' | 't', snap: any) => {
    syncedRef.current[k] = true;
    if (syncedRef.current.s && syncedRef.current.p && syncedRef.current.t) setHealReady(true);
  };
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [gratuityStart, setGratuityStart] = useState<{ MARG?: number; NOZHA?: number }>({});
  const [hiddenAreas, setHiddenAreasState] = useState<string[]>([]);
  const [driverNames, setDriverNamesState] = useState<string[]>([]);

  // Calculate Balances dynamically
  const currentTreasuryBalance = treasury.reduce((acc, t) => acc + (t.credit - t.debit), 0);
  const currentTreasuryBalanceMarg = treasury.filter(t => (t.branchId || 'MARG') === 'MARG').reduce((acc, t) => acc + (t.credit - t.debit), 0);
  const currentTreasuryBalanceNozha = treasury.filter(t => t.branchId === 'NOZHA').reduce((acc, t) => acc + (t.credit - t.debit), 0);
  
  const balances = {
    cash: treasury.filter(t => t.paymentMethod === 'CASH' || !t.paymentMethod).reduce((acc, t) => acc + (t.credit - t.debit), 0),
    bankMisr: treasury.filter(t => t.paymentMethod === 'BANK_MISR').reduce((acc, t) => acc + (t.credit - t.debit), 0),
    bankAhly: treasury.filter(t => t.paymentMethod === 'BANK_AHLY').reduce((acc, t) => acc + (t.credit - t.debit), 0),
    vfCashAyman: treasury.filter(t => t.paymentMethod === 'VF_CASH_AYMAN').reduce((acc, t) => acc + (t.credit - t.debit), 0),
    vfCashKyrillos: treasury.filter(t => t.paymentMethod === 'VF_CASH_KYRILLOS').reduce((acc, t) => acc + (t.credit - t.debit), 0),
    instaAyman: treasury.filter(t => t.paymentMethod === 'INSTA_AYMAN').reduce((acc, t) => acc + (t.credit - t.debit), 0),
    instaKyrillos: treasury.filter(t => t.paymentMethod === 'INSTA_KYRILLOS').reduce((acc, t) => acc + (t.credit - t.debit), 0),
  };

  // --- Data Sync Logic (Effect) ---
  // syncNonce: أي تغيير فيه بيعيد بناء كل قنوات التحديث الفوري (بعد خطأ، أو لما المستخدم يدوس «تحديث»)
  const [syncNonce, setSyncNonce] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<number>(() => Date.now());
  const syncRetryRef = useRef<{ fails: number; lastErr: number; timer: any }>({ fails: 0, lastErr: 0, timer: null });
  useEffect(() => {
    if (isOnline) {
      const unsubs: Function[] = [];
      let disposed = false;
      const handleSnapshotError = (error: any) => {
        console.error("Firestore onSnapshot listener error:", error);
        if (error.code === 'permission-denied' || error.message?.includes('permission-denied')) {
          setPermissionError(true);
          return;
        }
        // أي خطأ تاني بيقفل القناة نهائياً (لحد ما البرنامج يتقفل ويتفتح) → نعيد بناءها تلقائياً بعد مهلة تزيد تدريجياً
        const r = syncRetryRef.current;
        const now = Date.now();
        if (now - r.lastErr > 5 * 60 * 1000) r.fails = 0;
        r.lastErr = now;
        r.fails += 1;
        if (r.timer || disposed) return;
        const wait = Math.min(60000, 3000 * Math.pow(2, Math.min(r.fails - 1, 5)));
        r.timer = setTimeout(() => { r.timer = null; if (!disposed) setSyncNonce(n => n + 1); }, wait);
      };

      try {
        // 1. Settings (Company Logo & Info)
        unsubs.push(onSnapshot(doc(db, 'settings', 'general'), (docSnap: any) => {
           if (docSnap.exists()) {
             const data = docSnap.data();
             if (data.logo) setCompanyLogo(data.logo);
             if (data.gratuityStart && typeof data.gratuityStart === 'object') setGratuityStart(data.gratuityStart);
             if (Array.isArray(data.hiddenAreas)) { setHiddenAreaKeys(data.hiddenAreas); setHiddenAreasState(data.hiddenAreas); }
             if (Array.isArray(data.driverNames)) setDriverNamesState(data.driverNames.filter((x: any) => typeof x === 'string' && x.trim()));
           }
        }, handleSnapshotError));

        // 2. Users Collection
        unsubs.push(onSnapshot(collection(db, 'users'), (snap: any) => {
           setPermissionError(false);
           const loadedUsers = snap.docs.map((d: any) => sanitizeUser({ ...d.data(), id: d.id || d.data().id }));
           setUsers(loadedUsers);
           
           if (loadedUsers.length === 0) {
              const adminUser = sanitizeUser({ 
                id: '1', username: 'admin', password: 'Mero@2211', fullName: 'المدير العام', role: 'ADMIN', permissions: {} 
              });
              setDoc(doc(db, 'users', '1'), adminUser).catch(console.error);
           } else {
              setCurrentUser(prev => {
                if (!prev) return null;
                const live = loadedUsers.find((u: any) => u.id === prev.id || u.username === prev.username);
                return live ? sanitizeUser(live) : prev;
              });
           }
        }, handleSnapshotError));

        // 3. Products Collection
        unsubs.push(onSnapshot(collection(db, 'products'), (snap: any) => {
          const map = new Map<string, Product>();
          snap.docs.forEach((d: any) => {
            const data = d.data() as Product;
            const code = (data.code || d.id || '').trim();
            if (!code) return;
            const key = code.toLowerCase();

            const rawMarg = data.quantityMarg !== undefined ? Number(data.quantityMarg) : (data.quantity !== undefined ? Number(data.quantity) : 0);
            const rawNozha = data.quantityNozha !== undefined ? Number(data.quantityNozha) : 0;
            const qMarg = isNaN(rawMarg) ? 0 : rawMarg;
            const qNozha = isNaN(rawNozha) ? 0 : rawNozha;
            const totalQ = qMarg + qNozha;

            map.set(key, {
              ...data,
              code,
              name: data.name || code,
              quantityMarg: qMarg,
              quantityNozha: qNozha,
              quantity: totalQ,
              avgCost: typeof data.avgCost === 'number' ? data.avgCost : (Number(data.avgCost) || 0),
              price: typeof data.price === 'number' ? data.price : (Number(data.price) || 0)
            });
          });
          setProducts(Array.from(map.values()));
        }, handleSnapshotError));

        // 4. Customers Collection
        unsubs.push(onSnapshot(collection(db, 'customers'), (snap: any) => {
          const map = new Map<string, Customer>();
          snap.docs.forEach((d: any) => {
            const data = d.data() as Customer;
            const code = (data.code || d.id || '').trim();
            if (!code) return;
            const key = code.toLowerCase();
            const bId: BranchId = data.branchId === 'NOZHA' ? 'NOZHA' : 'MARG';
            const cArea = data.area || (bId === 'NOZHA' ? 'النزهة الجديدة' : 'المرج القديمة');

            map.set(key, {
              ...data,
              code,
              name: data.name || code,
              phone: data.phone || '',
              branchId: bId,
              area: cArea,
              balance: typeof data.balance === 'number' ? data.balance : (Number(data.balance) || 0),
              history: Array.isArray(data.history) ? data.history : [],
              isDeleted: Boolean(data.isDeleted)
            });
          });
          setCustomers(Array.from(map.values()));
        }, handleSnapshotError));

        // 5. Suppliers Collection (with strict sanitization against runaway mutation loops)
        unsubs.push(onSnapshot(collection(db, 'suppliers'), (snap: any) => {
          const map = new Map<string, Supplier>();
          snap.docs.forEach((d: any) => {
            const data = d.data() as Supplier;
            const code = (data.code || d.id || '').trim();
            if (!code) return;
            const key = code.toLowerCase();

            const isS005 = code.toUpperCase() === 'S005' || (data.name && data.name.includes('أحمد تعيلب'));
            let opBal = typeof data.openingBalance === 'number' && !isNaN(data.openingBalance)
              ? data.openingBalance
              : 0;

            // S005 has no opening balance (real is 0) or guard against corrupted numbers > 100M
            if (isS005 || Math.abs(opBal) > 100000000) {
              opBal = 0;
            }

            const rawHistory = Array.isArray(data.history) ? data.history : [];
            const cleanHistory = rawHistory.filter((h: any) => {
              if (!h) return false;
              const isOp = h.description && h.description.includes('رصيد افتتاحي');
              const amt = Math.abs(parseFloat(String(h.amount || 0)) || 0);
              if (isS005 && isOp) return false;
              if (isOp && amt > 100000000) return false;
              if (amt > 100000000) return false;
              return true;
            });

            let bal = typeof data.balance === 'number' && !isNaN(data.balance)
              ? data.balance
              : 0;
            if (isS005 && Math.abs(bal) > 100000000) {
              bal = -200000;
            }

            // One-time self-healing in Firestore for S005 if corrupted data was stored
            const hasCorruptedHistory = rawHistory.some((h: any) => h.description?.includes('رصيد افتتاحي') || Math.abs(parseFloat(String(h.amount || 0)) || 0) > 100000000);
            if (isOnline && isS005 && (Math.abs(Number(data.openingBalance) || 0) > 100000000 || Math.abs(Number(data.balance) || 0) > 100000000 || hasCorruptedHistory)) {
              runAsSystem(() => updateDoc(doc(db, 'suppliers', code), {
                openingBalance: 0,
                balance: -200000,
                history: cleanHistory
              }).catch(() => {}));
            }

            map.set(key, {
              ...data,
              code,
              name: data.name || code,
              phone: data.phone || '',
              balance: bal,
              openingBalance: opBal,
              createdAt: data.createdAt || '',
              history: cleanHistory,
              isDeleted: Boolean(data.isDeleted)
            });
          });
          setSuppliers(Array.from(map.values()));
          markSynced('s', snap);
        }, handleSnapshotError));

        // 6. Employees Collection
        unsubs.push(onSnapshot(collection(db, 'employees'), (snap: any) => {
          const map = new Map<string, Employee>();
          snap.docs.forEach((d: any) => {
            const data = d.data() as Employee;
            const code = (data.code || d.id || '').trim();
            if (!code) return;
            const key = code.toLowerCase();
            map.set(key, {
              ...data,
              code,
              name: data.name || code,
              role: data.role || '',
              salary: typeof data.salary === 'number' ? data.salary : (Number(data.salary) || 0),
              balance: typeof data.balance === 'number' ? data.balance : (Number(data.balance) || 0),
              history: Array.isArray(data.history) ? data.history : [],
              isDeleted: Boolean(data.isDeleted)
            });
          });
          setEmployees(Array.from(map.values()));
        }, handleSnapshotError));
        
        // 7. Purchases Collection
        unsubs.push(onSnapshot(collection(db, 'purchases'), (snap: any) => {
          const list = snap.docs.map((d: any) => {
            const data = d.data() as Purchase;
            return {
              ...data,
              id: data.id || d.id,
              branchId: (data.branchId === 'NOZHA' ? 'NOZHA' : 'MARG') as BranchId
            };
          });
          list.sort((a: any, b: any) => {
            const dateComp = (b.date || '').localeCompare(a.date || '');
            if (dateComp !== 0) return dateComp;
            return (b.id || '').localeCompare(a.id || '');
          });
          setPurchases(list);
          markSynced('p', snap);
        }, handleSnapshotError));
        
        // 8. Invoices Collection
        unsubs.push(onSnapshot(collection(db, 'invoices'), (snap: any) => {
          const list = snap.docs.map((d: any) => {
            const data = d.data() as SalesInvoice;
            return {
              ...data,
              id: data.id || d.id,
              branchId: (data.branchId === 'NOZHA' ? 'NOZHA' : 'MARG') as BranchId,
              area: data.area || ''
            };
          });
          list.sort((a: any, b: any) => {
            const dateComp = (b.date || '').localeCompare(a.date || '');
            if (dateComp !== 0) return dateComp;
            return (b.id || '').localeCompare(a.id || '');
          });
          setInvoices(list);
        }, handleSnapshotError));
        
        // 9. Treasury Collection
        // سلة حركات كشوف الحسابات (صغيرة)
        unsubs.push(onSnapshot(collection(db, 'ledgerTrash'), (snap: any) => {
          setLedgerTrash(snap.docs.map((d: any) => ({ ...(d.data() as LedgerTrashItem), id: d.id })).sort((a: LedgerTrashItem, b: LedgerTrashItem) => String(b.deletedAt).localeCompare(String(a.deletedAt))));
        }, () => {}));

        unsubs.push(onSnapshot(collection(db, 'treasuryTrash'), (snap: any) => {
          setTreasuryTrash(snap.docs.map((d: any) => ({ ...(d.data() as any), id: d.id })).sort((a: any, b: any) => String(b.deletedAt).localeCompare(String(a.deletedAt))));
        }, () => {}));
        // حركات خزنة مسحها الأدمن يدوي (عشان الإصلاح التلقائي لدفعات المشتريات ما يرجّعهاش)
        unsubs.push(onSnapshot(collection(db, 'treasuryDeleted'), (snap: any) => {
          deletedTreasuryPidsRef.current = new Set(snap.docs.map((d: any) => String((d.data() as any).pId || '')).filter(Boolean));
        }, () => {}));

        // عهدة الموزعين ومسوداتهم (منفصلة تماماً عن الفواتير والحسابات لحد الاعتماد)
        unsubs.push(onSnapshot(collection(db, 'routes'), (snap: any) => {
          setRoutes(snap.docs.map((d: any) => ({ ...(d.data() as DistRoute), id: d.id })).sort((a: DistRoute, b: DistRoute) => String(b.createdAt).localeCompare(String(a.createdAt))));
        }, handleSnapshotError));
        unsubs.push(onSnapshot(collection(db, 'routeSales'), (snap: any) => {
          setRouteSales(snap.docs.map((d: any) => ({ ...(d.data() as RouteSale), id: d.id })).sort((a: RouteSale, b: RouteSale) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)));
        }, handleSnapshotError));

        unsubs.push(onSnapshot(collection(db, 'treasury'), (snap: any) => {
           const data = snap.docs.map((d: any) => {
             const t = d.data() as TreasuryTransaction;
             const isCredit = (t.credit !== undefined && Number(t.credit) > 0)
               ? Number(t.credit)
               : ((t.type === 'INCOME' || (t as any).source === 'COLLECTION') ? Number(t.amount || (t as any).credit || 0) : 0);
             const isDebit = (t.debit !== undefined && Number(t.debit) > 0)
               ? Number(t.debit)
               : (t.type === 'EXPENSE' ? Number(t.amount || (t as any).debit || 0) : 0);
             const amount = t.amount !== undefined ? Number(t.amount) : (isCredit > 0 ? isCredit : isDebit);

             return {
               ...t,
               id: t.id || d.id,
               branchId: (t.branchId === 'NOZHA' ? 'NOZHA' : 'MARG') as BranchId,
               type: t.type || (isCredit > 0 ? 'INCOME' : 'EXPENSE'),
               amount,
               credit: isCredit,
               debit: isDebit,
               paymentMethod: t.paymentMethod || 'CASH',
               // حركة من غير تاريخ (زي تحويل النقدية بين الفروع القديم): نثبّت تاريخها على وقت تسجيلها الحقيقي، مش وقت فتح البرنامج
               date: t.date || (t as any).createdAt
                 || ((typeof t.timestamp === 'number' ? t.timestamp : tsFromTreasuryId(t.id || d.id)) ? new Date(typeof t.timestamp === 'number' ? t.timestamp : tsFromTreasuryId(t.id || d.id)).toISOString() : '')
                 || new Date().toISOString(),
               ...(typeof t.timestamp !== 'number' && tsFromTreasuryId(t.id || d.id) ? { timestamp: tsFromTreasuryId(t.id || d.id) } : {})
             };
           });
           data.sort((a: any, b: any) => {
             const getTimestamp = (item: any) => {
               if (item.timestamp && typeof item.timestamp === 'number') return item.timestamp;
               if (item.createdAt) {
                 const parsed = Date.parse(item.createdAt);
                 if (!isNaN(parsed)) return parsed;
               }
               if (item.date) {
                 const parsed = Date.parse(item.date);
                 if (!isNaN(parsed)) return parsed;
               }
               const match = (item.id || '').match(/\d{10,}/);
               return match ? Number(match[0]) : 0;
             };
             const tA = getTimestamp(a);
             const tB = getTimestamp(b);
             if (tA && tB && tA !== tB) return tB - tA;
             const dateComp = (b.date || '').localeCompare(a.date || '');
             if (dateComp !== 0) return dateComp;
             return (b.id || '').localeCompare(a.id || '');
           });
           setTreasury(data);
           markSynced('t', snap);
        }, handleSnapshotError));
      } catch (err) {
        console.error("Error setting up Firestore real-time listeners:", err);
      }

      return () => { disposed = true; if (syncRetryRef.current.timer) { clearTimeout(syncRetryRef.current.timer); syncRetryRef.current.timer = null; } unsubs.forEach(u => u && u()); };

    } else {
      // In online cloud mode, Firestore is the sole source of truth.
    }
  }, [isOnline, syncNonce]);

  useEffect(() => {
    if (!isOnline) {
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
      localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
      localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
      localStorage.setItem(STORAGE_KEYS.SUPPLIERS, JSON.stringify(suppliers));
      localStorage.setItem(STORAGE_KEYS.EMPLOYEES, JSON.stringify(employees));
      localStorage.setItem(STORAGE_KEYS.PURCHASES, JSON.stringify(purchases));
      localStorage.setItem(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
      localStorage.setItem(STORAGE_KEYS.TREASURY, JSON.stringify(treasury));
      if(companyLogo) localStorage.setItem(STORAGE_KEYS.COMPANY_LOGO, companyLogo);
    }
    localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(currentUser));
    try { sessionStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(currentUser)); } catch { /* ignore */ }
    setAuditUser(currentUser);
  }, [users, products, customers, suppliers, employees, purchases, invoices, treasury, currentUser, companyLogo, isOnline]);

  // Device protection: re-check restored sessions, sign out if the admin blocks this device, and keep a "last seen" heartbeat.
  useEffect(() => {
    if (!currentUser) return;
    let stopped = false;
    const kick = (msg: string) => {
      if (stopped) return;
      alert(msg);
      setAuditUser(null);
      setCurrentUser(null);
    };
    checkDevice(currentUser, { strict: false }).then(r => { if (!r.allowed) kick(r.message || 'هذا الجهاز غير معتمد.'); });
    const unwatch = watchDevice(currentUser, kick);
    const stopBeat = startHeartbeat(currentUser);
    return () => { stopped = true; unwatch(); stopBeat(); };
  }, [currentUser?.id]);

  // (اسم اللي أنشأ الفاتورة يتسجل على الحركات التلقائية بدل اللي فاتح الجهاز)
  // لو الفاتورة قديمة ومفيهاش اسم المنشئ، نكتب "النظام" بدل اسم اللي فاتح الجهاز (عشان ما ننسبش الحركة لشخص غلط)
  const healUser = (p: any) => (p?.createdByName ? { id: p.createdBy || '', username: '', fullName: p.createdByName, role: '' } : { id: 'system', username: 'system', fullName: 'النظام (تلقائي)', role: '' });
  // اسم منشئ الفاتورة من سجل النشاط (أول عملية إنشاء لها)
  const creatorFromAudit = async (docId: string) => {
    try {
      const snap = await getDocs(query(collection(db, 'auditLog'), where('collection', '==', 'purchases'), where('docId', '==', String(docId))));
      const rows = snap.docs.map(d => d.data() as any).filter(r => r.action === 'create' && !r.system && r.userName).sort((a, b) => (a.ts || 0) - (b.ts || 0));
      if (rows.length) return { id: rows[0].userId || '', username: rows[0].username || '', fullName: rows[0].userName, role: rows[0].role || '' };
    } catch { /* ignore */ }
    return undefined;
  };
  // Self-healing: Ensure any purchase invoice with a recorded down payment (paid > 0) is reflected in supplier history & treasury
  useEffect(() => {
    if (!healReady || purchases.length === 0 || suppliers.length === 0) return;

    purchases.forEach(p => {
      // الفاتورة اللي لسه اتسجلت (آخر 3 دقايق) متتلمسش: حفظها لسه شغال وتدخّل الإصلاح التلقائي بتاعنا كان ممكن يكتب فوق حركات المورد
      if (p.isDeleted) return;
      if (p.createdAt && Date.now() - new Date(p.createdAt).getTime() < 180000) return;
      const paidAmt = Number(p.paidAmount ?? p.paid ?? 0);
      if (paidAmt > 0 && p.pricingStatus !== 'PENDING_PRICE' && p.supplierCode) {
        const cleanSuppCode = p.supplierCode.trim().toUpperCase();
        const supplier = suppliers.find(s => s.code?.trim().toUpperCase() === cleanSuppCode);
        if (supplier) {
          const pId = String(p.id).trim().replace(/^#/, '');
          const hasPaymentInHistory = (supplier.history || []).some(h => 
            h.description && 
            h.description.includes(pId) && 
            (h.description.includes('سداد') || h.description.includes('دفعة'))
          );

          if (!hasPaymentInHistory) {
            const pMethod: PaymentMethod = p.paymentMethod || 'CASH';
            const pLabel = getPaymentMethodArabicName(pMethod);
            const tId = `T_PUR_${pId}_${Date.now()}`;
            const paymentEntry: CustomerHistory = {
              id: `pay_pur_${pId}_${Date.now()}`,
              date: p.date,
              description: `سداد دفعة فاتورة مشتريات #${pId} - ${pLabel}`,
              amount: paidAmt,
              purchaseId: pId,
              invoiceId: pId,
              invoiceNo: pId,
              paymentId: tId,
              type: 'payment'
            };

            const updatedHistory = [...(supplier.history || []), paymentEntry];
            const updatedBal = calculateSupplierBalance({ ...supplier, history: updatedHistory }, purchases);

            setSuppliers(prev => prev.map(s => s.code?.trim().toUpperCase() === cleanSuppCode ? { ...s, balance: updatedBal, history: updatedHistory } : s));

            if (isOnline) {
              runAsSystem(() => updateDoc(doc(db, 'suppliers', supplier.code), {
                balance: updatedBal,
                history: updatedHistory
              }).catch(() => {}), healUser(p));
            }
          }

          // Check if Treasury has the transaction
          const hasTreasuryTx = treasury.some(t => 
            (t.invoiceNumber && String(t.invoiceNumber).replace(/^#/, '') === pId) ||
            (t.id && t.id.includes(pId)) ||
            (t.description && t.description.includes(pId) && (t.description.includes('سداد دفعة') || t.description.includes('مشتريات') || t.description.includes('فاتورة')))
          );

          if (!hasTreasuryTx && !healedRef.current.has(pId) && !deletedTreasuryPidsRef.current.has(pId)) {
            healedRef.current.add(pId);
            const pMethod: PaymentMethod = p.paymentMethod || 'CASH';
            const tId = `T_PUR_${pId}_HEAL`; // رقم ثابت: لو اتنفذت مرتين تكتب فوق نفس الحركة بدل ما تكرّرها
            const newTx: TreasuryTransaction = {
              id: tId,
              branchId: p.branchId || 'MARG',
              invoiceNumber: pId,
              date: p.date,
              credit: 0,
              debit: paidAmt,
              balance: 0,
              paymentMethod: pMethod,
              description: `سداد دفعة للمورد ${supplier.name} - فاتورة #${pId}`,
              type: 'EXPENSE',
              amount: paidAmt,
              source: 'PURCHASE',
              createdAt: p.date,
              timestamp: Date.now()
            };

            // قبل الإنشاء نتأكد من السيرفر نفسه إن مفيش حركة للفاتورة دي (حماية نهائية من التكرار)
            if (!isOnline) { healedRef.current.delete(pId); return; }
            (async () => {
              try {
                // حماية نهائية من السيرفر نفسه (مش من الكاش): بالرقم، وبالبيان، وبأي حركة رقمها بيبدأ بـ T_PUR_<الفاتورة>_
                const chk = await getDocs(query(collection(db, 'treasury'), where('invoiceNumber', 'in', [pId, `#${pId}`])));
                if (!chk.empty) return;
                const chkDesc = await getDocs(query(collection(db, 'treasury'), where('description', '==', newTx.description)));
                if (!chkDesc.empty) return;
                const chkId = await getDocs(query(collection(db, 'treasury'), where(fsDocumentId(), '>=', `T_PUR_${pId}_`), where(fsDocumentId(), '<', `T_PUR_${pId}_\uf8ff`)));
                if (!chkId.empty) return;
                setTreasury(prev => prev.some(t => t.id === tId) ? prev : [newTx, ...prev]);
                const who = p?.createdByName ? healUser(p) : ((await creatorFromAudit(String(p.id))) || healUser(p));
                runAsSystem(() => setDoc(doc(db, 'treasury', tId), cleanDoc(newTx)).catch(() => {}), who);
              } catch { healedRef.current.delete(pId); }
            })();
          }
        }
      }
    });
  }, [purchases, suppliers.length, treasury.length, isOnline, healReady]);




  const handleFirebaseError = (error: any) => {
    console.error("Firebase Error:", error);
    const msg = error?.message || JSON.stringify(error);
    if (error.code === 'permission-denied' || msg.includes('permission-denied')) {
      setPermissionError(true);
      alert("⛔ خطأ حرج: ممنوع الكتابة في قاعدة البيانات!\n\nالسبب: إعدادات الأمان (Rules) في Firebase تمنع الحفظ.\n\nالحل: افتح موقع Firebase > Firestore Database > Rules\nوغير الكود إلى: allow read, write: if true;");
    } else {
      alert("حدث خطأ أثناء الاتصال بقاعدة البيانات:\n" + msg);
    }
  };

  // ===== عهدة الموزعين =====
  const saveRoute = async (r: DistRoute) => {
    setRoutes(prev => [r, ...prev.filter(x => x.id !== r.id)].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
    if (isOnline) { try { await setDoc(doc(db, 'routes', r.id), cleanDoc(r)); } catch (e) { handleFirebaseError(e); } }
  };
  const deleteRoute = async (id: string, force?: boolean): Promise<boolean> => {
    const mine = routeSales.filter(x => x.routeId === id);
    if (mine.length > 0 && !force) return false;
    // الحذف الكامل: بيمسح العهدة ومسودات/سجلات الموزع بس. الفواتير والتحصيلات المعتمدة بتفضل في النظام زي ما هي.
    if (mine.length > 0) {
      const rt = routes.find(x => x.id === id);
      logOp('delete', `حذف عهدة الموزع ${rt?.distributorName || ''} (${rt?.date || ''})`, [`مسودات اتحذفت: ${mine.filter(x => x.status === 'DRAFT').length}`, `معتمدة (فواتيرها فضلت): ${mine.filter(x => x.status === 'APPROVED').length}`]);
      setRouteSales(prev => prev.filter(x => x.routeId !== id));
      if (isOnline) { for (const x of mine) { try { await deleteDoc(doc(db, 'routeSales', x.id)); } catch (e) { handleFirebaseError(e); } } }
    }
    setRoutes(prev => prev.filter(x => x.id !== id));
    if (isOnline) { try { await deleteDoc(doc(db, 'routes', id)); } catch (e) { handleFirebaseError(e); } }
    return true;
  };
  const saveRouteSale = async (r: RouteSale) => {
    const old = routeSales.find(x => x.id === r.id);
    if (old && old.status === 'APPROVED') return; // المعتمدة ما تتعدلش من هنا
    setRouteSales(prev => [...prev.filter(x => x.id !== r.id), r].sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)));
    if (isOnline) { try { await setDoc(doc(db, 'routeSales', r.id), cleanDoc(r)); } catch (e) { handleFirebaseError(e); } }
  };
  const deleteRouteSale = async (id: string): Promise<boolean> => {
    const old = routeSales.find(x => x.id === id);
    if (!old || old.status === 'APPROVED') return false;
    setRouteSales(prev => prev.filter(x => x.id !== id));
    if (isOnline) { try { await deleteDoc(doc(db, 'routeSales', id)); } catch (e) { handleFirebaseError(e); } }
    return true;
  };
  const purgeRouteSale = async (id: string) => {
    setRouteSales(prev => prev.filter(x => x.id !== id));
    if (isOnline) { try { await deleteDoc(doc(db, 'routeSales', id)); } catch (e) { handleFirebaseError(e); } }
  };
  const markRouteSaleApproved = async (id: string, invoiceId: string, collectionId?: string) => {
    const old = routeSales.find(x => x.id === id);
    const patch = { status: 'APPROVED' as const, invoiceId, ...(collectionId ? { collectionId } : {}), approvedAt: new Date().toISOString(), approvedBy: String(currentUser?.username || '') };
    setRouteSales(prev => prev.map(x => x.id === id ? { ...x, ...patch } : x));
    if (isOnline) { try { await setDoc(doc(db, 'routeSales', id), cleanDoc({ ...(old || { id }), ...patch }), { merge: true }); } catch (e) { handleFirebaseError(e); } }
  };

  // تحديث يدوي: بيعيد فتح اتصال السيرفر (وده بيرفع أي حاجة مستنية) ويعيد بناء قنوات التحديث الفوري من غير ما تخرج من البرنامج
  const resyncNow = async (): Promise<{ pending: number; at: number }> => {
    try { await disableNetwork(db); } catch (e) { console.warn('disableNetwork:', e); }
    try { await enableNetwork(db); } catch (e) { console.warn('enableNetwork:', e); }
    setSyncNonce(n => n + 1);
    const at = Date.now();
    setLastSyncAt(at);
    return { pending: getPendingCount(), at };
  };
  // علاج ذاتي: لما الشاشة ترجع للواجهة بعد غياب أو النت يرجع، نعيد الاتصال بالسيرفر (بدون إعادة تحميل كل البيانات)
  const hiddenAtRef = useRef<number>(0);
  useEffect(() => {
    const cycle = async () => {
      try { await disableNetwork(db); } catch { /* ignore */ }
      try { await enableNetwork(db); } catch { /* ignore */ }
      setLastSyncAt(Date.now());
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAtRef.current = Date.now(); return; }
      if (hiddenAtRef.current && Date.now() - hiddenAtRef.current > 2 * 60 * 1000) cycle();
      hiddenAtRef.current = 0;
    };
    const onOnline = () => { cycle(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', onOnline); };
  }, []);

  const login = async (usernameInput: string, passwordInput: string): Promise<{ ok: boolean; message?: string }> => {
    const username = usernameInput.trim();
    const password = passwordInput.trim();

    let found: User | null = null;
    if (username === 'admin' && password === 'Mero@2211') {
       found = sanitizeUser({ 
         id: '1', 
         username: 'admin', 
         password: 'Mero@2211', 
         fullName: 'المدير العام', 
         role: 'ADMIN', 
         permissions: {} 
       });
    } else {
       const u = users.find(u => u.username === username && u.password === password);
       if (u) found = sanitizeUser(u);
    }
    if (!found) return { ok: false };

    // Device approval (see utils/deviceGuard.ts)
    setAuditUser(found);
    const dev = await checkDevice(found, { strict: true });
    if (!dev.allowed) {
      logEvent('login', `محاولة دخول مرفوضة: ${dev.message || 'جهاز غير معتمد'}`, found);
      setAuditUser(null);
      return { ok: false, message: dev.message || 'هذا الجهاز غير معتمد.' };
    }

    setCurrentUser(found);
    logEvent('login', 'تسجيل دخول', found);
    if (isOnline && found.username === 'admin') {
      setDoc(doc(db, 'users', '1'), found).catch((e: any) => console.log("Admin seed check:", e));
    }
    return { ok: true };
  };

  const logout = () => { logEvent('logout', 'تسجيل خروج'); setAuditUser(null); setCurrentUser(null); };

  const addProduct = async (product: Product): Promise<boolean> => {
    const cleanCode = (product.code || '').trim();
    const cleanName = (product.name || '').trim();
    if (!cleanCode || !cleanName) return false;

    const rawMarg = product.quantityMarg !== undefined ? Number(product.quantityMarg) : Number(product.quantity || 0);
    const rawNozha = product.quantityNozha !== undefined ? Number(product.quantityNozha) : 0;
    const qMarg = isNaN(rawMarg) ? 0 : rawMarg;
    const qNozha = isNaN(rawNozha) ? 0 : rawNozha;

    const sanitizedProduct: Product = {
      ...product,
      code: cleanCode,
      name: cleanName,
      quantityMarg: qMarg,
      quantityNozha: qNozha,
      quantity: qMarg + qNozha
    };

    // Strict duplicate check against current products state (case-insensitive & trimmed)
    const exists = products.some(p => (p.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    if (exists) {
      alert(`كود الصنف (${cleanCode}) مسجل بالفعل مسبقاً! يرجى اختيار كود آخر.`);
      return false;
    }

    if (isOnline) {
      try {
        await setDoc(doc(db, 'products', cleanCode), cleanDoc(sanitizedProduct));
        // Synchronous & deduplicated state update so UI updates immediately without duplicates
        setProducts(prev => {
          const map = new Map<string, Product>();
          prev.forEach(p => {
            const c = (p.code || '').trim();
            if (c) map.set(c.toLowerCase(), { ...p, code: c });
          });
          map.set(cleanCode.toLowerCase(), sanitizedProduct);
          return Array.from(map.values());
        });
        return true;
      } catch (e) {
        handleFirebaseError(e);
        return false;
      }
    } else {
      setProducts(prev => {
        const map = new Map<string, Product>();
        prev.forEach(p => {
          const c = (p.code || '').trim();
          if (c) map.set(c.toLowerCase(), { ...p, code: c });
        });
        map.set(cleanCode.toLowerCase(), sanitizedProduct);
        return Array.from(map.values());
      });
      return true;
    }
  };

  const updateProduct = async (updatedProduct: Product, oldCode?: string): Promise<boolean> => {
    const cleanNewCode = (updatedProduct.code || '').trim();
    const cleanOldCode = (oldCode || cleanNewCode).trim();

    const rawMarg = updatedProduct.quantityMarg !== undefined ? Number(updatedProduct.quantityMarg) : Number(updatedProduct.quantity || 0);
    const rawNozha = updatedProduct.quantityNozha !== undefined ? Number(updatedProduct.quantityNozha) : 0;
    const qMarg = isNaN(rawMarg) ? 0 : rawMarg;
    const qNozha = isNaN(rawNozha) ? 0 : rawNozha;

    const sanitizedProduct: Product = {
      ...updatedProduct,
      code: cleanNewCode,
      name: (updatedProduct.name || '').trim(),
      quantityMarg: qMarg,
      quantityNozha: qNozha,
      quantity: qMarg + qNozha
    };

    setProducts(prev => {
      const map = new Map<string, Product>();
      prev.forEach(p => {
        const c = (p.code || '').trim();
        if (c && c.toLowerCase() !== cleanOldCode.toLowerCase()) {
          map.set(c.toLowerCase(), { ...p, code: c });
        }
      });
      map.set(cleanNewCode.toLowerCase(), sanitizedProduct);
      return Array.from(map.values());
    });

    if (isOnline) {
      try {
        if (cleanOldCode && cleanOldCode.toLowerCase() !== cleanNewCode.toLowerCase()) {
          await deleteDoc(doc(db, 'products', cleanOldCode));
          await setDoc(doc(db, 'products', cleanNewCode), cleanDoc(sanitizedProduct));
        } else {
          await setDoc(doc(db, 'products', cleanNewCode), cleanDoc(sanitizedProduct));
        }
        return true;
      } catch (e) {
        handleFirebaseError(e);
        return false;
      }
    }
    return true;
  };

  const deleteProduct = async (code: string): Promise<boolean> => {
    const cleanCode = (code || '').trim();
    setProducts(prev => prev.filter(p => (p.code || '').trim().toLowerCase() !== cleanCode.toLowerCase()));
    if (isOnline) {
      try {
        await deleteDoc(doc(db, 'products', cleanCode));
        return true;
      } catch (e) {
        handleFirebaseError(e);
        return false;
      }
    }
    return true;
  };

  const deduplicateProducts = async (): Promise<{ duplicatesRemoved: number }> => {
    const map = new Map<string, Product>();
    let dupCount = 0;

    products.forEach(p => {
      const c = (p.code || '').trim();
      if (!c) return;
      const key = c.toLowerCase();
      if (map.has(key)) {
        dupCount++;
        const ex = map.get(key)!;
        map.set(key, {
          ...ex,
          name: ex.name || p.name,
          quantity: Math.max(ex.quantity || 0, p.quantity || 0),
          avgCost: ex.avgCost || p.avgCost || 0,
          price: ex.price || p.price || 0,
          code: c
        });
      } else {
        map.set(key, { ...p, code: c });
      }
    });

    const uniqueProducts = Array.from(map.values());
    setProducts(uniqueProducts);
    try {
      localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(uniqueProducts));
    } catch (_) {}

    if (isOnline) {
      try {
        const colRef = collection(db, 'products');
        const snap = await getDocs(colRef);
        const seenCodes = new Set<string>();
        for (const d of snap.docs) {
          const data = d.data() as Product;
          const codeKey = (data.code || d.id || '').trim().toLowerCase();
          if (seenCodes.has(codeKey) || d.id !== data.code) {
            await deleteDoc(d.ref).catch(console.warn);
            dupCount++;
          } else {
            seenCodes.add(codeKey);
          }
        }
        for (const prod of uniqueProducts) {
          await setDoc(doc(db, 'products', prod.code), cleanDoc(prod));
        }
      } catch (e) {
        console.error("Firestore deduplicate error:", e);
      }
    }

    return { duplicatesRemoved: dupCount };
  };

  const clearAllProducts = async (): Promise<boolean> => {
    try {
      setProducts([]);
      localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify([]));
      if (isOnline) {
        const q = query(collection(db, 'products'));
        const snapshot = await getDocs(q);
        const deletePromises = snapshot.docs.map(d => deleteDoc(d.ref));
        await Promise.all(deletePromises);
      }
      return true;
    } catch (e) {
      handleFirebaseError(e);
      return false;
    }
  };

  const transferStockBetweenBranches = async (params: {
    itemCode: string;
    fromBranch: BranchId;
    toBranch: BranchId;
    quantity: number;
    notes?: string;
  }): Promise<boolean> => {
    const { itemCode, fromBranch, toBranch, quantity } = params;
    if (fromBranch === toBranch) {
      alert("لا يمكن التحويل لنفس الإدارة");
      return false;
    }
    if (quantity <= 0) {
      alert("يرجى إدخال كمية صحيحة للتحويل");
      return false;
    }
    const cleanCode = itemCode.trim();
    const product = products.find(p => (p.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    if (!product) {
      alert("الصنف غير موجود بالمخزن");
      return false;
    }

    const fromStock = fromBranch === 'NOZHA' 
      ? (product.quantityNozha !== undefined ? product.quantityNozha : 0) 
      : (product.quantityMarg !== undefined ? product.quantityMarg : product.quantity);

    if (quantity > fromStock) {
      alert(`الكمية المطلوبة للتحويل (${quantity}) أكبر من الرصيد المتوفر في ${fromBranch === 'NOZHA' ? 'إدارة النزهة' : 'إدارة المرج'} (${fromStock})`);
      return false;
    }

    const currentMarg = product.quantityMarg !== undefined ? product.quantityMarg : product.quantity;
    const currentNozha = product.quantityNozha !== undefined ? product.quantityNozha : 0;

    const newMarg = fromBranch === 'MARG' ? currentMarg - quantity : currentMarg + quantity;
    const newNozha = fromBranch === 'NOZHA' ? currentNozha - quantity : currentNozha + quantity;
    const totalQ = newMarg + newNozha;

    const updatedProduct: Product = {
      ...product,
      quantityMarg: newMarg,
      quantityNozha: newNozha,
      quantity: totalQ
    };

    setProducts(prev => prev.map(p => (p.code || '').trim().toLowerCase() === cleanCode.toLowerCase() ? updatedProduct : p));

    if (isOnline) {
      try {
        const pRef = doc(db, 'products', product.code);
        await updateDoc(pRef, {
          quantityMarg: newMarg,
          quantityNozha: newNozha,
          quantity: totalQ
        });
      } catch (e) {
        handleFirebaseError(e);
        return false;
      }
    }
    return true;
  };

  const transferCashBetweenBranches = async (params: {
    fromBranch: BranchId;
    toBranch: BranchId;
    fromBox?: TreasuryBox;
    toBox?: TreasuryBox;
    amount: number;
    paymentMethod: PaymentMethod;
    date?: string;
    notes?: string;
  }): Promise<boolean> => {
    const { fromBranch, toBranch, amount, paymentMethod, date, notes } = params;
    const fromBox: TreasuryBox = params.fromBox || (fromBranch === 'NOZHA' ? 'NOZHA' : 'MAIN');
    const toBox: TreasuryBox = params.toBox || (toBranch === 'NOZHA' ? 'NOZHA' : 'MAIN');
    if (fromBox === toBox) {
      alert("لا يمكن التحويل لنفس الخزينة");
      return false;
    }
    if (amount <= 0) {
      alert("يرجى إدخال مبلغ صحيح");
      return false;
    }

    const BOX_NAME: Record<TreasuryBox, string> = { MAIN: 'الخزنة الرئيسية', MG: 'خزنة المرج', WS: 'الخزنة الفرعية للمرج', NOZHA: 'خزنة النزهة' };
    const fromName = BOX_NAME[fromBox];
    const toName = BOX_NAME[toBox];
    const fOut = boxFields(fromBox, 'MARG');
    const fIn = boxFields(toBox, 'MARG');
    const bxGroup = `BX_${Date.now()}`;

    const nowMs = Date.now();
    const tOutId = `TR_OUT_${nowMs}`;
    const tInId = `TR_IN_${nowMs + 1}`;
    // تاريخ ووقت حقيقيين (قبل كده كان بيتسجل من غير تاريخ فكان بيظهر في يوم فتح البرنامج)
    const effDate = date || `${new Date(nowMs).toISOString().split('T')[0]} ${new Date(nowMs).toTimeString().split(' ')[0]}`;

    const txOut: TreasuryTransaction = {
      id: tOutId,
      branchId: fOut.branchId,
      ...(fOut.subId ? { subId: fOut.subId } : {}),
      groupId: bxGroup,
      date: effDate,
      credit: 0,
      debit: amount,
      balance: 0,
      paymentMethod,
      createdAt: new Date(nowMs).toISOString(), timestamp: nowMs,
      description: `تحويل نقدية إلى ${toName}${notes ? ` - ${notes}` : ''}`
    };

    const txIn: TreasuryTransaction = {
      id: tInId,
      branchId: fIn.branchId,
      ...(fIn.subId ? { subId: fIn.subId } : {}),
      groupId: bxGroup,
      date: effDate,
      credit: amount,
      debit: 0,
      balance: 0,
      paymentMethod,
      createdAt: new Date(nowMs).toISOString(), timestamp: nowMs + 1,
      description: `تحويل نقدية وارد من ${fromName}${notes ? ` - ${notes}` : ''}`
    };

    setTreasury(prev => [...prev, txOut, txIn]);

    if (isOnline) {
      try {
        await setDoc(doc(db, 'treasury', tOutId), cleanDoc(txOut));
        await setDoc(doc(db, 'treasury', tInId), cleanDoc(txIn));
      } catch (e) {
        handleFirebaseError(e);
        return false;
      }
    }
    return true;
  };
  
  const addCustomer = async (customer: Customer): Promise<string | undefined> => {
    let cleanCode = (customer.code || '').trim();
    if (!cleanCode) return;
    if (customers.some(c => c.isDeleted && (c.code || '').trim().toLowerCase() === cleanCode.toLowerCase())) {
      alert(`الكود ${cleanCode} موجود في سلة المهملات لعميل محذوف. احذفه نهائياً من السلة الأول (أو استرجعه) علشان تقدر تستخدم الكود تاني.`);
      return;
    }
    {
      const sc = getUserScope(currentUser);
      if (sc.restricted) {
        const a = (customer.area || '').trim();
        customer = { ...customer, branchId: sc.branch as BranchId, area: (sc.areas.length === 0 || sc.areas.includes(a)) ? a : sc.areas[0] };
      }
    }
    // حماية من تكرار الكود: لو جهازين حسبوا نفس الكود في نفس الوقت، السيرفر هو اللي يحكم ← الكود المحجوز لعميل تاني بنتخطاه لأول كود فاضي
    // (بنحجز الكود بقفل قبل الكتابة، وبنتأكد إن مفيش عميل موجود فعلاً بنفس الكود). بيتنفذ أونلاين بس، وأوفلاين الوضع زي ما هو.
    if (isOnline) {
      const m = cleanCode.match(/^(.*?)(\d+)$/);
      const prefix = m ? m[1] : cleanCode;
      let num = m ? parseInt(m[2], 10) : 0;
      const width = m ? m[2].length : 0;
      const origCode = cleanCode;
      let reserved = false;
      for (let k = 0; k < 80 && !reserved; k++) {
        const cand = k === 0 ? origCode : `${prefix}${String(num + k).padStart(width, '0')}`;
        if (k > 0 && customers.some(c => (c.code || '').trim().toLowerCase() === cand.toLowerCase())) continue;
        try {
          const tmo = <T,>(p: Promise<T>) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]);
          if ((await tmo(fsGetDocFromServer(doc(db, 'customers', cand)))).exists()) continue;
          const ok = await tmo(fsRunTransaction(db, async (tx) => {
            const lref = doc(db, 'customerCodeLocks', cand);
            const sn = await tx.get(lref);
            if (sn.exists()) return false;
            tx.set(lref, { code: cand, at: Date.now(), by: String(currentUser?.username || '') });
            return true;
          }));
          if (ok) { cleanCode = cand; reserved = true; }
        } catch (e: any) {
          // مفيش اتصال بالسيرفر/صلاحية: نكمل زي الأول بالكود اللي اتحسب (مفيش أسوأ من الوضع القديم)
          cleanCode = cand; reserved = true;
        }
      }
      if (!reserved) { alert('معرفتش ألاقي كود فاضي للعميل. جرّب تاني بعد شوية.'); return; }
      if (cleanCode !== origCode) {
        try { alert(`الكود ${origCode} كان اتاخد لعميل تاني في نفس اللحظة من جهاز تاني، فالعميل اتسجل بالكود ${cleanCode}.`); } catch { /* */ }
      }
    }
    const bId: BranchId = customer.branchId === 'NOZHA' ? 'NOZHA' : 'MARG';
    const cArea = customer.area?.trim() || (bId === 'NOZHA' ? 'النزهة الجديدة' : 'المرج القديمة');
    const sanitized: Customer = {
      ...customer,
      code: cleanCode,
      name: (customer.name || '').trim(),
      branchId: bId,
      area: cArea
    };
    setCustomers(prev => {
      const map = new Map<string, Customer>();
      prev.forEach(c => {
        const code = (c.code || '').trim();
        if (code) map.set(code.toLowerCase(), { ...c, code });
      });
      map.set(cleanCode.toLowerCase(), sanitized);
      return Array.from(map.values());
    });
    if (isOnline) {
      try { await setDoc(doc(db, 'customers', cleanCode), cleanDoc(sanitized)); }
      catch (e) { handleFirebaseError(e); }
    }
    return cleanCode;
  };

  const updateCustomer = async (code: string, updatedData: Partial<Customer>) => {
    const cleanCode = (code || '').trim();
    const customer = customers.find(c => (c.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    if (!customer) return;
    const newCustomer = { ...customer, ...updatedData };
    if (updatedData.code) newCustomer.code = updatedData.code.trim();
    if (updatedData.branchId) newCustomer.branchId = updatedData.branchId;
    if (updatedData.area !== undefined) newCustomer.area = updatedData.area;

    setCustomers(prev => {
      const map = new Map<string, Customer>();
      prev.forEach(c => {
        const cCode = (c.code || '').trim();
        if (cCode && cCode.toLowerCase() !== cleanCode.toLowerCase()) {
          map.set(cCode.toLowerCase(), { ...c, code: cCode });
        }
      });
      map.set((newCustomer.code || cleanCode).toLowerCase(), newCustomer);
      return Array.from(map.values());
    });

    if (isOnline) {
      try {
        if (updatedData.code && updatedData.code.trim().toLowerCase() !== cleanCode.toLowerCase()) {
          await deleteDoc(doc(db, 'customers', cleanCode));
          await setDoc(doc(db, 'customers', newCustomer.code), cleanDoc(newCustomer));
        } else {
          await setDoc(doc(db, 'customers', cleanCode), cleanDoc(newCustomer));
        }
      } catch (e) { handleFirebaseError(e); }
    }
  };

  const deleteCustomer = async (code: string) => {
    const cleanCode = (code || '').trim();
    // الحذف بينقل العميل لسلة المهملات (بكل بياناته) ويختفي من كل الصفحات، والاسترجاع بيرجّعه بكل حاجته
    const now = new Date().toISOString();
    const delC = customers.find(c => (c.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    logOp('delete', `حذف العميل ${delC?.name || cleanCode} (نقل لسلة المهملات)`, [`العميل: ${delC?.name || ''} (${cleanCode})`, `الرصيد وقت الحذف: ${opMoney(delC?.balance || 0)}`, 'يمكن استرجاعه من سلة المهملات بكل بياناته'], cleanCode);
    setCustomers(prev => prev.map(c => (c.code || '').trim().toLowerCase() === cleanCode.toLowerCase() ? { ...c, isDeleted: true, deletedAt: now } : c));
    if (isOnline) {
      try { 
        await setDoc(doc(db, 'customers', cleanCode), cleanDoc({ isDeleted: true, deletedAt: now }), { merge: true }); 
      }
      catch (e) { handleFirebaseError(e); }
    }
  };

  const addSupplier = async (supplier: Supplier) => {
    const cleanCode = (supplier.code || '').trim();
    if (!cleanCode) return;
    if (suppliers.some(s => s.isDeleted && (s.code || '').trim().toLowerCase() === cleanCode.toLowerCase())) {
      alert(`الكود ${cleanCode} موجود في سلة المهملات لمورد محذوف. احذفه نهائياً من السلة الأول (أو استرجعه) علشان تقدر تستخدم الكود تاني.`);
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    const opBal = typeof supplier.openingBalance === 'number'
      ? supplier.openingBalance
      : (typeof supplier.balance === 'number' ? supplier.balance : 0);

    // Automatically generate official "رصيد افتتاحي" accounting movement if opBal !== 0
    let initialHistory: CustomerHistory[] = Array.isArray(supplier.history) ? [...supplier.history] : [];
    if (opBal !== 0 && !initialHistory.some(h => h.description?.includes('رصيد افتتاحي'))) {
      initialHistory = [
        {
          date: supplier.createdAt || today,
          description: 'رصيد افتتاحي',
          amount: opBal
        },
        ...initialHistory
      ];
    }

    const sanitized: Supplier = { 
      ...supplier, 
      code: cleanCode, 
      name: (supplier.name || '').trim(),
      balance: supplier.balance !== undefined ? supplier.balance : opBal,
      openingBalance: opBal,
      createdAt: supplier.createdAt || today,
      history: initialHistory
    };

    setSuppliers(prev => {
      const map = new Map<string, Supplier>();
      prev.forEach(s => {
        const code = (s.code || '').trim();
        if (code) map.set(code.toLowerCase(), { ...s, code });
      });
      map.set(cleanCode.toLowerCase(), sanitized);
      return Array.from(map.values());
    });
    if (isOnline) {
      try { await setDoc(doc(db, 'suppliers', cleanCode), cleanDoc(sanitized)); }
      catch (e) { handleFirebaseError(e); }
    }
  };

  const updateSupplier = async (code: string, updatedData: Partial<Supplier>) => {
    const cleanCode = (code || '').trim();
    const supplier = suppliers.find(s => (s.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    if (!supplier) return;

    let updatedHistory = updatedData.history ? [...updatedData.history] : (supplier.history ? [...supplier.history] : []);

    if (updatedData.openingBalance !== undefined) {
      const newOp = updatedData.openingBalance;
      const opIdx = updatedHistory.findIndex(h => h.description?.includes('رصيد افتتاحي'));
      if (newOp !== 0) {
        if (opIdx >= 0) {
          updatedHistory[opIdx] = { ...updatedHistory[opIdx], amount: newOp };
        } else {
          updatedHistory.unshift({
            date: supplier.createdAt || new Date().toISOString().split('T')[0],
            description: 'رصيد افتتاحي',
            amount: newOp
          });
        }
      } else if (opIdx >= 0) {
        updatedHistory.splice(opIdx, 1);
      }
    }

    const newSupplier = { ...supplier, ...updatedData, history: updatedHistory };
    if (updatedData.code) newSupplier.code = updatedData.code.trim();

    setSuppliers(prev => {
      const map = new Map<string, Supplier>();
      prev.forEach(s => {
        const sCode = (s.code || '').trim();
        if (sCode && sCode.toLowerCase() !== cleanCode.toLowerCase()) {
          map.set(sCode.toLowerCase(), { ...s, code: sCode });
        }
      });
      map.set((newSupplier.code || cleanCode).toLowerCase(), newSupplier);
      return Array.from(map.values());
    });

    if (isOnline) {
      try {
        if (updatedData.code && updatedData.code.trim().toLowerCase() !== cleanCode.toLowerCase()) {
          await deleteDoc(doc(db, 'suppliers', cleanCode));
          await setDoc(doc(db, 'suppliers', newSupplier.code), cleanDoc(newSupplier));
        } else {
          await setDoc(doc(db, 'suppliers', cleanCode), cleanDoc(newSupplier));
        }
      } catch (e) { handleFirebaseError(e); }
    }
  };

  const deleteSupplier = async (code: string): Promise<{ success: boolean; message?: string }> => {
    const cleanCode = (code || '').trim();
    const supplier = suppliers.find(s => (s.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    if (!supplier) {
      return { success: false, message: 'المورد غير موجود بالبيانات.' };
    }

    // الحذف بينقل المورد لسلة المهملات (بكل بياناته) ويختفي من كل الصفحات، والاسترجاع بيرجّعه بكل حاجته
    const now = new Date().toISOString();
    logOp('delete', `حذف المورد ${supplier.name} (نقل لسلة المهملات)`, [`المورد: ${supplier.name} (${supplier.code})`, 'يمكن استرجاعه من سلة المهملات بكل بياناته'], supplier.code);
    setSuppliers(prev => prev.map(s => (s.code || '').trim().toLowerCase() === cleanCode.toLowerCase() ? { ...s, isDeleted: true, deletedAt: now } : s));

    if (isOnline) {
      try {
        await setDoc(doc(db, 'suppliers', cleanCode), cleanDoc({ isDeleted: true, deletedAt: now }), { merge: true });
        return { success: true };
      } catch (e) {
        handleFirebaseError(e);
        return { success: false, message: 'حدث خطأ أثناء الاتصال بقاعدة البيانات لحذف المورد.' };
      }
    }

    return { success: true };
  };

  const addEmployee = async (employee: Employee) => {
    const cleanCode = (employee.code || '').trim();
    if (!cleanCode) return;
    const sanitized = { ...employee, code: cleanCode, name: (employee.name || '').trim() };
    setEmployees(prev => {
      const map = new Map<string, Employee>();
      prev.forEach(e => {
        const code = (e.code || '').trim();
        if (code) map.set(code.toLowerCase(), { ...e, code });
      });
      map.set(cleanCode.toLowerCase(), sanitized);
      return Array.from(map.values());
    });
    if (isOnline) {
      try { await setDoc(doc(db, 'employees', cleanCode), cleanDoc(sanitized)); }
      catch (e) { handleFirebaseError(e); }
    }
  };

  const updateEmployee = async (code: string, updatedData: Partial<Employee>) => {
    const cleanCode = (code || '').trim();
    const employee = employees.find(e => (e.code || '').trim().toLowerCase() === cleanCode.toLowerCase());
    if (!employee) return;
    const newEmployee = { ...employee, ...updatedData };
    if (updatedData.code) newEmployee.code = updatedData.code.trim();

    setEmployees(prev => {
      const map = new Map<string, Employee>();
      prev.forEach(e => {
        const eCode = (e.code || '').trim();
        if (eCode && eCode.toLowerCase() !== cleanCode.toLowerCase()) {
          map.set(eCode.toLowerCase(), { ...e, code: eCode });
        }
      });
      map.set((newEmployee.code || cleanCode).toLowerCase(), newEmployee);
      return Array.from(map.values());
    });

    if (isOnline) {
      try {
        if (updatedData.code && updatedData.code.trim().toLowerCase() !== cleanCode.toLowerCase()) {
          await deleteDoc(doc(db, 'employees', cleanCode));
          await setDoc(doc(db, 'employees', newEmployee.code), cleanDoc(newEmployee));
        } else {
          await setDoc(doc(db, 'employees', cleanCode), cleanDoc(newEmployee));
        }
      } catch (e) { handleFirebaseError(e); }
    }
  };

  const deleteEmployee = async (code: string) => {
    const cleanCode = (code || '').trim();
    setEmployees(prev => prev.filter(e => (e.code || '').trim().toLowerCase() !== cleanCode.toLowerCase()));
    if (isOnline) {
      try { await deleteDoc(doc(db, 'employees', cleanCode)); }
      catch (e) { handleFirebaseError(e); }
    }
  };

  // --- Purchase Logic ---

  const addPurchase = async (purchaseData: Omit<Purchase, 'previousBalance' | 'currentBalance'>) => {
    { const sc = getUserScope(currentUser); if (sc.restricted) purchaseData = { ...purchaseData, branchId: sc.branch as BranchId } as any; }
    // Determine ID if not provided (fallback, but page should provide)
    const id = purchaseData.id || `R${Date.now()}`;
    const cleanId = String(id).trim().replace(/^#/, '');
    const isPendingPrice = purchaseData.pricingStatus === 'PENDING_PRICE';
    
    const rawPaid = Number(purchaseData.paidAmount ?? purchaseData.paid ?? 0);
    const paidAmount = isPendingPrice ? 0 : Math.max(0, isNaN(rawPaid) ? 0 : rawPaid);
    const remainingAmount = isPendingPrice ? 0 : Math.max(0, purchaseData.total - paidAmount);
    const paymentMethod: PaymentMethod = purchaseData.paymentMethod || 'CASH';
    const paymentMethodLabel = getPaymentMethodArabicName(paymentMethod);

    const cleanSupplierCode = (purchaseData.supplierCode || '').trim();
    const supplier = suppliers.find(s => s.code?.trim().toUpperCase() === cleanSupplierCode.toUpperCase());
    const supplierDisplayName = supplier?.name || purchaseData.supplierName || cleanSupplierCode;
    logOp('create', `إنشاء فاتورة مشتريات ${cleanId} - المورد ${supplierDisplayName} - إجمالي ${opMoney(purchaseData.total)}${isPendingPrice ? ' (معلّقة السعر)' : ''}`, [
      `المورد: ${supplierDisplayName} (${cleanSupplierCode})`,
      `الإجمالي: ${isPendingPrice ? 'لم يُحدد بعد' : opMoney(purchaseData.total)}`,
      `المدفوع للمورد: ${opMoney(paidAmount)}`,
      `المتبقي على المورد: ${opMoney(remainingAmount)}`,
      ...(paidAmount > 0 ? [`حساب الدفع (اتسحب من الخزنة): ${opPm(paymentMethod)}`] : []),
      `الفرع المستلم: ${opBranch(purchaseData.branchId || 'MARG')}`,
      `التاريخ: ${purchaseData.date}`,
      ...opItemLines(purchaseData.items)
    ], cleanId);
    const prevBalance = supplier ? supplier.balance : 0;

    const pBranch: BranchId = purchaseData.branchId || 'MARG';
    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0];
    const nowIso = now.toISOString();
    const entryDate = purchaseData.date || nowIso.split('T')[0];
    const fullDate = entryDate.includes(':') ? entryDate : `${entryDate} ${timeStr}`;

    const newHistoryEntries: CustomerHistory[] = [];
    
    // 1. Invoice entry (positive amount represents invoice total)
    const invoiceDesc = isPendingPrice 
      ? `استلام بضاعة (سعر معلّق) #${cleanId}` 
      : (paidAmount > 0
          ? `فاتورة مشتريات #${cleanId} (إجمالي ${purchaseData.total.toLocaleString()})`
          : `فاتورة مشتريات #${cleanId}`);

    newHistoryEntries.push({
      id: `pur_${cleanId}_${now.getTime()}`,
      date: purchaseData.date,
      description: invoiceDesc,
      amount: isPendingPrice ? 0 : purchaseData.total,
      purchaseId: cleanId,
      invoiceId: cleanId,
      invoiceNo: cleanId,
      type: 'invoice'
    });

    // 2. Immediate payment entry if paidAmount > 0
    const tId = `T_PUR_${cleanId}_${now.getTime()}`;
    if (!isPendingPrice && paidAmount > 0) {
      newHistoryEntries.push({
        id: `pay_pur_${cleanId}_${now.getTime()}`,
        date: purchaseData.date,
        description: `سداد دفعة فاتورة مشتريات #${cleanId} - ${paymentMethodLabel}`,
        amount: paidAmount, // Positive amount for debit (سدادات)
        purchaseId: cleanId,
        invoiceId: cleanId,
        invoiceNo: cleanId,
        paymentId: tId,
        type: 'payment'
      });
    }

    const updatedHistory = supplier 
      ? [...(supplier.history || []), ...newHistoryEntries] 
      : newHistoryEntries;
    
    const updatedPurchasesList = [
      { ...purchaseData, id: cleanId, branchId: pBranch, total: isPendingPrice ? 0 : purchaseData.total, paid: paidAmount, paidAmount, remaining: remainingAmount, remainingAmount },
      ...purchases.filter(p => String(p.id).trim().replace(/^#/, '') !== cleanId)
    ];

    // Calculate accurate balance matching the supplier statement Single Source of Truth
    const accurateBalance = supplier 
      ? calculateSupplierBalance({ ...supplier, history: updatedHistory }, updatedPurchasesList)
      : (isPendingPrice ? 0 : -purchaseData.total + paidAmount);

    const newPurchase: Purchase = { 
      ...purchaseData, 
      reviewStatus: canDo(currentUser, 'purchase.review') ? 'REVIEWED' : 'PENDING_REVIEW',
      id: cleanId,
      branchId: pBranch,
      pricingStatus: isPendingPrice ? 'PENDING_PRICE' : 'PRICED',
      paid: paidAmount,
      paidAmount: paidAmount,
      remaining: remainingAmount,
      remainingAmount: remainingAmount,
      ...(paidAmount > 0 ? { paymentMethod } : {}),
      previousBalance: prevBalance, 
      currentBalance: accurateBalance,
      createdAt: (purchaseData as any).createdAt || nowIso,
      createdBy: String(currentUser?.username || ''),
      createdByName: String(currentUser?.fullName || currentUser?.username || '')
    };
    
    // Optimistic local state update for instant UI feedback
    setPurchases(prev => [newPurchase, ...prev.filter(p => String(p.id).trim().replace(/^#/, '') !== cleanId)]);
    
    setProducts(prev => {
      let tempProducts = [...prev];
      purchaseData.items.forEach(item => {
        const idx = tempProducts.findIndex(p => p.code === item.itemCode);
        if (idx >= 0) {
          const existing = tempProducts[idx];
          const oldMarg = existing.quantityMarg !== undefined ? Number(existing.quantityMarg) : Number(existing.quantity || 0);
          const oldNozha = existing.quantityNozha !== undefined ? Number(existing.quantityNozha) : 0;
          const newMarg = pBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
          const newNozha = pBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
          const newQty = newMarg + newNozha;
          const newAvg = item.price > 0 && newQty > 0
            ? ((existing.quantity * (existing.avgCost || 0)) + (item.quantity * item.price)) / newQty
            : (existing.avgCost || 0);
          tempProducts[idx] = { ...existing, quantity: newQty, quantityMarg: newMarg, quantityNozha: newNozha, avgCost: newAvg };
        } else {
           const newMarg = pBranch === 'MARG' ? item.quantity : 0;
           const newNozha = pBranch === 'NOZHA' ? item.quantity : 0;
           tempProducts.push({ 
             code: item.itemCode, 
             name: item.itemName, 
             quantity: item.quantity, 
             quantityMarg: newMarg,
             quantityNozha: newNozha,
             avgCost: item.price || 0, 
             price: (item.price || 0) * 1.2 
           });
        }
      });
      return tempProducts;
    });

    setSuppliers(prev => prev.map(s => {
       if (s.code?.trim().toUpperCase() === cleanSupplierCode.toUpperCase()) {
         return { 
           ...s, 
           balance: accurateBalance, 
           history: updatedHistory
         };
       }
       return s;
    }));

    // Treasury update if paidAmount > 0
    let treasuryTransaction: TreasuryTransaction | null = null;
    if (!isPendingPrice && paidAmount > 0) {
      treasuryTransaction = {
        id: tId,
        branchId: pBranch,
        invoiceNumber: cleanId,
        date: fullDate,
        credit: 0,
        debit: paidAmount,
        balance: 0,
        paymentMethod,
        description: `سداد دفعة للمورد ${supplierDisplayName} - فاتورة #${cleanId}`,
        type: 'EXPENSE',
        amount: paidAmount,
        source: 'PURCHASE',
        createdAt: nowIso,
        timestamp: now.getTime()
      };

      setTreasury(prev => [treasuryTransaction!, ...prev.filter(t => t.id !== tId && t.invoiceNumber !== cleanId)]);
    }

    if (isOnline) {
      try {
        await setDoc(doc(db, 'purchases', cleanId), cleanDoc(newPurchase));
        
        // دفعة المورد والحركة المالية تتكتب مع الفاتورة على طول (قبل تحديث المخزن) عشان الرصيد ما يظهرش غلط على أي جهاز لحد ما الكتابة تخلص
        if (cleanSupplierCode) {
          const supplierRef = doc(db, 'suppliers', supplier?.code || cleanSupplierCode);
          const supplierSnap = await getDoc(supplierRef);
          if (supplierSnap.exists()) {
            const s = supplierSnap.data() as Supplier;
            const currentDocHistory = Array.isArray(s.history) ? s.history : [];
            const docCleanHistory = currentDocHistory.filter(h => !h.description?.includes(`#${cleanId}`));
            const docUpdatedHistory = [...docCleanHistory, ...newHistoryEntries];
            const docAccurateBal = calculateSupplierBalance({ ...s, history: docUpdatedHistory }, updatedPurchasesList);
            await updateDoc(supplierRef, cleanDoc({ balance: docAccurateBal, history: docUpdatedHistory }));
          }
        }

        if (treasuryTransaction) {
          await setDoc(doc(db, 'treasury', tId), cleanDoc(treasuryTransaction));
        }

        for (const item of purchaseData.items) {
          const productRef = doc(db, 'products', item.itemCode);
          const productSnap = await getDoc(productRef);
          
          if (productSnap.exists()) {
            const product = productSnap.data() as Product;
            const totalOldValue = product.quantity * (product.avgCost || 0);
            const totalNewValue = item.price > 0 ? (item.quantity * item.price) : 0;
            const oldMarg = product.quantityMarg !== undefined ? Number(product.quantityMarg) : Number(product.quantity || 0);
            const oldNozha = product.quantityNozha !== undefined ? Number(product.quantityNozha) : 0;
            const newMarg = pBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
            const newNozha = pBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
            const newQty = newMarg + newNozha;
            const newAvgCost = item.price > 0 && newQty > 0
              ? (totalOldValue + totalNewValue) / newQty 
              : (product.avgCost || 0);
            await updateDoc(productRef, cleanDoc({ quantity: newQty, quantityMarg: newMarg, quantityNozha: newNozha, avgCost: newAvgCost }));
          } else {
            const newMarg = pBranch === 'MARG' ? item.quantity : 0;
            const newNozha = pBranch === 'NOZHA' ? item.quantity : 0;
            await setDoc(productRef, cleanDoc({ 
              code: item.itemCode, 
              name: item.itemName, 
              quantity: item.quantity, 
              quantityMarg: newMarg,
              quantityNozha: newNozha,
              avgCost: item.price || 0, 
              price: (item.price || 0) * 1.2 
            }));
          }
        }

      } catch (e) { handleFirebaseError(e); }
    }
  };

  const finalizePurchasePrice = async (purchaseId: string, updatedItems: InvoiceItem[], newTotal: number): Promise<boolean> => {
    const cleanId = purchaseId.trim();
    const existingPurchase = purchases.find(p => p.id === cleanId);
    if (!existingPurchase) {
      alert("فاتورة المشتريات غير موجودة");
      return false;
    }

    const supplier = suppliers.find(s => s.code === existingPurchase.supplierCode);
    const prevBalance = supplier ? supplier.balance : 0;
    const newBalance = prevBalance - newTotal;
    logOp('update', `تسعير فاتورة مشتريات معلّقة ${cleanId} - المورد ${existingPurchase.supplierName}`, [
      `المورد: ${existingPurchase.supplierName} (${existingPurchase.supplierCode})`,
      `الإجمالي بعد التسعير: ${opMoney(newTotal)} (اتسجل كمديونية على المورد)`,
      ...opItemLines(updatedItems)
    ], cleanId);

    const finalizedPurchase: Purchase = {
      ...existingPurchase,
      pricingStatus: 'PRICED',
      items: updatedItems,
      total: newTotal,
      previousBalance: prevBalance,
      currentBalance: newBalance
    };

    if (isOnline) {
      try {
        await setDoc(doc(db, 'purchases', cleanId), finalizedPurchase);

        // Update product avgCosts with agreed unit prices
        for (const item of updatedItems) {
          if (item.price > 0) {
            const productRef = doc(db, 'products', item.itemCode);
            const productSnap = await getDoc(productRef);
            if (productSnap.exists()) {
              const prod = productSnap.data() as Product;
              const currentQty = prod.quantity || 0;
              const oldVal = Math.max(0, currentQty - item.quantity) * (prod.avgCost || 0);
              const newVal = item.quantity * item.price;
              const newAvg = currentQty > 0 ? (oldVal + newVal) / currentQty : item.price;
              await updateDoc(productRef, { avgCost: Math.max(0, newAvg) });
            }
          }
        }

        // Update supplier balance & history using Single Source of Truth
        const supplierRef = doc(db, 'suppliers', existingPurchase.supplierCode);
        const supplierSnap = await getDoc(supplierRef);
        if (supplierSnap.exists()) {
          const s = supplierSnap.data() as Supplier;
          const cleanHistory = (s.history || []).filter(h => !h.description.includes(`#${cleanId}`));
          const newHistory = [
            ...cleanHistory,
            { date: existingPurchase.date, description: `اعتماد وتسعير فاتورة مشتريات #${cleanId}`, amount: newTotal }
          ];
          const updatedPurchasesList = purchases.map(p => p.id === cleanId ? finalizedPurchase : p);
          const accurateBalance = calculateSupplierBalance({ ...s, history: newHistory }, updatedPurchasesList);
          await updateDoc(supplierRef, { balance: accurateBalance, history: newHistory });
        }
      } catch (e) {
        handleFirebaseError(e);
        return false;
      }
    }

    // Local synchronous state updates
    setPurchases(prev => prev.map(p => p.id === cleanId ? finalizedPurchase : p));

    setSuppliers(prev => prev.map(s => {
      if (s.code === existingPurchase.supplierCode) {
        const cleanHistory = (s.history || []).filter(h => !h.description.includes(`#${cleanId}`));
        const newHistory = [
          ...cleanHistory,
          { date: existingPurchase.date, description: `اعتماد وتسعير فاتورة مشتريات #${cleanId}`, amount: newTotal }
        ];
        const updatedPurchasesList = purchases.map(p => p.id === cleanId ? finalizedPurchase : p);
        const accurateBalance = calculateSupplierBalance({ ...s, history: newHistory }, updatedPurchasesList);
        return { ...s, balance: accurateBalance, history: newHistory };
      }
      return s;
    }));

    setProducts(prev => prev.map(prod => {
      const matchedItem = updatedItems.find(i => i.itemCode === prod.code);
      if (matchedItem && matchedItem.price > 0) {
        const currentQty = prod.quantity || 0;
        const oldVal = Math.max(0, currentQty - matchedItem.quantity) * (prod.avgCost || 0);
        const newVal = matchedItem.quantity * matchedItem.price;
        const newAvg = currentQty > 0 ? (oldVal + newVal) / currentQty : matchedItem.price;
        return { ...prod, avgCost: Math.max(0, newAvg) };
      }
      return prod;
    }));

    return true;
  };

  const updatePurchase = async (oldPurchase: Purchase, newPurchaseData: Purchase) => {
    if (oldPurchase.archivedAt || purchases.find(p => p.id === oldPurchase.id)?.archivedAt) {
      alert('فاتورة المشتريات دي مُرحّلة مع كشف قديم للمورد، فمينفعش تتعدّل. لو محتاج تعدلها ألغِ ترحيل كشف المورد الأول.');
      return;
    }
    const cleanId = String(newPurchaseData.id || oldPurchase.id).trim().replace(/^#/, '');
    const cleanSupplierCode = (newPurchaseData.supplierCode || oldPurchase.supplierCode || '').trim();
    
    // Normalize amounts
    const rawPaid = newPurchaseData.paidAmount ?? newPurchaseData.paid ?? 0;
    const newPaidAmount = Math.max(0, typeof rawPaid === 'number' ? rawPaid : (Number(rawPaid) || 0));
    const newTotal = Number(newPurchaseData.total) || 0;
    const newRemainingAmount = Math.max(0, newTotal - newPaidAmount);
    const newPaymentMethod: PaymentMethod = newPaidAmount > 0 
      ? (newPurchaseData.paymentMethod || oldPurchase.paymentMethod || 'CASH') 
      : (oldPurchase.paymentMethod || 'CASH');
    const paymentMethodLabel = getPaymentMethodArabicName(newPaymentMethod);

    const supplierObj = suppliers.find(s => s.code?.trim().toUpperCase() === cleanSupplierCode.toUpperCase());
    {
      const oPaid = Number(oldPurchase.paidAmount ?? oldPurchase.paid ?? 0);
      logOp('update', `تعديل فاتورة مشتريات ${cleanId} - المورد ${oldPurchase.supplierName}`, [
        `المورد: ${oldPurchase.supplierName} (${oldPurchase.supplierCode})`,
        ...opChange('الإجمالي', oldPurchase.total, newTotal, true),
        ...opChange('المدفوع', oPaid, newPaidAmount, true),
        ...opChange('المتبقي', Math.max(0, Number(oldPurchase.total || 0) - oPaid), newRemainingAmount, true),
        ...opChange('حساب الدفع', opPm(oldPurchase.paymentMethod), opPm(newPaymentMethod)),
        ...opChange('التاريخ', oldPurchase.date, newPurchaseData.date),
        ...opItemDiff(oldPurchase.items, newPurchaseData.items)
      ], cleanId);
    }
    const supplierDisplayName = supplierObj?.name || newPurchaseData.supplierName || oldPurchase.supplierName || cleanSupplierCode;
    const pBranch: BranchId = newPurchaseData.branchId || oldPurchase.branchId || 'MARG';
    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0];
    const nowIso = now.toISOString();
    const entryDate = newPurchaseData.date || nowIso.split('T')[0];
    const fullDate = entryDate.includes(':') ? entryDate : `${entryDate} ${timeStr}`;

    const finalNewPurchase: Purchase = {
      ...newPurchaseData,
      id: cleanId,
      branchId: pBranch,
      total: newTotal,
      paid: newPaidAmount,
      paidAmount: newPaidAmount,
      remaining: newRemainingAmount,
      remainingAmount: newRemainingAmount,
      paymentMethod: newPaidAmount > 0 ? newPaymentMethod : undefined
    };

    // 1. Update Purchases in local state
    setPurchases(prev => prev.map(p => {
      const pId = String(p.id).trim().replace(/^#/, '');
      return pId === cleanId ? finalNewPurchase : p;
    }));

    // 2. Update Supplier in local state
    let updatedSupplierHistory: CustomerHistory[] = [];
    let accurateSupplierBal = 0;

    setSuppliers(prev => prev.map(s => {
      if (s.code?.trim().toUpperCase() === cleanSupplierCode.toUpperCase()) {
        const history = s.history || [];
        const isInvoiceEntry = (h: CustomerHistory) => {
          const desc = h.description || '';
          const rawDesc = h.rawDescription || '';
          const matchesId = h.purchaseId === cleanId || h.invoiceId === cleanId || h.invoiceNo === cleanId || desc.includes(`#${cleanId}`) || rawDesc.includes(`#${cleanId}`);
          const isNotPayment = h.type !== 'payment' && !desc.includes('سداد') && !desc.includes('دفعة');
          return Boolean(matchesId && isNotPayment);
        };

        const isPaymentEntry = (h: CustomerHistory) => {
          const desc = h.description || '';
          const rawDesc = h.rawDescription || '';
          const matchesId = h.purchaseId === cleanId || h.invoiceId === cleanId || h.invoiceNo === cleanId || desc.includes(`#${cleanId}`) || rawDesc.includes(`#${cleanId}`);
          const isPay = h.type === 'payment' || desc.includes('سداد') || desc.includes('دفعة');
          return Boolean(matchesId && isPay);
        };

        const otherEntries = history.filter(h => !isInvoiceEntry(h) && !isPaymentEntry(h));
        const existingInv = history.find(isInvoiceEntry);
        const existingPay = history.find(isPaymentEntry);

        const invoiceDesc = newPaidAmount > 0
          ? `فاتورة مشتريات #${cleanId} (إجمالي ${newTotal.toLocaleString()})`
          : `فاتورة مشتريات #${cleanId}`;

        const updatedInvoiceEntry: CustomerHistory = {
          id: existingInv?.id || `pur_${cleanId}_${Date.now()}`,
          date: newPurchaseData.date,
          description: invoiceDesc,
          amount: newTotal,
          purchaseId: cleanId,
          invoiceId: cleanId,
          invoiceNo: cleanId,
          type: 'invoice'
        };

        let updatedPaymentEntry: CustomerHistory | null = null;
        if (newPaidAmount > 0) {
          const tId = existingPay?.paymentId || `T_PUR_${cleanId}_${Date.now()}`;
          updatedPaymentEntry = {
            id: existingPay?.id || `pay_pur_${cleanId}_${Date.now()}`,
            date: newPurchaseData.date,
            description: `سداد دفعة فاتورة مشتريات #${cleanId} - ${paymentMethodLabel}`,
            amount: newPaidAmount,
            purchaseId: cleanId,
            invoiceId: cleanId,
            invoiceNo: cleanId,
            paymentId: tId,
            type: 'payment'
          };
        }

        const newHistoryList = [
          ...otherEntries,
          updatedInvoiceEntry,
          ...(updatedPaymentEntry ? [updatedPaymentEntry] : [])
        ];

        const updatedPurchasesList = purchases.map(p => {
          const pId = String(p.id).trim().replace(/^#/, '');
          return pId === cleanId ? finalNewPurchase : p;
        });

        const accurateBal = calculateSupplierBalance({ ...s, history: newHistoryList }, updatedPurchasesList);

        updatedSupplierHistory = newHistoryList;
        accurateSupplierBal = accurateBal;

        return {
          ...s,
          balance: accurateBal,
          history: newHistoryList
        };
      }
      return s;
    }));

    // 3. Update Treasury in local state
    let finalTreasuryTx: TreasuryTransaction | null = null;

    setTreasury(prev => {
      const isLinkedTreasuryTx = (t: TreasuryTransaction) => {
        const inv = String(t.invoiceNumber || '').trim().replace(/^#/, '');
        if (inv === cleanId) return true;
        if (t.id && t.id.includes(cleanId) && (t.source === 'PURCHASE' || (t.description && t.description.includes(cleanId)))) return true;
        if (t.description && (t.description.includes(`#${cleanId}`) || (cleanId.length >= 3 && t.description.includes(cleanId))) && (t.description.includes('سداد') || t.description.includes('دفعة') || t.description.includes('مشتريات') || t.source === 'PURCHASE')) return true;
        return false;
      };

      const existingTx = prev.find(isLinkedTreasuryTx);

      if (newPaidAmount > 0) {
        const tId = existingTx?.id || `T_PUR_${cleanId}_${Date.now()}`;
        finalTreasuryTx = {
          id: tId,
          branchId: pBranch,
          invoiceNumber: cleanId,
          date: fullDate,
          credit: 0,
          debit: newPaidAmount,
          balance: 0,
          paymentMethod: newPaymentMethod,
          description: `سداد دفعة للمورد ${supplierDisplayName} - فاتورة #${cleanId}`,
          type: 'EXPENSE',
          amount: newPaidAmount,
          source: 'PURCHASE',
          createdAt: existingTx?.createdAt || nowIso,
          timestamp: existingTx?.timestamp || now.getTime()
        };

        const remainingTreasury = prev.filter(t => !isLinkedTreasuryTx(t));
        return [finalTreasuryTx, ...remainingTreasury];
      } else {
        return prev.filter(t => !isLinkedTreasuryTx(t));
      }
    });

    // 4. Update Inventory in local state
    setProducts(prev => {
      let tempProducts = [...prev];
      // Revert old purchase items
      (oldPurchase.items || []).forEach(item => {
        const idx = tempProducts.findIndex(p => p.code === item.itemCode);
        if (idx >= 0) {
          const p = tempProducts[idx];
          const currentVal = (p.quantity || 0) * (p.avgCost || 0);
          const oldVal = item.quantity * item.price;
          const revQty = (p.quantity || 0) - item.quantity;
          const revAvg = revQty > 0 ? Math.max(0, (currentVal - oldVal) / revQty) : 0;
          const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
          const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
          const newMarg = pBranch === 'MARG' ? Math.max(0, oldMarg - item.quantity) : oldMarg;
          const newNozha = pBranch === 'NOZHA' ? Math.max(0, oldNozha - item.quantity) : oldNozha;
          tempProducts[idx] = { ...p, quantity: revQty, quantityMarg: newMarg, quantityNozha: newNozha, avgCost: revAvg };
        }
      });
      // Apply new purchase items
      (newPurchaseData.items || []).forEach(item => {
        const idx = tempProducts.findIndex(p => p.code === item.itemCode);
        if (idx >= 0) {
          const p = tempProducts[idx];
          const currentVal = (p.quantity || 0) * (p.avgCost || 0);
          const newVal = item.price > 0 ? (item.quantity * item.price) : 0;
          const newQty = (p.quantity || 0) + item.quantity;
          const newAvg = item.price > 0 && newQty > 0 ? (currentVal + newVal) / newQty : (p.avgCost || 0);
          const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
          const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
          const newMarg = pBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
          const newNozha = pBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
          tempProducts[idx] = { ...p, quantity: newQty, quantityMarg: newMarg, quantityNozha: newNozha, avgCost: newAvg };
        }
      });
      return tempProducts;
    });

    // 5. Firestore Synchronization
    if (isOnline) {
      try {
        await setDoc(doc(db, 'purchases', cleanId), cleanDoc(finalNewPurchase));

        if (cleanSupplierCode) {
          const supplierRef = doc(db, 'suppliers', cleanSupplierCode);
          await updateDoc(supplierRef, cleanDoc({ balance: accurateSupplierBal, history: updatedSupplierHistory }));
        }

        // Treasury in Firestore
        const qTreasury = query(collection(db, 'treasury'));
        const snap = await getTreasurySnap(qTreasury);
        const matchedDocs = snap.docs.filter(d => {
          const data = d.data() as TreasuryTransaction;
          const inv = String(data.invoiceNumber || '').trim().replace(/^#/, '');
          const desc = data.description || '';
          return (
            inv === cleanId ||
            (d.id && d.id.includes(cleanId) && data.source === 'PURCHASE') ||
            (desc.includes(cleanId) && (data.source === 'PURCHASE' || desc.includes('مشتريات') || desc.includes('سداد')))
          );
        });

        for (const tDoc of matchedDocs) {
          await deleteDoc(tDoc.ref).catch(() => {});
        }

        if (newPaidAmount > 0 && finalTreasuryTx) {
          await setDoc(doc(db, 'treasury', (finalTreasuryTx as TreasuryTransaction).id), cleanDoc(finalTreasuryTx));
        }

        // Inventory in Firestore (revert old, apply new)
        for (const item of (oldPurchase.items || [])) {
          const pRef = doc(db, 'products', item.itemCode);
          const pSnap = await getDoc(pRef);
          if (pSnap.exists()) {
            const p = pSnap.data() as Product;
            const currentTotalValue = (p.quantity || 0) * (p.avgCost || 0);
            const oldItemValue = item.quantity * item.price;
            const revertedTotalValue = currentTotalValue - oldItemValue;
            const revertedQty = (p.quantity || 0) - item.quantity;
            const revertedAvg = revertedQty > 0 ? Math.max(0, revertedTotalValue / revertedQty) : 0;
            const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
            const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
            const newMarg = pBranch === 'MARG' ? Math.max(0, oldMarg - item.quantity) : oldMarg;
            const newNozha = pBranch === 'NOZHA' ? Math.max(0, oldNozha - item.quantity) : oldNozha;
            await updateDoc(pRef, cleanDoc({ quantity: revertedQty, quantityMarg: newMarg, quantityNozha: newNozha, avgCost: revertedAvg }));
          }
        }

        for (const item of (newPurchaseData.items || [])) {
          const pRef = doc(db, 'products', item.itemCode);
          const pSnap = await getDoc(pRef);
          if (pSnap.exists()) {
            const p = pSnap.data() as Product;
            const currentTotalValue = (p.quantity || 0) * (p.avgCost || 0);
            const newItemValue = item.price > 0 ? (item.quantity * item.price) : 0;
            const newTotalValue = currentTotalValue + newItemValue;
            const newQty = (p.quantity || 0) + item.quantity;
            const newAvg = item.price > 0 && newQty > 0 ? newTotalValue / newQty : (p.avgCost || 0);
            const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
            const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
            const newMarg = pBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
            const newNozha = pBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
            await updateDoc(pRef, cleanDoc({ quantity: newQty, quantityMarg: newMarg, quantityNozha: newNozha, avgCost: newAvg }));
          }
        }
      } catch (e) {
        handleFirebaseError(e);
      }
    }
  };

  const deletePurchase = async (id: string) => {
    const cleanId = String(id || '').replace(/^#/, '').trim();
    if (!cleanId) return;

    const purchase = purchases.find(p => String(p.id).trim().replace(/^#/, '').toLowerCase() === cleanId.toLowerCase());
    const pBranch: BranchId = purchase?.branchId || 'MARG';
    const now = new Date().toISOString();
    logOp('delete', `حذف فاتورة مشتريات ${cleanId}${purchase ? ` - المورد ${purchase.supplierName}` : ''}`, purchase ? [
      `المورد: ${purchase.supplierName} (${purchase.supplierCode})`,
      `الإجمالي: ${opMoney(purchase.total)}`,
      `المدفوع للمورد (اتشال من الخزنة): ${opMoney(purchase.paidAmount ?? purchase.paid ?? 0)}`,
      `التاريخ: ${purchase.date}`,
      ...opItemLines(purchase.items)
    ] : ['الفاتورة غير موجودة في البيانات المحلية'], cleanId);

    const suppCode = purchase?.supplierCode || suppliers.find(s => 
      (s.history || []).some(h => 
        (h.description && (h.description.includes(`#${cleanId}`) || h.description.includes(cleanId))) ||
        h.purchaseId === cleanId ||
        h.invoiceId === cleanId ||
        h.invoiceNo === cleanId
      )
    )?.code;

    // Helper to clean supplier history and calculate new supplier balance
    const purgeSupplierHistory = (history: CustomerHistory[] = []) => {
      const indicesToRemove = new Set<number>();
      for (let i = 0; i < history.length; i++) {
        const h = history[i];
        const desc = h.description || '';
        const rawDesc = h.rawDescription || '';
        if (
          h.purchaseId === cleanId ||
          h.invoiceId === cleanId ||
          h.invoiceNo === cleanId ||
          desc.includes(`#${cleanId}`) ||
          rawDesc.includes(`#${cleanId}`) ||
          (cleanId.length >= 3 && (desc.includes(cleanId) || rawDesc.includes(cleanId)) && (desc.includes('فاتورة مشتريات') || desc.includes('استلام بضاعة') || desc.includes('تعديل') || desc.includes('دفعة') || desc.includes('سداد')))
        ) {
          indicesToRemove.add(i);
        }
      }

      const cleanedHistory = history.filter((_, idx) => !indicesToRemove.has(idx));
      const remainingPurchases = purchases.filter(p => String(p.id).trim().replace(/^#/, '').toLowerCase() !== cleanId.toLowerCase());
      const supplierObj = suppCode ? suppliers.find(s => s.code === suppCode) : null;
      const tempSupplier = supplierObj ? { ...supplierObj, history: cleanedHistory } : null;
      const accurateBalance = tempSupplier ? calculateSupplierBalance(tempSupplier, remainingPurchases) : 0;

      return { cleanedHistory, accurateBalance };
    };

    // 1. Immediate Local State Updates (Snappy UI)
    // Remove purchase completely from active purchases list
    // الفاتورة بتتحفظ في سلة المهملات (isDeleted) بدل ما تتمسح، وأثرها على المورد والخزنة والمخزن بيتلغي زي الأول
    setPurchases(prev => prev.map(p => String(p.id).trim().replace(/^#/, '').toLowerCase() === cleanId.toLowerCase() ? { ...p, isDeleted: true, deletedAt: now } : p));

    // Update Supplier in state
    if (suppCode) {
      setSuppliers(prev => prev.map(s => {
        if (s.code === suppCode) {
          const { cleanedHistory, accurateBalance } = purgeSupplierHistory(s.history || []);
          return {
            ...s,
            balance: accurateBalance,
            history: cleanedHistory
          };
        }
        return s;
      }));
    }

    // Update Treasury in state: remove any payment transaction tied to this purchase
    setTreasury(prev => prev.filter(t => 
      t.invoiceNumber !== cleanId && 
      t.invoiceNumber !== `#${cleanId}` &&
      !t.id.includes(cleanId) && 
      !(t.description && t.description.includes(cleanId))
    ));

    // Update Warehouse Products in state: deduct item quantities that entered the warehouse
    if (purchase && purchase.items && purchase.items.length > 0) {
      setProducts(prev => {
        let temp = [...prev];
        purchase.items.forEach(item => {
          const idx = temp.findIndex(p => p.code === item.itemCode);
          if (idx >= 0) {
            const prod = temp[idx];
            const oldMarg = prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity;
            const oldNozha = prod.quantityNozha !== undefined ? prod.quantityNozha : 0;
            const newMarg = pBranch === 'MARG' ? Math.max(0, oldMarg - item.quantity) : oldMarg;
            const newNozha = pBranch === 'NOZHA' ? Math.max(0, oldNozha - item.quantity) : oldNozha;
            const newQty = Math.max(0, newMarg + newNozha);

            const currentTotalValue = prod.quantity * (prod.avgCost || 0);
            const itemTotalValue = item.quantity * (item.price || 0);
            const revertedTotalValue = Math.max(0, currentTotalValue - itemTotalValue);
            const newAvgCost = newQty > 0 ? revertedTotalValue / newQty : (prod.avgCost || 0);

            temp[idx] = { 
              ...prod, 
              quantityMarg: newMarg, 
              quantityNozha: newNozha, 
              quantity: newQty, 
              avgCost: newAvgCost 
            };
          }
        });
        return temp;
      });
    }

    // 2. Firebase Persistence
    if (isOnline) {
      try {
        await setDoc(doc(db, 'purchases', purchase ? purchase.id : cleanId), cleanDoc({ isDeleted: true, deletedAt: now }), { merge: true }).catch(async () => {
          await setDoc(doc(db, 'purchases', cleanId), cleanDoc({ isDeleted: true, deletedAt: now }), { merge: true }).catch(() => {});
        });

        // Update Supplier doc in Firestore
        if (suppCode) {
          const supplierRef = doc(db, 'suppliers', suppCode);
          const supplierSnap = await getDoc(supplierRef);
          if (supplierSnap.exists()) {
            const sData = supplierSnap.data() as Supplier;
            const { cleanedHistory: fsHistory, accurateBalance: fsBalance } = purgeSupplierHistory(sData.history || []);
            await updateDoc(supplierRef, cleanDoc({
              balance: fsBalance,
              history: fsHistory
            }));
          }
        }

        // Delete linked Treasury transactions in Firestore
        const qTreasury = query(collection(db, 'treasury'));
        const snap = await getTreasurySnap(qTreasury);
        const linkedDocs = snap.docs.filter(d => {
          const data = d.data() as TreasuryTransaction;
          return (
            data.invoiceNumber === cleanId || 
            data.invoiceNumber === `#${cleanId}` ||
            d.id.includes(cleanId) || 
            (data.description && data.description.includes(cleanId))
          );
        });
        for (const d of linkedDocs) {
          await deleteDoc(d.ref);
        }

        // Deduct inventory items in Firestore
        if (purchase && purchase.items) {
          for (const item of purchase.items) {
            const pRef = doc(db, 'products', item.itemCode);
            const pSnap = await getDoc(pRef);
            if (pSnap.exists()) {
              const p = pSnap.data() as Product;
              const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
              const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
              const newMarg = pBranch === 'MARG' ? Math.max(0, oldMarg - item.quantity) : oldMarg;
              const newNozha = pBranch === 'NOZHA' ? Math.max(0, oldNozha - item.quantity) : oldNozha;
              const newQty = Math.max(0, newMarg + newNozha);

              const currentTotalValue = p.quantity * (p.avgCost || 0);
              const itemTotalValue = item.quantity * (item.price || 0);
              const revertedTotalValue = Math.max(0, currentTotalValue - itemTotalValue);
              const newAvgCost = newQty > 0 ? revertedTotalValue / newQty : (p.avgCost || 0);

              await updateDoc(pRef, {
                quantity: newQty,
                quantityMarg: newMarg,
                quantityNozha: newNozha,
                avgCost: newAvgCost
              });
            }
          }
        }
      } catch (e) {
        handleFirebaseError(e);
      }
    }
  };

  // حفظ الحركة المحذوفة في السلة
  const saveLedgerTrash = (item: Omit<LedgerTrashItem, 'id' | 'deletedAt' | 'deletedBy'>) => {
    const ts = Date.now();
    const full: LedgerTrashItem = { ...item, id: `LT${ts}`, deletedAt: new Date(ts).toISOString(), deletedBy: String(currentUser?.fullName || currentUser?.username || '') };
    setLedgerTrash(prev => [full, ...prev]);
    try { setDoc(doc(db, 'ledgerTrash', full.id), cleanDoc(full)).catch(() => {}); } catch { /* ignore */ }
  };

  const discountBypassRef = useRef(false);
  const restoreLedgerMovement = async (id: string): Promise<{ success: boolean; message?: string }> => {
    const item = ledgerTrash.find(x => x.id === id);
    if (!item) return { success: false, message: 'الحركة غير موجودة في السلة.' };
    const key = (item.entityCode || '').trim().toLowerCase();
    if (item.kind === 'INVOICE') {
      try {
        const inv = item.invoice;
        if (!inv) return { success: false, message: 'بيانات الفاتورة غير متاحة.' };
        const cu = customers.find(x => (x.code || '').trim().toLowerCase() === String(inv.customerCode || '').trim().toLowerCase());
        if (!cu || cu.isDeleted) return { success: false, message: 'العميل الخاص بالفاتورة غير موجود أو محذوف. استرجع العميل أولاً.' };
        if (invoices.some(i => String(i.id).toLowerCase() === String(inv.id).toLowerCase())) return { success: false, message: 'يوجد فاتورة بنفس الرقم حالياً، لا يمكن استرجاعها.' };
        // نعيد تسجيل الفاتورة بنفس بياناتها: بترجّع حساب العميل والخزنة والمخزن زي ما كانت
        discountBypassRef.current = true;
        try {
          await quietOps(async () => {
            await addInvoice({
              id: inv.id, branchId: inv.branchId, area: inv.area, date: inv.date, time: inv.time,
              customerCode: inv.customerCode, customerName: inv.customerName, items: inv.items || [], total: inv.total,
              paidAmount: inv.paidAmount, remainingAmount: inv.remainingAmount, paymentMethod: inv.paymentMethod,
              ...(inv.discount ? { discount: inv.discount, discountPct: inv.discountPct } : {})
            });
          });
        } finally { discountBypassRef.current = false; }
        const keep: any = { createdBy: inv.createdBy, createdByName: inv.createdByName, reviewStatus: inv.reviewStatus, reviewedBy: inv.reviewedBy, reviewedAt: inv.reviewedAt };
        Object.keys(keep).forEach(k => keep[k] === undefined && delete keep[k]);
        if (Object.keys(keep).length) {
          setInvoices(prev => prev.map(i => i.id === inv.id ? { ...i, ...keep } : i));
          if (isOnline) { try { await setDoc(doc(db, 'invoices', inv.id), cleanDoc(keep), { merge: true }); } catch { /* ignore */ } }
        }
        logOp('update', `استرجاع فاتورة بيع ${inv.id} من سلة المهملات - العميل ${inv.customerName}`, [`العميل: ${inv.customerName} (${inv.customerCode})`, `الإجمالي: ${opMoney(inv.total)}`, `المدفوع: ${opMoney(inv.paidAmount || 0)}`, `التاريخ: ${inv.date}`, 'رجعت بكل أصنافها وحساب العميل والخزنة والمخزن'], inv.id);
        setLedgerTrash(prev => prev.filter(x => x.id !== id));
        if (isOnline) await deleteDoc(doc(db, 'ledgerTrash', id)).catch(() => {});
        return { success: true };
      } catch (e) {
        handleFirebaseError(e);
        return { success: false, message: 'حدث خطأ أثناء الاسترجاع.' };
      }
    }
    if (item.kind === 'TRANSFER') {
      try {
        const tr = item.transfer;
        const ent: any = tr.entityType === 'CUSTOMER' ? customers.find(x => x.code === tr.entityCode) : tr.entityType === 'SUPPLIER' ? suppliers.find(x => x.code === tr.entityCode) : employees.find(x => x.code === tr.entityCode);
        if (!ent || ent.isDeleted) return { success: false, message: 'الطرف المرتبط بالتحويل غير موجود أو محذوف. استرجعه أولاً.' };
        await quietOps(async () => { await addTransfer(tr); });
        logOp('update', `استرجاع تحويل محذوف: ${item.description}`, [`الطرف: ${ent.name} (${tr.entityCode})`, `المبلغ: ${opMoney(item.amount)}`, `حساب الخزنة: ${opPm(tr.paymentMethod)}`, `التاريخ: ${item.date}`], item.id);
        setLedgerTrash(prev => prev.filter(x => x.id !== id));
        if (isOnline) await deleteDoc(doc(db, 'ledgerTrash', id)).catch(() => {});
        return { success: true };
      } catch (e) {
        handleFirebaseError(e);
        return { success: false, message: 'حدث خطأ أثناء الاسترجاع.' };
      }
    }
    const insertBack = (hist: CustomerHistory[]) => {
      const out = [...hist];
      [...item.removedHistory].sort((a, b) => a.index - b.index).forEach(r => out.splice(Math.min(r.index, out.length), 0, r.entry));
      return out;
    };
    try {
      if (item.kind === 'CUSTOMER') {
        const c = customers.find(x => (x.code || '').trim().toLowerCase() === key);
        if (!c || c.isDeleted) return { success: false, message: 'العميل غير موجود أو محذوف. استرجع العميل أولاً.' };
        const newHistory = insertBack(c.history || []);
        let newBal = Math.round(newHistory.reduce((a, h) => a + (Number(h.amount) || 0), 0) * 100) / 100;
        if (Object.is(newBal, -0)) newBal = 0;
        const manualTransactions = [...(c.manualTransactions || []), ...item.removedManual];
        setCustomers(prev => prev.map(x => (x.code || '').trim().toLowerCase() === key ? { ...x, balance: newBal, currentBalance: newBal, history: newHistory, manualTransactions } : x));
        if (isOnline) await updateDoc(doc(db, 'customers', c.code), cleanDoc({ balance: newBal, currentBalance: newBal, history: newHistory, manualTransactions }));
        logOp('update', `استرجاع حركة محذوفة لكشف حساب العميل ${c.name}`, [`العميل: ${c.name} (${c.code})`, `البيان: ${item.description}`, `المبلغ: ${opMoney(Math.abs(item.amount))}`, `التاريخ: ${item.date}`, `رصيد العميل بعد الاسترجاع: ${opMoney(newBal)}`], c.code);
      } else {
        const s = suppliers.find(x => (x.code || '').trim().toLowerCase() === key);
        if (!s || s.isDeleted) return { success: false, message: 'المورد غير موجود أو محذوف. استرجع المورد أولاً.' };
        const newHistory = insertBack(s.history || []);
        const manualTransactions = [...(s.manualTransactions || []), ...item.removedManual];
        const updated: Supplier = { ...s, history: newHistory, manualTransactions, openingBalance: item.wasOpening && item.openingBefore !== undefined ? item.openingBefore : s.openingBalance };
        const bal = calculateSupplierBalance(updated, purchases);
        updated.balance = bal;
        setSuppliers(prev => prev.map(x => (x.code || '').trim().toLowerCase() === key ? updated : x));
        if (isOnline) await updateDoc(doc(db, 'suppliers', s.code), cleanDoc({ balance: bal, openingBalance: updated.openingBalance, history: newHistory, manualTransactions }));
        logOp('update', `استرجاع حركة محذوفة لكشف حساب المورد ${s.name}`, [`المورد: ${s.name} (${s.code})`, `البيان: ${item.description}`, `المبلغ: ${opMoney(Math.abs(item.amount))}`, `التاريخ: ${item.date}`], s.code);
      }
      if (item.treasury) {
        const t = item.treasury as TreasuryTransaction;
        setTreasury(prev => [t, ...prev.filter(x => x.id !== t.id)]);
        if (isOnline) await setDoc(doc(db, 'treasury', t.id), cleanDoc(t));
      }
      setLedgerTrash(prev => prev.filter(x => x.id !== id));
      if (isOnline) await deleteDoc(doc(db, 'ledgerTrash', id)).catch(() => {});
      return { success: true };
    } catch (e) {
      handleFirebaseError(e);
      return { success: false, message: 'حدث خطأ أثناء الاسترجاع.' };
    }
  };

  const purgeLedgerMovement = async (id: string): Promise<{ success: boolean; message?: string }> => {
    const item = ledgerTrash.find(x => x.id === id);
    logOp('delete', `حذف نهائي لحركة من سلة المهملات${item ? `: ${item.description}` : ''}`, item ? [`${item.kind === 'CUSTOMER' || item.kind === 'INVOICE' ? 'العميل' : 'المورد'}: ${item.entityName} (${item.entityCode})`, `المبلغ: ${opMoney(Math.abs(item.amount))}`, `التاريخ: ${item.date}`] : [], id);
    setLedgerTrash(prev => prev.filter(x => x.id !== id));
    if (isOnline) await deleteDoc(doc(db, 'ledgerTrash', id)).catch(() => {});
    return { success: true };
  };

  const deleteCustomerLedgerMovement = async (
    customerCode: string, 
    movement: { 
      id?: string;
      date: string; 
      description: string; 
      amount: number; 
      invoiceId?: string; 
      invoiceNo?: string; 
      isInvoiceItem?: boolean; 
      paymentId?: string;
      historyIndex?: number;
    }
  ) => {
    // If movement is linked to a sales invoice and is NOT an individual payment: delete that invoice completely
    const targetInvId = movement.invoiceId || movement.invoiceNo;
    if (targetInvId && !movement.paymentId) {
      await deleteInvoice(targetInvId);
      return;
    }

    const cleanCode = (customerCode || '').trim().toLowerCase();
    const customer = customers.find(c => (c.code || '').trim().toLowerCase() === cleanCode);
    if (!customer) return;
    logOp('delete', `حذف حركة من كشف حساب العميل ${customer.name}`, [
      `العميل: ${customer.name} (${customer.code})`,
      `البيان: ${movement.description}`,
      `المبلغ: ${opMoney(Math.abs(Number(movement.amount) || 0))}`,
      `تاريخ الحركة: ${movement.date}`,
      `رصيد العميل وقت الحذف: ${opMoney(customer.balance)}`
    ], customer.code);

    // If an invoice payment is being removed, update the invoice's paidAmount to 0
    const isCollectionPay = /^(cust_pay_T_COL_|T_COL_)/.test(String(movement.id || '')) || /^T_COL_/.test(String(movement.paymentId || ''));
    if (targetInvId && movement.paymentId && !isCollectionPay) {
      const cleanInvId = targetInvId.replace(/^#/, '').trim();
      setInvoices(prev => prev.map(inv => {
        if (String(inv.id).replace(/^#/, '').trim() === cleanInvId) {
          return {
            ...inv,
            paidAmount: 0,
            remainingAmount: inv.total
          };
        }
        return inv;
      }));
      if (isOnline) {
        try {
          const invObj = invoices.find(i => String(i.id).replace(/^#/, '').trim() === cleanInvId);
          await updateDoc(doc(db, 'invoices', invObj ? invObj.id : cleanInvId), { 
            paidAmount: 0, 
            remainingAmount: invObj ? invObj.total : 0 
          }).catch(() => {});
        } catch (e) {
          console.error(e);
        }
      }
    }

    // Filter out the movement from customer.history
    const history = customer.history || [];
    let newHistory: CustomerHistory[] = [];

    if (typeof movement.historyIndex === 'number' && movement.historyIndex >= 0 && movement.historyIndex < history.length) {
      // Direct and exact index removal!
      newHistory = history.filter((_, idx) => idx !== movement.historyIndex);
    } else {
      let removed = false;
      const targetAmt = Number(movement.amount) || 0;
      for (const h of history) {
        if (!removed) {
          const matchId = movement.id && (h as any).id === movement.id;
          const matchDate = !movement.date || h.date === movement.date;
          const hAmt = Number(h.amount) || 0;
          const matchAmt = Math.abs(hAmt - targetAmt) < 0.01 || Math.abs(Math.abs(hAmt) - Math.abs(targetAmt)) < 0.01;
          const matchDesc = !movement.description || 
            h.description === movement.description || 
            h.description.includes(movement.description) || 
            movement.description.includes(h.description);

          if (matchId || (matchDate && matchAmt && matchDesc) || (matchDate && matchAmt && !movement.description)) {
            removed = true;
            continue;
          }
        }
        newHistory.push(h);
      }
    }

    // Also remove from manualTransactions if applicable
    const manualTransactions = (customer.manualTransactions || []).filter(mt => {
      if (movement.paymentId && mt.id === movement.paymentId) return false;
      if (movement.id && mt.id === movement.id) return false;
      const matchDate = !movement.date || mt.date === movement.date;
      const matchAmt = Math.abs(Math.abs(mt.amount) - Math.abs(movement.amount)) < 0.01;
      return !(matchDate && matchAmt);
    });

    // Check if matched a Treasury transaction (e.g. collection/cash receipt)
    const amountVal = Math.abs(movement.amount);
    let matchedTreasuryId: string | null = null;
    if (targetInvId && !(isCollectionPay && movement.paymentId && treasury.some(t => t.id === movement.paymentId))) {
      const invTreasury = treasury.find(t => t.invoiceNumber === targetInvId || t.id.includes(targetInvId) || (t.description && t.description.includes(targetInvId)));
      if (invTreasury) matchedTreasuryId = invTreasury.id;
    }
    if (!matchedTreasuryId && movement.paymentId && treasury.some(t => t.id === movement.paymentId)) {
      matchedTreasuryId = movement.paymentId;
    } else if (!matchedTreasuryId) {
      const targetTreasury = treasury.find(t => {
        const desc = t.description || '';
        const matchesEntity = desc.includes(customer.code) || desc.includes(customer.name);
        const matchesAmount = Math.abs(t.credit - amountVal) < 0.01 || Math.abs(t.debit - amountVal) < 0.01;
        const matchesDate = !t.date || t.date.startsWith(movement.date);
        return matchesEntity && matchesAmount && matchesDate;
      });
      if (targetTreasury) {
        matchedTreasuryId = targetTreasury.id;
      }
    }

    // Recalculate customer balance from new history:
    let newBal = 0;
    for (const h of newHistory) {
      newBal += Number(h.amount) || 0;
    }
    newBal = Math.round(newBal * 100) / 100;
    if (Object.is(newBal, -0)) newBal = 0;

    // حفظ الحركة في سلة المهملات قبل ما تتمسح (عشان تتسترجع بأثرها)
    saveLedgerTrash({
      kind: 'CUSTOMER', entityCode: customer.code, entityName: customer.name,
      description: movement.description, amount: Number(movement.amount) || 0, date: movement.date,
      removedHistory: history.map((h, i) => (newHistory.includes(h) ? null : { index: i, entry: h })).filter(Boolean) as { index: number; entry: any }[],
      removedManual: (customer.manualTransactions || []).filter(mt => !manualTransactions.includes(mt)),
      treasury: matchedTreasuryId ? (treasury.find(t => t.id === matchedTreasuryId) || null) : null
    });

    // 1. Immediate optimistic updates
    setCustomers(prev => prev.map(c => {
      if ((c.code || '').trim().toLowerCase() === cleanCode) {
        return {
          ...c,
          balance: newBal,
          currentBalance: newBal,
          history: newHistory,
          manualTransactions
        };
      }
      return c;
    }));

    if (matchedTreasuryId) {
      setTreasury(prev => prev.filter(t => t.id !== matchedTreasuryId));
    }

    // 2. Firestore persistence
    if (isOnline) {
      try {
        const customerRef = doc(db, 'customers', customer.code);
        await updateDoc(customerRef, cleanDoc({
          balance: newBal,
          currentBalance: newBal,
          history: newHistory,
          manualTransactions
        }));

        if (matchedTreasuryId) {
          await deleteDoc(doc(db, 'treasury', matchedTreasuryId)).catch(() => {});
        }
      } catch (e) {
        handleFirebaseError(e);
      }
    }
  };

  const deleteSupplierLedgerMovement = async (
    supplierCode: string,
    movement: { 
      id?: string;
      date: string; 
      description: string; 
      amount?: number; 
      credit?: number; 
      debit?: number; 
      purchaseId?: string; 
      invoiceId?: string; 
      invoiceNo?: string; 
      isInvoiceItem?: boolean; 
      isOpeningBalance?: boolean; 
      paymentId?: string;
      historyIndex?: number;
    }
  ) => {
    // If movement is linked to a purchase invoice and is NOT an individual payment: delete that purchase invoice
    const targetPurchaseId = movement.purchaseId || movement.invoiceId || movement.invoiceNo;
    if (targetPurchaseId && !movement.paymentId) {
      await deletePurchase(targetPurchaseId);
      return;
    }

    const cleanCode = (supplierCode || '').trim().toLowerCase();
    const supplier = suppliers.find(s => (s.code || '').trim().toLowerCase() === cleanCode);
    if (!supplier) return;
    logOp('delete', `حذف حركة من كشف حساب المورد ${supplier.name}`, [
      `المورد: ${supplier.name} (${supplier.code})`,
      `البيان: ${movement.description}`,
      `المبلغ: ${opMoney(Math.abs(Number(movement.amount ?? (movement.debit || movement.credit || 0)) || 0))}`,
      `تاريخ الحركة: ${movement.date}`,
      ...(movement.isOpeningBalance ? ['نوع الحركة: رصيد افتتاحي'] : [])
    ], supplier.code);

    let newOpeningBal = supplier.openingBalance;
    const history = supplier.history || [];
    let newHistory: CustomerHistory[] = [];
    const targetAmt = movement.amount !== undefined ? movement.amount : ((movement.debit || 0) > 0 ? (movement.debit || 0) : -(movement.credit || 0));

    if (movement.isOpeningBalance) {
      newOpeningBal = 0;
      newHistory = history.filter(h => !h.description.includes('رصيد افتتاحي'));
    } else if (typeof movement.historyIndex === 'number' && movement.historyIndex >= 0 && movement.historyIndex < history.length) {
      // Direct and exact index removal!
      newHistory = history.filter((_, idx) => idx !== movement.historyIndex);
    } else {
      let removed = false;
      for (const h of history) {
        if (!removed) {
          const matchId = movement.id && (h as any).id === movement.id;
          const matchDate = !movement.date || h.date === movement.date;
          const hAmt = Number(h.amount) || 0;
          const matchAmt = Math.abs(hAmt - targetAmt) < 0.01 || Math.abs(Math.abs(hAmt) - Math.abs(targetAmt)) < 0.01;
          const matchDesc = !movement.description || 
            h.description === movement.description || 
            h.description.includes(movement.description) || 
            movement.description.includes(h.description);

          if (matchId || (matchDate && matchAmt && matchDesc) || (matchDate && matchAmt && !movement.description)) {
            removed = true;
            continue;
          }
        }
        newHistory.push(h);
      }
    }

    // Also remove from manualTransactions if applicable
    const manualTransactions = (supplier.manualTransactions || []).filter(mt => {
      if (movement.paymentId && mt.id === movement.paymentId) return false;
      if (movement.id && mt.id === movement.id) return false;
      const matchDate = !movement.date || mt.date === movement.date;
      const matchAmt = Math.abs(Math.abs(mt.amount) - Math.abs(targetAmt)) < 0.01;
      return !(matchDate && matchAmt);
    });

    // Check if matched a Treasury transaction
    const moveAmt = Math.abs(targetAmt);
    let matchedTreasuryId: string | null = null;
    if (movement.paymentId && treasury.some(t => t.id === movement.paymentId)) {
      matchedTreasuryId = movement.paymentId;
    } else {
      const targetTreasury = treasury.find(t => {
        const desc = t.description || '';
        const matchesEntity = desc.includes(supplier.code) || desc.includes(supplier.name);
        const matchesAmount = Math.abs(t.credit - moveAmt) < 0.01 || Math.abs(t.debit - moveAmt) < 0.01;
        const matchesDate = !t.date || t.date.startsWith(movement.date);
        return matchesEntity && matchesAmount && matchesDate;
      });
      if (targetTreasury) {
        matchedTreasuryId = targetTreasury.id;
      }
    }

    // Recalculate supplier balance
    const updatedSupplierObj: Supplier = {
      ...supplier,
      openingBalance: newOpeningBal,
      history: newHistory,
      manualTransactions
    };
    const accurateBalance = calculateSupplierBalance(updatedSupplierObj, purchases);
    updatedSupplierObj.balance = accurateBalance;

    // حفظ الحركة في سلة المهملات قبل ما تتمسح (عشان تتسترجع بأثرها)
    saveLedgerTrash({
      kind: 'SUPPLIER', entityCode: supplier.code, entityName: supplier.name,
      description: movement.description, amount: Number(targetAmt) || 0, date: movement.date,
      removedHistory: history.map((h, i) => (newHistory.includes(h) ? null : { index: i, entry: h })).filter(Boolean) as { index: number; entry: any }[],
      removedManual: (supplier.manualTransactions || []).filter(mt => !manualTransactions.includes(mt)),
      treasury: matchedTreasuryId ? (treasury.find(t => t.id === matchedTreasuryId) || null) : null,
      wasOpening: !!movement.isOpeningBalance,
      openingBefore: supplier.openingBalance
    });

    // 1. Immediate optimistic updates
    setSuppliers(prev => prev.map(s => (s.code || '').trim().toLowerCase() === cleanCode ? updatedSupplierObj : s));

    if (matchedTreasuryId) {
      setTreasury(prev => prev.filter(t => t.id !== matchedTreasuryId));
    }

    // 2. Firestore persistence
    if (isOnline) {
      try {
        const supplierRef = doc(db, 'suppliers', supplier.code);
        await updateDoc(supplierRef, cleanDoc({
          balance: accurateBalance,
          openingBalance: newOpeningBal,
          history: newHistory,
          manualTransactions
        }));

        if (matchedTreasuryId) {
          await deleteDoc(doc(db, 'treasury', matchedTreasuryId)).catch(() => {});
        }
      } catch (e) {
        handleFirebaseError(e);
      }
    }
  };

  const addInvoice = async (invoiceData: {
    id: string; 
    branchId?: BranchId;
    area?: string;
    date: string; 
    time: string; 
    customerCode: string; 
    customerName: string; 
    items: InvoiceItem[]; 
    total: number;
    paidAmount?: number;
    remainingAmount?: number;
    paymentMethod?: PaymentMethod;
    discount?: number;
    discountPct?: number;
    crossBranch?: boolean;
    routeId?: string;
    routeSaleId?: string;
    distributorName?: string;
    driverCode?: string;
    driverName?: string;
    driverKind?: 'TRIP' | 'PLATE';
  }) => {
    let crossOk = false;
    {
      const disc = Number(invoiceData.discount || 0);
      if (disc !== 0) {
        const sub = Math.round(invoiceData.items.reduce((a, it) => a + it.quantity * it.price, 0) * 100) / 100;
        if (!discountBypassRef.current && !canFeature(currentUser, 'invoiceDiscount')) { alert('ليس لديك صلاحية الخصم على الفواتير.'); return; }
        if (!(disc > 0) || disc > sub) { alert('قيمة الخصم غير صحيحة.'); return; }
        invoiceData = { ...invoiceData, discount: Math.round(disc * 100) / 100, total: Math.round((sub - disc) * 100) / 100 };
      } else {
        const { discount: _d, discountPct: _p, ...rest } = invoiceData as any;
        invoiceData = rest;
      }
    }
    {
      const sc = getUserScope(currentUser);
      if (sc.restricted) {
        const cu = customers.find(c => c.code === invoiceData.customerCode);
        if (cu && !customerInScope(sc, cu)) {
          // مسموح بس لو الفاتورة "عميل من فرع تاني" والعميل فعلاً مسجّل في فرع غير فرع المستخدم، والمستخدم معاه الصلاحية
          if (invoiceData.crossBranch && canDo(currentUser, 'invoice.crossBranch') && (cu.branchId || 'MARG') !== sc.branch) crossOk = true;
          else { console.warn('addInvoice: العميل خارج نطاق المستخدم'); return; }
        }
        invoiceData = { ...invoiceData, branchId: sc.branch as BranchId };
      } else if (invoiceData.crossBranch) {
        const cu = customers.find(c => c.code === invoiceData.customerCode);
        if (cu && (cu.branchId || 'MARG') !== (invoiceData.branchId || 'MARG')) crossOk = true;
      }
    }
    const { id, total } = invoiceData;
    logOp('create', `إنشاء فاتورة بيع ${id} - العميل ${invoiceData.customerName} - إجمالي ${opMoney(total)}`, [
      `العميل: ${invoiceData.customerName} (${invoiceData.customerCode})`,
      ...((invoiceData.discount || 0) > 0 ? [`إجمالي الأصناف: ${opMoney(total + (invoiceData.discount || 0))}`, `الخصم: ${opMoney(invoiceData.discount || 0)}${invoiceData.discountPct ? ` (${invoiceData.discountPct}%)` : ''}`] : []),
      `الإجمالي${(invoiceData.discount || 0) > 0 ? ' بعد الخصم' : ''}: ${opMoney(total)}`,
      `المدفوع: ${opMoney(invoiceData.paidAmount || 0)}`,
      `المتبقي (يُضاف على حساب العميل): ${opMoney(invoiceData.remainingAmount ?? (total - (invoiceData.paidAmount || 0)))}`,
      ...(invoiceData.paymentMethod && (invoiceData.paidAmount || 0) > 0 ? [`حساب الدفع: ${opPm(invoiceData.paymentMethod)}`] : []),
      `الفرع: ${opBranch(invoiceData.branchId || 'MARG')}`,
      ...(crossOk ? ['عميل مسجّل في فرع تاني — الفاتورة والمخزن والخزنة على فرع البيع'] : []),
      `التاريخ: ${invoiceData.date}`,
      ...opItemLines(invoiceData.items)
    ], id);
    const rawPaid = Number(invoiceData.paidAmount || 0);
    const paidAmount = Math.max(0, isNaN(rawPaid) ? 0 : rawPaid);
    const remainingAmount = Math.max(0, total - paidAmount);
    const paymentMethod: PaymentMethod = invoiceData.paymentMethod || 'CASH';

    const currentCustomer = customers.find(c => c.code === invoiceData.customerCode);
    const prevBalance = currentCustomer ? currentCustomer.balance : 0;
    const branchId: BranchId = invoiceData.branchId || currentCustomer?.branchId || 'MARG';
    const defaultAreaOf = (b: BranchId) => (b === 'NOZHA' ? 'النزهة الجديدة' : 'المرج القديمة');
    const scX = getUserScope(currentUser);
    // خزنة استلام الفاتورة: الافتراضي حسب فرع الفاتورة، والمقيَّد على فرعه مينفعش يختار خزنة فرع تاني
    const invBox: TreasuryBox = (() => {
      const want: TreasuryBox = ((invoiceData as any).payBox as TreasuryBox) || ((invoiceData as any).paySub && branchId === 'MARG' ? 'WS' : defaultBox(branchId, customerKind(currentCustomer)));
      if (scX.restricted) {
        if (scX.branch === 'NOZHA') return 'NOZHA';
        return want === 'NOZHA' || want === 'MAIN' ? 'MG' : want;
      }
      return want === 'MAIN' ? defaultBox(branchId, customerKind(currentCustomer)) : want;
    })();
    const __forcedI = forcedBoxOf(currentUser);
    const invBoxPre: TreasuryBox = (__forcedI && branchId === 'MARG' && !(scX.restricted && scX.branch !== 'MARG')) ? __forcedI : invBox;
    const invBoxFinal: TreasuryBox = (invoiceData as any).skipBoxClamp ? invBoxPre : clampBox(currentUser, invBoxPre, branchId, customerKind(currentCustomer));
    const area = crossOk
      ? ((scX.restricted && scX.areas.length ? scX.areas[0] : '') || invoiceData.area || defaultAreaOf(branchId))
      : (invoiceData.area || currentCustomer?.area || defaultAreaOf(branchId));

    // Customer balance: debt is -total, payment is +paidAmount => net change is -total + paidAmount
    // إذا كان المدفوع أكبر من إجمالي الفاتورة، يُخصم الفائض تلقائياً من إجمالي مديونية العميل السابقة
    const newCustomerBalance = prevBalance - total + paidAmount;
    
    // Clean newInvoice without ANY undefined fields
    const newInvoice: SalesInvoice = {
      id: invoiceData.id,
      branchId,
      area,
      date: invoiceData.date,
      time: invoiceData.time,
      customerCode: invoiceData.customerCode,
      customerName: invoiceData.customerName,
      createdAt: new Date().toISOString(),
      timestamp: Date.now(),
      ...(crossOk ? { crossBranch: true, customerBranchId: ((currentCustomer?.branchId || 'MARG') as BranchId) } : {}),
      ...(invoiceData.routeId ? { routeId: invoiceData.routeId, routeSaleId: invoiceData.routeSaleId || '', distributorName: invoiceData.distributorName || '' } : {}),
      ...(invoiceData.driverName ? { driverCode: invoiceData.driverCode || '', driverName: invoiceData.driverName, driverKind: invoiceData.driverKind === 'PLATE' ? 'PLATE' : 'TRIP' } : {}),
      items: invoiceData.items.map(item => ({
        itemCode: item.itemCode,
        itemName: item.itemName,
        quantity: item.quantity,
        price: item.price,
        total: item.total
      })),
      total: invoiceData.total,
      ...((invoiceData.discount || 0) > 0 ? { discount: invoiceData.discount, ...(invoiceData.discountPct ? { discountPct: invoiceData.discountPct } : {}) } : {}),
      paidAmount,
      remainingAmount,
      previousBalance: prevBalance,
      currentBalance: newCustomerBalance,
      ...(paidAmount > 0 && paymentMethod ? { paymentMethod } : {}),
      ...(paidAmount > 0 ? { payBox: invBoxFinal, ...(invBoxFinal === 'WS' ? { paySub: true } : {}) } : {}),
      // الفاتورة الجديدة تنتظر مراجعة المدير (إلا لو اللي أنشأها عنده صلاحية المراجعة)
      reviewStatus: canDo(currentUser, 'invoice.review') ? 'REVIEWED' : 'PENDING_REVIEW',
      createdBy: String(currentUser?.username || ''),
      createdByName: String(currentUser?.fullName || currentUser?.username || '')
    };

    // Customer history entries
    const historyEntries: { date: string; description: string; amount: number }[] = [];
    if (paidAmount === 0) {
      historyEntries.push({ 
        date: invoiceData.date, 
        description: `فاتورة بيع #${id} (آجل بالكامل)`, 
        amount: -total 
      });
    } else {
      historyEntries.push({ 
        date: invoiceData.date, 
        description: `فاتورة بيع #${id} (إجمالي ${total.toLocaleString()})`, 
        amount: -total 
      });
      historyEntries.push({ 
        date: invoiceData.date, 
        description: paidAmount > total ? 'دفعة (شاملة سداد مديونية سابقة)' : 'دفعة', 
        amount: paidAmount 
      });
    }

    // Treasury Transaction if paidAmount > 0
    let treasuryTx: TreasuryTransaction | null = null;
    if (paidAmount > 0) {
      const tId = (invoiceData as any).treasuryId ? String((invoiceData as any).treasuryId) : `T_INV_${id}_${Date.now()}`;
      const desc = paidAmount > total
        ? `تحصيل فاتورة بيع #${id} مع سداد مديونية سابقة - العميل (${invoiceData.customerName || invoiceData.customerCode}) [فائض مسدد: ${(paidAmount - total).toLocaleString()}]`
        : paidAmount === total 
          ? `تحصيل كلي فاتورة بيع #${id} - العميل (${invoiceData.customerName || invoiceData.customerCode})`
          : `تحصيل دفعة من فاتورة بيع #${id} - العميل (${invoiceData.customerName || invoiceData.customerCode}) [متبقي: ${remainingAmount.toLocaleString()}]`;

      treasuryTx = {
        id: tId,
        createdAt: new Date().toISOString(),
        timestamp: Date.now(),
        ...boxFields(invBoxFinal, branchId),
        invoiceNumber: id,
        date: invoiceData.date,
        credit: paidAmount,
        debit: 0,
        balance: 0,
        paymentMethod: paymentMethod,
        description: desc
      };
    }

    // Immediate Optimistic State Update so invoice and customer ledger reflect instantly
    setInvoices(prev => [newInvoice, ...prev.filter(inv => inv.id !== newInvoice.id)]);
    setCustomers(prev => {
      const exists = prev.find(c => c.code === invoiceData.customerCode);
      if (exists) {
        return prev.map(c => c.code === invoiceData.customerCode ? { 
          ...c, 
          balance: newCustomerBalance, 
          history: [...(c.history || []), ...historyEntries] 
        } : c);
      } else {
        return [...prev, { 
          code: invoiceData.customerCode, 
          name: invoiceData.customerName, 
          branchId,
          area,
          balance: newCustomerBalance, 
          history: historyEntries 
        }];
      }
    });
    if (treasuryTx) {
      setTreasury(prev => [...prev.filter(t => t.id !== treasuryTx!.id), treasuryTx!]);
    }
    setProducts(prev => {
      let newP = [...prev];
      invoiceData.items.forEach(item => {
        const idx = newP.findIndex(p => p.code === item.itemCode);
        if (idx >= 0) {
          const prod = newP[idx];
          const oldMarg = prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity;
          const oldNozha = prod.quantityNozha !== undefined ? prod.quantityNozha : 0;
          const newMarg = branchId === 'MARG' ? oldMarg - item.quantity : oldMarg;
          const newNozha = branchId === 'NOZHA' ? oldNozha - item.quantity : oldNozha;
          newP[idx] = { 
            ...prod, 
            quantityMarg: newMarg, 
            quantityNozha: newNozha, 
            quantity: newMarg + newNozha 
          };
        }
      });
      return newP;
    });

    if (isOnline) {
      const perfT0 = Date.now();
      try {
        // الفاتورة الأول زي ما كانت
        await setDoc(doc(db, 'invoices', id), cleanDoc(newInvoice));
        console.log(`[perf] الفاتورة ${id} اتكتبت: ${Date.now() - perfT0}ms`);

        // الباقي (العميل / الخزنة / الأصناف) كتابات مستقلة عن بعض → بتتنفذ مع بعض بدل ورا بعض،
        // ومن غير ما شاشة الحفظ/الطباعة تستناها (الواجهة اتحدثت محلياً بالفعل). بنتابعها عشان نحذّر لو الصفحة اتقفلت قبل ما تخلص.
        pendingInvoiceWrites.current += 1;
        void (async () => {
          try {
        const customerTask = async () => {
          const customerRef = doc(db, 'customers', invoiceData.customerCode);
          const customerSnap = await getDoc(customerRef);
          if (customerSnap.exists()) {
            const c = customerSnap.data() as Customer;
            // حماية من التكرار: لو حركة الفاتورة دي موجودة فعلاً في كشف العميل على السيرفر (مثلاً كتابة تانية لنفس العميل سبقتنا وفيها الفاتورة)، منكرّرهاش ولا نغيّر الرصيد
            const invEntryRe = new RegExp(`^\\s*فاتورة بيع\\s*#${String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
            if ((c.history || []).some((h: any) => invEntryRe.test(String(h?.description || '')) && Number(h?.amount) < 0)) {
              console.warn(`addInvoice: حركة الفاتورة ${id} موجودة بالفعل في كشف العميل، اتمنع التكرار`);
              logOp('update', `منع تكرار حركة فاتورة ${id} في كشف العميل ${invoiceData.customerName}`, ['الحركة كانت موجودة بالفعل في الكشف على السيرفر، فمتضافتش تاني ورصيد العميل ما اتغيّرش'], id);
              return;
            }
            const updatedHistory = [...(c.history || []), ...historyEntries];
            await updateDoc(customerRef, cleanDoc({ balance: newCustomerBalance, history: updatedHistory }));
          } else {
            await setDoc(customerRef, cleanDoc({
              code: invoiceData.customerCode,
              name: invoiceData.customerName,
              branchId,
              area,
              balance: newCustomerBalance,
              history: historyEntries
            }));
          }
        };
        const treasuryTask = async () => {
          if (treasuryTx) {
            let lastErr: any = null;
            for (let k = 0; k < 3; k++) { try { await setDoc(doc(db, 'treasury', treasuryTx.id), cleanDoc(treasuryTx)); lastErr = null; break; } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 500 * (k + 1))); } }
            if (lastErr) throw lastErr;
          }
        };
        // نفس الصنف لو اتكرر في الفاتورة بنجمّع كمياته في تحديث واحد (عشان تحديثين متزامنين مايمسحوش بعض)
        const qtyByCode = new Map<string, number>();
        for (const item of invoiceData.items) {
          qtyByCode.set(item.itemCode, (qtyByCode.get(item.itemCode) || 0) + Number(item.quantity || 0));
        }
        const productTask = async (code: string, qty: number) => {
          const pRef = doc(db, 'products', code);
          const pSnap = await getDoc(pRef);
          if (pSnap.exists()) {
            const p = pSnap.data() as Product;
            const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
            const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
            const newMarg = branchId === 'MARG' ? oldMarg - qty : oldMarg;
            const newNozha = branchId === 'NOZHA' ? oldNozha - qty : oldNozha;
            await updateDoc(pRef, {
              quantityMarg: newMarg,
              quantityNozha: newNozha,
              quantity: newMarg + newNozha
            });
          }
        };
        const results = await Promise.allSettled([
          customerTask(),
          treasuryTask(),
          ...Array.from(qtyByCode.entries()).map(([code, qty]) => productTask(code, qty))
        ]);
        const failed = results.find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
        if (failed) throw failed.reason;
        console.log(`[perf] حفظ فاتورة ${id} كامل: ${Date.now() - perfT0}ms (${qtyByCode.size} صنف)`);
          } catch (e) { handleFirebaseError(e); }
          finally { pendingInvoiceWrites.current = Math.max(0, pendingInvoiceWrites.current - 1); }
        })();
      } catch (e) { handleFirebaseError(e); }
    }
  };

  // لما مبلغ المدفوع في الفاتورة بيتغيّر عند التعديل، حركة "دفعة" بتاعة نفس الفاتورة في كشف العميل لازم تتغيّر معاه
  // (وإلا الكشف بيعرض الدفعة القديمة كحركة مستقلة ويطلع فرق بين رصيد القائمة ورصيد الكشف).
  const syncInvoicePaymentEntry = (history: CustomerHistory[], invoiceId: string, oldPaid: number, newPaid: number, newDate: string): CustomerHistory[] => {
    if (Math.abs(oldPaid - newPaid) < 0.01) return history;
    const out = [...history];
    const isCollection = (x: any) => /^(cust_pay_|trans_)/.test(String(x?.id || '')) || /^(T_COL_|TR\d)/.test(String(x?.paymentId || ''));
    const saleIdx = out.findIndex(h => h.description.includes(`#${invoiceId}`) && h.description.includes('فاتورة بيع') && !h.description.includes('دفعة') && !h.description.includes('إلغاء') && !h.description.includes('تعديل فاتورة'));
    if (oldPaid > 0.009) {
      const cand = (j: number) => j >= 0 && j < out.length && j !== saleIdx && !isCollection(out[j]) && Number(out[j].amount) > 0 && Math.abs(Number(out[j].amount) - oldPaid) < 0.01 && !out[j].description.includes('فاتورة بيع');
      let payIdx = -1;
      if (saleIdx >= 0 && cand(saleIdx + 1) && (out[saleIdx + 1].description.includes('دفعة') || out[saleIdx + 1].description.includes(invoiceId))) payIdx = saleIdx + 1;
      if (payIdx < 0) payIdx = out.findIndex((h, j) => cand(j) && h.description.includes(`#${invoiceId}`));
      if (payIdx < 0) return history; // مش لاقيها بوضوح: منغيّرش حاجة (الأمان أولاً)
      if (newPaid > 0.009) out[payIdx] = { ...out[payIdx], amount: newPaid, date: newDate };
      else out.splice(payIdx, 1);
      return out;
    }
    if (newPaid > 0.009) {
      out.splice(saleIdx >= 0 ? saleIdx + 1 : out.length, 0, { date: newDate, description: 'دفعة', amount: newPaid });
    }
    return out;
  };

  const updateInvoice = async (oldInvoice: SalesInvoice, newInvoiceData: SalesInvoice) => {
    if ((oldInvoice as any).archivedAt || invoices.find(i => i.id === oldInvoice.id)?.archivedAt) {
      alert('الفاتورة دي مُرحّلة مع كشف قديم للعميل، فمينفعش تتعدّل. لو محتاج تعدلها ألغِ ترحيل كشف العميل الأول.');
      return;
    }
    {
      const oldD = Number(oldInvoice.discount || 0);
      const newD = Number(newInvoiceData.discount || 0);
      if (Math.abs(oldD - newD) > 0.001 && !canFeature(currentUser, 'invoiceDiscount')) { alert('ليس لديك صلاحية تعديل الخصم على الفواتير.'); return; }
      if (newD > 0) {
        const sub = Math.round(newInvoiceData.items.reduce((a, it) => a + it.quantity * it.price, 0) * 100) / 100;
        if (newD > sub) { alert('قيمة الخصم أكبر من إجمالي الأصناف.'); return; }
        newInvoiceData = { ...newInvoiceData, discount: Math.round(newD * 100) / 100, total: Math.round((sub - newD) * 100) / 100 };
      } else {
        const { discount: _d, discountPct: _p, ...rest } = newInvoiceData as any;
        newInvoiceData = rest;
      }
    }
    const oldPaid = Number(oldInvoice.paidAmount || 0);
    const newPaid = Number(newInvoiceData.paidAmount || 0);
    // خزنة الدفعة بعد التعديل: المختارة، وإلا نفس خزنة الدفعة الحالية (فواتير قديمة فاضلة في الرئيسية)، وإلا الافتراضي
    const editBox: TreasuryBox = (() => {
      const nb: BranchId = newInvoiceData.branchId || 'MARG';
      const o0 = treasury.filter(t => t.invoiceNumber === oldInvoice.id && !isColTx(t))[0];
      const sc = getUserScope(currentUser);
      let b: TreasuryBox = (newInvoiceData as any).payBox || ((newInvoiceData as any).paySub ? 'WS' : (o0 && (oldInvoice.branchId || 'MARG') === nb ? boxOfTx(o0) : defaultBox(nb, customerKind(customers.find(c => c.code === newInvoiceData.customerCode)))));
      if (sc.restricted) { if (sc.branch === 'NOZHA') b = 'NOZHA'; else if (b === 'NOZHA') b = 'MG'; }
      return b;
    })();
    {
      // الدفعة بتفضل في يومها: لو الفاتورة عدّى عليها يوم عمل، تعديل الدفع (مبلغ/طريقة/فرع) بيتم بتحصيل مش من تعديل الفاتورة
      const ownTx = treasury.filter(t => t.invoiceNumber === oldInvoice.id && !isColTx(t));
      const payDay = ownTx.length ? businessKey(ownTx[0]) : businessKey(oldInvoice);
      const payChanged = Math.abs(oldPaid - newPaid) > 0.005
        || (newPaid > 0 && (oldInvoice.paymentMethod || 'CASH') !== (newInvoiceData.paymentMethod || 'CASH'))
        || (newPaid > 0 && (oldInvoice.branchId || 'MARG') !== (newInvoiceData.branchId || 'MARG'))
        || (newPaid > 0 && !!ownTx.length && boxOfTx(ownTx[0]) !== editBox);
      if (payChanged && payDay && payDay !== currentBusinessDay() && !bypassPayDayLock.current) {
        throw new Error('الفاتورة دي عدّى عليها يوم عمل، فمينفعش تعدّل الدفع (المبلغ أو الطريقة أو الفرع) من هنا عشان الدفعة تفضل في يومها والخزنة متتلخبطش. سجّل الفرق من صفحة «التحصيل»، وتقدر تعدّل الكميات عادي والدفعة هتفضل زي ما هي.');
      }
    }
    const oldRemaining = oldInvoice.total - oldPaid;
    const newRemaining = newInvoiceData.total - newPaid;
    // If old remaining debt was 1000 and new remaining debt is 800, customer balance increases by +200.
    const debtDifference = oldRemaining - newRemaining; 
    logOp('update', `تعديل فاتورة بيع ${oldInvoice.id} - العميل ${oldInvoice.customerName}`, [
      `العميل: ${oldInvoice.customerName} (${oldInvoice.customerCode})`,
      ...opChange('الخصم', Number(oldInvoice.discount || 0), Number(newInvoiceData.discount || 0), true),
      ...opChange('الإجمالي', oldInvoice.total, newInvoiceData.total, true),
      ...opChange('المدفوع', oldPaid, newPaid, true),
      ...opChange('المتبقي', oldRemaining, newRemaining, true),
      ...opChange('حساب الدفع', opPm(oldInvoice.paymentMethod), opPm(newInvoiceData.paymentMethod)),
      ...opChange('التاريخ', oldInvoice.date, newInvoiceData.date),
      ...opChange('الفرع', opBranch(oldInvoice.branchId), opBranch(newInvoiceData.branchId)),
      ...opItemDiff(oldInvoice.items, newInvoiceData.items),
      ...(debtDifference !== 0 ? [`أثر التعديل على حساب العميل: ${debtDifference > 0 ? 'مديونيته قلّت' : 'مديونيته زادت'} بمقدار ${opMoney(Math.abs(debtDifference))}`] : [])
    ], oldInvoice.id);

    // Calculate customer currentBalance snapshot for updated invoice
    const finalNewInvoice: SalesInvoice = {
      ...newInvoiceData,
      paidAmount: newPaid,
      remainingAmount: newRemaining,
      currentBalance: oldInvoice.previousBalance - newRemaining,
      ...(newPaid > 0 && newInvoiceData.paymentMethod ? { paymentMethod: newInvoiceData.paymentMethod } : {})
    };
    if (newPaid === 0) {
      delete (finalNewInvoice as any).paymentMethod;
    }

    // Immediate Optimistic State Update
    setInvoices(prev => prev.map(inv => inv.id === oldInvoice.id ? finalNewInvoice : inv));
    setCustomers(prev => prev.map(c => {
      if (c.code === oldInvoice.customerCode) {
        const cleanHistory = (c.history || []).filter(h => 
          !h.description.includes(`تعديل فاتورة #${oldInvoice.id}`) &&
          !h.description.includes(`تعديل فاتورة #${newInvoiceData.id}`)
        );
        const invPattern = `#${oldInvoice.id}`;
        const hasExisting = cleanHistory.some(h => h.description.includes(invPattern) && h.description.includes('فاتورة بيع'));
        const newDesc = newPaid === 0 
          ? `فاتورة بيع #${newInvoiceData.id} (آجل بالكامل)` 
          : `فاتورة بيع #${newInvoiceData.id} (إجمالي ${newInvoiceData.total.toLocaleString()})`;

        let updatedHistory;
        if (hasExisting) {
          updatedHistory = cleanHistory.map(h => {
            if (h.description.includes(invPattern) && h.description.includes('فاتورة بيع')) {
              return {
                ...h,
                date: newInvoiceData.date,
                description: newDesc,
                amount: -newInvoiceData.total
              };
            }
            return h;
          });
        } else {
          updatedHistory = [...cleanHistory, {
            date: newInvoiceData.date,
            description: newDesc,
            amount: -newInvoiceData.total
          }];
        }

        updatedHistory = syncInvoicePaymentEntry(updatedHistory, oldInvoice.id, oldPaid, newPaid, newInvoiceData.date);
        return {
          ...c,
          balance: c.balance + debtDifference,
          history: updatedHistory
        };
      }
      return c;
    }));

    const oldBranch: BranchId = oldInvoice.branchId || 'MARG';
    const newBranch: BranchId = newInvoiceData.branchId || 'MARG';

    // لو المبلغ المدفوع وطريقته والفرع ما اتغيروش: حركة الخزنة تفضل مكانها بوقتها ورقمها من غير أي مسح أو إعادة تسجيل (تعديل الكميات بس)
    const payUnchanged = newPaid > 0 && Math.abs(oldPaid - newPaid) < 0.005
      && (oldInvoice.paymentMethod || 'CASH') === (newInvoiceData.paymentMethod || 'CASH') && oldBranch === newBranch
      && (() => { const o = treasury.find(t => t.invoiceNumber === oldInvoice.id && !isColTx(t)); return !o || boxOfTx(o) === editBox; })();
    const keepDesc = newPaid >= newInvoiceData.total
      ? `تحصيل كلي فاتورة بيع #${oldInvoice.id} - العميل (${newInvoiceData.customerName}) [معدلة]`
      : `تحصيل دفعة من فاتورة بيع #${oldInvoice.id} - العميل (${newInvoiceData.customerName}) [معدلة - متبقي: ${newRemaining.toLocaleString()}]`;
    const ownTxLocal = treasury.filter(t => t.invoiceNumber === oldInvoice.id && !isColTx(t));
    const keepLocal = payUnchanged && ownTxLocal.length >= 1;
    const keepId = keepLocal ? [...ownTxLocal].sort((x, y) => String(x.id).localeCompare(String(y.id)))[0].id : '';

    setTreasury(prev => {
      if (keepLocal) {
        return prev.filter(t => t.invoiceNumber !== oldInvoice.id || isColTx(t) || t.id === keepId)
          .map(t => (t.id === keepId ? { ...t, description: keepDesc } : t));
      }
      const withoutOld = prev.filter(t => t.invoiceNumber !== oldInvoice.id || isColTx(t));
      if (newPaid > 0) {
        const tId = `T_INV_${oldInvoice.id}_${Date.now()}`;
        const desc = newPaid >= newInvoiceData.total
          ? `تحصيل كلي فاتورة بيع #${oldInvoice.id} - العميل (${newInvoiceData.customerName}) [معدلة]`
          : `تحصيل دفعة من فاتورة بيع #${oldInvoice.id} - العميل (${newInvoiceData.customerName}) [معدلة - متبقي: ${newRemaining.toLocaleString()}]`;

        const newTx: TreasuryTransaction = {
          id: tId,
          createdAt: new Date().toISOString(),
          timestamp: Date.now(),
          invoiceNumber: oldInvoice.id,
          ...boxFields(editBox, newBranch),
          date: newInvoiceData.date,
          credit: newPaid,
          debit: 0,
          balance: 0,
          paymentMethod: newInvoiceData.paymentMethod || 'CASH',
          description: desc
        };
        return [...withoutOld, newTx];
      }
      return withoutOld;
    });

    setProducts(prev => {
      let tempProducts = [...prev];
      oldInvoice.items.forEach(item => {
        const idx = tempProducts.findIndex(p => p.code === item.itemCode);
        if (idx >= 0) {
          const prod = tempProducts[idx];
          const oldMarg = prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity;
          const oldNozha = prod.quantityNozha !== undefined ? prod.quantityNozha : 0;
          const newMarg = oldBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
          const newNozha = oldBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
          tempProducts[idx] = { ...prod, quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha };
        }
      });
      newInvoiceData.items.forEach(item => {
        const idx = tempProducts.findIndex(p => p.code === item.itemCode);
        if (idx >= 0) {
          const prod = tempProducts[idx];
          const oldMarg = prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity;
          const oldNozha = prod.quantityNozha !== undefined ? prod.quantityNozha : 0;
          const newMarg = newBranch === 'MARG' ? oldMarg - item.quantity : oldMarg;
          const newNozha = newBranch === 'NOZHA' ? oldNozha - item.quantity : oldNozha;
          tempProducts[idx] = { ...prod, quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha };
        }
      });
      return tempProducts;
    });
    
    if (isOnline) {
      try {
        await setDoc(doc(db, 'invoices', oldInvoice.id), cleanDoc(finalNewInvoice));

        const customerRef = doc(db, 'customers', oldInvoice.customerCode);
        const customerSnap = await getDoc(customerRef);
        if (customerSnap.exists()) {
          const c = customerSnap.data() as Customer;
          const newBalance = c.balance + debtDifference;
          
          const cleanHistory = (c.history || []).filter(h => 
            !h.description.includes(`تعديل فاتورة #${oldInvoice.id}`) &&
            !h.description.includes(`تعديل فاتورة #${newInvoiceData.id}`)
          );
          const invPattern = `#${oldInvoice.id}`;
          const hasExisting = cleanHistory.some(h => h.description.includes(invPattern) && h.description.includes('فاتورة بيع'));
          const newDesc = newPaid === 0 
            ? `فاتورة بيع #${newInvoiceData.id} (آجل بالكامل)` 
            : `فاتورة بيع #${newInvoiceData.id} (إجمالي ${newInvoiceData.total.toLocaleString()})`;

          let updatedHistory;
          if (hasExisting) {
            updatedHistory = cleanHistory.map(h => {
              if (h.description.includes(invPattern) && h.description.includes('فاتورة بيع')) {
                return {
                  ...h,
                  date: newInvoiceData.date,
                  description: newDesc,
                  amount: -newInvoiceData.total
                };
              }
              return h;
            });
          } else {
            updatedHistory = [...cleanHistory, {
              date: newInvoiceData.date,
              description: newDesc,
              amount: -newInvoiceData.total
            }];
          }

          updatedHistory = syncInvoicePaymentEntry(updatedHistory, oldInvoice.id, oldPaid, newPaid, newInvoiceData.date);
          await updateDoc(customerRef, cleanDoc({ balance: newBalance, history: updatedHistory }));
        }

        // Handle Treasury Update/Reconciliation
        // نقرأ من السيرفر مباشرة (مش من الكاش) عشان نلاقي كل حركات الفاتورة حتى لو اتسجلت من جهاز تاني قبل شوية
        const invTxQuery = query(collection(db, 'treasury'), where('invoiceNumber', '==', oldInvoice.id));
        let oldTxDocs: any[];
        try { oldTxDocs = (await fsGetDocsFromServer(invTxQuery)).docs.filter(d => !isColTx({ id: d.id, ...(d.data() as any) })); }
        catch {
          const qTreasury = query(collection(db, 'treasury'));
          const snap = await getTreasurySnap(qTreasury);
          oldTxDocs = snap.docs.filter(d => (d.data() as TreasuryTransaction).invoiceNumber === oldInvoice.id && !isColTx({ id: d.id, ...(d.data() as any) }));
        }
        
        // الدفعة ما اتغيرتش: نسيب أقدم حركة مكانها (نحدّث البيان بس) ونمسح أي تكرار، ومن غير ما نسجّل حاجة جديدة
        let keptOnServer = false;
        if (payUnchanged && oldTxDocs.length >= 1) {
          const sorted = [...oldTxDocs].sort((x: any, y: any) => String(x.id).localeCompare(String(y.id)));
          try { await updateDoc(sorted[0].ref, { description: keepDesc }); keptOnServer = true; } catch { keptOnServer = false; }
          if (keptOnServer) { for (const extra of sorted.slice(1)) await deleteDoc(extra.ref); }
        }

        // Delete old treasury docs for this invoice
        if (!keptOnServer) for (const tDoc of oldTxDocs) {
          await deleteDoc(tDoc.ref);
        }

        // If new invoice has payment, add new treasury doc
        if (newPaid > 0 && !keptOnServer) {
          const tId = `T_INV_${oldInvoice.id}_${Date.now()}`;
          const desc = newPaid >= newInvoiceData.total
            ? `تحصيل كلي فاتورة بيع #${oldInvoice.id} - العميل (${newInvoiceData.customerName}) [معدلة]`
            : `تحصيل دفعة من فاتورة بيع #${oldInvoice.id} - العميل (${newInvoiceData.customerName}) [معدلة - متبقي: ${newRemaining.toLocaleString()}]`;

          const newTx: TreasuryTransaction = {
            id: tId,
            invoiceNumber: oldInvoice.id,
            ...boxFields(editBox, newBranch),
            date: newInvoiceData.date,
            credit: newPaid,
            debit: 0,
            balance: 0,
            paymentMethod: newInvoiceData.paymentMethod || 'CASH',
            description: desc
          };
          await setDoc(doc(db, 'treasury', tId), cleanDoc(newTx));
          // فحص تاني بعد الكتابة: لو جهاز تاني كتب حركة لنفس الفاتورة في نفس اللحظة نمسح الزيادة ونسيب الحركة دي بس
          try {
            const again = await fsGetDocsFromServer(invTxQuery);
            for (const d of again.docs) {
              if (d.id !== tId && !isColTx({ id: d.id, ...(d.data() as any) })) await deleteDoc(d.ref);
            }
          } catch { /* لو السيرفر مش متاح نكمل — زرار فحص الحركات المكررة في الخزنة بيصلّحها */ }
        }

        // Adjust Inventory
        for (const item of oldInvoice.items) {
          const pRef = doc(db, 'products', item.itemCode);
          const pSnap = await getDoc(pRef);
          if (pSnap.exists()) {
            const p = pSnap.data() as Product;
            const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
            const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
            const newMarg = oldBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
            const newNozha = oldBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
            await updateDoc(pRef, { quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha });
          }
        }
        for (const item of newInvoiceData.items) {
          const pRef = doc(db, 'products', item.itemCode);
          const pSnap = await getDoc(pRef);
          if (pSnap.exists()) {
            const p = pSnap.data() as Product;
            const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
            const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
            const newMarg = newBranch === 'MARG' ? oldMarg - item.quantity : oldMarg;
            const newNozha = newBranch === 'NOZHA' ? oldNozha - item.quantity : oldNozha;
            await updateDoc(pRef, { quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha });
          }
        }

      } catch (e) { handleFirebaseError(e); }
    }
  };

  // اعتماد فواتير بعد مراجعتها (تسجل من راجع ومتى)
  const markInvoicesReviewed = async (ids: string[]) => {
    const reviewedBy = String(currentUser?.fullName || currentUser?.username || '');
    const reviewedAt = new Date().toISOString();
    const set = new Set(ids);
    logOp('update', `اعتماد ومراجعة ${ids.length} فاتورة بيع`, ids.map(i => `الفاتورة: ${i}`), ids.join(','));
    setInvoices(prev => prev.map(inv => set.has(inv.id) ? { ...inv, reviewStatus: 'REVIEWED' as const, reviewedBy, reviewedAt } : inv));
    for (const id of ids) {
      try {
        await updateDoc(doc(db, 'invoices', id), { reviewStatus: 'REVIEWED', reviewedBy, reviewedAt });
      } catch (e) { console.error('review mark failed', id, e); }
    }
  };

  // اعتماد فواتير مشتريات بعد مراجعتها
  const markPurchasesReviewed = async (ids: string[]) => {
    const reviewedBy = String(currentUser?.fullName || currentUser?.username || '');
    const reviewedAt = new Date().toISOString();
    const set = new Set(ids);
    logOp('update', `اعتماد ومراجعة ${ids.length} فاتورة مشتريات`, ids.map(i => `الفاتورة: ${i}`), ids.join(','));
    setPurchases(prev => prev.map(p => set.has(p.id) ? { ...p, reviewStatus: 'REVIEWED' as const, reviewedBy, reviewedAt } : p));
    for (const id of ids) {
      try {
        await updateDoc(doc(db, 'purchases', id), { reviewStatus: 'REVIEWED', reviewedBy, reviewedAt });
      } catch (e) { console.error('purchase review mark failed', id, e); }
    }
  };

  // اعتماد تحويلات بعد مراجعتها (التحويل المزدوج عميل ← مورد بيتعتمد بالجزئين مع بعض)
  const markTransfersReviewed = async (ids: string[]) => {
    const reviewedBy = String(currentUser?.fullName || currentUser?.username || '');
    const reviewedAt = new Date().toISOString();
    const base = new Set(ids);
    const groups = new Set(treasury.filter(t => base.has(t.id) && t.groupId).map(t => t.groupId));
    const all = treasury.filter(t => base.has(t.id) || (t.groupId && groups.has(t.groupId))).map(t => t.id);
    const set = new Set(all);
    logOp('update', `اعتماد ومراجعة ${all.length} حركة تحويل`, treasury.filter(t => set.has(t.id)).slice(0, 15).map(t => `${t.date} - ${t.description} - ${opMoney(t.amount || t.debit || t.credit)}`), all.join(','));
    setTreasury(prev => prev.map(t => set.has(t.id) ? { ...t, reviewStatus: 'REVIEWED' as const, reviewedBy, reviewedAt } : t));
    for (const id of all) {
      try {
        await updateDoc(doc(db, 'treasury', id), { reviewStatus: 'REVIEWED', reviewedBy, reviewedAt });
      } catch (e) { console.error('transfer review mark failed', id, e); }
    }
  };

  // حذف دفعة جوه فاتورة بس (الفاتورة تفضل): بيرجّع الفاتورة آجل، بيشيل حركة الخزنة، بيضبط حساب العميل وسجل الفواتير
  const deleteInvoicePayment = async (id: string) => {
    const cleanId = String(id || '').replace(/^#/, '').trim();
    const inv = invoices.find(i => String(i.id).trim().replace(/^#/, '').toLowerCase() === cleanId.toLowerCase() && !i.isDeleted);
    if (!inv) throw new Error('الفاتورة مش موجودة.');
    const paid = Number(inv.paidAmount || 0);
    if (!(paid > 0)) throw new Error('الفاتورة دي مفيهاش دفعة.');
    const total = Number(inv.total || 0);
    const next: SalesInvoice = {
      ...inv,
      paidAmount: 0,
      remainingAmount: total,
      paymentMethod: undefined as any,
      currentBalance: Number(inv.previousBalance || 0) - total
    };
    delete (next as any).paymentMethod; delete (next as any).payBox; delete (next as any).paySub;
    logOp('delete', `حذف دفعة من فاتورة بيع ${inv.id} - العميل ${inv.customerName}`, [
      `المبلغ المحذوف: ${opMoney(paid)} (${opPm(inv.paymentMethod || 'CASH')})`,
      `الفاتورة فضلت وبقت آجل بالكامل: ${opMoney(total)}`,
      'الدفعة اتشالت من الخزنة وحساب العميل'
    ], inv.id);
    bypassPayDayLock.current = true;
    try { await updateInvoice(inv, next); } finally { bypassPayDayLock.current = false; }
  };

  const deleteInvoice = async (id: string) => {
    const cleanId = String(id || '').replace(/^#/, '').trim();
    if (!cleanId) return;

    const inv = invoices.find(i => 
      String(i.id).trim().replace(/^#/, '').toLowerCase() === cleanId.toLowerCase() || 
      String((i as any).invoiceNumber || '').trim().replace(/^#/, '').toLowerCase() === cleanId.toLowerCase()
    );

    const invBranch: BranchId = inv?.branchId || 'MARG';
    const now = new Date().toISOString();
    const invPaid = Math.max(0, Number(inv?.paidAmount || 0));
    logOp('delete', `حذف فاتورة بيع ${cleanId}${inv ? ` - العميل ${inv.customerName}` : ''}`, inv ? [
      `العميل: ${inv.customerName} (${inv.customerCode})`,
      `الإجمالي: ${opMoney(inv.total)}`,
      `المدفوع: ${opMoney(invPaid)}`,
      `المتبقي اللي اتشال من حساب العميل: ${opMoney(Number(inv.total || 0) - invPaid)}`,
      ...(invPaid > 0 ? [`المبلغ المدفوع اتشال من الخزنة: ${opMoney(invPaid)} (${opPm(inv.paymentMethod || 'CASH')})`] : []),
      `التاريخ: ${inv.date}`,
      ...opItemLines(inv.items)
    ] : ['الفاتورة غير موجودة في البيانات المحلية'], cleanId);
    if (inv) {
      // نسخة كاملة من الفاتورة في سلة المهملات عشان تتسترجع بكل تفاصيلها
      saveLedgerTrash({ kind: 'INVOICE', entityCode: inv.customerCode, entityName: inv.customerName, description: `فاتورة بيع ${inv.id}`, amount: Number(inv.total) || 0, date: inv.date, removedHistory: [], removedManual: [], invoice: JSON.parse(JSON.stringify(inv)) });
    }

    // Determine target customer
    const custCode = inv?.customerCode || customers.find(c => 
      (c.history || []).some(h => 
        h.invoiceId === cleanId ||
        h.invoiceNo === cleanId ||
        (h.description && (h.description.includes(`#${cleanId}`) || h.description.includes(cleanId))) ||
        (h.rawDescription && (h.rawDescription.includes(`#${cleanId}`) || h.rawDescription.includes(cleanId)))
      )
    )?.code;

    // Pure helper to purge all movements belonging to this invoice from a customer's history
    const purgeCustomerHistory = (history: CustomerHistory[] = []) => {
      const indicesToRemove = new Set<number>();
      
      // 1. Mark all entries explicitly referencing this invoice (sale, edit, previous cancellation, payment)
      for (let i = 0; i < history.length; i++) {
        const h = history[i];
        const desc = h.description || '';
        const rawDesc = h.rawDescription || '';
        const isTargetInvoice = 
          h.invoiceId === cleanId ||
          h.invoiceNo === cleanId ||
          desc.includes(`#${cleanId}`) || 
          desc.includes(` #${cleanId}`) ||
          rawDesc.includes(`#${cleanId}`) ||
          (cleanId.length >= 3 && (desc.includes(cleanId) || rawDesc.includes(cleanId)) && (desc.includes('فاتورة') || desc.includes('سداد') || desc.includes('دفعة') || desc.includes('إلغاء') || desc.includes('تعديل')));

        if (isTargetInvoice) {
          indicesToRemove.add(i);

          // If this invoice had a paid amount, check if the immediate next entry is its paired payment
          if (invPaid > 0 && i + 1 < history.length && !indicesToRemove.has(i + 1)) {
            const next = history[i + 1];
            const nextAmt = Number(next.amount) || 0;
            if (
              nextAmt > 0 && 
              Math.abs(nextAmt - invPaid) < 0.01 && 
              (next.description.includes('دفعة') || next.description.includes('سداد') || !next.description.includes('فاتورة بيع'))
            ) {
              indicesToRemove.add(i + 1);
            }
          }
        }
      }

      // 2. If invoice had a payment that wasn't immediately following, find by date, amount & 'دفعة'
      if (invPaid > 0) {
        let paymentRemoved = false;
        for (const idx of indicesToRemove) {
          if (history[idx] && Number(history[idx].amount) > 0 && Math.abs(Number(history[idx].amount) - invPaid) < 0.01) {
            paymentRemoved = true;
            break;
          }
        }

        if (!paymentRemoved) {
          for (let i = 0; i < history.length; i++) {
            if (indicesToRemove.has(i)) continue;
            const h = history[i];
            const hAmt = Number(h.amount) || 0;
            if (
              hAmt > 0 && 
              Math.abs(hAmt - invPaid) < 0.01 &&
              (h.date === inv?.date || !inv?.date) &&
              (h.description.includes('دفعة') || h.description.includes('سداد') || h.description.includes(cleanId))
            ) {
              indicesToRemove.add(i);
              break;
            }
          }
        }
      }

      // 3. Also purge any legacy "إلغاء فاتورة" or compensation entries referencing this invoice id
      for (let i = 0; i < history.length; i++) {
        const desc = history[i].description || '';
        if (desc.includes('إلغاء فاتورة') && desc.includes(cleanId)) {
          indicesToRemove.add(i);
        }
      }

      const cleanedHistory = history.filter((_, idx) => !indicesToRemove.has(idx));

      // Calculate fresh customer balance:
      // الرصيد = مجموع الحركات الصافية (دائن موجب - مدين سالب)
      let freshBalance = 0;
      for (const h of cleanedHistory) {
        freshBalance += Number(h.amount) || 0;
      }

      freshBalance = Math.round(freshBalance * 100) / 100;
      if (Object.is(freshBalance, -0) || Math.abs(freshBalance) < 0.0001) freshBalance = 0;

      return { cleanedHistory, freshBalance };
    };

    // 1. Immediate Optimistic State Updates
    // Remove invoice completely from active invoices list
    setInvoices(prev => prev.filter(i => String(i.id).trim().replace(/^#/, '').toLowerCase() !== cleanId.toLowerCase()));

    // Update Customer in state: full hard delete from ledger with immediate balance update
    if (custCode) {
      setCustomers(prev => prev.map(c => {
        if (c.code === custCode) {
          const { cleanedHistory, freshBalance } = purgeCustomerHistory(c.history || []);
          return {
            ...c,
            balance: freshBalance,
            currentBalance: freshBalance,
            history: cleanedHistory
          };
        }
        return c;
      }));
    }

    // Update Treasury in state: remove deposit transaction linked to this invoice
    setTreasury(prev => prev.filter(t => 
      t.invoiceNumber !== cleanId && 
      t.invoiceNumber !== `#${cleanId}` &&
      !t.id.includes(cleanId) && 
      !(t.description && t.description.includes(cleanId))
    ));

    // Update Inventory in state: return sold item quantities back to stock
    if (inv && inv.items && inv.items.length > 0) {
      setProducts(prev => {
        let temp = [...prev];
        inv.items.forEach(item => {
          const idx = temp.findIndex(p => p.code === item.itemCode);
          if (idx >= 0) {
            const prod = temp[idx];
            const oldMarg = prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity;
            const oldNozha = prod.quantityNozha !== undefined ? prod.quantityNozha : 0;
            const newMarg = invBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
            const newNozha = invBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
            temp[idx] = { ...prod, quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha };
          }
        });
        return temp;
      });
    }

    // 2. Firebase Persistence
    if (isOnline) {
      try {
        await deleteDoc(doc(db, 'invoices', inv ? inv.id : cleanId)).catch(async () => {
          await deleteDoc(doc(db, 'invoices', cleanId)).catch(() => {});
        });

        // Update Customer in Firestore with purged history and recalculated balance
        if (custCode) {
          const customerRef = doc(db, 'customers', custCode);
          const customerSnap = await getDoc(customerRef);
          if (customerSnap.exists()) {
            const cData = customerSnap.data() as Customer;
            const { cleanedHistory: fsHistory, freshBalance: fsBalance } = purgeCustomerHistory(cData.history || []);
            await updateDoc(customerRef, cleanDoc({
              balance: fsBalance,
              currentBalance: fsBalance,
              history: fsHistory
            }));
          }
        }

        // Delete linked Treasury transactions in Firestore
        const qTreasury = query(collection(db, 'treasury'));
        const snap = await getTreasurySnap(qTreasury);
        const linkedDocs = snap.docs.filter(d => {
          const data = d.data() as TreasuryTransaction;
          return (
            data.invoiceNumber === cleanId || 
            data.invoiceNumber === `#${cleanId}` ||
            d.id.includes(cleanId) || 
            (data.description && data.description.includes(cleanId))
          );
        });
        for (const d of linkedDocs) {
          await deleteDoc(d.ref);
        }

        // Restore Inventory items in Firestore
        if (inv && inv.items) {
          for (const item of inv.items) {
            const pRef = doc(db, 'products', item.itemCode);
            const pSnap = await getDoc(pRef);
            if (pSnap.exists()) {
              const p = pSnap.data() as Product;
              const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
              const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
              const newMarg = invBranch === 'MARG' ? oldMarg + item.quantity : oldMarg;
              const newNozha = invBranch === 'NOZHA' ? oldNozha + item.quantity : oldNozha;
              await updateDoc(pRef, { quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha });
            }
          }
        }
      } catch (e) {
        handleFirebaseError(e);
      }
    }
  };

  const restoreEntity = async (type: 'customer' | 'supplier' | 'invoice' | 'purchase', id: string): Promise<{ success: boolean; message?: string }> => {
    const cleanId = (id || '').trim();
    if (!cleanId) return { success: false, message: 'المعرف غير صالح.' };
    logOp('update', `استرجاع من سلة المهملات: ${type === 'customer' ? 'عميل' : type === 'supplier' ? 'مورد' : type === 'invoice' ? 'فاتورة بيع' : 'فاتورة مشتريات'} ${cleanId}`, [`النوع: ${type === 'customer' ? 'عميل' : type === 'supplier' ? 'مورد' : type === 'invoice' ? 'فاتورة بيع' : 'فاتورة مشتريات'}`, `الكود / الرقم: ${cleanId}`], cleanId);

    try {
      if (type === 'customer') {
        setCustomers(prev => prev.map(c => (c.code || '').trim().toLowerCase() === cleanId.toLowerCase() ? { ...c, isDeleted: false, deletedAt: undefined } : c));
        if (isOnline) {
          await setDoc(doc(db, 'customers', cleanId), cleanDoc({ isDeleted: false, deletedAt: '' }), { merge: true });
        }
        return { success: true };
      } else if (type === 'supplier') {
        setSuppliers(prev => prev.map(s => (s.code || '').trim().toLowerCase() === cleanId.toLowerCase() ? { ...s, isDeleted: false, deletedAt: undefined } : s));
        if (isOnline) {
          await setDoc(doc(db, 'suppliers', cleanId), cleanDoc({ isDeleted: false, deletedAt: '' }), { merge: true });
        }
        return { success: true };
      } else if (type === 'purchase') {
        const pu = purchases.find(p => p.id === cleanId);
        if (!pu) return { success: false, message: 'الفاتورة غير موجودة.' };
        const sup = suppliers.find(s => (s.code || '').trim().toLowerCase() === String(pu.supplierCode || '').trim().toLowerCase());
        if (!sup || sup.isDeleted) return { success: false, message: 'المورد الخاص بالفاتورة محذوف. استرجع المورد أولاً ثم استرجع الفاتورة.' };
        // نعيد تسجيل الفاتورة بنفس البيانات: بترجّع حركات المورد والخزنة والمخزن زي ما كانت
        const { isDeleted, deletedAt, previousBalance, currentBalance, ...base } = pu as any;
        await quietOps(async () => {
          await addPurchase({ ...base, createdAt: new Date().toISOString() });
        });
        const keep: any = { createdBy: pu.createdBy, createdByName: pu.createdByName, reviewStatus: pu.reviewStatus, reviewedBy: pu.reviewedBy, reviewedAt: pu.reviewedAt };
        Object.keys(keep).forEach(k => keep[k] === undefined && delete keep[k]);
        if (Object.keys(keep).length) {
          setPurchases(prev => prev.map(p => p.id === cleanId ? { ...p, ...keep } : p));
          if (isOnline) { try { await setDoc(doc(db, 'purchases', cleanId), cleanDoc(keep), { merge: true }); } catch { /* ignore */ } }
        }
        return { success: true };
      } else if (type === 'invoice') {
        const inv = invoices.find(i => i.id === cleanId);
        if (!inv) return { success: false, message: 'الفاتورة غير موجودة.' };

        const remainingDebt = inv.remainingAmount !== undefined ? inv.remainingAmount : (inv.total - (inv.paidAmount || 0));
        const invBranch: BranchId = inv.branchId || 'MARG';

        // Restore invoice state
        setInvoices(prev => prev.map(i => i.id === cleanId ? { ...i, isDeleted: false, deletedAt: undefined } : i));

        // Re-apply Customer Balance (subtract debt from customer balance)
        setCustomers(prev => prev.map(c => {
          if (c.code === inv.customerCode) {
            return {
              ...c,
              balance: c.balance - remainingDebt,
              history: [
                ...(c.history || []),
                {
                  date: new Date().toISOString().split('T')[0],
                  description: `استرجاع فاتورة بيع #${cleanId}`,
                  amount: -remainingDebt
                }
              ]
            };
          }
          return c;
        }));

        // Deduct inventory items again
        setProducts(prev => {
          let temp = [...prev];
          inv.items.forEach(item => {
            const idx = temp.findIndex(p => p.code === item.itemCode);
            if (idx >= 0) {
              const prod = temp[idx];
              const oldMarg = prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity;
              const oldNozha = prod.quantityNozha !== undefined ? prod.quantityNozha : 0;
              const newMarg = invBranch === 'MARG' ? Math.max(0, oldMarg - item.quantity) : oldMarg;
              const newNozha = invBranch === 'NOZHA' ? Math.max(0, oldNozha - item.quantity) : oldNozha;
              temp[idx] = { ...prod, quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha };
            }
          });
          return temp;
        });

        if (isOnline) {
          await setDoc(doc(db, 'invoices', cleanId), cleanDoc({ isDeleted: false, deletedAt: '' }), { merge: true });

          // Update Customer in Firestore
          const customerRef = doc(db, 'customers', inv.customerCode);
          const customerSnap = await getDoc(customerRef);
          if (customerSnap.exists()) {
            const c = customerSnap.data() as Customer;
            const newBalance = c.balance - remainingDebt;
            const newHistory = [
              ...(c.history || []),
              {
                date: new Date().toISOString().split('T')[0],
                description: `استرجاع فاتورة بيع #${cleanId}`,
                amount: -remainingDebt
              }
            ];
            await updateDoc(customerRef, cleanDoc({ balance: newBalance, history: newHistory }));
          }

          // Update product stocks in Firestore
          for (const item of inv.items) {
            const pRef = doc(db, 'products', item.itemCode);
            const pSnap = await getDoc(pRef);
            if (pSnap.exists()) {
              const p = pSnap.data() as Product;
              const oldMarg = p.quantityMarg !== undefined ? Number(p.quantityMarg) : Number(p.quantity || 0);
              const oldNozha = p.quantityNozha !== undefined ? Number(p.quantityNozha) : 0;
              const newMarg = invBranch === 'MARG' ? Math.max(0, oldMarg - item.quantity) : oldMarg;
              const newNozha = invBranch === 'NOZHA' ? Math.max(0, oldNozha - item.quantity) : oldNozha;
              await updateDoc(pRef, { quantityMarg: newMarg, quantityNozha: newNozha, quantity: newMarg + newNozha });
            }
          }
        }
        return { success: true };
      }
      return { success: false, message: 'نوع غير مدعوم' };
    } catch (e: any) {
      handleFirebaseError(e);
      return { success: false, message: e?.message || 'حدث خطأ أثناء الاسترجاع' };
    }
  };

  const permanentDeleteEntity = async (type: 'customer' | 'supplier' | 'invoice' | 'purchase', id: string): Promise<{ success: boolean; message?: string }> => {
    const cleanId = (id || '').trim();
    if (!cleanId) return { success: false, message: 'المعرف غير صالح.' };
    logOp('delete', `حذف نهائي من سلة المهملات: ${type === 'customer' ? 'عميل' : type === 'supplier' ? 'مورد' : type === 'invoice' ? 'فاتورة بيع' : 'فاتورة مشتريات'} ${cleanId}`, [`النوع: ${type === 'customer' ? 'عميل' : type === 'supplier' ? 'مورد' : type === 'invoice' ? 'فاتورة بيع' : 'فاتورة مشتريات'}`, `الكود / الرقم: ${cleanId}`, 'حذف نهائي لا يمكن التراجع عنه'], cleanId);

    try {
      const codeL = cleanId.toLowerCase();
      const sameCode = (v: any) => String(v || '').trim().toLowerCase() === codeL;
      // مسح كل تاريخ العميل/المورد (فواتير/مشتريات + سجلات السلة) وفصل حركات الخزنة عن الكود، عشان الكود يتعاد استخدامه من الصفر
      // (المخزن وأرصدة الخزنة ما بتتأثرش)
      const purgeTrashFor = async (match: (x: LedgerTrashItem) => boolean) => {
        const ids = ledgerTrash.filter(match).map(x => x.id);
        if (ids.length === 0) return;
        const set = new Set(ids);
        setLedgerTrash(prev => prev.filter(x => !set.has(x.id)));
        if (isOnline) for (const id of ids) { await deleteDoc(doc(db, 'ledgerTrash', id)).catch(() => {}); }
      };
      const detachTreasury = async (entity: 'CUSTOMER' | 'SUPPLIER') => {
        const ids = treasury.filter(t => t.entityType === entity && sameCode(t.entityCode)).map(t => t.id);
        if (ids.length === 0) return;
        const set = new Set(ids);
        setTreasury(prev => prev.map(t => set.has(t.id) ? { ...t, entityCode: '' } : t));
        if (isOnline) for (const id of ids) { await updateDoc(doc(db, 'treasury', id), { entityCode: '' }).catch(() => {}); }
      };
      if (type === 'customer') {
        const invIds = invoices.filter(i => sameCode(i.customerCode)).map(i => String(i.id));
        const iset = new Set(invIds);
        if (invIds.length) setInvoices(prev => prev.filter(i => !iset.has(String(i.id))));
        setCustomers(prev => prev.filter(c => !sameCode(c.code)));
        if (isOnline) {
          for (const id of invIds) { await deleteDoc(doc(db, 'invoices', id)).catch(() => {}); }
          await deleteDoc(doc(db, 'customers', cleanId));
        }
        await purgeTrashFor(x => sameCode(x.entityCode) || (!!x.invoice && sameCode(x.invoice.customerCode)));
        await detachTreasury('CUSTOMER');
        return { success: true };
      } else if (type === 'supplier') {
        const purIds = purchases.filter(p => sameCode(p.supplierCode)).map(p => String(p.id));
        const pset = new Set(purIds);
        if (purIds.length) setPurchases(prev => prev.filter(p => !pset.has(String(p.id))));
        setSuppliers(prev => prev.filter(s => !sameCode(s.code)));
        if (isOnline) {
          for (const id of purIds) { await deleteDoc(doc(db, 'purchases', id)).catch(() => {}); }
          await deleteDoc(doc(db, 'suppliers', cleanId));
        }
        await purgeTrashFor(x => sameCode(x.entityCode));
        await detachTreasury('SUPPLIER');
        return { success: true };
      } else if (type === 'purchase') {
        setPurchases(prev => prev.filter(p => p.id !== cleanId));
        if (isOnline) {
          await deleteDoc(doc(db, 'purchases', cleanId));
        }
        return { success: true };
      } else if (type === 'invoice') {
        setInvoices(prev => prev.filter(i => i.id !== cleanId));
        if (isOnline) {
          await deleteDoc(doc(db, 'invoices', cleanId));
        }
        return { success: true };
      }
      return { success: false, message: 'نوع غير مدعوم' };
    } catch (e: any) {
      handleFirebaseError(e);
      return { success: false, message: e?.message || 'حدث خطأ أثناء الحذف النهائي' };
    }
  };

  const clearAllInvoices = async (): Promise<boolean> => {
    logOp('delete', `مسح كل فواتير البيع (${invoices.length} فاتورة)`, [
      `عدد الفواتير اللي اتمسحت: ${invoices.length}`,
      `إجمالي قيمتها: ${opMoney(invoices.reduce((a, i) => a + (Number(i.total) || 0), 0))}`
    ]);
    try {
      setInvoices([]); 
      if (isOnline) {
        const q = query(collection(db, 'invoices'));
        const snapshot = await getDocs(q);
        const deletePromises = snapshot.docs.map(d => deleteDoc(d.ref));
        await Promise.all(deletePromises);
      }
      return true;
    } catch (e) {
      handleFirebaseError(e);
      return false;
    }
  };

  // --- Implemented Missing Functions ---

  const addUser = async (user: User) => {
    if (currentUser?.username !== 'admin') {
      alert('عفواً، لا يملك صلاحية إدارة المستخدمين سوى السوبر أدمن الأساسي (admin).');
      return;
    }
    if (isOnline) {
      try { await setDoc(doc(db, 'users', user.id), user); } catch (e) { handleFirebaseError(e); }
    } else {
      setUsers(prev => [...prev, user]);
    }
  };

  const updateUser = async (id: string, updatedData: Partial<User>) => {
    if (currentUser?.username !== 'admin') {
      alert('عفواً، لا يملك صلاحية تعديل المستخدمين والرتب سوى السوبر أدمن الأساسي (admin).');
      return;
    }
    const targetUser = users.find(u => u.id === id);
    if (id === '1' || targetUser?.username === 'admin') {
      alert('حساب الأدمن الأساسي محمي ولا يمكن تعديل بياناته أو كلمة مروره.');
      return;
    }
    if (isOnline) {
      try { await updateDoc(doc(db, 'users', id), updatedData); } catch (e) { handleFirebaseError(e); }
    } else {
      setUsers(prev => prev.map(u => u.id === id ? { ...u, ...updatedData } : u));
    }
  };

  const deleteUser = async (id: string) => {
    if (currentUser?.username !== 'admin') {
      alert('عفواً، لا يملك صلاحية حذف المستخدمين سوى السوبر أدمن الأساسي (admin).');
      return false;
    }
    const targetUser = users.find(u => u.id === id);
    if (id === '1' || targetUser?.username === 'admin') {
      alert('لا يمكن حذف حساب الأدمن الأساسي (admin).');
      return false;
    }
    if (isOnline) {
      try { await deleteDoc(doc(db, 'users', id)); return true; } catch (e) { handleFirebaseError(e); return false; }
    } else {
      setUsers(prev => prev.filter(u => u.id !== id)); return true;
    }
  };

  // تأكيد إن حركة الخزنة موجودة فعلاً على السيرفر (مش بس في نسخة الجهاز). لو مش موجودة بنعيد كتابتها بنفس الرقم (من غير تكرار).
  // 'ok' = اتأكدت على السيرفر · 'pending' = مفيش اتصال/السيرفر ما ردّش، الكتابة محفوظة محليًا وهتترفع أوتوماتيك · 'failed' = فشلت بعد المحاولات
  const ensureTreasuryOnServer = async (tx: any): Promise<'ok' | 'pending' | 'failed'> => {
    if (!isOnline || !tx || !tx.id) return 'pending';
    for (let k = 0; k < 3; k++) {
      try {
        const snap: any = await getDoc(doc(db, 'treasury', String(tx.id)));
        const fromCache = !!snap?.metadata?.fromCache;
        if (snap.exists() && !fromCache) return 'ok';
        if (fromCache) return 'pending';
        await setDoc(doc(db, 'treasury', String(tx.id)), cleanDoc(tx));
      } catch (e) { console.warn('ensureTreasuryOnServer', e); }
      await new Promise(r => setTimeout(r, 400 * (k + 1)));
    }
    return 'failed';
  };

  const addTreasuryTransaction = async (data: Omit<TreasuryTransaction, 'id' | 'balance'> & { id?: string }): Promise<TreasuryTransaction> => {
    const now = new Date();
    const tId = data.id || `T_${now.getTime()}_${Math.random().toString(36).substring(2, 6)}`;
    const timestampIso = data.createdAt || now.toISOString();
    const timestamp = data.timestamp || now.getTime();
    const timeStr = now.toTimeString().split(' ')[0];
    const entryDate = data.date || now.toISOString().split('T')[0];
    const fullDate = (entryDate && entryDate.includes(':'))
      ? entryDate
      : `${entryDate} ${timeStr}`;

    const credit = Number(data.credit ?? (data.type === 'INCOME' ? data.amount : 0)) || 0;
    const debit = Number(data.debit ?? (data.type === 'EXPENSE' ? data.amount : 0)) || 0;

    const transaction: TreasuryTransaction = {
      ...data,
      id: tId,
      branchId: data.branchId || 'MARG',
      credit,
      debit,
      balance: 0,
      paymentMethod: data.paymentMethod || 'CASH',
      description: data.description,
      date: fullDate,
      createdAt: timestampIso,
      timestamp,
      type: data.type || (credit > 0 ? 'INCOME' : 'EXPENSE'),
      amount: data.amount !== undefined ? data.amount : (credit > 0 ? credit : debit)
    };

    setTreasury(prev => [transaction, ...prev.filter(t => t.id !== tId)]);

    if (isOnline) {
      try {
        await setDoc(doc(db, 'treasury', tId), cleanDoc(transaction));
      } catch (e) {
        handleFirebaseError(e);
      }
    }

    return transaction;
  };

  const addCollection = async (data: { 
    customerCode: string; 
    customerName?: string;
    invoiceId?: string; 
    amount: number; 
    date: string; 
    paymentMethod: PaymentMethod;
    notes?: string;
    branchId?: BranchId;
    crossBranch?: boolean;
    routeSaleId?: string;
    sub?: boolean;
    box?: TreasuryBox; // الخزنة المختارة: MG خزنة المرج · WS الفرعية · NOZHA النزهة (الرئيسية مش بتستقبل تحصيلات)
    subForce?: boolean; // تحصيل عهدة موزع المرج: بينزل في الخزنة الفرعية بغض النظر عن صلاحيات المعتمِد
    forceMain?: boolean; // اعتماد عهدة: بينزل في الخزنة الرئيسية حتى لو المعتمِد عليه «فرعية بالإجبار»
  }) => {
    const { customerCode, invoiceId, amount, date, paymentMethod, notes } = data;
    // تحصيل من عميل مسجّل في فرع تاني: الخزنة على فرع التحصيل، والرصيد على كشف العميل الأصلي
    let colBranchOverride: BranchId | null = null;
    {
      const sc0 = getUserScope(currentUser);
      const cu0 = customers.find(c => (c.code || '').trim().toLowerCase() === String(customerCode || '').trim().toLowerCase());
      if (sc0.restricted) {
        if (cu0 && !customerInScope(sc0, cu0)) {
          if (data.crossBranch && canDo(currentUser, 'invoice.crossBranch') && (cu0.branchId || 'MARG') !== sc0.branch) colBranchOverride = sc0.branch as BranchId;
          else { console.warn('addCollection: العميل خارج نطاق المستخدم'); return; }
        }
      } else if (data.crossBranch && data.branchId && cu0 && (cu0.branchId || 'MARG') !== data.branchId) {
        colBranchOverride = data.branchId;
      }
    }
    {
      const cu = customers.find(c => (c.code || '').trim().toLowerCase() === String(customerCode || '').trim().toLowerCase());
      logOp('create', `تحصيل من العميل ${cu?.name || data.customerName || customerCode} - ${opMoney(amount)}`, [
        `العميل: ${cu?.name || data.customerName || ''} (${customerCode})`,
        `المبلغ المحصّل: ${opMoney(amount)}`,
        ...(cu ? [`رصيد العميل: ${opMoney(cu.balance)} ← ${opMoney((cu.balance || 0) + amount)}`] : []),
        `حساب الاستلام: ${opPm(paymentMethod)}`,
        ...(colBranchOverride ? [`عميل مسجّل في فرع تاني — التحصيل على خزنة ${opBranch(colBranchOverride)}`] : []),
        ...(invoiceId ? [`مرتبط بالفاتورة: ${invoiceId}`] : []),
        `التاريخ: ${date}`,
        ...(notes ? [`ملاحظات: ${notes}`] : [])
      ], customerCode);
    }
    const now = new Date();
    const tId = `T_COL_${now.getTime()}_${Math.random().toString(36).substring(2, 6)}`;
    
    // Find customer for clear name display and branch
    const cleanCode = (customerCode || '').trim();
    const customer = customers.find(c => c.code.toLowerCase() === cleanCode.toLowerCase());
    const displayName = customer?.name || data.customerName || cleanCode;
    // مستخدم عليه «الخزنة الفرعية بالإجبار»: تحصيله كله ينزل في خزنة المرج الفرعية، مهما كان فرع العميل
    // الأدمن مبيتجبرش على الفرعية (الصلاحية دي للمستخدمين العاديين بس)، وعنده اختيار الخزنة فقط
    // «الفرعية بالإجبار» بتشتغل على تحصيل عملاء المرج بس؛ عميل النزهة تحصيله ينزل النزهة مهما كانت صلاحية المستخدم
    const colTargetBranch = colBranchOverride || customer?.branchId || 'MARG';
    const forceSub = !!data.subForce || (!data.forceMain && ((!isFullAdmin(currentUser) && canDo(currentUser, 'treasury.subOnly') && colTargetBranch === 'MARG') || (!!data.sub && canDo(currentUser, 'treasury.subChoose')) || (data.box === 'WS' && canDo(currentUser, 'treasury.subChoose'))));
    const scC = getUserScope(currentUser);
    // الخزنة النهائية: الفرعية لو مفروضة، وإلا المختارة (النزهة للمقيَّد على المرج ممنوعة)، وإلا الافتراضي حسب فرع التحصيل
    const __forcedC = forcedBoxOf(currentUser);
    // خزنة إجبارية = خزنة المرج: تحصيل عملاء المرج بس ينزل خزنة المرج (التحصيل من عهدة الموزع بيتحكم فيه الاعتماد نفسه)
    const forceMg = !forceSub && __forcedC === 'MG' && colTargetBranch === 'MARG';
    const colBox: TreasuryBox = forceSub ? 'WS' : forceMg ? 'MG' : (() => {
      const rawBox = (() => {
      const tb: BranchId = (colBranchOverride || customer?.branchId || 'MARG') as BranchId;
      let b: TreasuryBox = (data.box && data.box !== 'MAIN' && data.box !== 'WS') ? data.box : defaultBox(tb, customerKind(customer));
      if (colBranchOverride) b = defaultBox(colBranchOverride, customerKind(customer));
      if (scC.restricted) b = scC.branch === 'NOZHA' ? 'NOZHA' : (b === 'NOZHA' ? 'MG' : b);
      return b;
      })();
      return data.forceMain ? rawBox : clampBox(currentUser, rawBox, (colBranchOverride || customer?.branchId || 'MARG') as BranchId, customerKind(customer));
    })();
    const colFields = boxFields(colBox, (colBranchOverride || customer?.branchId || 'MARG') as BranchId);
    const branchId: BranchId = colFields.branchId;

    // Format requested: تحصيل من عميل: [اسم العميل] ([كود العميل]) - [ملاحظات]
    let description = `تحصيل من عميل: ${displayName} (${cleanCode})`;
    if (invoiceId && invoiceId.trim()) {
      description += ` - فاتورة #${invoiceId.trim().replace(/^#/, '')}`;
    }
    if (notes && notes.trim()) {
      description += ` - ${notes.trim()}`;
    }
    if (customer) description += remainingTag(customerBalanceOf(customer) + amount);

    const timeStr = now.toTimeString().split(' ')[0]; // HH:mm:ss
    const timestampIso = now.toISOString();
    const entryDate = date || now.toISOString().split('T')[0];
    const fullDate = (entryDate && entryDate.includes(':'))
      ? entryDate
      : `${entryDate} ${timeStr}`;
    
    // 1. Update Customer Balance and Ledger
    if (customer) {
        const newBalance = customer.balance + amount;
        const customerLedgerDesc = customerHistDescFor(true, paymentMethod, notes);
        const newHistory = [...(customer.history || []), { 
          id: `cust_pay_${tId}`,
          date: entryDate, 
          description: customerLedgerDesc, 
          amount,
          paymentId: tId,
          invoiceId: invoiceId?.trim() || undefined,
          invoiceNo: invoiceId?.trim() || undefined,
          type: 'payment'
        }];
        await updateCustomer(customer.code, { balance: newBalance, currentBalance: newBalance, history: newHistory });
    }

    // 2. Add to Treasury with all required fields
    await addTreasuryTransaction({
      id: tId,
      branchId,
      ...(colFields.subId ? { subId: colFields.subId } : {}),
      type: 'INCOME',
      amount: amount,
      credit: amount,
      debit: 0,
      source: 'COLLECTION',
      paymentMethod: paymentMethod || 'CASH',
      description,
      date: fullDate,
      createdAt: timestampIso,
      timestamp: now.getTime(),
      ...(invoiceId && invoiceId.trim() ? { invoiceNumber: invoiceId.trim().replace(/^#/, '') } : {}),
      ...(data.routeSaleId ? { routeSaleId: data.routeSaleId } : {})
    });
  };

  const addTransfer = async (data: { branchId?: BranchId; entityType: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE'; entityCode: string; amount: number; type: 'IN' | 'OUT'; date: string; notes?: string; paymentMethod: PaymentMethod; idOverride?: string; groupId?: string; descOverride?: string; invoiceId?: string; crossBranch?: boolean; box?: TreasuryBox }) => {
      const { entityType, entityCode, amount, type, date, notes, paymentMethod, groupId, descOverride } = data;
      let boxSub: string | undefined;
      // عميل من فرع تاني: الخزنة على فرع الحركة (مش فرع العميل). للمقيَّد: فرعه + صلاحية.
      let keepDataBranch = false;
      if (entityType === 'CUSTOMER' && data.crossBranch && !groupId) {
        const scT = getUserScope(currentUser);
        if (scT.restricted) { if (canDo(currentUser, 'invoice.crossBranch')) { data = { ...data, branchId: scT.branch as BranchId }; keepDataBranch = true; } }
        else if (data.branchId) keepDataBranch = true;
      }
      const linkedPurchaseId = entityType === 'SUPPLIER' && type === 'OUT' && data.invoiceId ? String(data.invoiceId).trim().replace(/^#/, '') : '';
      const tId = data.idOverride || `TR${Date.now()}`;
      if (!data.groupId) {
        const ent: any = entityType === 'CUSTOMER' ? customers.find(x => x.code === entityCode) : entityType === 'SUPPLIER' ? suppliers.find(x => x.code === entityCode) : employees.find(x => x.code === entityCode);
        const nm = ent?.name || entityCode;
        const lbl = entityType === 'CUSTOMER' ? (type === 'IN' ? 'استلام من العميل' : 'صرف للعميل') : entityType === 'SUPPLIER' ? (type === 'OUT' ? 'دفع للمورد' : 'استلام من المورد') : (type === 'OUT' ? 'صرف للموظف' : 'استرداد من الموظف');
        logOp('create', `تحويل: ${lbl} ${nm} - ${opMoney(amount)}`, [
          `الطرف: ${nm} (${entityCode})`,
          `الاتجاه: ${type === 'IN' ? 'داخل للخزنة' : 'خارج من الخزنة'}`,
          `المبلغ: ${opMoney(amount)}`,
          `حساب الخزنة: ${opPm(paymentMethod)}`,
          ...(linkedPurchaseId ? [`مرتبط بفاتورة المشتريات: ${linkedPurchaseId}`] : []),
          ...(entityType === 'CUSTOMER' && ent ? [`رصيد العميل: ${opMoney(ent.balance)} ← ${opMoney((ent.balance || 0) + (type === 'IN' ? amount : -amount))}`] : []),
          `التاريخ: ${date}`,
          ...(notes ? [`ملاحظات: ${notes}`] : [])
        ], entityCode);
      }
      let treasuryDesc = '';
      let branchId: BranchId = data.branchId || 'MARG';

      const now = new Date();
      const timeStr = now.toTimeString().split(' ')[0]; // HH:mm:ss
      const timestampIso = now.toISOString();
      const entryDate = date || now.toISOString().split('T')[0];
      const fullDate = (entryDate && entryDate.includes(':'))
        ? entryDate
        : `${entryDate} ${timeStr}`;

      let entityName = entityCode;

      if (entityType === 'CUSTOMER') {
          const c = customers.find(x => x.code === entityCode);
          if (c?.branchId && !keepDataBranch) branchId = c.branchId;
          {
            // خزنة التحويل: المختارة وإلا الافتراضي حسب فرع العميل (مش الرئيسية)
            const scT2 = getUserScope(currentUser);
            let b: TreasuryBox = (data.box && data.box !== 'MAIN') ? data.box : defaultBox(branchId, customerKind(c));
            if (b === 'WS' && !canDo(currentUser, 'treasury.subChoose') && !(!isFullAdmin(currentUser) && canDo(currentUser, 'treasury.subOnly'))) b = defaultBox(branchId, customerKind(c));
            { const fb = forcedBoxOf(currentUser); if (fb && branchId === 'MARG' && !(scT2.restricted && scT2.branch !== 'MARG')) b = fb; }
            if (scT2.restricted) b = scT2.branch === 'NOZHA' ? 'NOZHA' : (b === 'NOZHA' ? 'MG' : b);
            b = clampBox(currentUser, b, branchId, customerKind(c));
            const f = boxFields(b, branchId); branchId = f.branchId; boxSub = f.subId;
          }
          const customerName = c?.name || entityCode;
          entityName = customerName;
          const change = type === 'IN' ? amount : -amount;
          const newBalance = (c ? c.balance : 0) + change;
          const customerHistDesc = customerHistDescFor(type === 'IN', paymentMethod, notes);

          if (c) {
              const newHistory = [...(c.history || []), { 
                id: `trans_${tId}`,
                transferId: tId,
                paymentId: tId,
                date: entryDate, 
                description: descOverride || customerHistDesc, 
                amount: change,
                type: type === 'IN' ? 'payment' : 'charge',
                ...(groupId ? { groupId } : {})
              }];
              await updateCustomer(entityCode, { balance: newBalance, currentBalance: newBalance, history: newHistory });
          }

          treasuryDesc = type === 'IN'
              ? `تحصيل من عميل: ${customerName} (${entityCode})${notes && notes.trim() ? ` - ${notes.trim()}` : ''}${c && !groupId ? remainingTag(customerBalanceOf(c) + amount) : ''}`
              : `صرف لعميل: ${customerName} (${entityCode})${notes && notes.trim() ? ` - ${notes.trim()}` : ''}`;

      } else if (entityType === 'SUPPLIER') {
          const s = suppliers.find(x => x.code === entityCode);
          const supplierName = s?.name || entityCode;
          entityName = supplierName;
          // OUT: paying supplier reduces our debt to them (+amount)
          // IN: refund from supplier increases liability to us (-amount)
          const change = type === 'OUT' ? amount : -amount;
          const newBalance = (s ? s.balance : 0) + change;
          // كشف المورد: الوصف بيتكتب بطريقة الدفع (دفعة كاش / تحويل بنك مصر / تحويل فودافون كاش...)
          const supplierHistDesc = supplierHistDescFor(type === 'OUT', paymentMethod, notes);

          if (s) {
              const newHistory = [...(s.history || []), { 
                id: `trans_${tId}`,
                transferId: tId,
                paymentId: tId,
                date: entryDate, 
                description: descOverride || supplierHistDesc, 
                amount: change,
                ...(linkedPurchaseId ? { linkedPurchaseId } : {}),
                ...(groupId ? { groupId } : {})
              }];
              await updateSupplier(entityCode, { balance: newBalance, history: newHistory });
          }

          treasuryDesc = type === 'OUT'
              ? `دفع لمورد: ${supplierName} (${entityCode})${notes && notes.trim() ? ` - ${notes.trim()}` : ''}`
              : `استلام من مورد: ${supplierName} (${entityCode})${notes && notes.trim() ? ` - ${notes.trim()}` : ''}`;

      } else if (entityType === 'EMPLOYEE') {
          const e = employees.find(x => x.code === entityCode);
          const employeeName = e?.name || entityCode;
          entityName = employeeName;
          // OUT: paying advance or salary to employee increases employee debt to us (+amount)
          // IN: employee returns advance (-amount)
          const change = type === 'OUT' ? amount : -amount;
          const newBalance = (e ? e.balance : 0) + change;
          const empHistDesc = type === 'OUT'
              ? (notes && notes.trim() ? `صرف (${notes.trim()})` : 'صرف راتب / سلفة')
              : (notes && notes.trim() ? `استرداد (${notes.trim()})` : 'استرداد سلفة');

          if (e) {
              const newHistory = [...(e.history || []), { 
                id: `trans_${tId}`,
                transferId: tId,
                paymentId: tId,
                date: entryDate, 
                description: empHistDesc, 
                amount: change 
              }];
              await updateEmployee(entityCode, { balance: newBalance, history: newHistory });
          }

          treasuryDesc = type === 'OUT'
              ? `صرف لموظف: ${employeeName} (${entityCode})${notes && notes.trim() ? ` - ${notes.trim()}` : ''}`
              : `استرداد من موظف: ${employeeName} (${entityCode})${notes && notes.trim() ? ` - ${notes.trim()}` : ''}`;
      }

      // مورد/موظف داخل تحويل مجمّع (عميل→مورد) بياخد نفس خزنة الطرف التاني عشان يتقاصوا في نفس الخزنة
      if (entityType !== 'CUSTOMER' && data.groupId && data.box && data.box !== 'MAIN') { const f = boxFields(data.box, branchId); branchId = f.branchId; boxSub = f.subId; }
      const transaction: TreasuryTransaction = {
          id: tId,
          branchId,
          ...(boxSub ? { subId: boxSub } : {}),
          date: fullDate,
          credit: type === 'IN' ? amount : 0,
          debit: type === 'OUT' ? amount : 0,
          balance: 0,
          paymentMethod: paymentMethod || 'CASH',
          description: treasuryDesc,
          type: type === 'IN' ? 'INCOME' : 'EXPENSE',
          amount,
          source: 'TRANSFER',
          createdAt: timestampIso,
          timestamp: now.getTime(),
          entityType,
          entityCode,
          entityName,
          transferType: type,
          ...(linkedPurchaseId ? { invoiceNumber: linkedPurchaseId } : {}),
          ...(groupId ? { groupId } : {}),
          // التحويل الجديد بانتظار المراجعة إلا لو اللي سجّله عنده صلاحية المراجعة
          reviewStatus: canDo(currentUser, 'transfer.review') ? 'REVIEWED' : 'PENDING_REVIEW'
      };
      if (descOverride) transaction.description = descOverride;
      
      // Optimistic update: Place immediately at the beginning for real-time descending view
      setTreasury(prev => {
          const withoutThis = prev.filter(t => t.id !== tId);
          return [transaction, ...withoutThis];
      });

      if (isOnline) {
          try { 
              await setDoc(doc(db, 'treasury', tId), cleanDoc(transaction)); 
          } catch (e) { 
              handleFirebaseError(e); 
          }
      }
  };

  // تحويل عميل -> مورد: العميل سدد للمورد من بره. نفس منطق addTransfer مرتين (وارد من العميل + صادر للمورد) بدون أي حساب جديد.
  const addCustomerToSupplierTransfer = async (data: { customerCode: string; supplierCode: string; amount: number; date: string; notes?: string; paymentMethod: PaymentMethod }): Promise<{ success: boolean; message?: string }> => {
    const { customerCode, supplierCode, amount, date, notes, paymentMethod } = data;
    const c = customers.find(x => x.code === customerCode && !(x as any).isDeleted);
    const s = suppliers.find(x => x.code === supplierCode && !(x as any).isDeleted);
    if (!c) return { success: false, message: 'العميل غير موجود' };
    if (!s) return { success: false, message: 'المورد غير موجود' };
    if (!(amount > 0)) return { success: false, message: 'قيمة غير صحيحة' };
    const base = Date.now();
    const groupId = `C2S${base}`;
    const idIn = `TR${base}C`;
    const idOut = `TR${base}S`;
    const noteTxt = notes && notes.trim() ? ` - ${notes.trim()}` : '';
    logOp('create', `تحويل من العميل ${c.name} إلى المورد ${s.name} - ${opMoney(amount)}`, [
      `العميل: ${c.name} (${c.code}) - رصيده: ${opMoney(c.balance)} ← ${opMoney((c.balance || 0) + amount)}`,
      `المورد: ${s.name} (${s.code}) - اتسدد له ${opMoney(amount)}`,
      `حساب الخزنة: ${opPm(paymentMethod)} (دخول ${opMoney(amount)} وخروج ${opMoney(amount)})`,
      `التاريخ: ${date}`,
      ...(notes ? [`ملاحظات: ${notes}`] : [])
    ], groupId);
    const desc = `تحويل من العميل ${c.name} إلى المورد ${s.name}${noteTxt}`;
    try {
      await addTransfer({ branchId: c.branchId, box: defaultBox((c.branchId || 'MARG') as BranchId, customerKind(c)), entityType: 'CUSTOMER', entityCode: customerCode, amount, type: 'IN', date, notes, paymentMethod, idOverride: idIn, groupId, descOverride: desc });
    } catch (e: any) {
      return { success: false, message: e?.message || 'فشل تسجيل جزء العميل' };
    }
    try {
      await addTransfer({ branchId: c.branchId, box: defaultBox((c.branchId || 'MARG') as BranchId, customerKind(c)), entityType: 'SUPPLIER', entityCode: supplierCode, amount, type: 'OUT', date, notes, paymentMethod, idOverride: idOut, groupId, descOverride: desc });
    } catch (e: any) {
      try { await deleteTransfer(idIn); } catch {}
      return { success: false, message: 'فشل تسجيل جزء المورد وتم التراجع عن جزء العميل' };
    }
    return { success: true };
  };

  // تعديل تحصيل / تحويل غلط (مبلغ، حساب، تاريخ، ملاحظات) في مكانه: بنصحّح رصيد الطرف وكشف حسابه والخزنة مع بعض.
  // نفس معادلات التسجيل بالظبط، والفرق بس هو اللي بيتطبق. أي شك في تطابق البيانات = رفض من غير ما حاجة تتغير.
  // تعديل مصروف مسجل: بيغيّر حركة الخزنة نفسها (المبلغ/التاريخ/البيان) — المصروف مالوش طرف (عميل/مورد) فمفيش حاجة تانية بتتأثر
  const editExpense = async (entryId: string, patch: { name: string; amount: number; date: string; notes: string; box?: 'MARG' | 'SUB' | 'MG' | 'NOZHA'; paymentMethod?: PaymentMethod }): Promise<{ success: boolean; message?: string }> => {
    const fail = (message: string) => ({ success: false, message });
    try {
      const t: any = treasury.find(x => x.id === entryId);
      if (!t) return fail('المصروف غير موجود في سجل الخزنة');
      if (!(Number(t.debit) > 0) || !String(t.description || '').includes('مصروفات') || t.source === 'DAY_CLOSE' || t.source === 'DAY_OPEN') return fail('الحركة دي مش مصروف عادي قابل للتعديل من هنا');
      const sc = getUserScope(currentUser);
      if (sc.restricted && (t.branchId || 'MARG') !== sc.branch) return fail('المصروف خارج نطاق فرعك');
      const newAmt = Math.round(Number(patch.amount) * 100) / 100;
      if (!(newAmt > 0) || !isFinite(newAmt)) return fail('المبلغ غير صحيح');
      const name = String(patch.name || '').trim();
      if (!name) return fail('اكتب بيان المصروف');
      const notes = String(patch.notes || '').trim();
      const oldDateOnly = (String(t.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
      const newDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(patch.date || '')) ? String(patch.date) : oldDateOnly;
      const timePart = String(t.date || '').slice(10).trim();
      const newDate = newDateOnly === oldDateOnly ? t.date : (timePart ? `${newDateOnly} ${timePart}` : newDateOnly);
      const description = `مصروفات: ${name} ${notes ? `(${notes})` : ''}`;
      const oldAmt = Number(t.debit) || 0;
      const upd: any = { debit: newAmt, credit: 0, date: newDate, description, ...(t.amount !== undefined ? { amount: newAmt } : {}) };
      // تغيير الخزنة / الحساب (اختياري): بنفس قيود الصلاحيات بتاعة تسجيل المصروف
      const curBox = t.subId === 'WS' ? 'SUB' : t.subId === 'MG' ? 'MG' : ((t.branchId || 'MARG') === 'NOZHA' ? 'NOZHA' : 'MARG');
      let boxNote = '';
      if (patch.box && patch.box !== curBox) {
        const okSub = canDo(currentUser, 'treasury.subChoose') && !(sc.restricted && sc.branch !== 'MARG');
        const okMg = canDo(currentUser, 'expenses.mgBox') && !(sc.restricted && sc.branch !== 'MARG');
        if (patch.box === 'SUB' && !okSub) return fail('مش مسموح لك تنقل المصروف للخزنة الفرعية');
        if (patch.box === 'MG' && !okMg) return fail('مش مسموح لك تنقل المصروف لخزنة المرج');
        if (patch.box === 'NOZHA' && sc.restricted && sc.branch !== 'NOZHA') return fail('مش مسموح لك تنقل المصروف لخزنة النزهة');
        if (patch.box === 'MARG' && sc.restricted && sc.branch !== 'MARG') return fail('مش مسموح لك تنقل المصروف للخزنة الرئيسية');
        if (!['SUB', 'MG', 'NOZHA', 'MARG'].includes(patch.box)) return fail('الخزنة غير صحيحة');
        upd.branchId = patch.box === 'NOZHA' ? 'NOZHA' : 'MARG';
        upd.subId = patch.box === 'SUB' ? 'WS' : patch.box === 'MG' ? 'MG' : '';
        const lbl = (b: string) => b === 'SUB' ? 'المرج (فرعية)' : b === 'MG' ? 'خزنة المرج' : b === 'NOZHA' ? 'النزهة' : 'الرئيسية';
        boxNote = `الخزنة: ${lbl(curBox)} ← ${lbl(patch.box)}`;
      }
      const PMS = ['CASH', 'BANK_MISR', 'BANK_AHLY', 'VF_CASH_AYMAN', 'VF_CASH_KYRILLOS', 'INSTA_AYMAN', 'INSTA_KYRILLOS'];
      if (patch.paymentMethod && PMS.includes(String(patch.paymentMethod)) && patch.paymentMethod !== (t.paymentMethod || 'CASH')) {
        upd.paymentMethod = patch.paymentMethod;
        boxNote += `${boxNote ? ' — ' : ''}الحساب: ${opPm((t.paymentMethod || 'CASH') as any)} ← ${opPm(patch.paymentMethod)}`;
      }
      logOp('update', `تعديل مصروف: ${name}`, [
        ...(boxNote ? [boxNote] : []),
        ...(Math.abs(oldAmt - newAmt) > 0.001 ? [`المبلغ: ${opMoney(oldAmt)} ← ${opMoney(newAmt)}`] : []),
        ...(newDate !== t.date ? [`التاريخ: ${t.date} ← ${newDate}`] : []),
        ...(description !== t.description ? [`البيان: ${t.description} ← ${description}`] : []),
        `الخزنة: ${t.subId === 'WS' ? 'المرج (فرعية)' : t.subId === 'MG' ? 'خزنة المرج' : opBranch(t.branchId || 'MARG')}`
      ]);
      if (isOnline) { await setDoc(doc(db, 'treasury', t.id), cleanDoc({ ...t, ...upd }), { merge: true }); }
      setTreasury(prev => prev.map(x => x.id === t.id ? { ...x, ...upd } : x));
      return { success: true };
    } catch (e) { handleFirebaseError(e); return fail('حصل خطأ أثناء الحفظ'); }
  };

  // حذف مصروف: بيتشال من الخزنة (الرصيد بيرجع) ونسخته بتتحفظ في «سلة محذوفات الخزنة» عشان المدير يقدر يرجّعه. مفيش لمس للعملاء/الفواتير
  const deleteExpense = async (entryId: string): Promise<{ success: boolean; message?: string }> => {
    const fail = (message: string) => ({ success: false, message });
    try {
      const t: any = treasury.find(x => String(x.id) === String(entryId));
      if (!t) return fail('المصروف غير موجود في سجل الخزنة');
      if (!(Number(t.debit) > 0) || !String(t.description || '').includes('مصروفات') || t.source === 'DAY_CLOSE' || t.source === 'DAY_OPEN') return fail('الحركة دي مش مصروف عادي قابل للحذف من هنا');
      const sc = getUserScope(currentUser);
      if (sc.restricted && (t.branchId || 'MARG') !== sc.branch) return fail('المصروف خارج نطاق فرعك');
      if (!isOnline) return fail('لازم تكون أونلاين عشان تحذف مصروف.');
      logOp('delete', `حذف مصروف: ${t.description || ''} - ${opMoney(t.debit)}`, [
        `التاريخ: ${t.date}`, `البيان: ${t.description || ''}`, `المبلغ (رجع للخزنة): ${opMoney(t.debit)}`,
        `الخزنة: ${t.subId === 'WS' ? 'المرج (فرعية)' : t.subId === 'MG' ? 'خزنة المرج' : opBranch(t.branchId || 'MARG')}`,
        'نسخته محفوظة في سلة محذوفات الخزنة'
      ]);
      await setDoc(doc(db, 'treasuryTrash', String(t.id)), cleanDoc({ deletedAt: new Date().toISOString(), by: currentUser?.username || '', entry: t }));
      await deleteDoc(doc(db, 'treasury', String(t.id)));
      setTreasury(prev => prev.filter(x => String(x.id) !== String(t.id)));
      return { success: true };
    } catch (e) { handleFirebaseError(e); return fail('حصل خطأ أثناء الحذف'); }
  };

  const editTreasuryEntry = async (entryId: string, patch: { amount: number; paymentMethod: PaymentMethod; date: string; notes: string }): Promise<{ success: boolean; message?: string }> => {
    const fail = (message: string) => ({ success: false, message });
    try {
      const main: any = treasury.find(x => x.id === entryId);
      if (!main) return fail('الحركة غير موجودة في سجل الخزنة');
      if (!isEditableEntry(main)) return fail('النوع ده من الحركات مش قابل للتعديل من هنا');
      const sc = getUserScope(currentUser);
      if (sc.restricted && (main.branchId || 'MARG') !== sc.branch) return fail('الحركة خارج نطاق فرعك');
      const newAmt = Math.round(Number(patch.amount) * 100) / 100;
      if (!(newAmt > 0)) return fail('المبلغ غير صحيح');
      if (!patch.paymentMethod) return fail('اختر الحساب');

      // تحويل عميل ← مورد: نصفين بنعدّلهم مع بعض (المبلغ/الحساب/التاريخ بس)
      const partner: any = main.groupId ? treasury.find(x => x.groupId === main.groupId && x.id !== main.id) : undefined;
      const entries: any[] = partner ? [main, partner] : [main];

      type Plan = { t: any; entityType: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE'; code: string; ent: any; idx: number; delta: number; newChange: number; incoming: boolean; oldAmt: number; fullDate: string; histDate: string; newDesc: string; newHistDesc: string };
      const plans: Plan[] = [];
      const nowD = new Date();
      for (const t of entries) {
        const { entityType, entityCode } = entryEntity(t);
        if (!entityType || !entityCode) return fail('مش قادر أحدد الطرف المرتبط بالحركة. احذفها وسجلها من جديد.');
        const ent: any = entityType === 'CUSTOMER' ? customers.find(x => x.code === entityCode)
          : entityType === 'SUPPLIER' ? suppliers.find(x => x.code === entityCode)
          : employees.find(x => x.code === entityCode);
        if (!ent) return fail('الطرف المرتبط بالحركة غير موجود');
        const incoming = entryIsIncoming(t);
        const oldAmt = entryAmount(t);
        const chg = (a: number) => entityType === 'CUSTOMER' ? (incoming ? a : -a) : (incoming ? -a : a);
        const hist: any[] = Array.isArray(ent.history) ? ent.history : [];
        const idx = hist.findIndex((h: any) => h && (h.transferId === t.id || h.paymentId === t.id || h.id === `trans_${t.id}` || h.id === `cust_pay_${t.id}`));
        if (idx < 0) return fail('مش لاقي الحركة دي في كشف حساب الطرف. احذفها وسجلها من جديد عشان الأرقام ماتتلخبطش.');
        const h = hist[idx];
        if (Math.abs(Math.abs(Number(h.amount) || 0) - oldAmt) > 0.01) return fail('مبلغ الحركة في الخزنة مختلف عن كشف الحساب. راجعها الأول قبل التعديل.');

        const oldDateOnly = (String(t.date || '').match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
        const newDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(patch.date || '')) ? patch.date : oldDateOnly;
        const dateChanged = !!newDateOnly && newDateOnly !== oldDateOnly;
        const timePart = String(t.date || '').slice(10).trim() || nowD.toTimeString().split(' ')[0];
        const fullDate = dateChanged ? `${newDateOnly} ${timePart}` : t.date;
        const histDate = dateChanged ? newDateOnly : h.date;

        let newDesc = t.description;
        let newHistDesc = h.description;
        const notesNew = String(patch.notes || '').trim();
        const pn = parseEntryNotes(t);
        if (!partner && notesNew !== pn.notes.trim()) {
          if (!pn.ok) return fail('مش قادر أعدّل البيان ده. احذف الحركة وسجلها من جديد.');
          newDesc = `${pn.head}${pn.invPart}${notesNew ? ` - ${notesNew}` : ''}`;
          const generic = /^(دفعة|صرف لعميل|استلام من مورد|صرف|استرداد)( \(.*\))?$|^(صرف راتب \/ سلفة|استرداد سلفة)$/;
          if (generic.test(String(h.description || ''))) {
            const base = entityType === 'CUSTOMER' ? (incoming ? 'دفعة' : 'صرف لعميل')
              : entityType === 'SUPPLIER' ? (incoming ? 'استلام من مورد' : 'دفعة')
              : (incoming ? 'استرداد' : 'صرف');
            const dflt = entityType === 'EMPLOYEE' ? (incoming ? 'استرداد سلفة' : 'صرف راتب / سلفة') : base;
            newHistDesc = notesNew ? `${base} (${notesNew})` : dflt;
          }
        }
        // كشف العميل: نفس الفكرة — الوصف بيتحدّث بطريقة الدفع الجديدة (بس لو الوصف عادي، مش وصف مخصص)
        if (entityType === 'CUSTOMER' && !partner && pn.ok && /^(دفعة|صرف لعميل)( (كاش|تحويل .+?))?( \(.*\))?$/.test(String(h.description || ''))) {
          newHistDesc = customerHistDescFor(incoming, patch.paymentMethod, notesNew);
        }
        // كشف المورد: لو الوصف عادي (دفعة / تحويل / استلام) نحدّثه بطريقة الدفع الجديدة
        if (entityType === 'SUPPLIER' && !partner && pn.ok && /^(دفعة|استلام|تحويل)( |$)/.test(String(h.description || ''))) {
          newHistDesc = supplierHistDescFor(!incoming, patch.paymentMethod, notesNew);
        }
        plans.push({ t, entityType, code: entityCode, ent, idx, delta: chg(newAmt) - chg(oldAmt), newChange: chg(newAmt), incoming, oldAmt, fullDate, histDate, newDesc, newHistDesc });
      }

      const who = (currentUser as any)?.fullName || (currentUser as any)?.username || '';
      const nowIso = nowD.toISOString();
      const done: Plan[] = [];
      const lines: string[] = [];
      try {
        for (const p of plans) {
          const hist: any[] = [...(p.ent.history || [])];
          hist[p.idx] = { ...hist[p.idx], amount: p.newChange, date: p.histDate, description: p.newHistDesc };
          const newBalance = (Number(p.ent.balance) || 0) + p.delta;
          if (p.entityType === 'CUSTOMER') await updateCustomer(p.code, { balance: newBalance, currentBalance: newBalance, history: hist });
          else if (p.entityType === 'SUPPLIER') await updateSupplier(p.code, { balance: newBalance, history: hist });
          else await updateEmployee(p.code, { balance: newBalance, history: hist });
          done.push(p);

          const nt: any = {
            ...p.t,
            amount: newAmt,
            credit: p.incoming ? newAmt : 0,
            debit: p.incoming ? 0 : newAmt,
            paymentMethod: patch.paymentMethod,
            date: p.fullDate,
            description: p.newDesc,
            editedAt: nowIso,
            editedBy: who,
            ...(p.t.source === 'TRANSFER' && !canDo(currentUser, 'transfer.review') ? { reviewStatus: 'PENDING_REVIEW', reviewedBy: undefined, reviewedAt: undefined } : {})
          };
          setTreasury(prev => prev.map(x => (x.id === p.t.id ? nt : x)));
          if (isOnline) {
            try { await setDoc(doc(db, 'treasury', p.t.id), cleanDoc(nt)); } catch (e) { handleFirebaseError(e); }
          }
          lines.push(`${p.entityType === 'CUSTOMER' ? 'العميل' : p.entityType === 'SUPPLIER' ? 'المورد' : 'الموظف'}: ${p.ent.name} (${p.code}) - الرصيد: ${opMoney(p.ent.balance)} ← ${opMoney(newBalance)}`);
        }
      } catch (e: any) {
        // رجوع لو حصل خطأ في النص الثاني
        for (const p of done) {
          try {
            const hist: any[] = [...(p.ent.history || [])];
            if (p.entityType === 'CUSTOMER') await updateCustomer(p.code, { balance: p.ent.balance, currentBalance: p.ent.balance, history: hist });
            else if (p.entityType === 'SUPPLIER') await updateSupplier(p.code, { balance: p.ent.balance, history: hist });
            else await updateEmployee(p.code, { balance: p.ent.balance, history: hist });
            setTreasury(prev => prev.map(x => (x.id === p.t.id ? p.t : x)));
            if (isOnline) await setDoc(doc(db, 'treasury', p.t.id), cleanDoc(p.t));
          } catch {}
        }
        return fail('حصل خطأ أثناء التعديل وتم الرجوع للقيم القديمة: ' + (e?.message || e));
      }

      const oldMain = plans[0];
      logOp('update', `تعديل ${isCollectionEntry(main) ? 'تحصيل' : 'تحويل'}: ${main.description}`, [
        `المبلغ: ${opMoney(oldMain.oldAmt)} ← ${opMoney(newAmt)}`,
        `الحساب: ${opPm(main.paymentMethod)} ← ${opPm(patch.paymentMethod)}`,
        `التاريخ: ${main.date} ← ${oldMain.fullDate}`,
        ...(!partner && oldMain.newDesc !== main.description ? [`البيان: ${main.description} ← ${oldMain.newDesc}`] : []),
        ...lines
      ], entryId);
      return { success: true };
    } catch (e: any) {
      return fail(e?.message || 'حصل خطأ غير متوقع');
    }
  };

  const deleteTransfer = async (transferId: string): Promise<{ success: boolean; message?: string }> => {
    try {
      const target = treasury.find(t => t.id === transferId);
      if (!target) {
        return { success: false, message: 'لم يتم العثور على حركة التحويل في سجل الخزنة' };
      }

      // Determine entity info
      let entityType: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE' | undefined = target.entityType;
      let entityCode: string | undefined = target.entityCode;

      if (!entityType) {
        if (target.description.includes('عميل')) entityType = 'CUSTOMER';
        else if (target.description.includes('مورد')) entityType = 'SUPPLIER';
        else if (target.description.includes('موظف')) entityType = 'EMPLOYEE';
      }

      if (!entityCode) {
        const codeMatch = target.description.match(/\(([^)]+)\)/);
        if (codeMatch && codeMatch[1]) {
          entityCode = codeMatch[1].trim();
        }
      }

      const amount = target.amount || (target.credit > 0 ? target.credit : target.debit);
      const isIncoming = target.transferType === 'IN' || target.credit > 0;
      logOp('delete', `حذف تحويل: ${target.description} - ${opMoney(amount)}`, [
        `البيان: ${target.description}`,
        `الاتجاه: ${isIncoming ? 'داخل للخزنة' : 'خارج من الخزنة'}`,
        `المبلغ: ${opMoney(amount)}`,
        `حساب الخزنة: ${opPm(target.paymentMethod)}`,
        `تاريخ الحركة: ${target.date}`,
        'تم إلغاء أثرها من الخزنة ومن كشف الحساب'
      ], transferId);
      if (entityType && entityCode) {
        saveLedgerTrash({
          kind: 'TRANSFER', entityCode, entityName: String(target.entityName || ''),
          description: target.description, amount, date: target.date,
          removedHistory: [], removedManual: [], treasury: null,
          transfer: { branchId: target.branchId, box: boxOfTx(target), entityType, entityCode, amount, type: isIncoming ? 'IN' : 'OUT', date: target.date, paymentMethod: target.paymentMethod, idOverride: transferId, groupId: (target as any).groupId, descOverride: target.description }
        });
      }

      // 1. Revert entity ledger & balance
      if (entityType === 'CUSTOMER' && entityCode) {
        const c = customers.find(x => x.code === entityCode);
        if (c) {
          // In customer: IN added amount to balance, OUT subtracted amount
          const reverseChange = isIncoming ? -amount : amount;
          const newBalance = (c.balance || 0) + reverseChange;
          const newHistory = (c.history || []).filter(h => {
            if ((h as any).transferId === transferId) return false;
            if ((h as any).paymentId === transferId) return false;
            if (h.id === `trans_${transferId}`) return false;
            return true;
          });
          await updateCustomer(entityCode, { balance: newBalance, currentBalance: newBalance, history: newHistory });
        }
      } else if (entityType === 'SUPPLIER' && entityCode) {
        const s = suppliers.find(x => x.code === entityCode);
        if (s) {
          // In supplier: OUT added amount to balance, IN subtracted amount
          const reverseChange = isIncoming ? amount : -amount;
          const newBalance = (s.balance || 0) + reverseChange;
          const newHistory = (s.history || []).filter(h => {
            if ((h as any).transferId === transferId) return false;
            if ((h as any).paymentId === transferId) return false;
            if (h.id === `trans_${transferId}`) return false;
            return true;
          });
          await updateSupplier(entityCode, { balance: newBalance, history: newHistory });
        }
      } else if (entityType === 'EMPLOYEE' && entityCode) {
        const e = employees.find(x => x.code === entityCode);
        if (e) {
          // In employee: OUT added amount to balance, IN subtracted amount
          const reverseChange = isIncoming ? amount : -amount;
          const newBalance = (e.balance || 0) + reverseChange;
          const newHistory = (e.history || []).filter(h => {
            if ((h as any).transferId === transferId) return false;
            if ((h as any).paymentId === transferId) return false;
            if (h.id === `trans_${transferId}`) return false;
            return true;
          });
          await updateEmployee(entityCode, { balance: newBalance, history: newHistory });
        }
      }

      // 2. Remove from Treasury
      setTreasury(prev => prev.filter(t => t.id !== transferId));
      if (isOnline) {
        try {
          await deleteDoc(doc(db, 'treasury', transferId));
        } catch (e) {
          handleFirebaseError(e);
        }
      }

      return { success: true };
    } catch (err: any) {
      console.error('Error deleting transfer:', err);
      return { success: false, message: err?.message || 'حدث خطأ أثناء حذف التحويل' };
    }
  };


  const addExpense = async (data: { branchId?: BranchId; sub?: boolean; mg?: boolean; paymentMethod?: PaymentMethod; name: string; amount: number; date: string; notes?: string }) => {
     logOp('create', `تسجيل مصروف: ${data.name} - ${opMoney(data.amount)}`, [
       `البند: ${data.name}`, ...(data.paymentMethod && data.paymentMethod !== 'CASH' ? [`الحساب: ${data.paymentMethod}`] : []), `المبلغ (اتسحب من الخزنة): ${opMoney(data.amount)}`, `الخزنة: ${data.sub ? 'المرج (فرعية)' : data.mg ? 'خزنة المرج' : opBranch(data.branchId || 'MARG')}`, `التاريخ: ${data.date}`,
       ...(data.notes ? [`ملاحظات: ${data.notes}`] : [])
     ]);
     const tId = `EX${Date.now()}`;
     const description = `مصروفات: ${data.name} ${data.notes ? `(${data.notes})` : ''}`;
     const scE = getUserScope(currentUser);
     // المستخدم المقيّد بفرع مصروفه على فرعه بس؛ الفرعية بتتسجّل بس لمن عنده اختيار الخزنة (والأدمن)
     const wantSub = !!data.sub && canDo(currentUser, 'treasury.subChoose') && !(scE.restricted && scE.branch !== 'MARG');
     const wantMg = !wantSub && !!data.mg && canDo(currentUser, 'expenses.mgBox') && !(scE.restricted && scE.branch !== 'MARG');
     const branchId: BranchId = (wantSub || wantMg) ? 'MARG' : (scE.restricted ? (scE.branch as BranchId) : (data.branchId || 'MARG'));
     
     const transaction: TreasuryTransaction = {
         id: tId,
         branchId,
         ...(wantSub ? { subId: 'WS' } : wantMg ? { subId: 'MG' } : {}),
         date: data.date,
         credit: 0,
         debit: data.amount,
         balance: 0,
         paymentMethod: (['CASH','BANK_MISR','BANK_AHLY','VF_CASH_AYMAN','VF_CASH_KYRILLOS','INSTA_AYMAN','INSTA_KYRILLOS'].includes(String(data.paymentMethod)) ? data.paymentMethod : 'CASH') as PaymentMethod, 
         description
     };
     
     if(isOnline) {
        try { await setDoc(doc(db, 'treasury', tId), cleanDoc(transaction)); } catch (e) { handleFirebaseError(e); }
     } else {
        setTreasury(prev => [...prev, transaction]);
     }
  };

  // حذف منطقة (للمدير بس): لو عليها عملاء لازم تنقلهم لمنطقة تانية (بنغيّر حقل المنطقة بس، الأرصدة والحسابات ما بتتلمسش)
  const writeHiddenAreas = async (next: string[]) => {
    setHiddenAreaKeys(next); setHiddenAreasState(next);
    try { await setDoc(doc(db, 'settings', 'general'), { hiddenAreas: next }, { merge: true }); } catch (e) { handleFirebaseError(e); }
  };
  const deleteArea = async (branchId: BranchId, area: string, moveTo?: string) => {
    if (!isFullAdmin(currentUser)) throw new Error('حذف المناطق للمدير العام بس.');
    if (!isOnline) throw new Error('لازم تكون أونلاين عشان تحذف منطقة.');
    const a = String(area || '').trim(); if (!a) return;
    const mine = (customers as any[]).filter(c => (c.branchId || 'MARG') === branchId && String(c.area || '').trim() === a);
    const target = String(moveTo || '').trim();
    if (mine.length && (!target || target === a)) throw new Error('اختار منطقة تانية تنقل لها العملاء.');
    for (const c of mine) {
      await runAsSystem(() => updateDoc(doc(db, 'customers', String(c.code)), { area: target }));
    }
    if (mine.length) {
      const codes = new Set(mine.map(c => String(c.code)));
      setCustomers(prev => prev.map(c => codes.has(String(c.code)) ? { ...c, area: target } : c));
    }
    const key = `${branchId}|${a}`;
    const next = hiddenAreas.includes(key) ? hiddenAreas : [...hiddenAreas, key];
    await writeHiddenAreas(next);
    logOp('delete', `حذف منطقة "${a}" (${branchId === 'NOZHA' ? 'النزهة' : 'المرج'})`, mine.length ? [`اتنقل ${mine.length} عميل لمنطقة "${target}"`] : ['من غير عملاء']);
  };
  // نقل حركة خزنة اتسجّلت في خزنة غلط (فرعية/فرع تاني) للخزنة الصح. بيغيّر الفرع بس ويشيل الفرعية؛ المبلغ وحساب العميل ما بيتغيروش
  const moveTreasuryEntryBranch = async (id: string, branchId: BranchId): Promise<{ success: boolean; message?: string }> => {
    if (!isFullAdmin(currentUser)) return { success: false, message: 'النقل للمدير العام بس.' };
    if (!isOnline) return { success: false, message: 'لازم تكون أونلاين.' };
    const t: any = (treasury as any[]).find(x => String(x.id) === String(id));
    if (!t) return { success: false, message: 'الحركة مش موجودة.' };
    try {
      await runAsSystem(() => updateDoc(doc(db, 'treasury', String(id)), { branchId, subId: branchId === 'MARG' ? 'MG' : '' } as any));
      setTreasury(prev => prev.map((x: any) => String(x.id) === String(id) ? (() => { const n = { ...x, branchId, subId: branchId === 'MARG' ? 'MG' : '' }; return n; })() : x));
      logOp('update', `نقل حركة خزنة ${opMoney(Number(t.credit || t.debit || t.amount || 0))} من ${opBranch(t.branchId || 'MARG')}${t.subId ? ' (فرعية)' : ''} إلى ${opBranch(branchId)}`, [`البيان: ${t.description || ''}`]);
      return { success: true };
    } catch (e: any) { return { success: false, message: String(e?.message || e) }; }
  };
  const restoreArea = async (branchId: BranchId, area: string) => {
    if (!isFullAdmin(currentUser)) return;
    const key = `${branchId}|${String(area).trim()}`;
    await writeHiddenAreas(hiddenAreas.filter(k => k !== key));
  };

  // قائمة أسماء السواقين/المناديب اللي بتظهر في اختيار الفاتورة (للمدير العام بس). بتتخزن في settings/general ومفيش أي تأثير على الحسابات
  const saveDriverNames = async (names: string[]) => {
    if (currentUser?.username !== 'admin' && !isFullAdmin(currentUser)) throw new Error('تعديل قائمة السواقين للمدير بس.');
    const seen = new Set<string>();
    const next = (names || []).map(n => String(n || '').replace(/\s+/g, ' ').trim()).filter(n => n && !seen.has(n) && (seen.add(n), true));
    logOp('update', 'تعديل قائمة السواقين/المناديب', [`الأسماء: ${next.join('، ') || 'فاضية'}`]);
    setDriverNamesState(next);
    try { await setDoc(doc(db, 'settings', 'general'), { driverNames: next }, { merge: true }); } catch (e) { handleFirebaseError(e); }
  };

  // مسح رصيد إكرامية العمال: بيبدأ العدّ من دلوقتي. مفيش فواتير ولا حركات خزنة بتتمسح (الصرف المسجّل قبل كده يفضل في الخزنة)
  const resetGratuity = async (scope: 'ALL' | 'MARG' | 'NOZHA', fromMs?: number) => {
    const nowMs = fromMs && fromMs > 1.4e12 ? fromMs : Date.now();
    const next = { ...gratuityStart, ...(scope === 'ALL' ? { MARG: nowMs, NOZHA: nowMs } : { [scope]: nowMs }) };
    logOp('update', `مسح رصيد إكرامية العمال (${scope === 'ALL' ? 'الفرعين' : scope === 'MARG' ? 'المرج' : 'النزهة'})`, [`بداية العدّ الجديدة: ${new Date(nowMs).toLocaleString('en-GB')}`]);
    setGratuityStart(next);
    if (isOnline) { try { await setDoc(doc(db, 'settings', 'general'), { gratuityStart: next }, { merge: true }); } catch (e) { handleFirebaseError(e); } }
  };

  const addOpeningBalance = async (data: { branchId?: BranchId; amount: number; date: string; paymentMethod: PaymentMethod; notes?: string }) => {
     logOp('create', `إضافة رصيد افتتاحي للخزنة ${opMoney(data.amount)}`, [
       `المبلغ: ${opMoney(data.amount)}`, `الحساب: ${opPm(data.paymentMethod)}`, `الفرع: ${opBranch(data.branchId || 'MARG')}`, `التاريخ: ${data.date}`,
       ...(data.notes ? [`ملاحظات: ${data.notes}`] : [])
     ]);
     const nowOp = new Date();
     const tId = `OP${nowOp.getTime()}`;
     const description = `رصيد افتتاحي ${data.notes ? `- ${data.notes}` : ''}`;
     const branchId: BranchId = data.branchId || 'MARG';
     // نفس باقي الحركات: التاريخ بالوقت + وقت التسجيل، علشان يظهر في مكانه الصحيح بعد الإقفال وفي فلتر يوم العمل
     const opDate = (data.date && data.date.includes(':')) ? data.date : `${data.date || nowOp.toISOString().split('T')[0]} ${nowOp.toTimeString().split(' ')[0]}`;
     
     const transaction: TreasuryTransaction = {
         id: tId,
         branchId,
         date: opDate,
         credit: data.amount,
         debit: 0,
         balance: 0,
         paymentMethod: data.paymentMethod,
         description,
         type: 'INCOME',
         amount: data.amount,
         createdAt: nowOp.toISOString(),
         timestamp: nowOp.getTime()
     };
     
     // الحركة بتظهر فوراً (التحديث المحلي)، وبعدين بتتحفظ في قاعدة البيانات
     setTreasury(prev => [transaction, ...prev.filter(t => t.id !== tId)]);
     if (isOnline) {
        try { await setDoc(doc(db, 'treasury', tId), cleanDoc(transaction)); } catch (e) { handleFirebaseError(e); }
     }
  };

  const exportLedgerToExcel = (
    entityName: string, 
    entityCode: string, 
    history: any[], 
    currentBalance: number, 
    type: 'CUSTOMER' | 'SUPPLIER',
    isItemized: boolean = false
  ) => {
    let data: any[] = [];
    const isCustomer = type === 'CUSTOMER';
    const colDebit = 'مدين';
    const colCredit = 'دائن';

    if (isItemized) {
      data = history.map((r, idx) => ({
        'م': idx + 1,
        'التاريخ': r.date,
        'رقم الفاتورة': r.ref || '-',
        'الصنف / البيان': r.itemName || r.description,
        'الكمية (كرتونة)': (r.quantity !== undefined && r.quantity !== '-') ? r.quantity : '-',
        'السعر': (r.price !== undefined && r.price !== '-') ? r.price : '-',
        'الإجمالي': (r.lineTotal !== undefined && r.lineTotal !== '-') ? r.lineTotal : (r.debit > 0 ? r.debit : (r.credit > 0 ? r.credit : '-')),
        [colDebit]: r.debit > 0 ? r.debit : 0,
        [colCredit]: r.credit > 0 ? r.credit : 0,
        'الرصيد التراكمي': r.runningBalance !== undefined ? r.runningBalance : '-',
        'الحالة': typeof r.runningBalance === 'number' ? (r.runningBalance < 0 ? (isCustomer ? 'مدين (عليه)' : 'لنا') : r.runningBalance > 0 ? (isCustomer ? 'دائن (له)' : 'علينا') : 'متزن') : '-'
      }));
    } else {
      data = history.map((h, idx) => ({
        'م': idx + 1,
        'التاريخ': h.date,
        'البيان': h.description,
        [colDebit]: isCustomer ? (h.amount < 0 ? Math.abs(h.amount) : 0) : (h.amount < 0 ? Math.abs(h.amount) : 0),
        [colCredit]: isCustomer ? (h.amount > 0 ? h.amount : 0) : (h.amount > 0 ? h.amount : 0)
      }));
    }
    
    data.push({
      'م': '---',
      'التاريخ': '---',
      'رقم الفاتورة': '---',
      'الصنف / البيان': 'الرصيد الحالي النهائي',
      'الكمية (كرتونة)': '---',
      'السعر': '---',
      'الإجمالي': '---',
      [colDebit]: '---',
      [colCredit]: '---',
      'الرصيد التراكمي': currentBalance,
      'الحالة': currentBalance < 0 ? (isCustomer ? 'مدين (عليه)' : 'لنا') : currentBalance > 0 ? (isCustomer ? 'دائن (له)' : 'علينا') : 'متزن'
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "كشف الحساب");
    XLSX.writeFile(wb, `كشف_حساب_${isCustomer ? 'عميل' : 'مورد'}_${entityName}_${entityCode}.xlsx`);
  };

  const exportAllCustomersToExcel = () => {
     const data = customers.map(c => ({
         'الكود': c.code,
         'الاسم': c.name,
         'رقم الهاتف': c.phone,
         'الرصيد': c.balance
     }));
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Customers");
     XLSX.writeFile(wb, "All_Customers.xlsx");
  };

  const exportAllSuppliersToExcel = () => {
     const data = suppliers.map(s => ({
         'الكود': s.code,
         'الاسم': s.name,
         'رقم الهاتف': s.phone,
         'الرصيد': s.balance
     }));
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Suppliers");
     XLSX.writeFile(wb, "All_Suppliers.xlsx");
  };

  const clearLedger = async (entityType: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE', code: string) => {
      const cleanCode = (code || '').trim().toLowerCase();
      {
        const ent: any = entityType === 'CUSTOMER' ? customers.find(c => (c.code || '').trim().toLowerCase() === cleanCode)
          : entityType === 'SUPPLIER' ? suppliers.find(c => (c.code || '').trim().toLowerCase() === cleanCode)
          : employees.find(c => (c.code || '').trim().toLowerCase() === cleanCode);
        const lbl = entityType === 'CUSTOMER' ? 'العميل' : entityType === 'SUPPLIER' ? 'المورد' : 'الموظف';
        const supPurchases = entityType === 'SUPPLIER' ? purchases.filter(p => !p.isDeleted && String(p.supplierCode || '').trim().toLowerCase() === cleanCode) : [];
        logOp('delete', `تصفير كشف حساب ${lbl} ${ent?.name || code}`, [
          `${lbl}: ${ent?.name || ''} (${code})`,
          ...(entityType === 'SUPPLIER' ? [`رصيد المورد قبل التصفير (من الكشف): ${opMoney(calculateSupplierBalance(ent || {}, purchases))}`] : [`الرصيد قبل التصفير: ${opMoney(ent?.balance || 0)}`]),
          `عدد الحركات اللي اتمسحت من الكشف: ${(ent?.history || []).length}`,
          ...(entityType === 'CUSTOMER' ? [`عدد فواتير البيع اللي راحت سلة المهملات (قابلة للاسترجاع): ${invoices.filter(i => !i.isDeleted && String(i.customerCode || '').trim().toLowerCase() === cleanCode).length}`] : []),
          ...(entityType === 'SUPPLIER' ? [`عدد فواتير المشتريات اللي اتمسحت: ${supPurchases.length}`] : []),
          'بعد التصفير: الرصيد = 0'
        ], code);
      }
      return quietOps(async () => {
      if(entityType === 'CUSTOMER') {
          // فواتير العميل تروح سلة المهملات (قابلة للاسترجاع) ويتردّ مخزنها وتتشال دفعاتها من الخزنة زي حذف الفاتورة
          const custInvIds = invoices
            .filter(i => !i.isDeleted && String(i.customerCode || '').trim().toLowerCase() === cleanCode)
            .map(i => String(i.id));
          for (const iid of custInvIds) { await deleteInvoice(iid); }
          await updateCustomer(code, { balance: 0, history: [] });
      } else if (entityType === 'SUPPLIER') {
          const ids = purchases
            .filter(p => !p.isDeleted && String(p.supplierCode || '').trim().toLowerCase() === cleanCode)
            .map(p => String(p.id));
          for (const id of ids) { await deletePurchase(id); }
          await updateSupplier(code, { balance: 0, history: [], openingBalance: 0 });
      } else if (entityType === 'EMPLOYEE') {
          await updateEmployee(code, { balance: 0, history: [] });
      }
      return true;
      });
  };

  // ترحيل: كشف العميل يبدأ من صفر، الفواتير تفضل في السجل (علامة مُرحّلة)، المخزن والخزنة والتقارير ما بتتأثرش
  const archiveCustomerStatement = async (code: string): Promise<boolean> => {
    const cleanCode = (code || '').trim().toLowerCase();
    const cust = customers.find(c => (c.code || '').trim().toLowerCase() === cleanCode);
    if (!cust) return false;
    const at = new Date().toISOString();
    const stmt = statementBalanceOf(cust, invoices);
    const invIds = invoices.filter(i => !i.isDeleted && !i.archivedAt && String(i.customerCode || '').trim().toLowerCase() === cleanCode).map(i => String(i.id));
    logOp('update', `ترحيل كشف حساب العميل ${cust.name} (بدء كشف جديد)`, [
      `العميل: ${cust.name} (${cust.code})`,
      `رقم الكشف وقت الترحيل: ${opMoney(stmt)}`,
      `عدد الحركات المرحّلة: ${(cust.history || []).length}`,
      `عدد الفواتير المرحّلة (باقية في السجل): ${invIds.length}`,
      'المخزن والخزنة والتقارير ما اتأثروش',
      'بعد الترحيل: الكشف والرصيد = 0'
    ], cust.code);
    return quietOps(async () => {
      const set = new Set(invIds);
      setInvoices(prev => prev.map(inv => set.has(String(inv.id)) ? { ...inv, archivedAt: at } : inv));
      for (const id of invIds) {
        try { await updateDoc(doc(db, 'invoices', id), { archivedAt: at }); } catch (e) { console.error('archive invoice failed', id, e); }
      }
      await updateCustomer(cust.code, {
        archives: [...(cust.archives || []), { at, balance: stmt, history: cust.history || [], invoiceIds: invIds }],
        history: [],
        balance: 0
      });
      return true;
    });
  };

  // ترحيل كشف مورد: الكشف يبدأ من صفر، الفواتير تفضل، المخزن والخزنة ما بيتأثروش
  const archiveSupplierStatement = async (code: string): Promise<boolean> => {
    const cleanCode = (code || '').trim().toLowerCase();
    const sup = suppliers.find(s => (s.code || '').trim().toLowerCase() === cleanCode);
    if (!sup) return false;
    const at = new Date().toISOString();
    const stmt = calculateSupplierBalance(sup, purchases);
    const pIds = purchases.filter(p => !p.isDeleted && !p.archivedAt && String(p.supplierCode || '').trim().toLowerCase() === cleanCode).map(p => String(p.id));
    logOp('update', `ترحيل كشف حساب المورد ${sup.name} (بدء كشف جديد)`, [
      `المورد: ${sup.name} (${sup.code})`,
      `رقم الكشف وقت الترحيل: ${opMoney(stmt)}`,
      `عدد الحركات المرحّلة: ${(sup.history || []).length}`,
      `عدد فواتير المشتريات المرحّلة (باقية في السجل): ${pIds.length}`,
      'المخزن والخزنة ما اتأثروش',
      'بعد الترحيل: الكشف والرصيد = 0'
    ], sup.code);
    return quietOps(async () => {
      const set = new Set(pIds);
      setPurchases(prev => prev.map(p => set.has(String(p.id)) ? { ...p, archivedAt: at } : p));
      for (const id of pIds) {
        try { await updateDoc(doc(db, 'purchases', id), { archivedAt: at }); } catch (e) { console.error('archive purchase failed', id, e); }
      }
      await updateSupplier(sup.code, {
        archives: [...(sup.archives || []), { at, balance: stmt, openingBalance: Number(sup.openingBalance) || 0, history: sup.history || [], purchaseIds: pIds }],
        history: [],
        balance: 0,
        openingBalance: 0
      });
      return true;
    });
  };

  const undoArchiveSupplierStatement = async (code: string): Promise<boolean> => {
    const cleanCode = (code || '').trim().toLowerCase();
    const sup = suppliers.find(s => (s.code || '').trim().toLowerCase() === cleanCode);
    const list = sup?.archives || [];
    if (!sup || list.length === 0) return false;
    const last = list[list.length - 1];
    logOp('update', `إلغاء ترحيل كشف المورد ${sup.name}`, [
      `المورد: ${sup.name} (${sup.code})`,
      `رجوع الكشف المرحّل بتاريخ: ${last.at.slice(0, 10)}`,
      `عدد الحركات الراجعة: ${last.history.length}`,
      `عدد الفواتير الراجعة للكشف: ${last.purchaseIds.length}`
    ], sup.code);
    return quietOps(async () => {
      const set = new Set(last.purchaseIds);
      setPurchases(prev => prev.map(p => set.has(String(p.id)) ? (({ archivedAt, ...rest }) => rest as any)(p) : p));
      for (const id of last.purchaseIds) {
        try { await updateDoc(doc(db, 'purchases', id), { archivedAt: null as any }); } catch (e) { console.error('unarchive purchase failed', id, e); }
      }
      await updateSupplier(sup.code, {
        archives: list.slice(0, -1),
        history: [...last.history, ...(sup.history || [])],
        balance: (Number(sup.balance) || 0) + (Number(last.balance) || 0),
        openingBalance: (Number(sup.openingBalance) || 0) + (Number(last.openingBalance) || 0)
      });
      return true;
    });
  };

  const undoArchiveCustomerStatement = async (code: string): Promise<boolean> => {
    const cleanCode = (code || '').trim().toLowerCase();
    const cust = customers.find(c => (c.code || '').trim().toLowerCase() === cleanCode);
    const list = cust?.archives || [];
    if (!cust || list.length === 0) return false;
    const last = list[list.length - 1];
    logOp('update', `إلغاء ترحيل كشف العميل ${cust.name}`, [
      `العميل: ${cust.name} (${cust.code})`,
      `رجوع الكشف المرحّل بتاريخ: ${last.at.slice(0, 10)}`,
      `عدد الحركات الراجعة: ${last.history.length}`,
      `عدد الفواتير الراجعة للكشف: ${last.invoiceIds.length}`
    ], cust.code);
    return quietOps(async () => {
      const set = new Set(last.invoiceIds);
      setInvoices(prev => prev.map(inv => set.has(String(inv.id)) ? (({ archivedAt, ...rest }) => rest as any)(inv) : inv));
      for (const id of last.invoiceIds) {
        try { await updateDoc(doc(db, 'invoices', id), { archivedAt: null as any }); } catch (e) { console.error('unarchive invoice failed', id, e); }
      }
      await updateCustomer(cust.code, {
        archives: list.slice(0, -1),
        history: [...last.history, ...(cust.history || [])],
        balance: (Number(cust.balance) || 0) + (Number(last.balance) || 0)
      });
      return true;
    });
  };

  const cleanCorruptedSupplierOpeningBalance = async (code: string) => {
    const cleanCode = (code || '').trim();
    const s = suppliers.find(item => item.code.toLowerCase() === cleanCode.toLowerCase());
    if (!s) return;
    const cleanHistory = (s.history || []).filter(h => !h.description?.includes('رصيد افتتاحي') && Math.abs(Number(h.amount) || 0) < 100000000);
    const updated: Supplier = {
      ...s,
      openingBalance: 0,
      history: cleanHistory
    };
    setSuppliers(prev => prev.map(item => item.code.toLowerCase() === cleanCode.toLowerCase() ? updated : item));
    if (isOnline) {
      try {
        await updateDoc(doc(db, 'suppliers', cleanCode), {
          openingBalance: 0,
          history: cleanHistory
        });
      } catch (e) {
        console.error("Clean supplier error:", e);
      }
    }
  };

  const clearTreasury = async () => {
      logOp('delete', `تصفير الخزنة بالكامل (${treasury.length} حركة)`, [
        `عدد الحركات اللي اتمسحت: ${treasury.length}`,
        `إجمالي الوارد: ${opMoney(treasury.reduce((a, t) => a + (Number(t.credit) || 0), 0))}`,
        `إجمالي المنصرف: ${opMoney(treasury.reduce((a, t) => a + (Number(t.debit) || 0), 0))}`
      ]);
      if (isOnline) {
          const q = query(collection(db, 'treasury'));
          const snapshot = await getDocs(q);
          const promises = snapshot.docs.map(d => deleteDoc(d.ref));
          await Promise.all(promises);
      }
      setTreasury([]);
      return true;
  };

  // يرجّع المجموعات المكررة (نفس فاتورة المشتريات + نفس المبلغ والحساب)؛ الأقدم هو الأصلي والباقي زيادة
  const findDuplicateTreasury = (): { key: string; keep: TreasuryTransaction; extras: TreasuryTransaction[] }[] => {
    const tsOf = (t: any) => Number(t.timestamp) || Date.parse(t.createdAt || '') || Number((String(t.id).match(/\d{10,}/) || [0])[0]) || 0;
    const groups = new Map<string, TreasuryTransaction[]>();
    treasury.forEach(t => {
      const inv = String(t.invoiceNumber || '').replace(/^#/, '').trim();
      const isPurchasePay = t.source === 'PURCHASE' || String(t.description || '').includes('سداد دفعة للمورد');
      if (!inv || !isPurchasePay) return;
      const key = [inv, t.paymentMethod || 'CASH', t.branchId || 'MARG', Number(t.debit || 0), Number(t.credit || 0), t.description || ''].join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(t);
    });
    const out: { key: string; keep: TreasuryTransaction; extras: TreasuryTransaction[] }[] = [];
    groups.forEach((list, key) => {
      if (list.length < 2) return;
      const sorted = [...list].sort((a, b) => tsOf(a) - tsOf(b) || String(a.id).localeCompare(String(b.id)));
      out.push({ key, keep: sorted[0], extras: sorted.slice(1) });
    });
    return out;
  };

  const removeTreasuryTransactions = async (ids: string[]): Promise<number> => {
    {
      const rows = treasury.filter(t => ids.includes(t.id));
      logOp('delete', `حذف ${ids.length} حركة مكررة من الخزنة`, [
        `عدد الحركات: ${ids.length}`,
        `إجمالي قيمتها: ${opMoney(rows.reduce((a, t) => a + (Number(t.amount) || Number(t.debit) || Number(t.credit) || 0), 0))}`,
        ...rows.slice(0, 15).map(t => `${t.date} - ${t.description} - ${opMoney(t.amount || t.debit || t.credit)}`)
      ]);
    }
    let n = 0;
    for (const id of ids) {
      try { if (isOnline) await deleteDoc(doc(db, 'treasury', id)); n++; } catch (e) { handleFirebaseError(e); }
    }
    const set = new Set(ids);
    setTreasury(prev => prev.filter(t => !set.has(t.id)));
    return n;
  };

  // مسح حركة من الخزنة بس (للمدير العام): من غير ما يلمس العملاء/الموردين/الفواتير/الكشوف. لضبط رصيد الخزنة.
  const adminDeleteTreasuryEntry = async (id: string): Promise<{ success: boolean; message?: string }> => {
    if (!isFullAdmin(currentUser)) return { success: false, message: 'المسح من الخزنة للمدير العام بس.' };
    if (!isOnline) return { success: false, message: 'لازم تكون أونلاين.' };
    const t: any = treasury.find(x => String(x.id) === String(id));
    if (!t) return { success: false, message: 'الحركة مش موجودة.' };
    try {
      logOp('delete', `مسح حركة من الخزنة فقط (ضبط رصيد): ${t.description || ''}`, [
        `التاريخ: ${t.date}`, `البيان: ${t.description || ''}`, `دائن: ${opMoney(t.credit || 0)} / مدين: ${opMoney(t.debit || 0)}`,
        `الخزنة: ${t.subId === 'WS' ? 'المرج (فرعية)' : t.subId === 'MG' ? 'خزنة المرج' : opBranch(t.branchId || 'MARG')}`,
        'ملحوظة: المسح من سجل الخزنة بس، من غير أي تأثير على العملاء أو الموردين أو الفواتير'
      ]);
      // نسخة كاملة من الحركة في سلة الخزنة عشان تتسترجع بأمان
      await setDoc(doc(db, 'treasuryTrash', String(t.id)), cleanDoc({ deletedAt: new Date().toISOString(), by: currentUser?.username || '', entry: t }));
      // لو الحركة دفعة مشتريات: نسجّل إنها اتمسحت يدوي عشان الإصلاح التلقائي ما يرجّعهاش
      const m = String(t.id || '').match(/^T_PUR_(.+?)_(\d{10,}|HEAL)$/);
      const pid = m ? m[1] : (t.invoiceNumber ? String(t.invoiceNumber).replace(/^#/, '') : '');
      if (pid && String(t.id || '').startsWith('T_PUR_')) {
        await setDoc(doc(db, 'treasuryDeleted', String(t.id)), cleanDoc({ pId: pid, id: t.id, deletedAt: new Date().toISOString(), by: currentUser?.username || '' }));
        deletedTreasuryPidsRef.current.add(pid);
      }
      await deleteDoc(doc(db, 'treasury', String(t.id)));
      setTreasury(prev => prev.filter(x => String(x.id) !== String(t.id)));
      return { success: true };
    } catch (e) { handleFirebaseError(e); return { success: false, message: 'تعذّر المسح.' }; }
  };

  // استرجاع حركة اتمسحت من الخزنة (للمدير العام): بترجع بنفس بياناتها بالظبط
  const restoreTreasuryTrash = async (id: string): Promise<{ success: boolean; message?: string }> => {
    if (!isFullAdmin(currentUser)) return { success: false, message: 'الاسترجاع للمدير العام بس.' };
    if (!isOnline) return { success: false, message: 'لازم تكون أونلاين.' };
    const item: any = treasuryTrash.find(x => String(x.id) === String(id));
    if (!item || !item.entry) return { success: false, message: 'الحركة مش موجودة في السلة.' };
    const e: any = item.entry;
    if (treasury.some(x => String(x.id) === String(e.id))) return { success: false, message: 'الحركة دي موجودة بالفعل في الخزنة.' };
    try {
      logOp('create', `استرجاع حركة للخزنة: ${e.description || ''}`, [`التاريخ: ${e.date}`, `دائن: ${opMoney(e.credit || 0)} / مدين: ${opMoney(e.debit || 0)}`]);
      await setDoc(doc(db, 'treasury', String(e.id)), cleanDoc(e));
      setTreasury(prev => prev.some(x => String(x.id) === String(e.id)) ? prev : [...prev, e]);
      await deleteDoc(doc(db, 'treasuryTrash', String(id))).catch(() => {});
      await deleteDoc(doc(db, 'treasuryDeleted', String(e.id))).catch(() => {});
      return { success: true };
    } catch (err) { handleFirebaseError(err); return { success: false, message: 'تعذّر الاسترجاع.' }; }
  };

  // إقفال اليوم: بيسجّل حركة "إقفال" لكل حساب رصيده مش صفر (بالعكس) فالرصيد يبقى صفر، من غير ما يمسح أي سجل.
  // وبعدها (اختياري) حركة "رصيد افتتاحي" لبداية اليوم. الحركتين معلّمين source DAY_CLOSE / DAY_OPEN عشان مايدخلوش في إجمالي الوارد/الصادر.
  const closeTreasuryDay = async (data: { sub?: boolean; box?: 'WS' | 'MG'; scopeBranch: 'ALL' | BranchId; accounts: PaymentMethod[]; openings: Partial<Record<PaymentMethod, number>>; openingBranch: BranchId; date: string; notes?: string }) => {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const now = Date.now();
    const groupId = `CLOSE_${now}`;
    const day = data.date || new Date().toISOString().split('T')[0];
    const timeStr = new Date().toTimeString().split(' ')[0];
    const fullDate = day.includes(':') ? day : `${day} ${timeStr}`;
    const isSub = !!data.sub;
    const subKey: 'WS' | 'MG' = data.box === 'MG' ? 'MG' : 'WS';
    const subSfx = subKey === 'MG' ? '_G' : '_S';
    const branches: BranchId[] = isSub ? ['MARG'] : (data.scopeBranch === 'ALL' ? ['MARG', 'NOZHA'] : [data.scopeBranch]);
    const docs: TreasuryTransaction[] = [];
    let seq = 0;
    for (const b of branches) {
      for (const pm of data.accounts) {
        const bal = r2(treasury
          .filter(t => (t.branchId || 'MARG') === b && (t.paymentMethod || 'CASH') === pm && (isSub ? (t as any).subId === subKey : !(t as any).subId))
          .reduce((a, t) => a + (Number(t.credit) || 0) - (Number(t.debit) || 0), 0));
        if (bal === 0) continue;
        seq++;
        docs.push({
          id: `CLS${now}_${b}_${pm}${isSub ? subSfx : ''}`, branchId: b, date: fullDate, ...(isSub ? { subId: subKey } : {}),
          credit: bal < 0 ? -bal : 0, debit: bal > 0 ? bal : 0, balance: 0,
          paymentMethod: pm, source: 'DAY_CLOSE', groupId, amount: Math.abs(bal),
          description: `إقفال ${isSub ? (subKey === 'MG' ? 'خزنة المرج' : 'الخزنة الفرعية') : 'اليوم'} - تصفير رصيد ${opPm(pm)}${data.notes ? ` - ${data.notes}` : ''}`,
          createdAt: new Date(now).toISOString(), timestamp: now + seq
        } as TreasuryTransaction);
      }
    }
    const closed = docs.length;
    let opened = 0;
    for (const pm of data.accounts) {
      const amt = r2(Number(data.openings?.[pm]) || 0);
      if (amt <= 0) continue;
      seq++; opened++;
      docs.push({
        id: `OPN${now}_${data.openingBranch}_${pm}${isSub ? subSfx : ''}`, branchId: isSub ? 'MARG' : data.openingBranch, date: fullDate, ...(isSub ? { subId: subKey } : {}),
        credit: amt, debit: 0, balance: 0, paymentMethod: pm, source: 'DAY_OPEN', groupId, amount: amt,
        description: `رصيد افتتاحي - بداية يوم${data.notes ? ` - ${data.notes}` : ''}`,
        createdAt: new Date(now).toISOString(), timestamp: now + 1000 + seq
      } as TreasuryTransaction);
    }
    if (docs.length === 0) return { closed: 0, opened: 0, groupId };
    logOp('create', `إقفال الخزنة وبدء يوم جديد (${closed} إقفال، ${opened} رصيد افتتاحي)`, docs.map(d =>
      `${d.source === 'DAY_CLOSE' ? 'إقفال' : 'افتتاحي'} - ${opBranch(d.branchId || 'MARG')} - ${opPm(d.paymentMethod)} - ${opMoney(d.amount || 0)}`));
    if (isOnline) {
      for (const d of docs) {
        try { await setDoc(doc(db, 'treasury', d.id), cleanDoc(d)); } catch (e) { handleFirebaseError(e); }
      }
    } else {
      setTreasury(prev => [...prev, ...docs]);
    }
    return { closed, opened, groupId };
  };

  // تصحيح مبلغ إقفال اتسجل غلط (مثلاً حركة اتحذفت بعد الإقفال): بيغيّر مبلغ حركة الإقفال نفسها بس — مفيش وارد/صادر بيتأثر
  const adjustTreasuryClose = async (id: string, newAmount: number): Promise<boolean> => {
    const t: any = treasury.find(x => x.id === id);
    if (!t || t.source !== 'DAY_CLOSE') return false;
    const amt = Math.round((Number(newAmount) || 0) * 100) / 100;
    if (amt < 0 || !isFinite(amt)) return false;
    const oldAmt = Number(t.debit) || Number(t.credit) || 0;
    if (amt === oldAmt) return true;
    const isDebit = (Number(t.debit) || 0) > 0;
    const note = ` [اتصحح: ${opMoney(oldAmt)} ← ${opMoney(amt)}]`;
    const upd: any = { debit: isDebit ? amt : 0, credit: isDebit ? 0 : amt, amount: amt, description: String(t.description || '').replace(/\s*\[اتصحح:[^\]]*\]\s*$/, '') + note };
    logOp('update', `تصحيح مبلغ إقفال - ${opBranch(t.branchId || 'MARG')} - ${opPm(t.paymentMethod)}`, [`من ${opMoney(oldAmt)} إلى ${opMoney(amt)}`]);
    try { if (isOnline) await setDoc(doc(db, 'treasury', t.id), cleanDoc({ ...t, ...upd }), { merge: true }); } catch (e) { handleFirebaseError(e); return false; }
    setTreasury(prev => prev.map(x => x.id === id ? { ...x, ...upd } : x));
    return true;
  };

  const undoTreasuryClose = async (groupId: string): Promise<number> => {
    const rows = treasury.filter(t => t.groupId === groupId && (t.source === 'DAY_CLOSE' || t.source === 'DAY_OPEN'));
    if (rows.length === 0) return 0;
    logOp('delete', `التراجع عن إقفال الخزنة (${rows.length} حركة)`, rows.map(t => `${t.description} - ${opMoney(t.amount || 0)}`));
    let n = 0;
    for (const t of rows) {
      try { if (isOnline) await deleteDoc(doc(db, 'treasury', t.id)); n++; } catch (e) { handleFirebaseError(e); }
    }
    const ids = new Set(rows.map(t => t.id));
    setTreasury(prev => prev.filter(t => !ids.has(t.id)));
    return n;
  };

  const seedDatabase = async () => {
    // Disabled to protect real cloud database from being polluted with test/mock items
    console.warn("Seeding mock data is permanently disabled to protect real cloud Firestore data.");
    alert("تم تعطيل حقن البيانات التجريبية لحماية قاعدة البيانات الحقيقية للشركة على سحابة Firebase.");
  };

  const updateSystemLogo = async (base64: string) => {
      if(isOnline) {
          await setDoc(doc(db, 'settings', 'general'), { logo: base64 }, { merge: true });
      }
      setCompanyLogo(base64);
  };

  // --- Printing Helper (Shared CSS) ---
  const getPrintStyle = () => `
    :root { --primary-color: #000; --border-color: #000; }
    @page { 
      size: A4 portrait; 
      margin: 6mm 10mm 6mm 10mm; 
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body { 
      font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; 
      padding: 0;
      margin: 0;
      direction: rtl; 
      background-color: #fff;
      font-size: 17px; 
      color: #000;
      line-height: 1.3;
    }
    .invoice-container { 
      background: white; 
      width: 100%; 
      max-width: 100%;
      min-height: 275mm;
      height: 275mm;
      margin: 0 auto; 
      position: relative; 
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      box-sizing: border-box;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      page-break-after: avoid !important;
      break-after: avoid !important;
    }
    .invoice-main-content {
      width: 100%;
      display: flex;
      flex-direction: column;
    }
    .header { 
      display: grid; 
      grid-template-columns: 1fr auto 1fr; 
      align-items: center; 
      border-bottom: 3px solid #000; 
      padding-bottom: 8px; 
      margin-bottom: 10px; 
    }
    .company-info { text-align: right; }
    .company-info h1 { 
      margin: 0; 
      font-size: 38px; 
      font-weight: 900; 
      line-height: 1.3; 
      color: #000; 
      letter-spacing: -0.5px;
    }
    .company-info p { 
      margin: 10px 0 0 0; 
      color: #1f2937; 
      font-size: 20px; 
      font-weight: 800; 
    }
    .logo-box { display: flex; justify-content: center; align-items: center; text-align: center; }
    .invoice-title { text-align: left; }
    .invoice-title h2 { 
      margin: 0; 
      font-size: 24px; 
      color: #000; 
      text-transform: uppercase; 
      border: 3px solid #000; 
      padding: 6px 20px; 
      display: inline-block; 
      font-weight: 900; 
      border-radius: 8px; 
      background-color: #f8fafc;
    }
    .logo-box img { 
      max-height: 85px; 
      max-width: 260px; 
      border: 2.5px solid #0ea5e9; 
      border-radius: 8px; 
      box-shadow: 0 2px 4px rgba(0,0,0,0.1); 
      padding: 3px; 
      background: white; 
      object-fit: contain; 
    }
    .info-bar { 
      display: flex; 
      justify-content: space-between; 
      align-items: center; 
      margin-bottom: 10px; 
      border: 2.5px solid #000; 
      padding: 8px 16px; 
      border-radius: 8px; 
      font-size: 16px; 
      background-color: #f8fafc; 
    }
    .info-item { display: flex; flex-direction: column; align-items: center; }
    .info-label { font-weight: 800; color: #475569; margin-bottom: 2px; font-size: 14px; }
    .info-value { font-weight: 900; font-size: 18.5px; color: #000; }
    table { 
      width: 100%; 
      border-collapse: collapse; 
      margin-bottom: 10px; 
      border: 2.5px solid #000; 
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    th { 
      background-color: #e2e8f0; 
      color: #000; 
      font-weight: 900; 
      padding: 8px 6px; 
      border: 2px solid #000; 
      font-size: 18px; 
      text-align: center;
    }
    td { 
      padding: 7px 8px; 
      border: 1.5px solid #000; 
      font-weight: 800; 
      font-size: 17px; 
      text-align: center; 
      color: #000; 
    }
    .totals-section { 
      display: flex; 
      justify-content: space-between; 
      align-items: flex-start; 
      margin-top: 8px;
      width: 100%;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .totals-box { 
      width: 400px; 
      border: 3px solid #000; 
      border-radius: 6px; 
      overflow: hidden; 
      background-color: #fff;
    }
    .total-row { 
      display: flex; 
      justify-content: space-between; 
      padding: 6px 12px; 
      border-bottom: 1.5px solid #cbd5e1; 
      font-size: 17px; 
      font-weight: 800; 
    }
    .total-row.main { 
      font-weight: 900; 
      font-size: 20px; 
      border-bottom: 2.5px solid #000; 
      background-color: #f1f5f9; 
    }
    .total-row.final { 
      background-color: #000; 
      color: #fff; 
      border-bottom: none; 
      font-size: 22px; 
      font-weight: 900; 
      padding: 8px 12px; 
    }
    .invoice-bottom-pinned {
      width: 100%;
      margin-top: auto;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .signatures { 
      margin-bottom: 14px; 
      display: flex; 
      justify-content: space-between; 
      padding: 0 45px; 
      font-size: 18px; 
      font-weight: 900; 
    }
    .sig-box { text-align: center; width: 170px; }
    .sig-line { border-top: 2.5px solid #000; margin-top: 30px; width: 100%; }
    .footer-bar { 
      padding-top: 8px; 
      border-top: 2.5px solid #000; 
      width: 100%; 
      display: flex; 
      justify-content: center; 
      align-items: center; 
      font-size: 16px; 
      font-weight: 900; 
      color: #000; 
    }
    .contact-info { display: flex; gap: 20px; flex-direction: row; align-items: center; }
    .contact-info a, .contact-info span { text-decoration: none !important; color: #000 !important; }
    @media print { 
      html, body { 
        height: 100% !important; 
        max-height: 100% !important; 
        margin: 0 !important;
        padding: 0 !important;
        overflow: hidden !important; 
      } 
      .invoice-container { 
        border: none; 
        padding: 0; 
        width: 100% !important; 
        max-width: 100% !important; 
        height: 275mm !important;
        min-height: 275mm !important;
        max-height: 275mm !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        page-break-after: avoid !important;
        break-after: avoid !important;
        page-break-before: avoid !important;
        break-before: avoid !important;
      } 
      .invoice-bottom-pinned {
        margin-top: auto !important;
      }
    }
  `;

  // ... (Print functions use the same logo image tag)
  const printInvoice = (invoice: SalesInvoice) => {
    const cust = customers.find(c => c.code === invoice.customerCode);
    const liveCustomerBalance = (invoice as any).liveCustomerBalance !== undefined
      ? (invoice as any).liveCustomerBalance
      : (cust ? cust.balance : (invoice.currentBalance !== undefined ? invoice.currentBalance : 0));
    const linkedPaid = getLinkedPaidTotal(invoice, cust);
    const paidAmount = (invoice.paidAmount !== undefined ? invoice.paidAmount : (invoice.paid || 0)) + linkedPaid;
    const remainingAmount = Math.max(0, (invoice.remainingAmount !== undefined
      ? invoice.remainingAmount
      : (invoice.total - (paidAmount - linkedPaid))) - linkedPaid);

    // 1. حساب قديم / مديونية سابقة: الاعتماد على القيمة المسجلة وقت إصدار الفاتورة
    let oldDebt = invoice.previousBalance !== undefined ? invoice.previousBalance : 0;
    if (Object.is(oldDebt, -0) || Math.abs(oldDebt) < 0.0001) oldDebt = 0;

    // 2. إجمالي الحساب بعد الفاتورة = الحساب القديم + المتبقي من الفاتورة
    let totalAfterInvoice = invoice.currentBalance !== undefined
      ? invoice.currentBalance + ((invoice as any).liveCustomerBalance !== undefined ? 0 : linkedPaid)
      : (oldDebt - remainingAmount);
    // رصيد العميل الحالي (دلوقتي) في كشف الحساب: بيتعرض لوحده تحت إجمالي وقت الإصدار
    const currentLiveBal: number | undefined = cust ? customerBalanceOf(cust) : (invoice as any).liveCustomerBalance;
    // الأرقام من كشف الحساب نفسه (تطابق الكشف دايماً حتى لو حركات قبل الفاتورة اتعدّلت)
    const stmtBal = getInvoiceStatementBalances(cust, invoices, invoice);
    if (stmtBal) { oldDebt = stmtBal.prev; totalAfterInvoice = stmtBal.after; }
    if (Object.is(oldDebt, -0) || Math.abs(oldDebt) < 0.0001) oldDebt = 0;
    if (Object.is(totalAfterInvoice, -0) || Math.abs(totalAfterInvoice) < 0.0001) totalAfterInvoice = 0;

    const printWindow = window.open('', '_blank', 'width=1000,height=800');
    if (!printWindow) {
      alert("يرجى السماح بالنوافذ المنبثقة (Popups) لطباعة الفاتورة");
      return;
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>فاتورة مبيعات - ${invoice.id}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
        <style>${getPrintStyle()}</style>
      </head>
      <body>
        <div class="invoice-container">
          <div class="invoice-main-content">
            <div class="header">
              <div class="company-info">
                <h1>بورصة النجار</h1>
                <p>لتجارة البيض</p>
              </div>
              <div class="logo-box">
                <img src="${companyLogo || '/logo.png'}" alt="Logo" onerror="this.style.display='none'"/>
              </div>
              <div class="invoice-title">
                <h2>فاتورة مبيعات</h2>
              </div>
            </div>
            
            <div class="info-bar">
               <div class="info-item"><span class="info-label">العميل</span><span class="info-value">${invoice.customerName}</span></div>
               <div class="info-item"><span class="info-label">كود العميل</span><span class="info-value" style="font-family: monospace;">${invoice.customerCode}</span></div>
               <div class="info-item"><span class="info-label">رقم الفاتورة</span><span class="info-value" style="font-family: monospace;">${invoice.id}</span></div>
               <div class="info-item"><span class="info-label">التاريخ</span><span class="info-value">${invoice.date}</span></div>
               <div class="info-item"><span class="info-label">الوقت</span><span class="info-value">${invoice.time}</span></div>
            </div>

            <table>
              <thead>
                <tr><th style="width: 50px;">م</th><th>الصنف</th><th style="width: 110px;">الكمية</th><th style="width: 130px;">السعر</th><th style="width: 160px;">الإجمالي</th></tr>
              </thead>
              <tbody>
                ${invoice.items.map((item, index) => `
                  <tr>
                    <td style="text-align: center;">${index + 1}</td>
                    <td style="text-align: center; padding-right: 10px;">${item.itemName}</td>
                    <td style="text-align: center;">${item.quantity}</td>
                    <td style="text-align: center;">${item.price.toLocaleString()}</td>
                    <td style="text-align: center;">${item.total.toLocaleString()}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
            
            <div class="totals-section">
              <div style="flex: 1;"></div>
              <div style="border: 2px solid #000; border-radius: 6px; padding: 0 10px; text-align: center; min-width: 78px; height: 50px; box-sizing: border-box; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; margin-inline-end: 10px; align-self: flex-start;">
                <div style="font-size: 10px; font-weight: 800; color: #374151; line-height: 1.2; margin-bottom: 2px;">إجمالي الأطباق</div>
                <div style="font-size: 20px; font-weight: 900; line-height: 1; padding-bottom: 5px; letter-spacing: 0; direction: ltr;">${String(invoiceTotalQty(invoice.items))}</div>
              </div>
              <div class="totals-box">
                ${(invoice.discount || 0) > 0 ? `<div class="total-row"><span>إجمالي الأصناف:</span><span>${((invoice.total || 0) + (invoice.discount || 0)).toLocaleString()} ج.م</span></div><div class="total-row"><span>خصم${invoice.discountPct ? ` (${invoice.discountPct}%)` : ''}:</span><span>- ${Number(invoice.discount).toLocaleString()} ج.م</span></div>` : ''}
                ${(invoice.discount || 0) > 0 ? '' : `<div class="total-row main">
                  <span>إجمالي الفاتورة:</span>
                  <strong>${invoice.total.toLocaleString()} ج.م</strong>
                </div>`}
                <div class="total-row" style="color: #1f2937;">
                  <span>المديونية السابقة:</span>
                  <span style="direction: ltr;">${oldDebt.toLocaleString()} ج.م</span>
                </div>
                <div class="total-row" style="color: #1f2937; font-weight: 800;">
                  <span>الإجمالي قبل الدفعة:</span>
                  <span style="direction: ltr;">${(() => { const v = Math.round((totalAfterInvoice - paidAmount) * 100) / 100; return (Math.abs(v) < 0.005 ? 0 : v).toLocaleString(); })()} ج.م</span>
                </div>
                <div class="total-row" style="color: ${paidAmount > 0 ? '#047857' : '#4b5563'}; font-size: 17.5px;">
                  <span>دفعة مسددة:</span>
                  <strong>${paidAmount.toLocaleString()} ج.م</strong>
                </div>
                <div class="total-row final">
                  <span>الإجمالي:</span>
                  <span style="direction: ltr;">${totalAfterInvoice.toLocaleString()} ج.م</span>
                </div>
              ${currentLiveBal !== undefined ? `<div class="total-row" style="background: #f1f5f9; color: #1f2937; font-size: 14px; border-top: 2px solid #000;">
                <span>الرصيد الحالي:</span>
                <span dir="ltr">${Number(currentLiveBal).toLocaleString()} ج.م</span>
              </div>` : ''}
              </div>
            </div>
          </div>

          <div class="invoice-bottom-pinned">
            <div class="signatures" style="align-items:flex-end;">
              <div class="sig-box"><strong>المستلم</strong><div class="sig-line"></div></div>
              ${(invoice as any).driverName ? `<div class="sig-box"><strong>${(invoice as any).driverKind === 'PLATE' ? 'المندوب' : 'السائق'}</strong><div style="font-weight:700;font-size:13px;margin-top:2px;">${String((invoice as any).driverName).replace(/[<>&]/g, '')}</div><div class="sig-line"></div></div>` : ''}
              <div class="sig-box"><strong>توقيع الإدارة</strong><div class="sig-line"></div></div>
            </div>

            <div class="footer-bar">
               <div class="contact-info">
                  <span>للمبيعات والاستفسارات:</span>
                  <span dir="ltr">01280808532</span>
                  <span>-</span>
                  <span dir="ltr">01274688088</span>
                  <span>-</span>
                  <span dir="ltr">01000285428</span>
               </div>
            </div>
          </div>
        </div>

        <script>
          window.onload = function() {
            window.print();
            window.setTimeout(function(){ window.close(); }, 1000);
          }
        </script>
      </body>
      </html>
    `;
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  const printPurchaseInvoice = (purchase: Purchase) => {
     const printWindow = window.open('', '_blank', 'width=1000,height=800');
    if (!printWindow) {
      alert("يرجى السماح بالنوافذ المنبثقة (Popups) لطباعة الفاتورة");
      return;
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>فاتورة مشتريات - ${purchase.id}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
        <style>${getPrintStyle()}</style>
      </head>
      <body>
        <div class="invoice-container">
          <div class="invoice-main-content">
            <div class="header">
              <div class="company-info">
                <h1>بورصة النجار</h1>
                <p>لتجارة البيض</p>
              </div>
              <div class="logo-box">
                <img src="${companyLogo || '/logo.png'}" alt="Logo" onerror="this.style.display='none'"/>
              </div>
              <div class="invoice-title">
                <h2>فاتورة مشتريات</h2>
              </div>
            </div>
            
            <div class="info-bar">
               <div class="info-item"><span class="info-label">المورد</span><span class="info-value">${purchase.supplierName}</span></div>
               <div class="info-item"><span class="info-label">كود المورد</span><span class="info-value" style="font-family: monospace;">${purchase.supplierCode}</span></div>
               <div class="info-item"><span class="info-label">رقم الفاتورة</span><span class="info-value" style="font-family: monospace;">${purchase.id}</span></div>
               <div class="info-item"><span class="info-label">التاريخ</span><span class="info-value">${purchase.date}</span></div>
            </div>

            <table>
              <thead>
                <tr><th style="width: 50px;">م</th><th>الصنف</th><th style="width: 110px;">الكمية</th><th style="width: 130px;">السعر</th><th style="width: 160px;">الإجمالي</th></tr>
              </thead>
              <tbody>
                ${(purchase.items || []).map((item, index) => `
                  <tr>
                    <td style="text-align: center;">${index + 1}</td>
                    <td style="text-align: center; padding-right: 10px;">${item.itemName}</td>
                    <td style="text-align: center;">${item.quantity}</td>
                    <td style="text-align: center;">${item.price.toLocaleString()}</td>
                    <td style="text-align: center;">${item.total.toLocaleString()}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
            
            <div class="totals-section">
              <div style="flex: 1;"></div>
              <div class="totals-box">
                <div class="total-row final"><span>الإجمالي:</span><strong>${purchase.total.toLocaleString()}</strong></div>
                ${((purchase as any).linkedPaid || 0) > 0 ? `<div class="total-row" style="color: #047857;"><span>دفعة مسددة:</span><strong>${Number(purchase.paid || 0).toLocaleString()}</strong></div>` : ''}
                ${purchase.previousBalance !== undefined ? `
                  <div class="total-row" style="color: #333;"><span>رصيد سابق:</span><span>${purchase.previousBalance.toLocaleString()}</span></div>
                  <div class="total-row main"><span>الرصيد الحالي:</span><span>${purchase.currentBalance?.toLocaleString()}</span></div>
                ` : ''}
              </div>
            </div>
          </div>

          <div class="invoice-bottom-pinned">
            <div class="signatures">
              <div class="sig-box"><strong>المستلم</strong><div class="sig-line"></div></div>
              <div class="sig-box"><strong>توقيع المورد</strong><div class="sig-line"></div></div>
            </div>

            <div class="footer-bar">
               <div class="contact-info">
                  <span>للمبيعات والاستفسارات:</span>
                  <span dir="ltr">01280808532</span>
                  <span>-</span>
                  <span dir="ltr">01274688088</span>
                  <span>-</span>
                  <span dir="ltr">01000285428</span>
               </div>
            </div>
          </div>
        </div>

        <script>
          window.onload = function() {
            window.print();
            window.setTimeout(function(){ window.close(); }, 1000);
          }
        </script>
      </body>
      </html>
    `;
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  const printLedger = (options: {
    title: string;
    entityName: string;
    entityCode: string;
    entityPhone?: string;
    type: 'CUSTOMER' | 'SUPPLIER';
    rows: Array<{
      num: number;
      date: string;
      ref?: string;
      itemName: string;
      quantity?: number | string;
      price?: number | string;
      lineTotal?: number | string;
      debit: number;
      credit: number;
      runningBalance: number;
    }>;
    totalDebit: number;
    totalCredit: number;
    finalBalance: number;
    dateRange?: { from?: string; to?: string };
  }) => {
    const printWindow = window.open('', '_blank', 'width=1100,height=850');
    if (!printWindow) {
      alert("يرجى السماح بالنوافذ المنبثقة (Popups) لطباعة كشف الحساب");
      return;
    }

    const { title, entityName, entityCode, entityPhone, type, rows, totalDebit, totalCredit, finalBalance, dateRange } = options;
    const isCustomer = type === 'CUSTOMER';
    const colDebitTitle = 'مدين';
    const colCreditTitle = 'دائن';

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>${title} - ${entityName}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
        <style>
          @page { size: A4 portrait; margin: 8mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          body { font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; margin: 0; padding: 10px; color: #000; font-size: 13px; line-height: 1.25; }
          .header { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; border-bottom: 2.5px solid #000; padding-bottom: 8px; margin-bottom: 8px; }
          .company-info { text-align: right; }
          .company-info h1 { margin: 0; font-size: 26px; font-weight: 900; line-height: 1.3; }
          .company-info p { margin: 8px 0 0 0; font-size: 15px; font-weight: 800; color: #1f2937; }
          .logo-box { display: flex; justify-content: center; align-items: center; text-align: center; }
          .logo-box img { max-height: 70px; max-width: 200px; object-fit: contain; }
          .statement-title { text-align: left; }
          .statement-title h2 { margin: 0; font-size: 22px; border: 2.5px solid #000; padding: 6px 24px; font-weight: 900; border-radius: 8px; background-color: #f8fafc; display: inline-block; letter-spacing: 0.5px; }
          .info-bar { display: flex; justify-content: space-between; align-items: center; border: 2px solid #000; padding: 6px 12px; border-radius: 6px; background: #f8fafc; margin-bottom: 8px; font-size: 13px; flex-wrap: wrap; gap: 8px; }
          .info-item { display: flex; flex-direction: column; align-items: center; }
          .info-label { font-weight: 800; color: #475569; font-size: 11px; }
          .info-value { font-weight: 900; font-size: 14px; }
          table { width: 100%; border-collapse: collapse; margin-top: 4px; margin-bottom: 10px; }
          th { border: 1.5px solid #000; padding: 4px 6px; background-color: #f1f5f9; font-weight: 900; font-size: 12px; text-align: center; }
          td { border: 1px solid #cbd5e1; padding: 4px 6px; font-size: 11.5px; font-weight: 700; text-align: center; }
          tr:nth-child(even) td { background-color: #fbfcfe; }
          .text-right { text-align: right !important; }
          .totals-summary { display: flex; justify-content: flex-end; margin-top: 8px; margin-bottom: 14px; }
          .totals-box { width: 340px; border: 2.5px solid #000; border-radius: 6px; overflow: hidden; }
          .total-row { display: flex; justify-content: space-between; padding: 4px 10px; border-bottom: 1px solid #cbd5e1; font-weight: 800; font-size: 13px; }
          .total-row.final { background: #000; color: #fff; font-size: 15px; font-weight: 900; border-bottom: none; }
          .signatures { display: flex; justify-content: space-between; padding: 0 40px; margin-top: 15px; margin-bottom: 10px; font-size: 14px; font-weight: 900; }
          .sig-box { text-align: center; width: 150px; }
          .sig-line { border-top: 2px solid #000; margin-top: 25px; width: 100%; }
          .footer-bar { border-top: 2px solid #000; padding-top: 6px; display: flex; justify-content: center; font-size: 12px; font-weight: 800; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="company-info">
            <h1>بورصة النجار</h1>
            <p>لتجارة البيض</p>
          </div>
          <div class="logo-box">
            <img src="${companyLogo || '/logo.png'}" alt="Logo" onerror="this.style.display='none'"/>
          </div>
          <div class="statement-title">
            <h2>كشف حساب</h2>
          </div>
        </div>

        <div class="info-bar">
          <div class="info-item"><span class="info-label">${isCustomer ? 'العميل' : 'المورد'}</span><span class="info-value">${entityName}</span></div>
          <div class="info-item"><span class="info-label">الكود</span><span class="info-value" style="font-family: monospace;">${entityCode}</span></div>
          ${entityPhone ? `<div class="info-item"><span class="info-label">الهاتف</span><span class="info-value" dir="ltr">${entityPhone}</span></div>` : ''}
          ${dateRange && (dateRange.from || dateRange.to) ? `
            <div class="info-item">
              <span class="info-label">الفترة المحددة</span>
              <span class="info-value" style="color: #0369a1;">
                ${dateRange.from ? `من: ${dateRange.from}` : ''} ${dateRange.to ? `إلى: ${dateRange.to}` : ''}
              </span>
            </div>
          ` : ''}
          <div class="info-item"><span class="info-label">تاريخ الطباعة</span><span class="info-value">${new Date().toISOString().split('T')[0]}</span></div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 32px;">م</th>
              <th style="width: 105px; white-space: nowrap;">التاريخ</th>
              <th style="width: 70px;">الفاتورة</th>
              <th style="min-width: 180px; text-align: right; padding-right: 8px;">الصنف / البيان</th>
              <th style="width: 60px;">الكمية</th>
              <th style="width: 60px;">السعر</th>
              <th style="width: 75px;">الإجمالي</th>
              <th style="width: 85px;">${colDebitTitle}</th>
              <th style="width: 85px;">${colCreditTitle}</th>
              <th style="width: 90px; white-space: nowrap;">الرصيد</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td style="width: 32px;">${r.num}</td>
                <td style="white-space: nowrap; font-family: monospace; font-size: 12px;">${r.date}</td>
                <td style="font-family: monospace;">${r.ref || '-'}</td>
                <td class="text-right" style="padding-right: 8px; font-weight: 800; font-size: 12.5px;">${r.itemName}</td>
                <td style="font-weight: 800;">${typeof r.quantity === 'number' ? r.quantity.toLocaleString() : r.quantity}</td>
                <td>${typeof r.price === 'number' ? r.price.toLocaleString() : r.price}</td>
                <td style="font-weight: 800;">${r.lineTotal !== undefined && r.lineTotal !== '-' ? (typeof r.lineTotal === 'number' ? r.lineTotal.toLocaleString() : r.lineTotal) : '-'}</td>
                <td style="color: #b91c1c; font-weight: 800;">${r.debit > 0 ? r.debit.toLocaleString() : '-'}</td>
                <td style="color: #15803d; font-weight: 800;">${r.credit > 0 ? r.credit.toLocaleString() : '-'}</td>
                <td style="font-weight: 900; white-space: nowrap;" dir="ltr">${r.runningBalance.toLocaleString()}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="totals-summary">
          <div class="totals-box">
            <div class="total-row"><span>إجمالي ${colDebitTitle}:</span><span>${totalDebit.toLocaleString()} ج.م</span></div>
            <div class="total-row"><span>إجمالي ${colCreditTitle}:</span><span>${totalCredit.toLocaleString()} ج.م</span></div>
            <div class="total-row final"><span>الرصيد النهائي:</span><span dir="ltr">${finalBalance.toLocaleString()} ج.م</span></div>
          </div>
        </div>

        <div class="signatures">
          <div class="sig-box"><strong>المستلم / الطرف الآخر</strong><div class="sig-line"></div></div>
          <div class="sig-box"><strong>توقيع إدارة البورصة</strong><div class="sig-line"></div></div>
        </div>

        <div class="footer-bar">
          للمبيعات والاستفسارات: 01280808532 - 01274688088 - 01000285428
        </div>

        <script>
          window.onload = function() {
            window.print();
            window.setTimeout(function(){ window.close(); }, 1200);
          }
        </script>
      </body>
      </html>
    `;
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  const printConsolidatedLedger = (options: {
    title: string;
    reportType: 'CUSTOMERS' | 'SUPPLIERS' | 'ALL';
    dateRange?: { from?: string; to?: string };
    mode: 'BALANCES' | 'MOVEMENTS';
    balanceRows?: Array<{
      num: number;
      code: string;
      name: string;
      phone?: string;
      entityType?: 'CUSTOMER' | 'SUPPLIER';
      priorBalance: number;
      debit: number;
      credit: number;
      finalBalance: number;
      status: 'مدين' | 'دائن' | 'متزن';
    }>;
    movementRows?: Array<{
      num: number;
      date: string;
      entityName: string;
      entityCode: string;
      ref?: string;
      itemName: string;
      quantity?: number | string;
      price?: number | string;
      lineTotal?: number | string;
      debit: number;
      credit: number;
    }>;
    totalDebit: number;
    totalCredit: number;
    finalBalance: number;
  }) => {
    const printWindow = window.open('', '_blank', 'width=1150,height=850');
    if (!printWindow) {
      alert("يرجى السماح بالنوافذ المنبثقة (Popups) لطباعة كشف الحساب المجمع");
      return;
    }

    const { title, reportType, dateRange, mode, balanceRows = [], movementRows = [], totalDebit, totalCredit, finalBalance } = options;
    const isCustomerReport = reportType === 'CUSTOMERS';
    const isSupplierReport = reportType === 'SUPPLIERS';

    const typeLabel = isCustomerReport ? 'كشف حساب مجمع للعملاء' : isSupplierReport ? 'كشف حساب مجمع للموردين' : 'كشف حساب مجمع شامل (عملاء وموردين)';

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>${title}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
        <style>
          @page { size: A4 ${mode === 'MOVEMENTS' ? 'landscape' : 'portrait'}; margin: 8mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          body { font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; margin: 0; padding: 10px; color: #000; font-size: 12px; line-height: 1.25; }
          .header { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; border-bottom: 2.5px solid #000; padding-bottom: 8px; margin-bottom: 8px; }
          .company-info { text-align: right; }
          .company-info h1 { margin: 0; font-size: 24px; font-weight: 900; line-height: 1.3; }
          .company-info p { margin: 8px 0 0 0; font-size: 14px; font-weight: 800; color: #1f2937; }
          .logo-box { display: flex; justify-content: center; align-items: center; text-align: center; }
          .logo-box img { max-height: 65px; max-width: 180px; object-fit: contain; }
          .statement-title { text-align: left; }
          .statement-title h2 { margin: 0; font-size: 20px; border: 2.5px solid #000; padding: 6px 18px; font-weight: 900; border-radius: 8px; background-color: #f8fafc; display: inline-block; letter-spacing: 0.5px; }
          .info-bar { display: flex; justify-content: space-between; align-items: center; border: 2px solid #000; padding: 6px 12px; border-radius: 6px; background: #f8fafc; margin-bottom: 8px; font-size: 12px; flex-wrap: wrap; gap: 8px; }
          .info-item { display: flex; flex-direction: column; align-items: center; }
          .info-label { font-weight: 800; color: #475569; font-size: 11px; }
          .info-value { font-weight: 900; font-size: 13px; }
          table { width: 100%; border-collapse: collapse; margin-top: 4px; margin-bottom: 10px; }
          th { border: 1.5px solid #000; padding: 4px 6px; background-color: #f1f5f9; font-weight: 900; font-size: 11px; text-align: center; }
          td { border: 1px solid #cbd5e1; padding: 4px 6px; font-size: 11px; font-weight: 700; text-align: center; }
          tr:nth-child(even) td { background-color: #fbfcfe; }
          .text-right { text-align: right !important; }
          .totals-summary { display: flex; justify-content: flex-end; margin-top: 8px; margin-bottom: 14px; }
          .totals-box { width: 340px; border: 2.5px solid #000; border-radius: 6px; overflow: hidden; }
          .total-row { display: flex; justify-content: space-between; padding: 4px 10px; border-bottom: 1px solid #cbd5e1; font-weight: 800; font-size: 12px; }
          .total-row.final { background: #000; color: #fff; font-size: 14px; font-weight: 900; border-bottom: none; }
          .signatures { display: flex; justify-content: space-between; padding: 0 40px; margin-top: 15px; margin-bottom: 10px; font-size: 13px; font-weight: 900; }
          .sig-box { text-align: center; width: 150px; }
          .sig-line { border-top: 2px solid #000; margin-top: 25px; width: 100%; }
          .footer-bar { border-top: 2px solid #000; padding-top: 6px; display: flex; justify-content: center; font-size: 11px; font-weight: 800; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="company-info">
            <h1>بورصة النجار</h1>
            <p>لتجارة البيض</p>
          </div>
          <div class="logo-box">
            <img src="${companyLogo || '/logo.png'}" alt="Logo" onerror="this.style.display='none'"/>
          </div>
          <div class="statement-title">
            <h2>${title}</h2>
          </div>
        </div>

        <div class="info-bar">
          <div class="info-item"><span class="info-label">التقرير</span><span class="info-value">${typeLabel}</span></div>
          <div class="info-item"><span class="info-label">نوع العرض</span><span class="info-value">${mode === 'BALANCES' ? 'ملخص الأرصدة' : 'سجل الحركات التفصيلية'}</span></div>
          ${dateRange && (dateRange.from || dateRange.to) ? `
            <div class="info-item">
              <span class="info-label">الفترة المحددة</span>
              <span class="info-value" style="color: #0369a1;">
                ${dateRange.from ? `من: ${dateRange.from}` : ''} ${dateRange.to ? `إلى: ${dateRange.to}` : ''}
              </span>
            </div>
          ` : '<div class="info-item"><span class="info-label">الفترة</span><span class="info-value">جميع الحركات حتى تاريخه</span></div>'}
          <div class="info-item"><span class="info-label">العدد</span><span class="info-value">${mode === 'BALANCES' ? `${balanceRows.length} حساب` : `${movementRows.length} حركة`}</span></div>
          <div class="info-item"><span class="info-label">تاريخ الطباعة</span><span class="info-value">${new Date().toISOString().split('T')[0]}</span></div>
        </div>

        ${mode === 'BALANCES' ? `
          <table>
            <thead>
              <tr>
                <th style="width: 30px;">م</th>
                <th style="width: 65px;">الكود</th>
                <th style="text-align: right; padding-right: 8px;">الاسم</th>
                <th style="width: 95px;">الهاتف</th>
                ${reportType === 'ALL' ? '<th style="width: 60px;">النوع</th>' : ''}
                <th style="width: 80px;">رصيد سابق</th>
                <th style="width: 85px;">إجمالي مدين</th>
                <th style="width: 85px;">إجمالي دائن</th>
                <th style="width: 95px;">الرصيد النهائي</th>
                <th style="width: 65px;">الحالة</th>
              </tr>
            </thead>
            <tbody>
              ${balanceRows.map(r => `
                <tr>
                  <td>${r.num}</td>
                  <td style="font-family: monospace; font-weight: 800;">${r.code}</td>
                  <td class="text-right" style="padding-right: 8px; font-weight: 800;">${r.name}</td>
                  <td dir="ltr" style="font-family: monospace;">${r.phone || '-'}</td>
                  ${reportType === 'ALL' ? `<td>${r.entityType === 'CUSTOMER' ? 'عميل' : 'مورد'}</td>` : ''}
                  <td dir="ltr">${r.priorBalance.toLocaleString()}</td>
                  <td dir="ltr" style="color: #b91c1c; font-weight: 800;">${r.debit > 0 ? r.debit.toLocaleString() : '-'}</td>
                  <td dir="ltr" style="color: #15803d; font-weight: 800;">${r.credit > 0 ? r.credit.toLocaleString() : '-'}</td>
                  <td dir="ltr" style="font-weight: 900;">${r.finalBalance.toLocaleString()}</td>
                  <td><strong>${r.status}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : `
          <table>
            <thead>
              <tr>
                <th style="width: 30px;">م</th>
                <th style="width: 85px; white-space: nowrap;">التاريخ</th>
                <th style="width: 120px; text-align: right; padding-right: 6px;">الطرف</th>
                <th style="width: 65px;">الفاتورة</th>
                <th style="text-align: right; padding-right: 6px;">الصنف / البيان</th>
                <th style="width: 50px;">الكمية</th>
                <th style="width: 50px;">السعر</th>
                <th style="width: 70px;">الإجمالي</th>
                <th style="width: 75px;">مدين</th>
                <th style="width: 75px;">دائن</th>
              </tr>
            </thead>
            <tbody>
              ${movementRows.map(r => `
                <tr>
                  <td>${r.num}</td>
                  <td style="white-space: nowrap; font-family: monospace; font-size: 11px;">${r.date}</td>
                  <td class="text-right" style="padding-right: 6px; font-weight: 800;">${r.entityName} <span style="font-size: 10px; color: #64748b;">(${r.entityCode})</span></td>
                  <td style="font-family: monospace;">${r.ref || '-'}</td>
                  <td class="text-right" style="padding-right: 6px; font-weight: 800;">${r.itemName}</td>
                  <td>${typeof r.quantity === 'number' ? r.quantity.toLocaleString() : r.quantity}</td>
                  <td>${typeof r.price === 'number' ? r.price.toLocaleString() : r.price}</td>
                  <td style="font-weight: 800;">${r.lineTotal !== undefined && r.lineTotal !== '-' ? (typeof r.lineTotal === 'number' ? r.lineTotal.toLocaleString() : r.lineTotal) : '-'}</td>
                  <td style="color: #b91c1c; font-weight: 800;">${r.debit > 0 ? r.debit.toLocaleString() : '-'}</td>
                  <td style="color: #15803d; font-weight: 800;">${r.credit > 0 ? r.credit.toLocaleString() : '-'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `}

        <div class="totals-summary">
          <div class="totals-box">
            <div class="total-row"><span>إجمالي مدين:</span><span dir="ltr">${totalDebit.toLocaleString()} ج.م</span></div>
            <div class="total-row"><span>إجمالي دائن:</span><span dir="ltr">${totalCredit.toLocaleString()} ج.م</span></div>
            <div class="total-row final"><span>صافي الرصيد:</span><span dir="ltr">${finalBalance.toLocaleString()} ج.م</span></div>
          </div>
        </div>

        <div class="signatures">
          <div class="sig-box"><strong>المستلم / الطرف الآخر</strong><div class="sig-line"></div></div>
          <div class="sig-box"><strong>توقيع إدارة البورصة</strong><div class="sig-line"></div></div>
        </div>

        <div class="footer-bar">
          للمبيعات والاستفسارات: 01280808532 - 01274688088 - 01000285428
        </div>

        <script>
          window.onload = function() {
            window.print();
            window.setTimeout(function(){ window.close(); }, 1200);
          }
        </script>
      </body>
      </html>
    `;
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  const exportBackupData = (): SystemBackup => {
    const isAuthorized = currentUser?.role === 'ADMIN' || currentUser?.username === 'admin' || Boolean(currentUser?.permissions?.canManageBackup);
    if (!isAuthorized) {
      alert('ليس لديك صلاحية تصدير النسخ الاحتياطي.');
      throw new Error('Unauthorized');
    }

    const backup: SystemBackup = {
      version: '1.0',
      systemName: 'بورصة النجار لتجارة البيض',
      exportedAt: new Date().toISOString(),
      exportedBy: currentUser?.fullName || 'مستخدم النظام',
      stats: {
        customersCount: customers.length,
        suppliersCount: suppliers.length,
        invoicesCount: invoices.length,
        purchasesCount: purchases.length,
        productsCount: products.length,
        treasuryCount: treasury.length,
        employeesCount: employees.length,
        usersCount: users.length
      },
      data: {
        customers,
        suppliers,
        products,
        employees,
        invoices,
        purchases,
        treasury,
        users,
        companyLogo
      }
    };

    const jsonStr = JSON.stringify(backup, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    const today = new Date().toISOString().split('T')[0];
    const time = new Date().toTimeString().split(' ')[0].replace(/:/g, '-');
    downloadAnchor.href = url;
    downloadAnchor.download = `backup_naggar_${today}_${time}.json`;
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    setTimeout(() => {
      if (document.body.contains(downloadAnchor)) {
        document.body.removeChild(downloadAnchor);
      }
      URL.revokeObjectURL(url);
    }, 200);

    return backup;
  };

  const restoreBackupData = async (backup: any): Promise<{ success: boolean; message: string }> => {
    const isAuthorized = currentUser?.role === 'ADMIN' || currentUser?.username === 'admin' || Boolean(currentUser?.permissions?.canManageBackup);
    if (!isAuthorized) {
      return { success: false, message: 'ليس لديك صلاحية استرجاع البيانات والنسخ الاحتياطي.' };
    }

    try {
      if (!backup) {
        throw new Error('ملف النسخة الاحتياطية فارغ أو غير موجود.');
      }

      // Handle both structured { version, data: { ... } } and direct { customers, suppliers, ... }
      const rawData = backup.data && typeof backup.data === 'object' ? backup.data : backup;

      const bCustomers: Customer[] = Array.isArray(rawData.customers) ? rawData.customers : [];
      const bSuppliers: Supplier[] = Array.isArray(rawData.suppliers) ? rawData.suppliers : [];
      const bProducts: Product[] = Array.isArray(rawData.products) ? rawData.products : [];
      const bEmployees: Employee[] = Array.isArray(rawData.employees) ? rawData.employees : [];
      const bInvoices: SalesInvoice[] = Array.isArray(rawData.invoices) ? rawData.invoices : [];
      const bPurchases: Purchase[] = Array.isArray(rawData.purchases) ? rawData.purchases : [];
      const bTreasury: TreasuryTransaction[] = Array.isArray(rawData.treasury) ? rawData.treasury : [];
      const bUsers: User[] = Array.isArray(rawData.users) ? rawData.users : [];
      const bLogo: string | null = rawData.companyLogo || null;

      // 1. Immediate local state update (works offline & online immediately)
      setCustomers(bCustomers);
      setSuppliers(bSuppliers);
      setProducts(bProducts);
      setEmployees(bEmployees);
      setInvoices(bInvoices);
      setPurchases(bPurchases);
      setTreasury(bTreasury);
      if (bUsers && bUsers.length > 0) setUsers(bUsers);
      if (bLogo) setCompanyLogo(bLogo);

      // Save to localStorage for instant persistence
      try {
        localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(bCustomers));
        localStorage.setItem(STORAGE_KEYS.SUPPLIERS, JSON.stringify(bSuppliers));
        localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(bProducts));
        localStorage.setItem(STORAGE_KEYS.EMPLOYEES, JSON.stringify(bEmployees));
        localStorage.setItem(STORAGE_KEYS.INVOICES, JSON.stringify(bInvoices));
        localStorage.setItem(STORAGE_KEYS.PURCHASES, JSON.stringify(bPurchases));
        localStorage.setItem(STORAGE_KEYS.TREASURY, JSON.stringify(bTreasury));
        if (bUsers && bUsers.length > 0) localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(bUsers));
        if (bLogo) localStorage.setItem(STORAGE_KEYS.COMPANY_LOGO, bLogo);
      } catch (lsErr) {
        console.warn("LocalStorage save warning during restore:", lsErr);
      }

      // 2. If Online, synchronize with Firestore
      if (isOnline) {
        const syncCollection = async (collectionName: string, items: any[], getId: (item: any, index: number) => string) => {
          try {
            const colRef = collection(db, collectionName);
            const snap = await getDocs(colRef);
            
            // Delete existing docs in cloud
            const deletePromises = snap.docs.map((d: any) => 
              deleteDoc(d.ref).catch((e: any) => console.warn(`Delete doc ${collectionName}/${d.id} failed:`, e))
            );
            await Promise.all(deletePromises);

            // Write restored docs with guaranteed valid non-empty IDs
            const writePromises = items.map(async (item: any, idx: number) => {
              const rawId = getId(item, idx);
              const id = rawId && String(rawId).trim() 
                ? String(rawId).trim() 
                : `${collectionName}_${Date.now()}_${idx + 1}`;

              try {
                await setDoc(doc(db, collectionName, id), cleanDoc(item));
              } catch (setErr) {
                console.error(`Error saving ${collectionName}/${id}:`, setErr);
              }
            });
            await Promise.all(writePromises);
          } catch (colErr) {
            console.error(`Error syncing collection ${collectionName}:`, colErr);
          }
        };

        await syncCollection('customers', bCustomers, (c, idx) => c.code || c.id || `C_${idx + 1}`);
        await syncCollection('suppliers', bSuppliers, (s, idx) => s.code || s.id || `S_${idx + 1}`);
        await syncCollection('products', bProducts, (p, idx) => p.code || p.id || `P_${idx + 1}`);
        await syncCollection('employees', bEmployees, (e, idx) => e.code || e.id || `E_${idx + 1}`);
        await syncCollection('invoices', bInvoices, (inv, idx) => inv.id || inv.code || `INV_${idx + 1}`);
        await syncCollection('purchases', bPurchases, (pur, idx) => pur.id || pur.code || `PUR_${idx + 1}`);
        await syncCollection('treasury', bTreasury, (t, idx) => t.id || `TR_${idx + 1}`);
        if (bUsers && bUsers.length > 0) {
          await syncCollection('users', bUsers, (u, idx) => u.id || `U_${idx + 1}`);
        }
        if (bLogo) {
          try {
            await setDoc(doc(db, 'settings', 'general'), { logo: bLogo }, { merge: true });
          } catch (logoErr) {
            console.warn("Logo save failed:", logoErr);
          }
        }
      }

      return { 
        success: true, 
        message: `تم تثبيت واسترجاع النسخة الاحتياطية بنجاح! تم استعادة ${bCustomers.length} عميل، ${bSuppliers.length} مورد، ${bInvoices.length} فاتورة بيع، ${bPurchases.length} فاتورة شراء، و${bTreasury.length} حركة خزينة.` 
      };
    } catch (err: any) {
      console.error("Restore error:", err);
      return { 
        success: false, 
        message: `فشل استرجاع النسخة الاحتياطية: ${err.message || 'خطأ غير معروف'}` 
      };
    }
  };

  // ---- Permission gate -------------------------------------------------------------------------
  // Every sensitive action that pages can call goes through here, so a user without the permission is
  // refused even if a button is visible somewhere. Internal calls between functions are not gated.
  const gate = <F extends (...a: any[]) => any>(key: string, fn: F, denied?: any): F =>
    ((...args: any[]) => {
      if (canDo(currentUser, key)) return fn(...args);
      alert(`ليس لديك صلاحية: ${getPermLabel(key)}`);
      return Promise.resolve(denied);
    }) as unknown as F;
  const noPerm = (key: string) => ({ success: false, message: `ليس لديك صلاحية: ${getPermLabel(key)}` });

  const gAddProduct = gate('product.add', addProduct, false);
  const gUpdateProduct = gate('product.edit', updateProduct, false);
  const gDeleteProduct = gate('product.delete', deleteProduct, false);
  const gClearAllProducts = gate('product.clearAll', clearAllProducts, false);
  const gDeduplicateProducts = gate('product.clearAll', deduplicateProducts, { duplicatesRemoved: 0 });
  const gTransferStock = gate('stock.transfer', transferStockBetweenBranches, false);
  const gTransferCash = ((...a: any[]) => { if (canTreasuryAct(currentUser, 'treasury.transfer')) return (transferCashBetweenBranches as any)(...a); alert('ليس لديك صلاحية: ' + getPermLabel('treasury.transfer')); return Promise.resolve(false); }) as unknown as typeof transferCashBetweenBranches;
  const gAddOpeningBalance = ((...a: any[]) => { if (canTreasuryAct(currentUser, 'treasury.opening')) return (addOpeningBalance as any)(...a); alert('ليس لديك صلاحية: ' + getPermLabel('treasury.opening')); return Promise.resolve(undefined); }) as unknown as typeof addOpeningBalance;
  const gClearTreasury = gate('treasury.clear', clearTreasury, false);
  const gCloseTreasuryDay = gate('treasury.close', closeTreasuryDay, { closed: 0, opened: 0, groupId: '' });
  const gUndoTreasuryClose = gate('treasury.close', undoTreasuryClose, 0);
  const gAdjustTreasuryClose = gate('treasury.close', adjustTreasuryClose, false);
  const gRemoveTreasuryTx = gate('treasury.clear', removeTreasuryTransactions, false);
  const gUpdatePurchase = gate('purchase.edit', updatePurchase);
  const gFinalizePrice = gate('purchase.edit', finalizePurchasePrice, false);
  const gDeletePurchase = gate('purchase.delete', deletePurchase);
  const gUpdateInvoice = gate('invoice.edit', updateInvoice);
  const gDeleteInvoice = gate('invoice.delete', deleteInvoice);
  const gDeleteInvoicePayment = gate('invoice.delete', deleteInvoicePayment);
  const gMarkReviewed = gate('invoice.review', markInvoicesReviewed);
  const gMarkPurchasesReviewed = gate('purchase.review', markPurchasesReviewed);
  const gMarkTransfersReviewed = gate('transfer.review', markTransfersReviewed);
  const gClearAllInvoices = gate('invoice.clearAll', clearAllInvoices, false);
  const gDeleteTransfer = gate('transfer.delete', deleteTransfer, noPerm('transfer.delete'));
  const gEditTreasuryEntry = gate('treasury.editEntry', editTreasuryEntry, noPerm('treasury.editEntry'));
  const gEditExpense = gate('expenses.edit', editExpense, noPerm('expenses.edit'));
  const gDeleteExpense = gate('expenses.delete', deleteExpense, noPerm('expenses.delete'));
  const gAddCustomer = gate('customer.add', addCustomer);
  const gUpdateCustomer = gate('customer.edit', updateCustomer);
  const gDeleteCustomer = gate('customer.delete', deleteCustomer);
  const gAddSupplier = gate('supplier.add', addSupplier);
  const gUpdateSupplier = gate('supplier.edit', updateSupplier);
  const gDeleteSupplier = gate('supplier.delete', deleteSupplier, noPerm('supplier.delete'));
  const gAddEmployee = gate('employee.add', addEmployee);
  const gUpdateEmployee = gate('employee.edit', updateEmployee);
  const gDeleteEmployee = gate('employee.delete', deleteEmployee);
  const gDeleteCustLedger = gate('ledger.deleteMovement', deleteCustomerLedgerMovement);
  const gDeleteSuppLedger = gate('ledger.deleteMovement', deleteSupplierLedgerMovement);
  const gClearLedger = gate('ledger.clear', clearLedger, false);
  const gArchiveStmt = async (code: string) => canFeature(currentUser, 'archiveStatement') ? archiveCustomerStatement(code) : false;
  const gUndoArchiveStmt = async (code: string) => canFeature(currentUser, 'archiveStatement') ? undoArchiveCustomerStatement(code) : false;
  const gArchiveSup = async (code: string) => canFeature(currentUser, 'archiveStatement') ? archiveSupplierStatement(code) : false;
  const gUndoArchiveSup = async (code: string) => canFeature(currentUser, 'archiveStatement') ? undoArchiveSupplierStatement(code) : false;
  const gClearLedgerX = async (t: 'CUSTOMER' | 'SUPPLIER' | 'EMPLOYEE', code: string) =>
    (t === 'CUSTOMER' || t === 'SUPPLIER') ? (canFeature(currentUser, 'clearStatement') ? clearLedger(t, code) : false) : gClearLedger(t, code);
  const gRestoreEntity = gate('trash.restore', restoreEntity, noPerm('trash.restore'));
  const gRestoreLedger = gate('trash.restore', restoreLedgerMovement, noPerm('trash.restore'));
  const gPurgeLedger = gate('trash.purge', purgeLedgerMovement, noPerm('trash.purge'));
  const gPurgeEntity = gate('trash.purge', permanentDeleteEntity, noPerm('trash.purge'));
  const gRestoreBackup = gate('backup', restoreBackupData, { success: false, message: 'ليس لديك صلاحية: النسخ الاحتياطي والاسترجاع' });

  // ===== رقم العميل الموحّد = رقم كشف الحساب =====
  const stmtBalCache = useMemo(() => new WeakMap<object, number>(), [invoices]);
  const customerBalanceOf = (c: any): number => {
    if (!c) return 0;
    const hit = stmtBalCache.get(c);
    if (hit !== undefined) return hit;
    const v = statementBalanceOf(c, invoices);
    stmtBalCache.set(c, v);
    return v;
  };
  // ضبط تلقائي: الرصيد المخزّن للعميل يتضبط على رقم الكشف (للحالات الآمنة بس)، وكل ضبط بيتسجل في سجل النشاط
  const alignTriedRef = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!currentUser || !isOnline || customers.length === 0 || invoices.length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const t = setTimeout(async () => {
      for (const c of customers) {
        if (c.isDeleted) continue;
        const stored = Math.round((Number(c.balance) || 0) * 100) / 100;
        const stmt = customerBalanceOf(c);
        if (Math.abs(stmt - stored) <= 0.009) continue;
        if (!safeToAutoAlign(c, invoices, stmt)) continue;
        if (alignTriedRef.current[c.code] === stmt) continue;
        alignTriedRef.current[c.code] = stmt;
        logOp('update', `(تلقائي) ضبط رصيد العميل ${c.name} ليطابق كشف الحساب`, [
          `العميل: ${c.name} (${c.code})`,
          `الرصيد المخزّن: ${opMoney(stored)} ← ${opMoney(stmt)}`,
          'ضبط تلقائي (الحركات والفواتير لم تتغيّر)'
        ], c.code);
        await updateCustomer(c.code, { balance: stmt, currentBalance: stmt });
      }
    }, 8000); // 8 ثواني من آخر تغيير، عشان منضبطش في نص عملية شغالة
    return () => clearTimeout(t);
  }, [customers, invoices, currentUser]);

  // ===== حماية الضغط المزدوج: نفس العملية بنفس بياناتها ماتتسجلش مرتين =====
  const dupRef = useRef<Map<string, number>>(new Map());
  const dg = (sig: (a: any) => string, ms: number, fn: any, onDup?: any) => async (a?: any, ...rest: any[]) => {
    let key = '';
    try { key = sig(a || {}); } catch { key = ''; }
    if (key) {
      const now = Date.now();
      const last = dupRef.current.get(key);
      if (last && now - last < ms) { console.warn('عملية مكررة اتمنعت:', key); return onDup; }
      dupRef.current.set(key, now);
      if (dupRef.current.size > 200) { dupRef.current.forEach((t, k) => { if (now - t > 120000) dupRef.current.delete(k); }); }
    }
    try { return await fn(a, ...rest); }
    catch (e) { if (key) dupRef.current.delete(key); throw e; }
  };
  // ضمان إن رقم الفاتورة مايتكررش أبداً (حتى لو الجهاز أوفلاين أو الداتا عنده قديمة):
  //  - لو السيرفر أكد إن الرقم فاضي  → نستخدمه.
  //  - لو الرقم مستخدم (على السيرفر أو عندنا) → ناخد الرقم اللي بعده.
  //  - لو مقدرناش نتأكد من السيرفر (أوفلاين) → نضيف كود الجهاز للرقم (مثال N240-KQ) فيبقى مستحيل يتصادم مع جهاز تاني.
  const getDeviceTagCtx = () => {
    try {
      let t = localStorage.getItem('erp_device_tag');
      if (!t) {
        const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
        t = L[Math.floor(Math.random() * L.length)] + L[Math.floor(Math.random() * L.length)];
        localStorage.setItem('erp_device_tag', t);
      }
      return t;
    } catch { return 'XX'; }
  };
  const resolveUniqueDocId = async (col: 'invoices' | 'purchases', wanted: string, localHas: (id: string) => boolean): Promise<string> => {
    const raw = String(wanted || '').trim().replace(/^#/, '');
    const m = raw.match(/^([A-Za-z]*)(\d+)(-[A-Za-z]{2})?$/);
    if (!m) return raw;
    const prefix = m[1]; const width = m[2].length; let num = parseInt(m[2], 10); let tagged = !!m[3];
    const tag = getDeviceTagCtx();
    const build = () => `${prefix}${String(num).padStart(width, '0')}${tagged ? '-' + (m[3] ? m[3].slice(1) : tag) : ''}`;
    let id = build();
    for (let i = 0; i < 60; i++) {
      let serverHas: boolean | null = null;
      if (isOnline) {
        try { serverHas = (await fsGetDocFromServer(doc(db, col, id))).exists(); } catch { serverHas = null; }
      }
      const localTaken = localHas(id);
      if (serverHas === false && !localTaken) return id;
      if (serverHas === null) {
        if (!tagged) { tagged = true; id = `${prefix}${String(num).padStart(width, '0')}-${tag}`; continue; }
        if (!localTaken) return id;
      }
      num += 1; id = build();
    }
    return id;
  };

  // ===== استرجاع فاتورة اتكتب عليها فاتورة تانية بنفس الرقم (أدمن بس) =====
  // بيسجّل الفاتورة الضايعة برقم جديد، ويربط حركة العميل وحركة الخزنة بالرقم الجديد.
  // مبيغيّرش أي رصيد ولا مخزون ولا مبلغ في الخزنة (كلهم اتحسبوا وقت الفاتورة الأصلية).
  const repairForeignInvoice = async (customerCode: string, oldInvoiceId: string, input: RepairInput): Promise<{ success: boolean; message: string; newId?: string }> => {
    if (!isFullAdmin(currentUser)) return { success: false, message: 'الإجراء ده للأدمن بس.' };
    const cust = customers.find(c => (c.code || '').trim().toLowerCase() === (customerCode || '').trim().toLowerCase());
    if (!cust) return { success: false, message: 'العميل غير موجود.' };
    // رقم جديد فاضي فعلاً (محلياً + السيرفر) ومحجوز بالقفل
    const nums = invoices.filter(i => /^N\d+$/.test(String(i.id))).map(i => parseInt(String(i.id).slice(1), 10));
    let num = (nums.length ? Math.max(...nums) : 0) + 1;
    let newId = '';
    for (let k = 0; k < 60 && !newId; k++, num++) {
      const cand = `N${String(num).padStart(3, '0')}`;
      if (invoices.some(i => String(i.id) === cand)) continue;
      try {
        if ((await fsGetDocFromServer(doc(db, 'invoices', cand))).exists()) continue;
        const ok = await fsRunTransaction(db, async (tx) => {
          const lref = doc(db, 'invoiceIdLocks', cand);
          const sn = await tx.get(lref);
          if (sn.exists()) return false;
          tx.set(lref, { id: cand, at: Date.now(), by: String(currentUser?.username || ''), repair: true });
          return true;
        });
        if (ok) newId = cand;
      } catch (e: any) {
        if (String(e?.code || '') === 'permission-denied') newId = cand; else return { success: false, message: 'مقدرتش أتأكد من السيرفر، اتأكد من النت وجرّب تاني.' };
      }
    }
    if (!newId) return { success: false, message: 'ملقيتش رقم فاتورة فاضي.' };
    const plan = planForeignRepair(cust, invoices, treasury, oldInvoiceId, newId, input);
    if (plan.error || !plan.invoice || !plan.renameHistory) return { success: false, message: plan.error || 'تعذّر التجهيز.' };
    const ps = (plan.invoice.paymentMethod ? opPm(plan.invoice.paymentMethod) : '');
    logOp('update', `استرجاع فاتورة ${cust.name} (كانت بنفس رقم ${oldInvoiceId}) برقم ${newId}`, [
      `العميل: ${cust.name} (${cust.code})`,
      `الرقم القديم المتعارض: ${oldInvoiceId} ← الرقم الجديد: ${newId}`,
      `الإجمالي: ${opMoney(plan.invoice.total)} - المدفوع: ${opMoney(plan.invoice.paidAmount)}${ps ? ' - ' + ps : ''}`,
      plan.treasuryNew && !plan.treasuryOld ? `إعادة تسجيل حركة الخزنة: ${opMoney(plan.treasuryNew.credit)} (${opPm(plan.treasuryNew.paymentMethod)}) لأنها كانت ناقصة` : 'حركة الخزنة اتربطت بالرقم الجديد',
      'مفيش تغيير في رصيد العميل أو المخزون',
      ...opItemLines(plan.invoice.items)
    ], newId);
    setInvoices(prev => [plan.invoice, ...prev.filter(i => i.id !== newId)]);
    setCustomers(prev => prev.map(c => c.code === cust.code ? { ...c, history: plan.renameHistory!(c.history || []) } : c));
    if (plan.treasuryNew) {
      setTreasury(prev => [plan.treasuryNew!, ...prev.filter(t => t.id !== plan.treasuryOld?.id && t.id !== plan.treasuryNew!.id)]);
    }
    if (isOnline) {
      try {
        await setDoc(doc(db, 'invoices', newId), cleanDoc(plan.invoice));
        const cref = doc(db, 'customers', cust.code);
        const snap = await getDoc(cref);
        if (snap.exists()) {
          const cd = snap.data() as Customer;
          await updateDoc(cref, cleanDoc({ history: plan.renameHistory!(cd.history || []) }));
        }
        if (plan.treasuryNew) {
          await setDoc(doc(db, 'treasury', plan.treasuryNew.id), cleanDoc(plan.treasuryNew));
          if (plan.treasuryOld && plan.treasuryOld.id !== plan.treasuryNew.id) await deleteDoc(doc(db, 'treasury', plan.treasuryOld.id));
        }
      } catch (e) { handleFirebaseError(e); return { success: false, message: 'حصل خطأ أثناء الحفظ على السيرفر، راجع الفاتورة والكشف.' }; }
    }
    return { success: true, message: `اتسجلت الفاتورة برقم ${newId}.${plan.treasuryNote ? ' (' + plan.treasuryNote + ')' : ''}`, newId };
  };
  const latestApiRef = useRef<any>({});
  const routeSaleInflight = useRef<Set<string>>(new Set());
  const sInvoice = dg(a => `inv|${a.id}`, 120000, async (a: any, ...r: any[]) => {
    // حماية من تكرار فاتورة عهدة موزع: لو اتسجلت فاتورة لنفس السجل قبل كده نرجّعها ومنسجلش تاني
    const rsId: string = a.routeSaleId || '';
    if (rsId) {
      const exist = ((latestApiRef.current.rawInvoices as any[]) || invoices).find((i: any) => i.routeSaleId === rsId && !i.isDeleted);
      if (exist) return exist.id;
      if (routeSaleInflight.current.has(rsId)) return undefined;
      routeSaleInflight.current.add(rsId);
    }
    try {
    let finalId = discountBypassRef.current ? a.id : await resolveUniqueDocId('invoices', a.id, (x) => invoices.some(i => String(i.id) === x));
    // قفل رقم الفاتورة على السيرفر (إنشاء فقط): لو جهازين حاولوا ياخدوا نفس الرقم في نفس الوقت، الأول بس ياخده والتاني ياخد اللي بعده
    if (!discountBypassRef.current && isOnline) {
      for (let k = 0; k < 40; k++) {
        let got = true;
        try {
          const lref = doc(db, 'invoiceIdLocks', finalId);
          got = await fsRunTransaction(db, async (tx) => {
            const sn = await tx.get(lref);
            if (sn.exists()) return false;
            tx.set(lref, { id: finalId, at: Date.now(), by: String(currentUser?.username || '') });
            return true;
          });
        } catch (e: any) {
          const code = String(e?.code || '');
          if (code === 'permission-denied') { got = true; /* القفل مش مسموح في قواعد القاعدة: نكمل بفحص السيرفر اللي فات */ }
          else {
            // النت ضعيف/مقطوع ومقدرناش نقفل الرقم: نضيف كود الجهاز (N777-KQ) فيبقى مستحيل يتصادم حتى لو الكتابة وصلت متأخرة
            if (!/-[A-Za-z]{2}$/.test(finalId)) finalId = `${finalId}-${getDeviceTagCtx()}`;
            got = true;
          }
        }
        if (got) break;
        const m = finalId.match(/^([A-Za-z]*)(\d+)(-[A-Za-z]{2})?$/);
        if (!m) break;
        const nxt = `${m[1]}${String(parseInt(m[2], 10) + 1).padStart(m[2].length, '0')}${m[3] || ''}`;
        finalId = await resolveUniqueDocId('invoices', nxt, (x) => invoices.some(i => String(i.id) === x));
      }
    }
    await (addInvoice as any)({ ...a, id: finalId }, ...r);
    return finalId;
    } finally { if (rsId) setTimeout(() => routeSaleInflight.current.delete(rsId), 15000); }
  });
  const sPurchase = dg(a => `pur|${a.id}`, 120000, async (a: any, ...r: any[]) => {
    let finalId = await resolveUniqueDocId('purchases', a.id, (x) => purchases.some(p => String(p.id) === x));
    // قفل رقم فاتورة الشراء على السيرفر (نفس فكرة فواتير البيع): أول جهاز يحجز الرقم، والتاني ياخد اللي بعده
    if (isOnline) {
      for (let k = 0; k < 40; k++) {
        let got = true;
        try {
          const lref = doc(db, 'purchaseIdLocks', finalId);
          got = await fsRunTransaction(db, async (tx) => {
            const sn = await tx.get(lref);
            if (sn.exists()) return false;
            tx.set(lref, { id: finalId, at: Date.now(), by: String(currentUser?.username || '') });
            return true;
          });
        } catch (e: any) {
          if (String(e?.code || '') !== 'permission-denied' && !/-[A-Za-z]{2}$/.test(finalId)) finalId = `${finalId}-${getDeviceTagCtx()}`;
          got = true;
        }
        if (got) break;
        const m = finalId.match(/^([A-Za-z]*)(\d+)(-[A-Za-z]{2})?$/);
        if (!m) break;
        const nxt = `${m[1]}${String(parseInt(m[2], 10) + 1).padStart(m[2].length, '0')}${m[3] || ''}`;
        finalId = await resolveUniqueDocId('purchases', nxt, (x) => purchases.some(p => String(p.id) === x));
      }
    }
    await (addPurchase as any)({ ...a, id: finalId }, ...r);
    return finalId;
  });
  const sCollection = dg(a => `col|${a.customerCode}|${a.amount}|${a.date}|${a.paymentMethod}|${a.invoiceId || ''}|${a.notes || ''}`, 8000, async (a: any, ...r: any[]) => {
    const rsId: string = a.routeSaleId || '';
    if (rsId) {
      if (((latestApiRef.current.treasury as any[]) || treasury).some((t: any) => t.routeSaleId === rsId)) return;
      if (routeSaleInflight.current.has(rsId)) return;
      routeSaleInflight.current.add(rsId);
    }
    try { return await (addCollection as any)(a, ...r); }
    finally { if (rsId) setTimeout(() => routeSaleInflight.current.delete(rsId), 15000); }
  });
  const sTransfer = dg(a => `tr|${a.entityType}|${a.entityCode}|${a.type}|${a.amount}|${a.date}|${a.paymentMethod}|${a.notes || ''}|${a.groupId || ''}|${a.invoiceId || ''}`, 8000, addTransfer);
  const sC2S = dg(a => `c2s|${a.customerCode}|${a.supplierCode}|${a.amount}|${a.date}|${a.paymentMethod}`, 8000, addCustomerToSupplierTransfer, { success: true });
  const sExpense = dg(a => `exp|${a.name}|${a.amount}|${a.date}|${a.branchId || ''}|${a.sub ? 'S' : ''}${a.mg ? 'G' : ''}|${a.paymentMethod || ''}`, 8000, addExpense);
  const sOpening = dg(a => `open|${a.branchId || ''}|${a.amount}|${a.date}|${a.paymentMethod}`, 8000, gAddOpeningBalance);
  const sCash = dg(a => `cash|${a.fromBranch}|${a.toBranch}|${a.amount}|${a.paymentMethod}|${a.date || ''}`, 8000, gTransferCash, { success: true });

  // ===== نطاق الفرع/المنطقة للمستخدم (الأدمن = بدون تصفية) =====
  const userScope = useMemo(() => getUserScope(currentUser), [currentUser]);
  const scopedCustomers = useMemo(() => userScope.restricted ? customers.filter(c => inScope(userScope, c.branchId, c.area)) : customers, [customers, userScope]);
  const scopedInvoices = useMemo(() => {
    if (!userScope.restricted) return invoices;
    const byCode = new Map<string, Customer>();
    customers.forEach(c => byCode.set(c.code, c));
    return invoices.filter(i => {
      const c = byCode.get(i.customerCode);
      return c ? inScope(userScope, c.branchId, c.area) : inScope(userScope, i.branchId, i.area);
    });
  }, [invoices, customers, userScope]);
  const scopedPurchases = useMemo(() => userScope.restricted ? purchases.filter(p => (p.branchId || 'MARG') === userScope.branch) : purchases, [purchases, userScope]);
  const scopedTreasury = useMemo(() => userScope.restricted ? treasury.filter(t => (t.branchId || 'MARG') === userScope.branch) : treasury, [treasury, userScope]);
  const sumTr = (l: TreasuryTransaction[]) => l.reduce((a, t) => a + (t.credit - t.debit), 0);
  const scopedBalances = userScope.restricted ? {
    cash: sumTr(scopedTreasury.filter(t => t.paymentMethod === 'CASH' || !t.paymentMethod)),
    bankMisr: sumTr(scopedTreasury.filter(t => t.paymentMethod === 'BANK_MISR')),
    bankAhly: sumTr(scopedTreasury.filter(t => t.paymentMethod === 'BANK_AHLY')),
    vfCashAyman: sumTr(scopedTreasury.filter(t => t.paymentMethod === 'VF_CASH_AYMAN')),
    vfCashKyrillos: sumTr(scopedTreasury.filter(t => t.paymentMethod === 'VF_CASH_KYRILLOS')),
    instaAyman: sumTr(scopedTreasury.filter(t => t.paymentMethod === 'INSTA_AYMAN')),
    instaKyrillos: sumTr(scopedTreasury.filter(t => t.paymentMethod === 'INSTA_KYRILLOS')),
  } : balances;

  latestApiRef.current = { ensureTreasuryOnServer, addInvoice: sInvoice, addCollection: sCollection, deleteInvoice: gDeleteInvoice, deleteTransfer: gDeleteTransfer, rawInvoices: invoices, rawCustomers: customers, treasury, routeSales };

  return (
    <ERPContext.Provider value={{
      customerBalanceOf,
      rawCustomers: customers, rawInvoices: invoices, rawPurchases: purchases, userScope,
      products, customers: scopedCustomers, suppliers, employees, purchases: scopedPurchases, invoices: scopedInvoices, treasury: scopedTreasury, users, currentUser, isOnline, permissionError, companyLogo, gratuityStart, resetGratuity, hiddenAreas, driverNames, saveDriverNames, deleteArea, restoreArea, moveTreasuryEntryBranch,
      login, logout, addUser, updateUser, deleteUser, addProduct: gAddProduct, updateProduct: gUpdateProduct, deleteProduct: gDeleteProduct, clearAllProducts: gClearAllProducts, deduplicateProducts: gDeduplicateProducts, deletePurchase: gDeletePurchase, deletePurchaseInvoice: gDeletePurchase,
      transferStockBetweenBranches: gTransferStock, transferCashBetweenBranches: sCash,
      addPurchase: sPurchase, updatePurchase: gUpdatePurchase, finalizePurchasePrice: gFinalizePrice, addInvoice: sInvoice, updateInvoice: gUpdateInvoice, deleteInvoice: gDeleteInvoice, deleteInvoicePayment: gDeleteInvoicePayment,
      markInvoicesReviewed: gMarkReviewed, markPurchasesReviewed: gMarkPurchasesReviewed, markTransfersReviewed: gMarkTransfersReviewed, clearAllInvoices: gClearAllInvoices, addCollection: sCollection, editExpense: gEditExpense, deleteExpense: gDeleteExpense, addTreasuryTransaction, ensureTreasuryOnServer, addTransfer: sTransfer, addCustomerToSupplierTransfer: sC2S, deleteTransfer: gDeleteTransfer, editTreasuryEntry: gEditTreasuryEntry, addExpense: sExpense, addOpeningBalance: sOpening, addCustomer: gAddCustomer, updateCustomer: gUpdateCustomer, deleteCustomer: gDeleteCustomer, addSupplier: gAddSupplier, updateSupplier: gUpdateSupplier, deleteSupplier: gDeleteSupplier, addEmployee: gAddEmployee, updateEmployee: gUpdateEmployee, deleteEmployee: gDeleteEmployee,
      deleteCustomerLedgerMovement: gDeleteCustLedger, deleteSupplierLedgerMovement: gDeleteSuppLedger,
      restoreEntity: gRestoreEntity, permanentDeleteEntity: gPurgeEntity, ledgerTrash, restoreLedgerMovement: gRestoreLedger, purgeLedgerMovement: gPurgeLedger,
      routes, routeSales, saveRoute, deleteRoute, saveRouteSale, deleteRouteSale, markRouteSaleApproved, purgeRouteSale,
      resyncNow, lastSyncAt, latestApi: latestApiRef, repairForeignInvoice,
      seedDatabase, getSupplierStatementTransactions, calculateSupplierBalance, getSupplierBalance, printInvoice, printPurchaseInvoice, printLedger, printConsolidatedLedger, exportLedgerToExcel, exportAllCustomersToExcel, exportAllSuppliersToExcel, clearLedger: gClearLedgerX, archiveCustomerStatement: gArchiveStmt, undoArchiveCustomerStatement: gUndoArchiveStmt, archiveSupplierStatement: gArchiveSup, undoArchiveSupplierStatement: gUndoArchiveSup, cleanCorruptedSupplierOpeningBalance, clearTreasury: gClearTreasury, findDuplicateTreasury, removeTreasuryTransactions: gRemoveTreasuryTx, adminDeleteTreasuryEntry, restoreTreasuryTrash, treasuryTrash, closeTreasuryDay: gCloseTreasuryDay, undoTreasuryClose: gUndoTreasuryClose, adjustTreasuryClose: gAdjustTreasuryClose, updateSystemLogo,
      exportBackupData, restoreBackupData: gRestoreBackup,
      currentTreasuryBalance: userScope.restricted ? sumTr(scopedTreasury) : currentTreasuryBalance,
      currentTreasuryBalanceMarg: userScope.restricted && userScope.branch !== 'MARG' ? 0 : currentTreasuryBalanceMarg,
      currentTreasuryBalanceNozha: userScope.restricted && userScope.branch !== 'NOZHA' ? 0 : currentTreasuryBalanceNozha,
      balances: scopedBalances
    }}>
      {children}
    </ERPContext.Provider>
  );
};

export const useERP = () => {
  const context = useContext(ERPContext);
  if (!context) throw new Error("useERP must be used within an ERPProvider");
  return context;
};
