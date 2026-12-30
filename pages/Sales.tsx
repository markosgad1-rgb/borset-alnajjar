import { isWholesale, customerKind } from '../utils/customerType';
import { invoiceTotalQty } from '../utils/invoiceQty';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useERP } from '../context/ERPContext';
import { FileText, Package, PlusCircle, Trash2, Save, ShoppingCart, CheckCircle, Printer, X, RefreshCcw, User, Calendar, Clock, CreditCard, Banknote, Coins, Wallet, MessageCircle, Phone, Send, MapPin, Building, Check, Search, Truck, Image as ImageIcon } from 'lucide-react';
import { InvoiceItem, SalesInvoice, PaymentMethod, BranchId, BRANCHES, BRANCH_AREAS, getBranchAreas, Customer } from '../types';
import { formatWithCommas, parseNumberFromCommas, handleNumericChangeWithCommas } from '../utils/formatters';
import { shareSalesInvoicePdfViaWhatsApp, shareSalesInvoiceImageViaWhatsApp, generatePdfFileFromHtml, getSalesInvoicePdfFileName } from '../utils/whatsapp';
import { getSalesInvoiceHtml } from '../utils/printTemplates';
import { useBackHandler } from '../utils/backNavigation';
import { useNetworkStatus } from '../utils/useNetworkStatus';
import { CartNumberInput } from '../components/CartNumberInput';
import { canDo, canFeature, forcedBoxOf } from '../utils/permissions';
import { TreasuryBoxSelect, BoxChoice, boxChoiceList } from '../components/TreasuryBoxSelect';

