import { EditEntryModal } from '../components/EditEntryModal';
import { canDo as __canDoEdit, isFullAdmin as __isAdminC, forcedBoxOf } from '../utils/permissions';
import { businessKey, currentBusinessDay, inBusinessRange, businessWindowLabel } from '../utils/businessDay';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useERP } from '../context/ERPContext';
import { TreasuryBoxSelect, BoxChoice, boxChoiceList } from '../components/TreasuryBoxSelect';
import { isWholesale } from '../utils/customerType';
import { Pencil, Banknote, Save, Search, CheckCircle, AlertCircle, Building2, Wallet, Smartphone, History, Building, MapPin, Check, X } from 'lucide-react';
import { PaymentMethod, BranchId, BRANCHES, getBranchAreas, Customer } from '../types';
import { formatWithCommas, parseNumberFromCommas, handleNumericChangeWithCommas } from '../utils/formatters';
import { useDialog } from '../utils/useDialog';

export const Collections: React.FC = () => {
  const { customers, rawCustomers, invoices, addCollection, treasury, customerBalanceOf, userScope, editTreasuryEntry, currentUser: __meC } = useERP();
  const __meX = __meC; const __canX = __canDoEdit;
  const [crossBranch, setCrossBranch] = useState(false);
  // اختيار الخزنة (رئيسية / فرعية) لمن عنده الصلاحية. اللي عليه «بالإجبار» بيتسجّل في الفرعية تلقائي
  const canChooseSub = __canDoEdit(__meC, 'treasury.subChoose');
  const forcedSub = !__isAdminC(__meC) && __canDoEdit(__meC, 'treasury.subOnly');
  const forcedBox = forcedBoxOf(__meC);
  const [colBoxSel, setColBoxSel] = useState<BoxChoice>('');
  const { notify, dialog } = useDialog();
  const canEditEntry = __canDoEdit(__meC, 'treasury.editEntry');
  const [editingEntry, setEditingEntry] = useState<any>(null);
  
  const [selectedBranch, setSelectedBranch] = useState<BranchId>(userScope.restricted ? (userScope.branch as BranchId) : 'MARG');
  const [selectedArea, setSelectedArea] = useState<string>('ALL');

  const [formData, setFormData] = useState({
    invoiceId: '',
    customerCode: '',
    customerName: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'CASH' as PaymentMethod,
    notes: ''
  });

  const [customerSearchText, setCustomerSearchText] = useState('');
  const [colSearch, setColSearch] = useState('');
  const [colFrom, setColFrom] = useState('');
  const [colTo, setColTo] = useState('');
  const [colPm, setColPm] = useState('');

  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const [customerBalance, setCustomerBalance] = useState<number | null>(null);

  // آخر 3 فواتير للعميل المختار (للربط الاختياري بالتحصيل)
  const customerRecentInvoices = useMemo(() => {
    const code = (formData.customerCode || '').trim().toLowerCase();
    if (!code) return [];
    return (invoices || [])
      .filter(i => !i.isDeleted && !i.archivedAt && (i.customerCode || '').trim().toLowerCase() === code)
      .sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`))
      .slice(0, 3);
  }, [invoices, formData.customerCode]);
  const selectedInvoiceId = customerRecentInvoices.some(i => i.id === formData.invoiceId) ? formData.invoiceId : '';

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target as Node)) {
        setIsCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Exclude deleted customers completely
  const activeCustomers = useMemo(() => {
    return customers.filter(c => !c.isDeleted);
  }, [customers]);

  // العملاء اللي ينفع نختارهم: الفرع الحالي، أو عملاء الفرع التاني لما "عميل من فرع تاني" مفعّل
  const customerPool = useMemo(() => crossBranch
    ? (rawCustomers || customers).filter(c => !c.isDeleted && (c.branchId || 'MARG') !== selectedBranch)
    : activeCustomers, [crossBranch, rawCustomers, customers, activeCustomers, selectedBranch]);

  // Dynamic areas for selected branch (defaults + user customized)
  const availableBranchAreas = useMemo(() => {
    return getBranchAreas(selectedBranch, activeCustomers);
  }, [selectedBranch, activeCustomers]);

  // Filtered active customers for selected branch and area
  const availableCustomers = useMemo(() => {
    if (crossBranch) return customerPool;
    let list = activeCustomers.filter(c => (c.branchId || 'MARG') === selectedBranch);
    if (selectedArea && selectedArea !== 'ALL') {
      list = list.filter(c => (c.area || '') === selectedArea);
    }
    return list;
  }, [activeCustomers, customerPool, crossBranch, selectedBranch, selectedArea]);

  // Unified Label format: [Code] Name - Area (e.g. [C079] مرقص - عين شمس)
  const formatCustomerLabel = (c: Customer): string => {
    return `[${c.code}] ${c.name}${c.area ? ` - ${c.area}` : ''}`;
  };

  // Interactive suggestions
  const filteredCustomerSuggestions = useMemo(() => {
    const q = customerSearchText.trim().toLowerCase();
    if (crossBranch && q.replace(/^\[[a-z0-9_-]+\]\s*/i, '').length < 2) return [];
    if (!q) return availableCustomers.slice(0, 50);
    return availableCustomers.filter(c => {
      const codeMatch = c.code.toLowerCase().includes(q);
      const nameMatch = c.name.toLowerCase().includes(q);
      const areaMatch = c.area?.toLowerCase?.().includes(q);
      const formatted = formatCustomerLabel(c).toLowerCase();
      return codeMatch || nameMatch || areaMatch || formatted.includes(q);
    }).slice(0, 50);
  }, [availableCustomers, customerSearchText, crossBranch]);

  const handleBranchChange = (newBranch: BranchId) => {
    setCrossBranch(false);
    setSelectedBranch(newBranch);
    setSelectedArea('ALL');
    setFormData(prev => ({ ...prev, customerCode: '', customerName: '' }));
    setCustomerSearchText('');
    setCustomerBalance(null);
    setIsCustomerDropdownOpen(false);
  };

  // Select customer strictly by entity / code
  const selectCustomer = (c: Customer | null) => {
    if (c && !c.isDeleted) {
      setFormData(prev => ({
        ...prev,
        customerCode: c.code,
        customerName: c.name
      }));
      setCustomerBalance(customerBalanceOf(c));
      setCustomerSearchText(formatCustomerLabel(c));
      if (!crossBranch && c.branchId && c.branchId !== selectedBranch) {
        setSelectedBranch(c.branchId);
      }
      if (!crossBranch && c.area && c.area !== selectedArea) {
        setSelectedArea(c.area);
      }
    } else {
      setFormData(prev => ({
        ...prev,
        customerCode: '',
        customerName: ''
      }));
      setCustomerBalance(null);
      setCustomerSearchText('');
    }
    setIsCustomerDropdownOpen(false);
  };

  // Search input change (supports typing [Code], code, name, or area)
  const handleCustomerSearchChange = (val: string) => {
    setCustomerSearchText(val);
    setIsCustomerDropdownOpen(true);
    const trimmed = val.trim();

    if (!trimmed) {
      setFormData(prev => ({ ...prev, customerCode: '', customerName: '' }));
      setCustomerBalance(null);
      return;
    }

    // 1. Bracket match [CODE] e.g. [C079] مرقص - عين شمس
    const bracketMatch = trimmed.match(/^\[([A-Za-z0-9_-]+)\]/);
    if (bracketMatch) {
      const extractedCode = bracketMatch[1].toLowerCase();
      const customer = customerPool.find(c => c.code.toLowerCase() === extractedCode);
      if (customer) {
        selectCustomer(customer);
        return;
      }
    }

    // 2. Direct code match
    const byCode = customerPool.find(c => c.code.toLowerCase() === trimmed.toLowerCase());
    if (byCode) {
      selectCustomer(byCode);
      return;
    }

    // 3. Exact full name match in available list
    const exactInAvailable = availableCustomers.filter(c => c.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (exactInAvailable.length === 1) {
      selectCustomer(exactInAvailable[0]);
      return;
    }

    // 4. Exact full name match in all active customers
    const exactActive = customerPool.filter(c => c.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (exactActive.length === 1) {
      selectCustomer(exactActive[0]);
      return;
    }
  };

  // Code input change
  const handleCustomerCodeChange = (code: string) => {
    const trimmed = code.trim().toLowerCase();
    setFormData(prev => ({ ...prev, customerCode: code }));
    if (!trimmed) {
      setFormData(prev => ({ ...prev, customerName: '' }));
      setCustomerBalance(null);
      setCustomerSearchText('');
      return;
    }
    const customer = customerPool.find(c => c.code.toLowerCase() === trimmed);
    if (customer) {
      setFormData(prev => ({ ...prev, customerName: customer.name }));
      setCustomerBalance(customerBalanceOf(customer));
      setCustomerSearchText(formatCustomerLabel(customer));
      if (!crossBranch && customer.branchId && customer.branchId !== selectedBranch) {
        setSelectedBranch(customer.branchId);
      }
      if (!crossBranch && customer.area && customer.area !== selectedArea) {
        setSelectedArea(customer.area);
      }
    } else {
      setFormData(prev => ({ ...prev, customerName: '' }));
      setCustomerBalance(null);
    }
  };

  // Filter and sort collections strictly descending: newest first
  const recentCollections = useMemo(() => {
    return treasury
      .filter(t => 
        t.source === 'COLLECTION' || 
        t.id.startsWith('T_COL_') || 
        t.description.includes('تحصيل من عميل') || 
        t.description.includes('تحصيل من العميل') ||
        t.description.startsWith('تحصيل')
      )
      .sort((a, b) => {
        const idTs = (t: any) => { const m = String(t.id || '').match(/(\d{13})(?!\d)/); const n = m ? Number(m[1]) : 0; return n > 1.4e12 && n < 4e12 ? n : 0; };
        const timeA = a.timestamp || (a.createdAt ? new Date(a.createdAt).getTime() : (idTs(a) || (a.date ? new Date(a.date).getTime() : 0)));
        const timeB = b.timestamp || (b.createdAt ? new Date(b.createdAt).getTime() : (idTs(b) || (b.date ? new Date(b.date).getTime() : 0)));
        if (timeB !== timeA) return timeB - timeA;
        return (b.date || '').localeCompare(a.date || '');
      });
  }, [treasury]);


  const colActive = !!(colSearch.trim() || colFrom || colTo || colPm);
  const colFiltered = useMemo(() => {
    if (!colActive) return recentCollections;
    const q = colSearch.trim().toLowerCase().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/,/g, '');
    const pmLabel: any = { CASH: 'خزنة كاش', BANK_AHLY: 'البنك الأهلي', BANK_MISR: 'بنك مصر', VF_CASH_AYMAN: 'فودافون أيمن', VF_CASH_KYRILLOS: 'فودافون كيرلس', INSTA_AYMAN: 'انستا أيمن', INSTA_KYRILLOS: 'انستا كيرلس' };
    return recentCollections.filter((t: any) => {
      if (!inBusinessRange(t, colFrom, colTo)) return false;
      if (colPm && t.paymentMethod !== colPm) return false;
      if (!q) return true;
      const hay = [t.description, t.date, t.amount, t.credit, t.debit, t.paymentMethod, pmLabel[t.paymentMethod], t.entityName, t.customerName, t.supplierName, t.invoiceNumber].filter(v => v !== undefined && v !== null).join(' ').toLowerCase().replace(/,/g, '');
      return q.split(/\s+/).every(w => hay.includes(w));
    });
  }, [recentCollections, colActive, colSearch, colFrom, colTo, colPm]);

  const handleSubmitLock = useRef(false);
  const handleSubmit = async (e: React.FormEvent) => {
    if (handleSubmitLock.current) { e?.preventDefault?.(); return; }
    handleSubmitLock.current = true;
    try { await _handleSubmit(e); } finally { setTimeout(() => { handleSubmitLock.current = false; }, 1000); }
  };
  const _handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseNumberFromCommas(formData.amount);

    if (!formData.customerCode || !formData.customerName) {
      notify('الرجاء اختيار العميل من القائمة');
      return;
    }
    if (amount <= 0) {
      notify('الرجاء إدخال مبلغ تحصيل صحيح أكبر من الصفر');
      return;
    }
    {
      const cW = customerPool.find(c => c.code.toLowerCase() === formData.customerCode.trim().toLowerCase());
      if (cW && isWholesale(cW) && (cW.branchId || 'MARG') === 'MARG' && !crossBranch && !forcedSub && !forcedBox && !colBoxSel && (!userScope.restricted || canChooseSub) && boxChoiceList(__meC, canChooseSub, !!userScope.restricted, userScope.branch).length > 1) {
        notify('ده عميل جملة: اختار الخزنة اللي هتستلم التحصيل.');
        return;
      }
    }

    try {
      await addCollection({
        customerCode: formData.customerCode,
        customerName: formData.customerName,
        invoiceId: selectedInvoiceId || undefined,
        amount: amount,
        date: formData.date,
        paymentMethod: formData.paymentMethod,
        notes: formData.notes?.trim() || undefined,
        ...(crossBranch ? { crossBranch: true, branchId: selectedBranch } : {}),
        ...(!forcedSub && !forcedBox && colBoxSel ? { box: colBoxSel } : {})
      });

      // Immediate Form Reset
      setColBoxSel(''); // الاختيار بيرجع للتلقائي بعد كل تحصيل عشان ميتنسيش
      setFormData({
        invoiceId: '',
        customerCode: '',
        customerName: '',
        amount: '',
        date: new Date().toISOString().split('T')[0],
        paymentMethod: 'CASH',
        notes: ''
      });
      setCustomerSearchText('');
      setCustomerBalance(null);
      notify('تم حفظ عملية التحصيل بنجاح وتحديث رصيد العميل وسجل الخزنة فوراً.');
    } catch (err: any) {
      console.error(err);
      notify('حدث خطأ أثناء حفظ التحصيل: ' + (err?.message || err));
    }
  };

  return (
    <div className="max-w-4xl mx-auto">
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
        <div className="p-6 bg-brand-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Banknote size={28} />
            <h2 className="text-xl font-bold">تسجيل تحصيل نقدية (دفعات عملاء)</h2>
          </div>
          <span className="bg-white/20 backdrop-blur-sm px-3 py-1 rounded-lg text-xs font-bold text-white">
            {selectedBranch === 'NOZHA' ? 'فرع النزهة' : 'فرع المرج'}
          </span>
        </div>
        
        <div className="p-8">
          <form onSubmit={handleSubmit} className="space-y-8">
            
            {/* 3-Step Cascading Customer Filtering and Selection */}
            <div className="p-4 bg-gradient-to-r from-blue-50/70 to-indigo-50/70 border border-blue-200/70 rounded-xl space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                
                {/* Step 1: Branch Selection */}
                <div className="md:col-span-5">
                  <label className="text-xs font-bold text-blue-900 flex items-center gap-1.5 mb-1.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white inline-flex items-center justify-center text-[11px] font-bold">1</span>
                    اختيار الفرع / الإدارة
                  </label>
                  <div className={`grid gap-2 ${userScope.restricted ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {BRANCHES.filter(b => !userScope.restricted || b.id === userScope.branch).map(b => {
                      const isSelected = selectedBranch === b.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => handleBranchChange(b.id)}
                          className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer ${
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
                        className="w-full pr-8 pl-3 py-2 border border-blue-200 rounded-lg text-xs font-medium bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none cursor-pointer"
                        value={selectedArea}
                        onChange={e => {
                          setSelectedArea(e.target.value);
                          setFormData(prev => ({ ...prev, customerCode: '', customerName: '' }));
                          setCustomerSearchText('');
                          setCustomerBalance(null);
                          setIsCustomerDropdownOpen(false);
                        }}
                      >
                        <option value="ALL">جميع مناطق {selectedBranch === 'NOZHA' ? 'إدارة النزهة' : 'إدارة المرج'} ({availableCustomers.length} عميل)</option>
                        {availableBranchAreas.map(area => (
                          <option key={area} value={area}>{area}</option>
                        ))}
                      </select>
                    </div>
                    {selectedArea !== 'ALL' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedArea('ALL');
                          setFormData(prev => ({ ...prev, customerCode: '', customerName: '' }));
                          setCustomerSearchText('');
                          setCustomerBalance(null);
                          setIsCustomerDropdownOpen(false);
                        }}
                        className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg text-xs font-bold cursor-pointer transition-colors"
                        title="عرض جميع مناطق الإدارة"
                      >
                        إلغاء الفلتر
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {(!userScope.restricted || __canX(__meX, 'invoice.crossBranch')) && (
                <div className="pt-2 border-t border-blue-200/50">
                  <button
                    type="button"
                    onClick={() => { setCrossBranch(v => !v); setFormData(prev => ({ ...prev, customerCode: '', customerName: '' })); setCustomerSearchText(''); setCustomerBalance(null); setIsCustomerDropdownOpen(false); }}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${crossBranch ? 'bg-amber-500 text-white border-amber-600 shadow' : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'}`}
                  >
                    {crossBranch
                      ? `✔ عميل من فرع تاني — الحركة والخزنة على ${selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'} (اضغط للإلغاء)`
                      : `عميل مسجّل في ${selectedBranch === 'NOZHA' ? 'المرج' : 'النزهة'}؟ حصّل منه في ${selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'}`}
                  </button>
                  {crossBranch && (
                    <div className="mt-1.5 text-[11px] text-amber-800 font-medium">
                      اكتب كود العميل أو اسمه (حرفين على الأقل). الفلوس بتدخل خزنة {selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'} والرصيد بيتخصم من كشف العميل الأصلي.
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Cascading Customer Selection */}
              <div className="pt-2 border-t border-blue-200/50">
                <label className="text-xs font-bold text-blue-900 flex items-center justify-between mb-1.5">
                  <span className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white inline-flex items-center justify-center text-[11px] font-bold">3</span>
                    {crossBranch ? `اختيار العميل (من ${selectedBranch === 'NOZHA' ? 'المرج' : 'النزهة'} — بالبحث)` : `اختيار العميل بالاسم أو الكود (مفلتر حسب ${selectedBranch === 'NOZHA' ? 'النزهة' : 'المرج'} ${selectedArea !== 'ALL' ? `- ${selectedArea}` : ''})`}
                  </span>
                  <span className="text-[11px] text-blue-600 font-medium">
                    {crossBranch ? '' : `(${availableCustomers.length} عميل نشط)`}
                  </span>
                </label>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start" ref={customerDropdownRef}>
                  {/* Search Box / Combobox with dropdown popup */}
                  <div className="md:col-span-8 relative">
                    <div className="relative">
                      <input
                        type="text"
                        list="customerNamesList"
                        required
                        className="w-full p-2.5 pr-8 pl-8 border border-blue-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                        value={customerSearchText}
                        onChange={e => handleCustomerSearchChange(e.target.value)}
                        onFocus={() => setIsCustomerDropdownOpen(true)}
                        placeholder="ابحث بكود أو اسم العميل: [C079] مرقص - عين شمس..."
                      />
                      <Search size={16} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                      {formData.customerCode && (
                        <button
                          type="button"
                          onClick={() => selectCustomer(null)}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500 p-0.5 rounded cursor-pointer transition-colors"
                          title="إلغاء اختيار العميل"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>

                    <datalist id="customerNamesList">
                      {(crossBranch ? [] : availableCustomers).map(c => (
                        <option key={`col_cust_${c.code}`} value={formatCustomerLabel(c)}>
                          رصيد سابق: {customerBalanceOf(c).toLocaleString()} ج.م
                        </option>
                      ))}
                    </datalist>

                    {/* Interactive Suggestions Popup */}
                    {isCustomerDropdownOpen && filteredCustomerSuggestions.length > 0 && (
                      <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-blue-200 rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-gray-100">
                        {filteredCustomerSuggestions.map(c => {
                          const isSelected = formData.customerCode === c.code;
                          return (
                            <button
                              key={`col_suggest_${c.code}`}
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

                  {/* Code Input (Synced) */}
                  <div className="md:col-span-4 relative">
                    <input 
                      type="text"
                      required
                      className="w-full p-2.5 border border-blue-200 rounded-lg text-sm font-mono bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                      placeholder="كود العميل"
                      value={formData.customerCode}
                      onChange={e => handleCustomerCodeChange(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Customer Balance Display */}
            {formData.customerCode && customerBalance !== null && (
              <div className={`p-4 rounded-lg border flex items-center gap-3 animate-fade-in
                ${customerBalance < 0 ? 'bg-red-50 border-red-200 text-red-800' : 'bg-green-50 border-green-200 text-green-800'}
              `}>
                <AlertCircle size={24} />
                <div>
                  <p className="text-sm font-bold opacity-80">رصيد العميل الحالي (قبل التحصيل)</p>
                  <p className="text-2xl font-bold" dir="ltr">
                    {customerBalance.toLocaleString()} ج.م 
                    <span className="text-xs mr-2">
                      {customerBalance < 0 ? '(عليه - مدين)' : '(له - دائن)'}
                    </span>
                  </p>
                </div>
              </div>
            )}

            <div className="pt-4 border-t">
              <label className="block text-sm font-bold text-gray-700 mb-2">الخزنة اللي هيتسجّل فيها التحصيل</label>
              <TreasuryBoxSelect user={__meC} value={colBoxSel} onChange={setColBoxSel} canSub={canChooseSub} restricted={!!userScope.restricted} restrictedBranch={userScope.branch} forcedSub={forcedSub} forced={forcedBox} />
              {!forcedSub && !forcedBox && <p className="text-[11px] text-gray-500 mt-1">التلقائي: قطاعي ← الفرعية للمرج · متوسط ← خزنة المرج · جملة ← لازم تختار · عميل النزهة ← خزنة النزهة.</p>}
            </div>

            {/* Payment Details Section */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t">
               {/* Payment Method */}
               <div className="md:col-span-2 space-y-2">
                  <label className="block text-sm font-bold text-gray-700 mb-2">طريقة التحصيل (إلى أين ستذهب الأموال؟)</label>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <label className={`
                      flex flex-col items-center justify-center gap-2 p-3 rounded-lg border cursor-pointer transition-all text-center
                      ${formData.paymentMethod === 'CASH' ? 'bg-emerald-50 border-emerald-500 text-emerald-700 ring-1 ring-emerald-500' : 'bg-white border-gray-200 hover:bg-gray-50'}
                    `}>
                      <input 
                        type="radio" 
                        name="method" 
                        value="CASH" 
                        checked={formData.paymentMethod === 'CASH'}
                        onChange={() => setFormData({...formData, paymentMethod: 'CASH'})} 
                        className="hidden"
                      />
                      <Wallet size={20} />
                      <span className="font-bold text-xs">خزنة (كاش)</span>
                    </label>

                    <label className={`
                      flex flex-col items-center justify-center gap-2 p-3 rounded-lg border cursor-pointer transition-all text-center
                      ${formData.paymentMethod === 'BANK_AHLY' ? 'bg-green-50 border-green-600 text-green-800 ring-1 ring-green-600' : 'bg-white border-gray-200 hover:bg-gray-50'}
                    `}>
                      <input 
                        type="radio" 
                        name="method" 
                        value="BANK_AHLY" 
                        checked={formData.paymentMethod === 'BANK_AHLY'}
                        onChange={() => setFormData({...formData, paymentMethod: 'BANK_AHLY'})} 
                        className="hidden"
                      />
                      <Building2 size={20} />
                      <span className="font-bold text-xs">البنك الأهلي</span>
                    </label>

                    <label className={`
                      flex flex-col items-center justify-center gap-2 p-3 rounded-lg border cursor-pointer transition-all text-center
                      ${formData.paymentMethod === 'BANK_MISR' ? 'bg-red-50 border-red-600 text-red-800 ring-1 ring-red-600' : 'bg-white border-gray-200 hover:bg-gray-50'}
                    `}>
                      <input 
                        type="radio" 
                        name="method" 
                        value="BANK_MISR" 
                        checked={formData.paymentMethod === 'BANK_MISR'}
                        onChange={() => setFormData({...formData, paymentMethod: 'BANK_MISR'})} 
                        className="hidden"
                      />
                      <Building2 size={20} />
                      <span className="font-bold text-xs">بنك مصر</span>
                    </label>

                    <label className={`
                      flex flex-col items-center justify-center gap-2 p-3 rounded-lg border cursor-pointer transition-all text-center
                      ${formData.paymentMethod === 'VF_CASH_AYMAN' ? 'bg-red-50 border-red-600 text-red-800 ring-1 ring-red-600' : 'bg-white border-gray-200 hover:bg-gray-50'}
                    `}>
                      <input 
                        type="radio" 
                        name="method" 
                        value="VF_CASH_AYMAN" 
                        checked={formData.paymentMethod === 'VF_CASH_AYMAN'}
                        onChange={() => setFormData({...formData, paymentMethod: 'VF_CASH_AYMAN'})} 
                        className="hidden"
                      />
                      <Smartphone size={20} />
                      <span className="font-bold text-xs">فودافون كاش أيمن</span>
                    </label>

                    <label className={`
                      flex flex-col items-center justify-center gap-2 p-3 rounded-lg border cursor-pointer transition-all text-center
                      ${formData.paymentMethod === 'VF_CASH_KYRILLOS' ? 'bg-red-50 border-red-600 text-red-800 ring-1 ring-red-600' : 'bg-white border-gray-200 hover:bg-gray-50'}
                    `}>
                      <input 
                        type="radio" 
                        name="method" 
                        value="VF_CASH_KYRILLOS" 
                        checked={formData.paymentMethod === 'VF_CASH_KYRILLOS'}
                        onChange={() => setFormData({...formData, paymentMethod: 'VF_CASH_KYRILLOS'})} 
                        className="hidden"
                      />
                      <Smartphone size={20} />
                      <span className="font-bold text-xs">فودافون كاش كيرلس</span>
                    </label>

                    <label className={`
                      flex flex-col items-center justify-center gap-2 p-3 rounded-lg border cursor-pointer transition-all text-center
                      ${formData.paymentMethod === 'INSTA_AYMAN' ? 'bg-purple-50 border-purple-600 text-purple-800 ring-1 ring-purple-600' : 'bg-white border-gray-200 hover:bg-gray-50'}
                    `}>
                      <input 
                        type="radio" 
                        name="method" 
                        value="INSTA_AYMAN" 
                        checked={formData.paymentMethod === 'INSTA_AYMAN'}
                        onChange={() => setFormData({...formData, paymentMethod: 'INSTA_AYMAN'})} 
                        className="hidden"
                      />
                      <Smartphone size={20} />
                      <span className="font-bold text-xs">انستا أيمن</span>
                    </label>

                    <label className={`
                      flex flex-col items-center justify-center gap-2 p-3 rounded-lg border cursor-pointer transition-all text-center
                      ${formData.paymentMethod === 'INSTA_KYRILLOS' ? 'bg-purple-50 border-purple-600 text-purple-800 ring-1 ring-purple-600' : 'bg-white border-gray-200 hover:bg-gray-50'}
                    `}>
                      <input 
                        type="radio" 
                        name="method" 
                        value="INSTA_KYRILLOS" 
                        checked={formData.paymentMethod === 'INSTA_KYRILLOS'}
                        onChange={() => setFormData({...formData, paymentMethod: 'INSTA_KYRILLOS'})} 
                        className="hidden"
                      />
                      <Smartphone size={20} />
                      <span className="font-bold text-xs">انستا كيرلس</span>
                    </label>
                  </div>
               </div>

              <div className="space-y-2">
                <label className="block text-sm font-bold text-gray-700">رقم الفاتورة (مرجع)</label>
                <select
                  className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none bg-white"
                  value={selectedInvoiceId}
                  disabled={!formData.customerCode}
                  onChange={e => setFormData({...formData, invoiceId: e.target.value})}
                >
                  <option value="">{formData.customerCode ? 'بدون فاتورة (دفعة عامة)' : 'اختار العميل الأول'}</option>
                  {customerRecentInvoices.map(i => (
                    <option key={i.id} value={i.id}>
                      #{i.id} — {i.date} — {Number(i.total || 0).toLocaleString()} ج.م
                    </option>
                  ))}
                </select>
                <p className="text-xs text-gray-500">لو اخترت فاتورة، الدفعة بتظهر فيها لما تطبعها. لو سيبتها فاضية بتنزل تحصيل عادي في الكشف.</p>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-bold text-gray-700">تاريخ التحصيل</label>
                <input 
                  type="date"
                  required
                  className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none"
                  value={formData.date}
                  onChange={e => setFormData({...formData, date: e.target.value})}
                />
              </div>

              <div className="md:col-span-2 space-y-2">
                <label className="block text-sm font-bold text-gray-700">ملاحظات / بيان إضافي</label>
                <input 
                  type="text"
                  className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none"
                  placeholder="أضف أي ملاحظات أو تفاصيل حول التحصيل..."
                  value={formData.notes}
                  onChange={e => setFormData({...formData, notes: e.target.value})}
                />
              </div>

              <div className="md:col-span-2 space-y-2">
                <label className="block text-sm font-bold text-gray-700 text-emerald-700">المبلغ المحصل (تم دفع)</label>
                <div className="relative">
                  <input 
                    type="text"
                    dir="ltr"
                    required
                    className="w-full p-3 border-2 border-emerald-100 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-xl text-center font-mono"
                    placeholder="0"
                    value={formData.amount}
                    onFocus={e => e.target.select()}
                    onChange={e => handleNumericChangeWithCommas(e.target.value, val => setFormData({...formData, amount: val}))}
                  />
                  <span className="absolute left-3 top-4 text-gray-400 font-bold text-sm">ج.م</span>
                </div>
                {parseNumberFromCommas(formData.amount) > 0 && (customerBalance !== null ? (() => {
                  // Expected balance after this collection: current balance + collected amount.
                  // Negative = customer still owes us (shown with minus), positive = customer has credit (no minus).
                  let projectedBal = Math.round((customerBalance + parseNumberFromCommas(formData.amount)) * 100) / 100;
                  if (Object.is(projectedBal, -0) || Math.abs(projectedBal) < 0.005) projectedBal = 0;
                  return (
                    <p className="text-xs font-bold text-gray-700 bg-gray-50 p-2 rounded border border-gray-200 flex justify-between items-center">
                      <span>الرصيد المتوقع بعد التحصيل:</span>
                      <span className={`font-mono font-bold ${projectedBal < 0 ? 'text-red-600' : projectedBal > 0 ? 'text-green-700' : 'text-gray-800'}`} dir="ltr">
                        {projectedBal.toLocaleString()} ج.م
                      </span>
                    </p>
                  );
                })() : (
                  <p className="text-xs font-bold text-emerald-700 bg-emerald-50 p-2 rounded border border-emerald-100 flex justify-between">
                    <span>المبلغ المحدد:</span>
                    <span dir="ltr">{parseNumberFromCommas(formData.amount).toLocaleString()} ج.م</span>
                  </p>
                ))}
              </div>
            </div>

            {/* Submit Button */}
            <div className="pt-6">
              <button 
                type="submit"
                className="w-full bg-brand-600 hover:bg-brand-700 text-white font-bold py-4 px-8 rounded-xl shadow-lg transition-all flex justify-center items-center gap-3"
              >
                <Save size={24} />
                حفظ التحصيل
              </button>
            </div>

          </form>
        </div>
      </div>

      {/* Recent Collections Table */}
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
        <div className="p-4 bg-brand-50 border-b border-brand-100 flex items-center justify-between">
          <h3 className="font-bold text-brand-900 flex items-center gap-2">
            <History size={20} className="text-brand-600" />
            سجل عمليات التحصيل الأخيرة المسجلة بالخزنة
            <span className="px-2 py-0.5 rounded-full bg-brand-200/60 text-brand-800 text-xs font-mono font-bold">
              ({recentCollections.length})
            </span>
          </h3>
          <span className="text-xs text-brand-700 font-bold bg-white/80 px-2.5 py-1 rounded-md border border-brand-200">
            محدثة تلقائياً والأحدث دائماً في الأعلى
          </span>
        </div>

        <div className="p-3 bg-white border-b border-gray-100 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input type="text" value={colSearch} onChange={e => setColSearch(e.target.value)}
              placeholder="ابحث بالاسم / البيان / المبلغ / التاريخ / الخزنة..."
              className="w-full pr-9 pl-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-brand-400 outline-none" />
          </div>
          <input type="date" value={colFrom} onChange={e => setColFrom(e.target.value)} className="px-2 py-2 border border-gray-200 rounded-lg text-xs" title="من تاريخ" />
          <input type="date" value={colTo} onChange={e => setColTo(e.target.value)} className="px-2 py-2 border border-gray-200 rounded-lg text-xs" title="إلى تاريخ" />
          {(colFrom || colTo) && <span className="text-[11px] text-gray-500 self-center">{businessWindowLabel(colFrom, colTo)}</span>}
          <select value={colPm} onChange={e => setColPm(e.target.value)} className="px-2 py-2 border border-gray-200 rounded-lg text-xs bg-white">
            <option value="">كل الخزن</option>
            <option value="CASH">خزنة كاش</option>
            <option value="BANK_AHLY">البنك الأهلي</option>
            <option value="BANK_MISR">بنك مصر</option>
            <option value="VF_CASH_AYMAN">فودافون أيمن</option>
            <option value="VF_CASH_KYRILLOS">فودافون كيرلس</option>
            <option value="INSTA_AYMAN">انستا أيمن</option>
            <option value="INSTA_KYRILLOS">انستا كيرلس</option>
          </select>
          {(colSearch || colFrom || colTo || colPm) && (
            <button type="button" onClick={() => { setColSearch(''); setColFrom(''); setColTo(''); setColPm(''); }} className="px-3 py-2 rounded-lg text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700">مسح الفلتر</button>
          )}
        </div>
        
        {colActive && <div className="px-4 py-2 text-xs text-brand-800 bg-brand-50/60 border-b border-brand-100 font-bold">نتائج البحث: {colFiltered.length} من {recentCollections.length} • إجمالي المبالغ: {colFiltered.reduce((s: number, t: any) => s + (t.credit > 0 ? t.credit : (t.amount || 0)), 0).toLocaleString()} ج.م</div>}
        {(colActive ? colFiltered : recentCollections).length === 0 ? (
          <div className="p-8 text-center text-gray-400">
            <p>{colActive ? 'لا توجد نتائج مطابقة للبحث' : 'لا توجد عمليات تحصيل مسجلة بعد'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-gray-50 text-gray-600 font-bold">
                <tr>
                  <th className="p-3 w-12 text-center">#</th>
                  <th className="p-3">التاريخ والوقت</th>
                  <th className="p-3">الحساب / الخزنة</th>
                  <th className="p-3">البيان</th>
                  <th className="p-3 text-emerald-700 font-bold">المبلغ المسدد</th>
                  {canEditEntry && <th className="p-3 w-16 text-center">تعديل</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {(colActive ? colFiltered : recentCollections.slice(0, 30)).map((t, idx) => (
                  <tr key={t.id} className="hover:bg-brand-50/40 transition-colors">
                    <td className="p-3 text-center text-gray-400 font-mono text-xs">{idx + 1}</td>
                    <td className="p-3 text-gray-600 whitespace-nowrap">
                      <div className="font-mono font-bold text-xs">{t.date?.split(' ')[0] || t.date}</div>
                      {t.date?.includes(' ') && (
                        <div className="text-[10px] text-gray-400 font-mono" dir="ltr">{t.date.split(' ')[1]}</div>
                      )}
                    </td>
                    <td className="p-3">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded border ${
                        t.paymentMethod === 'BANK_AHLY' ? 'bg-green-50 text-green-700 border-green-200' :
                        t.paymentMethod === 'BANK_MISR' ? 'bg-red-50 text-red-700 border-red-200' :
                        t.paymentMethod === 'VF_CASH_AYMAN' || t.paymentMethod === 'VF_CASH_KYRILLOS' ? 'bg-red-100 text-red-800 border-red-200' :
                        t.paymentMethod === 'INSTA_AYMAN' || t.paymentMethod === 'INSTA_KYRILLOS' ? 'bg-purple-100 text-purple-800 border-purple-200' :
                        'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {t.paymentMethod === 'BANK_AHLY' ? 'البنك الأهلي' :
                         t.paymentMethod === 'BANK_MISR' ? 'بنك مصر' :
                         t.paymentMethod === 'VF_CASH_AYMAN' ? 'فودافون أيمن' :
                         t.paymentMethod === 'VF_CASH_KYRILLOS' ? 'فودافون كيرلس' :
                         t.paymentMethod === 'INSTA_AYMAN' ? 'انستا أيمن' :
                         t.paymentMethod === 'INSTA_KYRILLOS' ? 'انستا كيرلس' : 'خزنة كاش'}
                      </span>
                    </td>
                    <td className="p-3 text-gray-800 font-medium">{t.description}</td>
                    <td className="p-3 font-bold text-emerald-600 font-mono text-sm">
                      {t.credit > 0 ? `${t.credit.toLocaleString()} ج.م` : (t.amount ? `${t.amount.toLocaleString()} ج.م` : '-')}
                    </td>
                    {canEditEntry && (
                      <td className="p-3 text-center whitespace-nowrap">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setEditingEntry(t); }} className="p-1.5 text-brand-600 hover:bg-brand-50 rounded-lg" title="تعديل التحصيل"><Pencil className="w-4 h-4" /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Hint Section */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-gray-500 text-sm">
        <div className="flex items-start gap-2 bg-blue-50 p-4 rounded-lg border border-blue-100">
          <CheckCircle size={16} className="mt-1 text-blue-500"/>
          <p>عند الحفظ، سيتم إضافة المبلغ المدخل إلى <strong>الحساب المختار (خزنة/بنك)</strong> كإيراد ويسمع فوراً في الخزنة.</p>
        </div>
        <div className="flex items-start gap-2 bg-blue-50 p-4 rounded-lg border border-blue-100">
          <CheckCircle size={16} className="mt-1 text-blue-500"/>
          <p>سيتم خصم المبلغ من مديونية العميل وتحديث كشف الحساب تلقائياً.</p>
        </div>
      </div>

      {editingEntry && (
        <EditEntryModal entry={editingEntry} treasury={treasury} onClose={() => setEditingEntry(null)}
          onSave={async (patch) => { const r = await editTreasuryEntry(editingEntry.id, patch); if (r.success) notify('تم تعديل التحصيل وتصحيح رصيد العميل والخزنة.'); return r; }} />
      )}
      {dialog}
    </div>
  );
};