export const Sales: React.FC = () => {
  const { addInvoice, products, customers, rawCustomers, invoices, rawInvoices, userScope, printInvoice, companyLogo, currentUser, customerBalanceOf } = useERP();
  const { employees } = useERP() as any;
  const netUp = useNetworkStatus();
  
  const canEditPrices = canDo(currentUser, 'price.edit');
  const canDiscount = canFeature(currentUser, 'invoiceDiscount');
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountMode, setDiscountMode] = useState<'AMT' | 'PCT'>('AMT');
  const [discountInput, setDiscountInput] = useState('');

  // Cascading Branch & Area State
  const [crossBranch, setCrossBranch] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<BranchId>(userScope.restricted ? (userScope.branch as BranchId) : 'MARG');
  const [selectedArea, setSelectedArea] = useState<string>('ALL');
  const [driverCode, setDriverCode] = useState<string>('');

  // Main Invoice State
  const [invoiceId, setInvoiceId] = useState('N001');
  // التاريخ بالتوقيت المحلي (مش UTC) والوقت بيتحدّث لوحده طول ما إنت ما غيّرتوش بإيدك،
  // وساعة الحفظ بنسجّل الوقت الفعلي. (قبل كده كان بيتثبّت وقت فتح الصفحة.)
  const nowLocalDate = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
  const nowLocalTime = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const [invoiceDate, setInvoiceDate] = useState(nowLocalDate());
  const [invoiceTime, setInvoiceTime] = useState(nowLocalTime());
  const dateTouchedRef = useRef(false);
  const timeTouchedRef = useRef(false);
  useEffect(() => {
    const iv = setInterval(() => {
      if (!dateTouchedRef.current) setInvoiceDate(nowLocalDate());
      if (!timeTouchedRef.current) setInvoiceTime(nowLocalTime());
    }, 20000);
    return () => clearInterval(iv);
  }, []);
  const [customerCode, setCustomerCode] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerBalance, setCustomerBalance] = useState(0);
  const [customerSearchText, setCustomerSearchText] = useState('');
  const [custTypeFilter, setCustTypeFilter] = useState<'ALL' | 'WHOLESALE' | 'MEDIUM' | 'RETAIL'>('ALL');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  // Close customer suggestions dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(event.target as Node)) {
        setIsCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);
  
  // Payment State
  const [paymentType, setPaymentType] = useState<'CREDIT' | 'CASH_FULL' | 'PARTIAL'>('CREDIT');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [invBoxSel, setInvBoxSel] = useState<BoxChoice>('');

  // Cart Item State
  const [currentItem, setCurrentItem] = useState<{
    itemCode: string;
    itemName: string;
    quantity: number | '';
    price: number | '';
  }>({
    itemCode: '',
    itemName: '',
    quantity: '',
    price: ''
  });

  const itemCodeRef = React.useRef<HTMLInputElement>(null);
  const itemNameRef = React.useRef<HTMLInputElement>(null);
  const quantityRef = React.useRef<HTMLInputElement>(null);
  const priceRef = React.useRef<HTMLInputElement>(null);

  const [currentStock, setCurrentStock] = useState(0);
  const [cartItems, setCartItems] = useState<InvoiceItem[]>([]);

  // Post-Save State
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [lastSavedInvoice, setLastSavedInvoice] = useState<SalesInvoice | null>(null);
  const [modalCustomerPhone, setModalCustomerPhone] = useState<string>('');
  const [preloadedPdfFile, setPreloadedPdfFile] = useState<File | null>(null);

  // Hardware Back button closes the success modal
  useBackHandler(() => setShowSuccessModal(false), showSuccessModal, 'sales-success-modal');

  // Auto-generate Invoice ID
  // Online: same numbering as before (N001, N002, ...).
  // Offline: a short per-device letter tag is appended (e.g. N046-KQ) so two laptops working
  // offline can never create the same invoice number and overwrite each other on sync.
  const getDeviceTag = () => {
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

  useEffect(() => {
    const suffix = netUp ? '' : `-${getDeviceTag()}`;
    if (rawInvoices.length === 0) {
      setInvoiceId(`N001${suffix}`);
    } else {
      const nIds = rawInvoices
        .filter(inv => inv.id.startsWith('N'))
        .map(inv => parseInt(inv.id.replace(/\D/g, '')))
        .filter(num => !isNaN(num));

      if (nIds.length > 0) {
        const maxId = Math.max(...nIds);
        setInvoiceId(`N${(maxId + 1).toString().padStart(3, '0')}${suffix}`);
      } else {
        setInvoiceId(`N001${suffix}`);
      }
    }
  }, [rawInvoices, netUp]);

  // Calculated Totals
  const itemsSubtotal = cartItems.reduce((sum, item) => sum + item.total, 0);
  const discountRaw = canDiscount && showDiscount ? (parseNumberFromCommas(discountInput) || 0) : 0;
  const discountAmount = Math.min(itemsSubtotal, Math.max(0, Math.round((discountMode === 'PCT' ? itemsSubtotal * Math.min(discountRaw, 100) / 100 : discountRaw) * 100) / 100));
  const cartTotal = Math.round((itemsSubtotal - discountAmount) * 100) / 100;

  // Effective Paid Amount (Supports comma separators like 10,000 / 100,000)
  const parsedPaid = parseNumberFromCommas(paidAmountInput);

  const currentPaid = paymentType === 'CREDIT' 
    ? 0 
    : paymentType === 'CASH_FULL' 
      ? cartTotal 
      : Math.max(0, parsedPaid);

  const remainingAmount = Math.max(0, cartTotal - currentPaid);
  const excessPaid = Math.max(0, currentPaid - cartTotal);
  // Negative customer balance = owes us debt
  // Net balance after invoice: previousBalance - cartTotal + currentPaid
  // إذا كان المدفوع أكبر من الفاتورة يخصم الفائض من المديونية السابقة
  const newBalance = customerBalance - cartTotal + currentPaid;

  // Exclude deleted customers completely
  const activeCustomers = useMemo(() => {
    return customers.filter(c => !c.isDeleted);
  }, [customers]);
  // مجموعة العملاء اللي ينفع نختارهم: الفرع الحالي (عادي)، أو عملاء الفرع التاني لما "عميل من فرع تاني" مفعّل
  const customerPool = useMemo(() => crossBranch
    ? (rawCustomers || customers).filter(c => !c.isDeleted && (c.branchId || 'MARG') !== selectedBranch)
    : activeCustomers, [crossBranch, rawCustomers, customers, activeCustomers, selectedBranch]);

  // Dynamic list of areas for selected branch (default + any custom entered areas)
  const availableBranchAreas = useMemo(() => {
    return getBranchAreas(selectedBranch, activeCustomers);
  }, [selectedBranch, activeCustomers]);

  // Cascading Available Customers based on Step 1 (Branch) and Step 2 (Area) - Strictly active
  const availableCustomers = useMemo(() => {
    if (crossBranch) return customerPool;
    let list = activeCustomers.filter(c => (c.branchId || 'MARG') === selectedBranch);
    if (selectedArea && selectedArea !== 'ALL') {
      list = list.filter(c => (c.area || '') === selectedArea);
    }
    return list;
  }, [activeCustomers, customerPool, crossBranch, selectedBranch, selectedArea]);

  // Format customer option label: [Code] Name - Area (example: [C079] مرقص - عين شمس)
  const formatCustomerLabel = (c: Customer): string => {
    return `[${c.code}] ${c.name}${c.area ? ` - ${c.area}` : ''}`;
  };

  const handleBranchChange = (newBranch: BranchId) => {
    setCrossBranch(false);
    setSelectedBranch(newBranch);
    setSelectedArea('ALL');
    setCustomerCode('');
    setCustomerName('');
    setCustomerSearchText('');
    setCustomerBalance(0);
    setIsCustomerDropdownOpen(false);
    if (currentItem.itemCode) {
      const prod = products.find(p => p.code === currentItem.itemCode);
      if (prod) {
        const stock = newBranch === 'NOZHA'
          ? (prod.quantityNozha !== undefined ? prod.quantityNozha : 0)
          : (prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity);
        setCurrentStock(stock);
      }
    }
  };

  // Helper to apply customer selection strictly by Customer entity / code
  const selectCustomer = (customer: Customer | null) => {
    if (customer && !customer.isDeleted) {
      setCustomerCode(customer.code);
      setCustomerName(customer.name);
      setCustomerBalance(customerBalanceOf(customer));
      setCustomerSearchText(formatCustomerLabel(customer));
      if (!crossBranch && customer.branchId && customer.branchId !== selectedBranch) {
        setSelectedBranch(customer.branchId);
      }
      if (!crossBranch && customer.area && customer.area !== selectedArea) {
        setSelectedArea(customer.area);
      }
    } else {
      setCustomerCode('');
      setCustomerName('');
      setCustomerBalance(0);
      setCustomerSearchText('');
    }
    setIsCustomerDropdownOpen(false);
  };

  // Handle Customer Selection (By Code)
  const handleCustomerCode = (code: string) => {
    setCustomerCode(code);
    const trimmed = code.trim().toLowerCase();
    if (!trimmed) {
      setCustomerName('');
      setCustomerBalance(0);
      setCustomerSearchText('');
      return;
    }
    // Only search active (non-deleted) customers
    const customer = customerPool.find(c => c.code.toLowerCase() === trimmed);
    if (customer) {
      setCustomerName(customer.name);
      setCustomerBalance(customerBalanceOf(customer));
      setCustomerSearchText(formatCustomerLabel(customer));
      if (!crossBranch && customer.branchId && customer.branchId !== selectedBranch) {
        setSelectedBranch(customer.branchId);
      }
      if (!crossBranch && customer.area && customer.area !== selectedArea) {
        setSelectedArea(customer.area);
      }
    } else {
      setCustomerName('');
      setCustomerBalance(0);
    }
  };

  // Handle Customer Search / Dropdown Input (supports code, name, or formatted label)
  const handleCustomerSearchChange = (val: string) => {
    setCustomerSearchText(val);
    setIsCustomerDropdownOpen(true);
    const trimmed = val.trim();

    if (!trimmed) {
      setCustomerCode('');
      setCustomerName('');
      setCustomerBalance(0);
      return;
    }

    // 1. Check if string starts with [CODE] e.g. [C079] مرقص - عين شمس
    const bracketMatch = trimmed.match(/^\[([A-Za-z0-9_-]+)\]/);
    if (bracketMatch) {
      const extractedCode = bracketMatch[1].toLowerCase();
      const customer = customerPool.find(c => c.code.toLowerCase() === extractedCode);
      if (customer) {
        selectCustomer(customer);
        return;
      }
    }

    // 2. Check if string directly matches an active customer code
    const byCode = customerPool.find(c => c.code.toLowerCase() === trimmed.toLowerCase());
    if (byCode) {
      selectCustomer(byCode);
      return;
    }

    // 3. الاسم المطابق مبقاش بيتختار تلقائي وقت الكتابة (كان بيقفل البحث لو فيه عملاء بأسماء أطول زي «عادل - الشارع الجديد»).
    //    الاختيار بيتم بالضغط على النتيجة، أو Enter، أو لما تسيب الخانة (blur) لو الاسم مطابق لعميل واحد بس.
    //    ولو كان فيه عميل مختار والنص اتغيّر، بنلغي الاختيار القديم عشان الفاتورة ماتتسجلش على عميل غلط.
    if (customerCode) {
      const cur = customerPool.find(c => c.code === customerCode);
      if (!cur || formatCustomerLabel(cur) !== val) {
        setCustomerCode('');
        setCustomerName('');
        setCustomerBalance(0);
      }
    }
  };

  const pickExactByName = () => {
    if (customerCode) return;
    const q = customerSearchText.trim().toLowerCase();
    if (!q) return;
    const inScope = availableCustomers.filter(c => c.name.trim().toLowerCase() === q);
    const pool = inScope.length ? inScope : customerPool.filter(c => c.name.trim().toLowerCase() === q);
    if (pool.length === 1) selectCustomer(pool[0]);
  };

  // Filter suggestions for dropdown based on search query (code or name or area)
  const filteredCustomerSuggestions = useMemo(() => {
    const q = customerSearchText.trim().toLowerCase();
    const cleanQ = q.replace(/^\[[a-z0-9_-]+\]\s*/i, '');
    if (crossBranch && cleanQ.length < 2) return [];
    const typed = custTypeFilter === 'ALL' ? availableCustomers : availableCustomers.filter(c => customerKind(c) === custTypeFilter);
    if (!cleanQ) return typed.slice(0, 30);

    return typed.filter(c => {
      const codeMatch = c.code.toLowerCase().includes(cleanQ);
      const nameMatch = c.name.toLowerCase().includes(cleanQ);
      const areaMatch = (c.area || '').toLowerCase().includes(cleanQ);
      const phoneMatch = (c.phone || '').includes(cleanQ);
      return codeMatch || nameMatch || areaMatch || phoneMatch;
    }).slice(0, 35);
  }, [availableCustomers, customerSearchText, crossBranch, custTypeFilter]);

  // Handle Item Selection (By Code)
  const handleItemCode = (code: string) => {
    const product = products.find(p => p.code === code);
    if (product) {
      const stock = selectedBranch === 'NOZHA'
        ? (product.quantityNozha !== undefined ? product.quantityNozha : 0)
        : (product.quantityMarg !== undefined ? product.quantityMarg : product.quantity);

      setCurrentItem(prev => ({
        ...prev,
        itemCode: code,
        itemName: product.name,
        quantity: '',
        price: product.price ? product.price : ''
      }));
      setCurrentStock(stock);
      setTimeout(() => {
        quantityRef.current?.focus();
        quantityRef.current?.select();
      }, 50);
    } else {
      setCurrentItem(prev => ({ ...prev, itemCode: code, itemName: '', quantity: '', price: '' }));
      setCurrentStock(0);
    }
  };

  // Handle Item Selection (By Name)
  const handleItemName = (name: string) => {
    const product = products.find(p => p.name === name) || (name.trim() ? products.find(p => normAr(p.name) === normAr(name)) : undefined);
    if (product) {
      const stock = selectedBranch === 'NOZHA'
        ? (product.quantityNozha !== undefined ? product.quantityNozha : 0)
        : (product.quantityMarg !== undefined ? product.quantityMarg : product.quantity);

      setCurrentItem(prev => ({
        ...prev,
        itemCode: product.code,
        itemName: name,
        quantity: '',
        price: product.price ? product.price : ''
      }));
      setCurrentStock(stock);
      setTimeout(() => {
        quantityRef.current?.focus();
        quantityRef.current?.select();
      }, 50);
    } else {
      // نص جزئي: نلغي كود الصنف القديم عشان مايفضلش صنف قديم متعلّق باسم مكتوب بالغلط
      setCurrentItem(prev => ({ ...prev, itemName: name, itemCode: '' }));
      setCurrentStock(0);
    }
  };

  // Add Item to Cart
  // تطبيع الاسم للمقارنة (همزات/ة/ى/مسافات) — عشان الصنف يتعرف حتى لو الكتابة اختلفت حرف
  const normAr = (x: any) => String(x ?? '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
  const productStock = (p: any) => selectedBranch === 'NOZHA'
    ? (p.quantityNozha !== undefined ? p.quantityNozha : 0)
    : (p.quantityMarg !== undefined ? p.quantityMarg : p.quantity);
  /** يحدد الصنف من اللي مكتوب: كود مطابق، أو اسم مطابق، أو نتيجة واحدة بس تحتوي النص */
  const resolveProduct = (text: string) => {
    const q = normAr(text);
    if (!q) return null;
    const byCode = products.filter(p => normAr(p.code) === q);
    if (byCode.length === 1) return byCode[0];
    const exact = products.filter(p => normAr(p.name) === q);
    if (exact.length >= 1) return exact[0];
    const part = products.filter(p => normAr(p.name).includes(q) || normAr(p.code).includes(q));
    return part.length === 1 ? part[0] : null;
  };
  /** Enter في خانة الكود/الاسم: يحدد الصنف ويروح للكمية، ولو مش قادر يحدده يفضل مكانه (بدل ما يعدّي من غير صنف) */
  const confirmItemEnter = (text: string) => {
    if (currentItem.itemCode && currentItem.itemName) { quantityRef.current?.focus(); quantityRef.current?.select(); return; }
    const p = resolveProduct(text);
    if (p) { handleItemName(p.name); return; }
    alert(text.trim() ? 'مش لاقي صنف واحد بالاسم ده. اختار من القايمة.' : 'اكتب اسم الصنف الأول.');
  };

  const addToCart = () => {
    // لو الصنف مكتوب (اسم أو كود) بس ما اتختارش من القايمة، نحاول نحدده من النص (مطابق أو نتيجة واحدة) بدل ما نرفض
    let item = currentItem;
    let stock: number = currentStock;
    if (!item.itemCode || !item.itemName) {
      const p = resolveProduct(String(item.itemName || item.itemCode || ''));
      if (p) {
        item = { ...item, itemCode: p.code, itemName: p.name, price: item.price || (p.price ? p.price : '') };
        stock = productStock(p);
        setCurrentItem(item);
        setCurrentStock(stock);
      }
    }
    if (!item.itemCode || !item.itemName) {
      alert("الرجاء اختيار صنف صحيح (اكتب الاسم واختاره من القايمة)");
      itemNameRef.current?.focus();
      return;
    }
    const qty = typeof item.quantity === 'number' ? item.quantity : (item.quantity ? Number(item.quantity) : 0);
    if (qty <= 0) {
      alert("الرجاء إدخال الكمية المطلوبة");
      quantityRef.current?.focus();
      return;
    }
    if (qty > stock) {
      alert("الكمية المطلوبة غير متوفرة بالمخزن");
      quantityRef.current?.focus();
      return;
    }

    const rawPrice = item.price;
    const itemPrice = typeof rawPrice === 'number' ? rawPrice : (rawPrice ? Number(rawPrice) : 0);
    if (itemPrice <= 0) {
      alert("الرجاء إدخال سعر الصنف");
      priceRef.current?.focus();
      return;
    }

    const existingItemIndex = cartItems.findIndex(i => i.itemCode === item.itemCode);
    if (existingItemIndex >= 0) {
      const updatedCart = [...cartItems];
      updatedCart[existingItemIndex].quantity += qty;
      updatedCart[existingItemIndex].price = itemPrice;
      updatedCart[existingItemIndex].total = updatedCart[existingItemIndex].quantity * itemPrice;
      
      if (updatedCart[existingItemIndex].quantity > stock) {
         alert("مجموع الكمية في الفاتورة يتعدى رصيد المخزن");
         return;
      }
      
      setCartItems(updatedCart);
    } else {
      setCartItems(prev => [...prev, {
        itemCode: item.itemCode,
        itemName: item.itemName,
        quantity: qty,
        price: itemPrice,
        total: qty * itemPrice
      }]);
    }

    // Reset item with empty quantity and price immediately
    setCurrentItem({ itemCode: '', itemName: '', quantity: '', price: '' });
    setCurrentStock(0);
    // Return focus automatically to the item selection input so the user can immediately type the next item
    setTimeout(() => {
      itemCodeRef.current?.focus();
      itemCodeRef.current?.select();
    }, 60);
  };

  const getBranchStockFor = (code: string): number => {
    const prod = products.find(p => p.code === code);
    if (!prod) return Infinity;
    return selectedBranch === 'NOZHA'
      ? (prod.quantityNozha !== undefined ? prod.quantityNozha : 0)
      : (prod.quantityMarg !== undefined ? prod.quantityMarg : prod.quantity);
  };

  const updateCartQuantity = (index: number, q: number): boolean => {
    const item = cartItems[index];
    if (!item) return false;
    if (q > getBranchStockFor(item.itemCode)) return false;
    setCartItems(prev => prev.map((it, i) => i === index ? { ...it, quantity: q, total: q * it.price } : it));
    return true;
  };

  const updateCartPrice = (index: number, pr: number): boolean => {
    setCartItems(prev => prev.map((it, i) => i === index ? { ...it, price: pr, total: it.quantity * pr } : it));
    return true;
  };

  const removeFromCart = (index: number) => {
    setCartItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleQuickPercent = (percent: number) => {
    const amt = Math.round((cartTotal * percent) / 100);
    setPaidAmountInput(formatWithCommas(amt.toString()));
  };

  const handleSaveInvoiceLock = useRef(false);
  const handleSaveInvoice = async () => {
    if (handleSaveInvoiceLock.current) return;
    handleSaveInvoiceLock.current = true;
    try { await _handleSaveInvoice(); } finally { setTimeout(() => { handleSaveInvoiceLock.current = false; }, 1000); }
  };
  const _handleSaveInvoice = async () => {
    if (cartItems.length === 0) {
      alert("الفاتورة فارغة! أضف أصناف أولاً.");
      return;
    }
    if (!customerCode || !customerName) {
      alert("الرجاء اختيار عميل نشط عبر كود العميل أو البحث.");
      return;
    }
    if (!invoiceId) {
      alert("يجب تحديد رقم الفاتورة");
      return;
    }
    if (rawInvoices.some(inv => inv.id === invoiceId)) {
      alert("رقم الفاتورة موجود بالفعل، الرجاء تغييره.");
      return;
    }

    const cust = customerPool.find(c => c.code === customerCode) || activeCustomers.find(c => c.code === customerCode) || (rawCustomers || customers).find(c => c.code === customerCode);
    if (cust && isWholesale(cust) && (cust.branchId || 'MARG') === 'MARG' && currentPaid > 0 && !invBoxSel && !forcedBoxOf(currentUser) && (!userScope.restricted || canDo(currentUser, 'treasury.subChoose')) && boxChoiceList(currentUser, canDo(currentUser, 'treasury.subChoose'), !!userScope.restricted, userScope.branch).length > 1) { alert('ده عميل جملة: اختار الخزنة اللي هتستلم الدفعة.'); return; }
    const isCrossInvoice = !!cust && (cust.branchId || 'MARG') !== selectedBranch;
    if (isCrossInvoice && !crossBranch) { alert('العميل ده من فرع تاني. فعّل "عميل من فرع تاني" الأول.'); return; }
    const resolvedArea = isCrossInvoice ? '' : (selectedArea !== 'ALL' ? selectedArea : (cust?.area || ''));
    const invoiceData: any = {
      id: invoiceId,
      date: dateTouchedRef.current ? invoiceDate : nowLocalDate(),
      time: timeTouchedRef.current ? invoiceTime : nowLocalTime(),
      branchId: selectedBranch,
      area: resolvedArea,
      ...(isCrossInvoice ? { crossBranch: true } : {}),
      customerCode,
      customerName,
      customerPhone: cust?.phone || '',
      items: cartItems,
      total: cartTotal,
      ...(discountAmount > 0 ? { discount: discountAmount, ...(discountMode === 'PCT' ? { discountPct: discountRaw } : {}) } : {}),
      paidAmount: currentPaid,
      remainingAmount: remainingAmount,
      ...(currentPaid > 0 && paymentMethod ? { paymentMethod } : {}),
      ...(currentPaid > 0 && invBoxSel ? { payBox: invBoxSel, ...(invBoxSel === 'WS' ? { paySub: true } : {}) } : {}),
      ...((() => { const dr = (employees || []).find((e: any) => !e.isDeleted && String(e.code) === driverCode); return dr ? { driverCode: String(dr.code), driverName: dr.name, driverKind: (cust && isWholesale(cust)) ? 'TRIP' : 'PLATE' } : {}; })())
    };

    let savedId: string = invoiceId;
    try {
      const r = await addInvoice(invoiceData);
      if (typeof r === 'string' && r) savedId = r;
    } catch (err: any) {
      alert('تعذّر حفظ الفاتورة، حاول تاني.');
      console.error(err);
      return;
    }
    if (savedId !== invoiceId) {
      alert(`رقم الفاتورة ${invoiceId} كان مستخدم، فاتحفظت برقم ${savedId}.`);
    }
    invoiceData.id = savedId;
    setInvBoxSel('');
    setDriverCode('');
    
    // Store for printing/modal
    setLastSavedInvoice({
      ...invoiceData,
      previousBalance: customerBalance,
      currentBalance: newBalance
    });
    setModalCustomerPhone(cust?.phone || '');
    setShowSuccessModal(true);

    // Clear Form
    setCartItems([]);
    setShowDiscount(false); setDiscountInput(''); setDiscountMode('AMT');
    setCustomerCode('');
    setCustomerName('');
    setCustomerSearchText('');
    setCustomerBalance(0);
    setIsCustomerDropdownOpen(false);
    setCurrentItem({ itemCode: '', itemName: '', quantity: '', price: 0 });
    setPaymentType('CREDIT');
    setPaidAmountInput('0');
  };

  // Pre-generate PDF in the background right after saving so that clicking WhatsApp shares immediately without waiting
  useEffect(() => {
    if (showSuccessModal && lastSavedInvoice) {
      let isMounted = true;
      const pregenerate = async () => {
        try {
          const html = getSalesInvoiceHtml(lastSavedInvoice, companyLogo);
          const fileName = getSalesInvoicePdfFileName(lastSavedInvoice);
          const file = await generatePdfFileFromHtml(html, fileName, 'portrait');
          if (isMounted) {
            setPreloadedPdfFile(file);
          }
        } catch (err) {
          console.warn('PDF pre-generate err:', err);
        }
      };
      pregenerate();
      return () => {
        isMounted = false;
      };
    } else {
      setPreloadedPdfFile(null);
    }
  }, [showSuccessModal, lastSavedInvoice, companyLogo]);

  const handleCloseModal = () => {
    setShowSuccessModal(false);
    setLastSavedInvoice(null);
    setPreloadedPdfFile(null);
    setModalCustomerPhone('');
  };

  const handlePrint = () => {
    if (lastSavedInvoice) {
      printInvoice(lastSavedInvoice);
    }
  };

  const [isSharingPdf, setIsSharingPdf] = useState(false);
  const [isSharingImage, setIsSharingImage] = useState(false);

  const handleShareWhatsAppImage = async () => {
    if (!lastSavedInvoice || isSharingImage) return;

    let syncTab: Window | null = null;
    const isNativeShareSupported = typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function';

    if (!isNativeShareSupported) {
      try {
        syncTab = window.open('about:blank', '_blank');
      } catch {
        // ignore popup error
      }
    }

    let safetyTimer: any = null;
    try {
      setIsSharingImage(true);
      safetyTimer = setTimeout(() => {
        setIsSharingImage(false);
      }, 4000);

      const targetPhone = modalCustomerPhone || lastSavedInvoice.customerPhone;
      await shareSalesInvoiceImageViaWhatsApp(
        { ...lastSavedInvoice, customerPhone: targetPhone },
        companyLogo,
        targetPhone,
        syncTab
      );
    } catch (e: any) {
      if (syncTab && !syncTab.closed) syncTab.close();
      if (
        e?.name !== 'AbortError' &&
        e?.name !== 'NotAllowedError' &&
        !e?.message?.includes?.('AbortError') &&
        !e?.message?.includes?.('canceled') &&
        !e?.message?.includes?.('cancelled')
      ) {
        console.error(e);
        alert('حدث خطأ أثناء مشاركة الصورة عبر واتساب');
      }
    } finally {
      if (safetyTimer) clearTimeout(safetyTimer);
      setIsSharingImage(false);
    }
  };

  const handleShareWhatsApp = async () => {
    if (!lastSavedInvoice || isSharingPdf) return;

    // For desktop browsers, open blank tab synchronously on click to avoid any browser popup block
    let syncTab: Window | null = null;
    const isNativeShareSupported = typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function';

    if (!preloadedPdfFile && !isNativeShareSupported) {
      try {
        syncTab = window.open('about:blank', '_blank');
      } catch {
        // ignore popup error
      }
    }

    let safetyTimer: any = null;
    try {
      setIsSharingPdf(true);
      // Failsafe timer so the button NEVER remains stuck on 'جاري التحويل'
      safetyTimer = setTimeout(() => {
        setIsSharingPdf(false);
      }, 3500);

      const targetPhone = modalCustomerPhone || lastSavedInvoice.customerPhone;
      await shareSalesInvoicePdfViaWhatsApp(
        { ...lastSavedInvoice, customerPhone: targetPhone },
        companyLogo,
        targetPhone,
        preloadedPdfFile,
        syncTab
      );
    } catch (e: any) {
      if (syncTab && !syncTab.closed) syncTab.close();
      if (
        e?.name !== 'AbortError' &&
        e?.name !== 'NotAllowedError' &&
        !e?.message?.includes?.('AbortError') &&
        !e?.message?.includes?.('canceled') &&
        !e?.message?.includes?.('cancelled')
      ) {
        console.error(e);
        alert('حدث خطأ أثناء التوجيه للواتساب');
      }
    } finally {
      if (safetyTimer) clearTimeout(safetyTimer);
      setIsSharingPdf(false);
    }
  };

  return (
    <div className="flex flex-col xl:grid xl:grid-cols-3 gap-6 h-auto xl:h-[calc(100vh-140px)] pb-28 xl:pb-0">
      
      {/* Invoice Entry Section (Left & Center on Desktop, Full on Mobile) */}
      <div className="xl:col-span-2 flex flex-col gap-4 xl:overflow-y-auto h-full">
        
        {/* 1. Customer & Invoice Info */}
        <div className="bg-white p-4 rounded-xl shadow-sm border border-brand-100">
          <div className="flex flex-wrap justify-between items-center mb-3 border-b pb-2 gap-2">
            <h3 className="font-bold text-brand-800 flex items-center gap-2 text-sm md:text-base">
              <FileText size={18} /> بيانات الفاتورة والعميل
            </h3>
            <div className="flex items-center gap-2">
               <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded text-xs font-bold">
                 {selectedBranch === 'NOZHA' ? 'فرع النزهة' : 'فرع المرج'}
               </span>
               <span className="bg-gray-100 px-2 py-1 rounded text-xs font-mono">{invoiceId}</span>
               <span className="bg-gray-100 px-2 py-1 rounded text-xs">{invoiceDate}</span>
            </div>
          </div>

          {/* 3-Step Cascading Flow Header */}
          <div className="mb-3 p-3 bg-gradient-to-r from-blue-50/70 to-indigo-50/70 border border-blue-200/60 rounded-xl space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              
              {/* Step 1: Branch Selection */}
              <div className="md:col-span-5">
                <label className="text-xs font-bold text-blue-900 flex items-center gap-1.5 mb-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white inline-flex items-center justify-center text-[11px] font-bold">1</span>
                  اختيار الإدارة / الفرع
                </label>
                <div className={`grid gap-2 ${userScope.restricted ? 'grid-cols-1' : 'grid-cols-2'}`}>
                  {BRANCHES.filter(b => !userScope.restricted || b.id === userScope.branch).map(b => {
                    const isSelected = selectedBranch === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => handleBranchChange(b.id)}
                        className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm ${
                          isSelected
                            ? 'bg-blue-600 text-white ring-2 ring-blue-300 shadow-blue-200'
                            : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        <Building size={14} />
                        <span>{b.name}</span>
                        {isSelected && <Check size={14} className="mr-auto" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Dynamic Area Selection */}
              <div className="md:col-span-7">
                <label className="text-xs font-bold text-blue-900 flex items-center gap-1.5 mb-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white inline-flex items-center justify-center text-[11px] font-bold">2</span>
                  تحديد المنطقة ({selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'})
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <MapPin size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <select
                      className="w-full pr-8 pl-3 py-2 border border-blue-200 rounded-lg text-xs font-medium bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                      value={selectedArea}
                      onChange={e => {
                        setSelectedArea(e.target.value);
                        setCustomerCode('');
                        setCustomerName('');
                        setCustomerSearchText('');
                        setCustomerBalance(0);
                        setIsCustomerDropdownOpen(false);
                      }}
                    >
                      <option value="ALL">جميع مناطق {selectedBranch === 'NOZHA' ? 'إدارة النزهة' : 'إدارة المرج'} ({availableCustomers.length} عميل)</option>
                      {availableBranchAreas.filter(a => !userScope.restricted || userScope.areas.length === 0 || userScope.areas.includes(a)).map(area => (
                        <option key={area} value={area}>{area}</option>
                      ))}
                    </select>
                  </div>
                  <div className="relative flex-1">
                    <Truck size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <select
                      className="w-full pr-8 pl-3 py-2 border border-blue-200 rounded-lg text-xs font-medium bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                      value={driverCode}
                      onChange={e => setDriverCode(e.target.value)}
                      title="السواق / المندوب اللي هيوصّل الفاتورة (للحصر في التقارير)"
                    >
                      <option value="">{(() => { const c = customerPool.find(x => x.code === customerCode) || (rawCustomers || customers).find((x: any) => x.code === customerCode); return !c ? 'السواق / المندوب (اختياري)' : isWholesale(c) ? 'السواق (النقلة) — اختياري' : 'المندوب (بالطبق) — اختياري'; })()}</option>
                      {(employees || []).filter((e: any) => !e.isDeleted).map((e: any) => <option key={e.code} value={String(e.code)}>{e.name}</option>)}
                    </select>
                  </div>
                  {selectedArea !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedArea('ALL');
                        setCustomerCode('');
                        setCustomerName('');
                        setCustomerSearchText('');
                        setCustomerBalance(0);
                        setIsCustomerDropdownOpen(false);
                      }}
                      className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg text-xs font-bold cursor-pointer"
                      title="عرض جميع مناطق الإدارة"
                    >
                      إلغاء الفلتر
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* عميل من فرع تاني */}
            {(!userScope.restricted || canDo(currentUser, 'invoice.crossBranch')) && (
              <div className="pt-2 border-t border-blue-200/50">
                <button
                  type="button"
                  onClick={() => {
                    setCrossBranch(v => !v);
                    setCustomerCode(''); setCustomerName(''); setCustomerSearchText(''); setCustomerBalance(0);
                    setIsCustomerDropdownOpen(false);
                  }}
                  className={`w-full py-2 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${crossBranch ? 'bg-amber-500 text-white border-amber-600 shadow' : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'}`}
                >
                  {crossBranch
                    ? `✔ عميل من فرع تاني — الفاتورة والمخزن والخزنة على ${selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'} (اضغط للإلغاء)`
                    : `عميل مسجّل في ${selectedBranch === 'NOZHA' ? 'المرج' : 'النزهة'}؟ بيع له من ${selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'}`}
                </button>
                {crossBranch && (
                  <div className="mt-1.5 text-[11px] text-amber-800 font-medium">
                    اكتب كود العميل أو اسمه (حرفين على الأقل). الفاتورة بتنزل من مخزن {selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'} وتتحسب في فواتيره وخزنته، والعميل يفضل على فرعه الأصلي وحسابه واحد.
                  </div>
                )}
              </div>
            )}

            {/* Step 3: Cascading Customer Selection */}
            <div className="pt-2 border-t border-blue-200/50">
              <label className="text-xs font-bold text-blue-900 flex items-center justify-between mb-1.5">
                <span className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white inline-flex items-center justify-center text-[11px] font-bold">3</span>
                  {crossBranch ? `اختيار العميل (من ${selectedBranch === 'NOZHA' ? 'المرج' : 'النزهة'} — بالبحث)` : `اختيار العميل (مفلتر حسب ${selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'} ${selectedArea !== 'ALL' ? `- ${selectedArea}` : ''})`}
                </span>
                <span className="flex items-center gap-2">
                  <span className="flex items-center gap-0.5 bg-white p-0.5 rounded-lg border border-blue-200">
                    {([['ALL', 'الكل'], ['WHOLESALE', 'جملة'], ['RETAIL', 'قطاعي'], ['MEDIUM', 'مناطق']] as const).map(([k, l]) => (
                      <button key={k} type="button" onClick={() => setCustTypeFilter(k)} className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${custTypeFilter === k ? (k === 'WHOLESALE' ? 'bg-purple-600 text-white' : k === 'MEDIUM' ? 'bg-amber-600 text-white' : 'bg-blue-600 text-white') : 'text-gray-600 hover:bg-gray-100'}`}>{l}</button>
                    ))}
                  </span>
                  <span className="text-[11px] text-blue-600 font-medium">
                    {crossBranch ? '' : `(${availableCustomers.length} عميل نشط)`}
                  </span>
                </span>
              </label>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start" ref={customerDropdownRef}>
                {/* Search Box / Dropdown */}
                <div className="md:col-span-7 relative">
                  <div className="relative">
                    <input
                      type="text"
                      list="customerNamesList"
                      className="w-full p-2 pr-8 pl-8 border border-blue-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                      value={customerSearchText}
                      onChange={e => handleCustomerSearchChange(e.target.value)}
                      onFocus={() => setIsCustomerDropdownOpen(true)}
                      onBlur={() => { setTimeout(pickExactByName, 250); }}
                      onKeyDown={e => {
                        if (e.key !== 'Enter' || customerCode) return;
                        const q = customerSearchText.trim().toLowerCase();
                        const exact = filteredCustomerSuggestions.filter(c => c.name.trim().toLowerCase() === q);
                        const pick = exact.length === 1 ? exact[0] : filteredCustomerSuggestions.length === 1 ? filteredCustomerSuggestions[0] : null;
                        if (pick) { e.preventDefault(); selectCustomer(pick); }
                      }}
                      placeholder="ابحث بكود أو اسم العميل: [C079] مرقص - عين شمس..."
                    />
                    <Search size={15} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    {customerCode && (
                      <button
                        type="button"
                        onClick={() => selectCustomer(null)}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500 p-0.5 rounded cursor-pointer transition-colors"
                        title="إلغاء اختيار العميل"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  <datalist id="customerNamesList">
                    {(crossBranch ? [] : availableCustomers).map(c => (
                      <option key={`cust_name_${c.code}`} value={formatCustomerLabel(c)}>
                        رصيد سابق: {customerBalanceOf(c).toLocaleString()} ج.م
                      </option>
                    ))}
                  </datalist>

                  {/* Interactive Suggestions Popup */}
                  {isCustomerDropdownOpen && filteredCustomerSuggestions.length > 0 && (
                    <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-blue-200 rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-gray-100">
                      {filteredCustomerSuggestions.map(c => {
                        const isSelected = customerCode === c.code;
                        return (
                          <button
                            key={`suggest_${c.code}`}
                            type="button"
                            onClick={() => selectCustomer(c)}
                            className={`w-full text-right p-2.5 hover:bg-blue-50 flex items-center justify-between text-xs transition-colors cursor-pointer ${
                              isSelected ? 'bg-blue-50 font-bold border-r-4 border-blue-600' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 bg-blue-100 text-blue-800 font-mono font-bold rounded text-[11px]">
                                {c.code}
                              </span>
                              <span className="font-bold text-gray-800 text-sm">
                                {c.name}
                              </span>
                              {isWholesale(c) && <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-purple-100 text-purple-800 border border-purple-200">جملة</span>}
                              {c.area && (
                                <span className="text-gray-500 text-[11px]">
                                  - {c.area}
                                </span>
                              )}
                            </div>
                            <div className="text-left shrink-0">
                              <span className={`font-mono text-xs font-bold ${
                                customerBalanceOf(c) < 0 ? 'text-red-600' : customerBalanceOf(c) > 0 ? 'text-emerald-700' : 'text-gray-500'
                              }`} dir="ltr">
                                {customerBalanceOf(c).toLocaleString()} ج.م
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Customer Code Input */}
                <div className="md:col-span-2 relative">
                  <input
                    type="text"
                    list="customers"
                    className="w-full p-2 border border-blue-200 rounded-lg text-sm font-mono font-bold bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                    value={customerCode}
                    onChange={e => handleCustomerCode(e.target.value)}
                    placeholder="كود العميل"
                  />
                  <datalist id="customers">
                    {availableCustomers.map(c => (
                      <option key={`cust_code_${c.code}`} value={c.code}>
                        {formatCustomerLabel(c)}
                      </option>
                    ))}
                  </datalist>
                </div>

                {/* Customer Balance Card */}
                <div className="md:col-span-3 bg-white p-2 rounded-lg border border-blue-200 flex justify-between items-center text-xs h-[38px]">
                  <span className="text-gray-600 font-medium">الرصيد السابق:</span>
                  <span className={`font-bold font-mono text-sm ${customerBalance < 0 ? 'text-red-600' : 'text-emerald-700'}`} dir="ltr">
                    {customerBalance.toLocaleString()} ج.م
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Invoice Details (Invoice ID, Date, Time) */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] font-bold text-gray-500 block mb-1">رقم الفاتورة</label>
              <input
                type="text"
                className="w-full p-1.5 border rounded bg-gray-50 text-xs font-mono"
                value={invoiceId}
                onChange={e => setInvoiceId(e.target.value)}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-500 block mb-1">تاريخ الفاتورة</label>
              <input
                type="date"
                className="w-full p-1.5 border rounded bg-gray-50 text-xs"
                value={invoiceDate}
                onChange={e => { dateTouchedRef.current = true; setInvoiceDate(e.target.value); }}
              />
            </div>
            <div className="col-span-2 md:col-span-1">
              <label className="text-[10px] font-bold text-gray-500 block mb-1">وقت الفاتورة</label>
              <input
                type="text"
                className="w-full p-1.5 border rounded bg-gray-50 text-xs font-mono"
                value={invoiceTime}
                onChange={e => { timeTouchedRef.current = true; setInvoiceTime(e.target.value); }}
              />
            </div>
          </div>
        </div>

        {/* 2. Item Entry */}
        <div className="bg-white p-4 rounded-xl shadow-sm border border-brand-100">
           <div className="flex items-center gap-2 mb-3 text-orange-700 font-bold text-sm md:text-base border-b pb-2">
            <Package size={18} /> إضافة أصناف
          </div>
          <div className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-3 md:col-span-2">
               <label className="text-[10px] font-bold text-gray-500 block mb-1">كود</label>
               <input 
                  ref={itemCodeRef}
                  type="text" 
                  list="products"
                  className="w-full p-2 border rounded text-sm font-mono"
                  placeholder="كود"
                  value={currentItem.itemCode}
                  onFocus={e => e.target.select()}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      confirmItemEnter((e.target as HTMLInputElement).value);
                    }
                  }}
                  onChange={e => handleItemCode(e.target.value)}
                />
                <datalist id="products">
                  {products.map((p, idx) => <option key={`prod_code_${p.code || idx}_${idx}`} value={p.code}>{p.name}</option>)}
                </datalist>
            </div>
            
            <div className="col-span-9 md:col-span-4">
              <label className="text-[10px] font-bold text-gray-500 block mb-1">اسم الصنف</label>
              <input 
                ref={itemNameRef}
                type="text" 
                list="productNames"
                className="w-full p-2 border rounded bg-white text-sm" 
                value={currentItem.itemName} 
                placeholder="اسم الصنف أو اختر من القائمة" 
                onFocus={e => e.target.select()}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    confirmItemEnter((e.target as HTMLInputElement).value);
                  }
                }}
                onChange={e => handleItemName(e.target.value)}
              />
              <datalist id="productNames">
                {products.map((p, idx) => <option key={`prod_name_${p.code || idx}_${idx}`} value={p.name}>{p.code}</option>)}
              </datalist>
            </div>

            <div className="col-span-4 md:col-span-2">
              <label className="text-[10px] font-bold text-gray-500 block mb-1">
                الكمية بمخزن {selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'} ({currentStock})
              </label>
              <input 
                ref={quantityRef}
                type="number" 
                className="w-full p-2 border rounded font-bold text-center text-sm" 
                min="1" 
                max={currentStock}
                placeholder="0"
                value={currentItem.quantity}
                onFocus={e => e.target.select()}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    priceRef.current?.focus();
                    priceRef.current?.select();
                  }
                }}
                onChange={e => {
                  const val = e.target.value;
                  setCurrentItem({...currentItem, quantity: val === '' ? '' : Number(val)});
                }}
              />
            </div>
            
            <div className="col-span-4 md:col-span-2">
              <label className="text-[10px] font-bold text-gray-500 block mb-1">
                السعر {!canEditPrices && <span className="text-[9px] text-amber-600 font-normal">(ثابت)</span>}
              </label>
              <input 
                ref={priceRef}
                type="number" 
                readOnly={!canEditPrices}
                className={`w-full p-2 border rounded text-center text-sm font-bold font-mono ${
                  !canEditPrices ? 'bg-gray-100 text-gray-600 cursor-not-allowed border-gray-200' : 'bg-white border-gray-300'
                }`}
                placeholder="0"
                title={!canEditPrices ? "ليس لديك صلاحية تعديل السعر يدوياً" : undefined}
                value={currentItem.price === 0 || currentItem.price === '' ? '' : currentItem.price}
                onFocus={e => canEditPrices && e.target.select()}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    addToCart();
                  }
                }}
                onChange={e => {
                  if (!canEditPrices) return;
                  const val = e.target.value;
                  setCurrentItem({...currentItem, price: val === '' ? '' : Number(val)});
                }}
              />
            </div>

            <div className="col-span-4 md:col-span-2">
              <button 
                type="button"
                onClick={addToCart}
                className="w-full bg-orange-500 hover:bg-orange-600 text-white py-2 px-1 rounded flex items-center justify-center gap-1 font-bold transition-colors text-sm"
              >
                <PlusCircle size={16} /> إضافة
              </button>
            </div>
          </div>
        </div>

        {/* 3. Cart Table */}
        <div className="bg-white rounded-xl shadow-sm border border-brand-100 flex flex-col shrink-0 min-h-[260px] max-h-[600px]">
          <div className="p-3 bg-brand-50 border-b border-brand-100 font-bold text-brand-800 flex justify-between items-center text-sm">
            <span className="flex items-center gap-2"><ShoppingCart size={18}/> الأصناف</span>
            <span className="flex items-center gap-2">
              <span className="flex items-center gap-2 bg-white border-2 border-gray-800 rounded-lg px-3 py-1" title="إجمالي كمية الأطباق في الفاتورة (من غير الإكرامية 116)">
                <span className="text-[11px] font-bold text-gray-700">إجمالي الأطباق</span>
                <span className="text-xl font-black font-mono text-gray-900 leading-none">{String(invoiceTotalQty(cartItems))}</span>
              </span>
              <span className="bg-white px-2 py-0.5 rounded-full text-xs border">{cartItems.length}</span>
            </span>
          </div>
          <div className="overflow-x-auto overflow-y-auto max-h-[540px] flex-1">
            <table className="w-full text-right text-sm">
              <thead className="bg-gray-50 text-gray-600 sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="p-2 whitespace-nowrap">الصنف</th>
                  <th className="p-2 w-20 text-center">الكمية</th>
                  <th className="p-2 w-24">السعر</th>
                  <th className="p-2 w-24">الإجمالي</th>
                  <th className="p-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {cartItems.map((item, idx) => (
                  <tr key={idx} className="hover:bg-gray-50">
                    <td className="p-2 font-medium">
                      <div className="flex flex-col">
                        <span>{item.itemName}</span>
                        <span className="text-[10px] text-gray-400 font-mono">{item.itemCode}</span>
                      </div>
                    </td>
                    <td className="p-2 text-center">
                      <CartNumberInput value={item.quantity} onCommit={v => updateCartQuantity(idx, v)} className="w-16" title={`المتاح بالمخزن: ${getBranchStockFor(item.itemCode)}`} />
                    </td>
                    <td className="p-2">
                      <CartNumberInput value={item.price} onCommit={v => updateCartPrice(idx, v)} readOnly={!canEditPrices} className="w-20" title={!canEditPrices ? 'ليس لديك صلاحية تعديل السعر يدوياً' : undefined} />
                    </td>
                    <td className="p-2 font-bold text-brand-600">{item.total.toLocaleString()}</td>
                    <td className="p-2">
                      <button onClick={() => removeFromCart(idx)} className="text-red-500 hover:bg-red-50 p-1 rounded">
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
                {cartItems.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-gray-400 text-sm">
                      الفاتورة فارغة
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {canDiscount && cartItems.length > 0 && (
            <div className="px-3 py-2 border-t border-gray-100 bg-gray-50">
              {!showDiscount ? (
                <button type="button" onClick={() => setShowDiscount(true)} className="text-xs font-bold text-brand-700 hover:underline">+ إضافة خصم</button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-gray-700">خصم:</span>
                  <div className="flex rounded-lg overflow-hidden border border-gray-300">
                    <button type="button" onClick={() => setDiscountMode('AMT')} className={`px-2 py-1 ${discountMode === 'AMT' ? 'bg-brand-600 text-white' : 'bg-white text-gray-600'}`}>مبلغ</button>
                    <button type="button" onClick={() => setDiscountMode('PCT')} className={`px-2 py-1 ${discountMode === 'PCT' ? 'bg-brand-600 text-white' : 'bg-white text-gray-600'}`}>%</button>
                  </div>
                  <input type="text" inputMode="decimal" value={discountInput} onChange={e => setDiscountInput(e.target.value)} placeholder={discountMode === 'PCT' ? 'النسبة' : 'المبلغ'} className="w-24 border border-gray-300 rounded px-2 py-1 text-center font-mono" />
                  {discountAmount > 0 && <span className="font-bold text-red-600">- {discountAmount.toLocaleString()} ج.م → الصافي {cartTotal.toLocaleString()}</span>}
                  <button type="button" onClick={() => { setShowDiscount(false); setDiscountInput(''); }} className="text-gray-500 hover:text-red-600 mr-auto">إلغاء الخصم</button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4. Payment & Settlement Section */}
        <div className="bg-white p-4 rounded-xl shadow-sm border border-brand-100 space-y-4">
          <div className="flex justify-between items-center border-b pb-2">
            <h3 className="font-bold text-brand-800 flex items-center gap-2 text-sm md:text-base">
              <CreditCard size={18} className="text-brand-600" /> طريقة السداد والدفع
            </h3>
            <span className="text-xs text-gray-500">
              {paymentType === 'CREDIT' ? 'الفاتورة بالكامل على الحساب (آجل)' : paymentType === 'CASH_FULL' ? 'سداد كامل الفاتورة نقداً' : 'سداد دفعة نقدية والباقي آجل'}
            </span>
          </div>

          {/* Payment Type Selection */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setPaymentType('CREDIT');
                setPaidAmountInput('0');
              }}
              className={`p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                paymentType === 'CREDIT'
                  ? 'border-red-500 bg-red-50 text-red-700 shadow-sm font-bold ring-2 ring-red-300'
                  : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100'
              }`}
            >
              <FileText size={18} />
              <span className="text-xs md:text-sm font-bold">آجل بالكامل</span>
              <span className="text-[10px] text-gray-500">0 ج.م مدفوع</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPaymentType('PARTIAL');
                if (parsedPaid === 0 || parsedPaid >= cartTotal) {
                  setPaidAmountInput(Math.round(cartTotal * 0.5).toString());
                }
              }}
              className={`p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                paymentType === 'PARTIAL'
                  ? 'border-amber-500 bg-amber-50 text-amber-800 shadow-sm font-bold ring-2 ring-amber-300'
                  : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Coins size={18} />
              <span className="text-xs md:text-sm font-bold">دفع جزء (دفعة)</span>
              <span className="text-[10px] text-gray-500">جزء نقداً والباقي آجل</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPaymentType('CASH_FULL');
                setPaidAmountInput(cartTotal.toString());
              }}
              className={`p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                paymentType === 'CASH_FULL'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800 shadow-sm font-bold ring-2 ring-emerald-300'
                  : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Banknote size={18} />
              <span className="text-xs md:text-sm font-bold">نقداً بالكامل</span>
              <span className="text-[10px] text-gray-500">{cartTotal.toLocaleString()} ج.م</span>
            </button>
          </div>

          {/* If Partial Payment Selected: Show Amount Input and Quick Buttons */}
          {paymentType === 'PARTIAL' && (
            <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-200 space-y-3 animate-fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-bold text-amber-900 flex items-center gap-1">
                  <Coins size={14} /> حدد المبلغ المدفوع نقداً:
                </label>
                <div className="flex items-center gap-1 text-xs">
                  {excessPaid > 0 ? (
                    <span className="font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300">
                      فائض يخصم من المديونية: +{excessPaid.toLocaleString()} ج.م
                    </span>
                  ) : (
                    <>
                      <span className="text-gray-500">المتبقي على الحساب:</span>
                      <span className="font-bold font-mono text-red-600 text-sm">
                        {remainingAmount.toLocaleString()} ج.م
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    dir="ltr"
                    value={paidAmountInput}
                    onFocus={e => e.target.select()}
                    onChange={e => handleNumericChangeWithCommas(e.target.value, setPaidAmountInput)}
                    placeholder="0"
                    className="w-full p-2.5 pl-12 border border-amber-300 rounded-lg font-bold font-mono text-base md:text-lg text-gray-800 focus:ring-2 focus:ring-amber-500 outline-none bg-white text-center"
                  />
                  <span className="absolute left-3 top-3 text-xs text-gray-400 font-bold">ج.م</span>
                </div>

                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => handleQuickPercent(25)}
                    className="px-2.5 py-2 text-xs font-bold bg-white border border-amber-200 text-amber-800 rounded-lg hover:bg-amber-100 transition-colors"
                  >
                    25%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickPercent(50)}
                    className="px-2.5 py-2 text-xs font-bold bg-white border border-amber-200 text-amber-800 rounded-lg hover:bg-amber-100 transition-colors"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickPercent(75)}
                    className="px-2.5 py-2 text-xs font-bold bg-white border border-amber-200 text-amber-800 rounded-lg hover:bg-amber-100 transition-colors"
                  >
                    75%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickPercent(100)}
                    className="px-2.5 py-2 text-xs font-bold bg-white border border-amber-200 text-amber-800 rounded-lg hover:bg-amber-100 transition-colors"
                  >
                    100%
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Treasury / Account Destination Selector (Shown when currentPaid > 0) */}
          {currentPaid > 0 && (
            <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200 space-y-2 animate-fade-in">
              <div className="flex justify-between items-center">
                <label className="text-xs font-bold text-emerald-900 flex items-center gap-1">
                  <Wallet size={15} /> إيداع المبلغ المدفوع ({currentPaid.toLocaleString()} ج.م) في:
                </label>
                <span className="text-[11px] font-bold text-emerald-700 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                  سيتم إضافة المبلغ للخزنة
                </span>
              </div>

              <select
                value={paymentMethod}
                onChange={e => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full p-2.5 border border-emerald-300 rounded-lg text-sm font-bold text-gray-800 bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
              >
                <option value="CASH">خزنة رئيسية (كاش نقدية)</option>
                <option value="BANK_MISR">بنك مصر</option>
                <option value="BANK_AHLY">البنك الأهلي</option>
                <option value="VF_CASH_AYMAN">فودافون كاش - أيمن</option>
                <option value="VF_CASH_KYRILLOS">فودافون كاش - كيرلس</option>
                <option value="INSTA_AYMAN">انستا أيمن</option>
                <option value="INSTA_KYRILLOS">انستا كيرلس</option>
              </select>
              <div className="mt-2">
                <label className="text-[11px] font-bold text-emerald-900 block mb-1">الخزنة اللي تستلم الدفعة:</label>
                <TreasuryBoxSelect forced={(((rawCustomers || customers).find(c => c.code === customerCode)?.branchId) || 'MARG') === 'MARG' ? forcedBoxOf(currentUser) : null} user={currentUser} value={invBoxSel} onChange={setInvBoxSel} canSub={canDo(currentUser, 'treasury.subChoose')} restricted={!!userScope.restricted} restrictedBranch={userScope.branch} className="w-full p-2 border border-emerald-300 rounded-lg text-xs font-bold bg-white" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 4. Desktop Sidebar (Summary & History) - Hidden on Mobile */}
      <div className="hidden xl:col-span-1 xl:flex flex-col gap-6">
        {/* Totals Card */}
        <div className="bg-gray-900 text-white p-6 rounded-xl shadow-lg space-y-3">
           <h3 className="text-lg font-bold border-b border-gray-700 pb-2 text-gray-300">ملخص الفاتورة والحساب</h3>
           
           {discountAmount > 0 && (
             <div className="flex justify-between items-center text-amber-300 text-sm">
               <span>خصم (إجمالي الأصناف {itemsSubtotal.toLocaleString()})</span>
               <span className="font-mono">- {discountAmount.toLocaleString()} ج.م</span>
             </div>
           )}
           <div className="flex justify-between items-center bg-white text-gray-900 border-2 border-gray-300 rounded-xl px-4 py-2">
             <span className="font-bold text-sm">إجمالي الأطباق <span className="text-[10px] text-gray-500 font-normal">(من غير الإكرامية)</span></span>
             <span className="font-black font-mono text-3xl leading-none">{String(invoiceTotalQty(cartItems))}</span>
           </div>
           <div className="flex justify-between items-center text-gray-300">
             <span>إجمالي الفاتورة</span>
             <span className="font-mono text-xl text-white">{cartTotal.toLocaleString()} ج.م</span>
           </div>

           <div className="flex justify-between items-center text-emerald-400 bg-gray-800/80 px-3 py-2 rounded-lg border border-emerald-900/50">
             <span className="text-sm font-bold flex items-center gap-1">
               <CheckCircle size={14}/> المدفوع الآن:
             </span>
             <span className="font-mono font-bold text-lg text-emerald-300">
               {currentPaid.toLocaleString()} ج.م
             </span>
           </div>

           <div className={`flex justify-between items-center px-3 py-2 rounded-lg border ${
             excessPaid > 0 
               ? 'text-emerald-400 bg-gray-800/80 border-emerald-900/50' 
               : 'text-amber-400 bg-gray-800/80 border-amber-900/50'
           }`}>
             <span className="text-sm font-bold">
               {excessPaid > 0 ? 'فائض لحساب العميل:' : 'المتبقي من الفاتورة:'}
             </span>
             <span className={`font-mono font-bold text-lg ${excessPaid > 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
               {excessPaid > 0 
                 ? `+${excessPaid.toLocaleString()} ج.م` 
                 : `${remainingAmount.toLocaleString()} ج.م`}
             </span>
           </div>

           <div className="pt-2 space-y-2 border-t border-gray-700 mt-2">
             <div className="flex justify-between items-center text-sm text-gray-400">
               <span>رصيد سابق للعميل</span>
               <span className="font-mono" dir="ltr">{customerBalance.toLocaleString()}</span>
             </div>
             <div className="flex justify-between items-center bg-gray-800 p-2.5 rounded-lg mt-2">
               <span className="font-bold text-yellow-400">الرصيد النهائي للعميل</span>
               <span className={`font-mono text-2xl font-bold ${newBalance < 0 ? 'text-red-400' : 'text-green-400'}`} dir="ltr">
                 {newBalance.toLocaleString()}
               </span>
             </div>
           </div>

           <button 
            type="button"
            onClick={handleSaveInvoice}
            className="w-full bg-brand-600 hover:bg-brand-500 text-white font-bold py-4 rounded-lg shadow-lg transition-all transform hover:scale-[1.02] flex justify-center items-center gap-2 mt-4"
           >
             <Save size={20} /> حفظ الفاتورة
           </button>
        </div>

        {/* Recent Invoices Mini List */}
        <div className="bg-white rounded-xl shadow-sm border border-brand-100 flex-1 overflow-hidden flex flex-col">
           <div className="p-4 border-b bg-gray-50 font-bold text-gray-700">أحدث الفواتير</div>
           <div className="overflow-y-auto flex-1">
             <table className="w-full text-right text-sm">
               <thead className="bg-gray-50 text-gray-500">
                 <tr>
                   <th className="p-2">رقم</th>
                   <th className="p-2">العميل</th>
                   <th className="p-2">الإجمالي</th>
                 </tr>
               </thead>
               <tbody className="divide-y">
                 {invoices.filter(inv => !customers.some(c => c.isDeleted && c.code === inv.customerCode)).slice(0, 10).map(inv => (
                   <tr key={inv.id} className="hover:bg-gray-50">
                     <td className="p-2 text-xs font-mono text-gray-500">{inv.id}{inv.reviewStatus === 'PENDING_REVIEW' && <span className="mr-1 inline-block px-1 rounded bg-rose-100 text-rose-700 text-[9px] font-bold" title="بانتظار المراجعة">جديدة</span>}</td>
                     <td className="p-2 text-xs">{inv.customerName}</td>
                     <td className="p-2 font-bold text-gray-800 text-xs">{inv.total.toLocaleString()}</td>
                   </tr>
                 ))}
               </tbody>
             </table>
           </div>
        </div>
      </div>

      {/* 5. Mobile Sticky Footer (Totals & Save) - Only Visible on Mobile/Tablet */}
      <div className="xl:hidden fixed bottom-0 left-0 right-0 bg-gray-900 text-white p-3 z-30 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]">
        <div className="flex justify-between items-center gap-3">
          <div className="flex flex-col">
             <div className="flex items-center gap-2">
               <span className="text-xs text-gray-400">الإجمالي:</span>
               <span className="font-bold text-base font-mono text-yellow-400">{cartTotal.toLocaleString()}</span>
             </div>
             <div className="flex items-center gap-2 text-xs">
               <span className="text-emerald-400">مدفوع: {currentPaid.toLocaleString()}</span>
               {excessPaid > 0 ? (
                 <span className="text-emerald-300 font-bold">| فائض: +{excessPaid.toLocaleString()}</span>
               ) : (
                 <span className="text-red-400">| متبقي: {remainingAmount.toLocaleString()}</span>
               )}
             </div>
          </div>
          <button 
            type="button"
            onClick={handleSaveInvoice}
            className="flex-1 bg-brand-600 active:bg-brand-700 text-white font-bold py-3 px-6 rounded-lg shadow-lg flex justify-center items-center gap-2"
          >
             <Save size={20} /> حفظ الفاتورة
          </button>
        </div>
      </div>

      {/* Success Modal */}
      {showSuccessModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl p-6 text-center animate-fade-in border border-gray-100">
            <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-3 shadow-inner">
              <CheckCircle size={34} />
            </div>
            <h2 className="text-2xl font-bold text-gray-800 mb-1">تم حفظ الفاتورة بنجاح!</h2>
            <p className="text-xs text-gray-500 mb-4">تم تحديث المخزن والخزينة وحساب العميل بنجاح</p>

            <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 my-3 text-sm text-right space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-gray-500">رقم الفاتورة:</span>
                <span className="font-bold font-mono text-brand-700 bg-brand-50 px-2 py-0.5 rounded border border-brand-200">{lastSavedInvoice?.id}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">العميل:</span>
                <span className="font-bold text-gray-800">{lastSavedInvoice?.customerName}</span>
              </div>
              {(lastSavedInvoice?.discount || 0) > 0 ? (
                <>
                  <div className="flex justify-between items-center text-sm font-bold text-gray-900 border-b border-gray-200 pb-1.5">
                    <span>إجمالي الأصناف:</span>
                    <span className="font-bold font-mono text-base">{((lastSavedInvoice?.total || 0) + Number(lastSavedInvoice?.discount || 0)).toLocaleString()} ج.م</span>
                  </div>
                  <div className="flex justify-between items-center text-sm text-amber-700 border-b border-gray-200 pb-1.5">
                    <span>خصم{lastSavedInvoice?.discountPct ? ` (${lastSavedInvoice?.discountPct}%)` : ''}:</span>
                    <span className="font-bold font-mono">- {Number(lastSavedInvoice?.discount).toLocaleString()} ج.م</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between items-center text-sm font-bold text-gray-900 border-b border-gray-200 pb-1.5">
                  <span>إجمالي الفاتورة:</span>
                  <span className="font-bold font-mono text-base">{lastSavedInvoice?.total.toLocaleString()} ج.م</span>
                </div>
              )}

              {/* السطر الثاني: المديونية السابقة */}
              <div className="flex justify-between items-center text-gray-600">
                <span>المديونية السابقة:</span>
                <span className="font-bold font-mono" dir="ltr">{(lastSavedInvoice?.previousBalance || 0).toLocaleString()} ج.م</span>
              </div>

              {/* الإجمالي قبل الدفعة = المديونية السابقة + الفاتورة */}
              <div className="flex justify-between items-center text-gray-800">
                 <span>الإجمالي قبل الدفعة:</span>
                 <span className="font-bold font-mono" dir="ltr">{(() => { const v = Math.round(((lastSavedInvoice?.currentBalance || 0) - (lastSavedInvoice?.paidAmount || 0)) * 100) / 100; return (Math.abs(v) < 0.005 ? 0 : v).toLocaleString(); })()} ج.م</span>
              </div>

              {/* السطر الثالث: دفعة مسددة */}
              <div className="flex justify-between items-center text-emerald-700 font-bold">
                <span>دفعة مسددة:</span>
                <span className="font-mono">{(lastSavedInvoice?.paidAmount || 0) > 0 ? `${(lastSavedInvoice?.paidAmount || 0).toLocaleString()} ج.م` : '0 ج.م'}</span>
              </div>

              {/* السطر الرابع: الإجمالي */}
              <div className="flex justify-between items-center border-t border-gray-200 pt-2 text-xs">
                <span className="text-gray-900 font-bold">الإجمالي:</span>
                <span className={`font-bold font-mono text-sm ${(lastSavedInvoice?.currentBalance || 0) < 0 ? 'text-red-600' : 'text-green-600'}`} dir="ltr">
                  {(lastSavedInvoice?.currentBalance || 0).toLocaleString()} ج.م
                </span>
              </div>

              {/* شريط سفلي مستقل: رصيد العميل الحالي في كشف الحساب */}
              {(() => {
                const __lc = (rawCustomers || customers).find(c => c.code === lastSavedInvoice?.customerCode);
                const liveCustBal = __lc ? customerBalanceOf(__lc) : (lastSavedInvoice?.currentBalance ?? 0);
                return (
                  <div className="mt-2 pt-2 border-t border-gray-200 bg-white p-2 rounded-lg text-[11px] flex justify-between items-center">
                    <span className="text-gray-600 font-bold">رصيد العميل الحالي في كشف الحساب:</span>
                    <span className={`font-mono font-bold ${liveCustBal < 0 ? 'text-red-600' : liveCustBal > 0 ? 'text-emerald-600' : 'text-gray-700'}`} dir="ltr">
                      {liveCustBal.toLocaleString()} ج.م {liveCustBal < 0 ? '(مدين)' : liveCustBal > 0 ? '(له رصيد)' : '(خالص)'}
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* WhatsApp Phone Destination Input */}
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 my-4 text-right">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-bold text-emerald-900 flex items-center gap-1.5 shrink-0">
                  <MessageCircle size={16} className="text-[#25D366]" />
                  رقم واتساب العميل للإرسال:
                </label>
                <input 
                  type="tel"
                  value={modalCustomerPhone}
                  onChange={(e) => setModalCustomerPhone(e.target.value)}
                  placeholder="مثال: 01012345678"
                  className="w-48 bg-white border border-emerald-300 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-gray-800 outline-none focus:ring-2 focus:ring-emerald-500"
                  dir="ltr"
                />
              </div>
              <div className="text-[11px] text-emerald-700">
                ⚡ يمكنك مشاركة الفاتورة كصورة عالية الدقة أو إرسالها بصيغة PDF الرسمية عبر واتساب مباشرة.
              </div>
            </div>
            
            {/* Action Buttons: WhatsApp PDF, WhatsApp Image, Print, New Invoice */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
              <button 
                onClick={handleShareWhatsApp}
                disabled={isSharingPdf}
                className="bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white py-2.5 sm:py-3.5 px-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs sm:text-sm shadow-md hover:shadow-lg disabled:opacity-60 cursor-pointer order-1 sm:order-2"
                title="إرسال الفاتورة PDF عبر واتساب مباشرة"
              >
                <MessageCircle size={16} /> 
                <span>{isSharingPdf ? 'جاري التحويل...' : 'مشاركة PDF'}</span>
              </button>

              <button 
                onClick={handleShareWhatsAppImage}
                disabled={isSharingImage}
                className="bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white py-2.5 sm:py-3.5 px-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs sm:text-sm shadow-md hover:shadow-lg disabled:opacity-60 cursor-pointer order-2 sm:order-3"
                title="مشاركة الفاتورة كصورة عبر واتساب"
              >
                <ImageIcon size={16} /> 
                <span>{isSharingImage ? 'جاري التحضير...' : 'مشاركة كصورة'}</span>
              </button>

              <button 
                onClick={handlePrint}
                className="bg-gray-800 hover:bg-gray-900 active:bg-black text-white py-2.5 sm:py-3.5 px-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs sm:text-sm shadow-md cursor-pointer order-3 sm:order-1"
              >
                <Printer size={16} /> <span>طباعة الفاتورة</span>
              </button>
              
              <button 
                onClick={handleCloseModal}
                className="bg-brand-600 hover:bg-brand-700 active:bg-brand-800 text-white py-2.5 sm:py-3.5 px-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs sm:text-sm shadow-md cursor-pointer order-4 sm:order-4"
              >
                <RefreshCcw size={16} /> <span>فاتورة جديدة</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
