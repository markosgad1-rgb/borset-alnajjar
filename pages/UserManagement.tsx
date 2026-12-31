import { PAGE_DEFS, ACTION_GROUPS, effectiveMap, uniformMap, syncLegacyFlags } from '../utils/permissions';

import React, { useState } from 'react';
import { useERP } from '../context/ERPContext';
import { Shield, UserPlus, Trash2, Edit, Check, X, Database, Loader2, Upload, Image as ImageIcon, Eye, Lock } from 'lucide-react';
import { User, UserPermissions, getBranchAreas } from '../types';
import { BackupModal } from '../components/BackupModal';
import { useBackHandler } from '../utils/backNavigation';

const initialPermissions: UserPermissions = {
  canViewSales: false,
  canViewInvoicesLog: false,
  canViewPurchases: false,
  canViewInventory: false,
  canViewCustomers: false,
  canViewSuppliers: false,
  canViewTreasury: false,
  canViewReports: false,
  canDeleteInvoices: false,
  canDeleteCustomers: false,
  canDeleteSuppliers: false,
  canEditPrices: false,
  canEditInvoices: false,
  canManageBackup: false,
  admin: false,
  dashboard: false,
  sales: false,
  warehouse: false,
  financial: false,
  canDeleteLedgers: false,
  canEditWarehouse: false,
  canManageTreasury: false,
  canEditPurchases: false,
  perms: uniformMap(false),
};

export const UserManagement: React.FC = () => {
  const { users, customers, addUser, updateUser, deleteUser, currentUser, updateSystemLogo, companyLogo } = useERP();
  const { driverNames, saveDriverNames } = useERP() as any;
  const [newDriverName, setNewDriverName] = useState('');
  
  const isSuperAdmin = currentUser?.username === 'admin';
  const canManageBackup = isSuperAdmin || currentUser?.role === 'ADMIN' || Boolean(currentUser?.permissions?.canManageBackup);

  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  
  // Inline delete confirmation state
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);

  // Hardware Back button handlers
  useBackHandler(() => setIsBackupModalOpen(false), isBackupModalOpen, 'user-mgmt-backup-modal');
  useBackHandler(() => setDeleteConfirmId(null), !!deleteConfirmId, 'user-mgmt-delete-confirm');
  
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    fullName: '',
    role: 'USER' as 'ADMIN' | 'USER',
    permissions: initialPermissions,
    allowedBranch: '' as 'MARG' | 'NOZHA' | '',
    allowedAreas: [] as string[],
    allowSystemPage: false,
    features: {} as { clearStatement?: boolean; archiveStatement?: boolean; invoiceDiscount?: boolean; voiceAssistant?: boolean }
  });

  const resetForm = () => {
    setFormData({
      username: '',
      password: '',
      fullName: '',
      role: 'USER',
      permissions: initialPermissions,
      allowedBranch: '',
      allowedAreas: [],
      allowSystemPage: false,
      features: {}
    });
    setIsEditing(false);
    setEditingId(null);
  };

  const selectAllPermissions = () => {
    setFormData(prev => ({
      ...prev,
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
        admin: true,
        dashboard: true,
        sales: true,
        warehouse: true,
        financial: true,
        canDeleteLedgers: true,
        canEditWarehouse: true,
        canManageTreasury: true,
        canEditPurchases: true,
        perms: uniformMap(true),
      }
    }));
  };

  const clearAllPermissions = () => {
    setFormData(prev => ({
      ...prev,
      role: 'USER',
      permissions: {
        ...initialPermissions,
        admin: false
      }
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!isSuperAdmin) {
      alert('عفواً، لا يملك صلاحية إدارة المستخدمين والرتب سوى السوبر أدمن الأساسي (admin).');
      return;
    }
    
    // عند تفعيل خيار "مدير نظام كامل" تكون الرتبة ADMIN، وعند إلغائه تصبح الرتبة USER (تخفيض إلى مستخدم عادي)
    const finalRole: 'ADMIN' | 'USER' = formData.permissions.admin ? 'ADMIN' : 'USER';
    
    if (isEditing && editingId) {
      const target = users.find(u => u.id === editingId);
      if (editingId === '1' || target?.username === 'admin') {
        alert('حساب الأدمن الأساسي محمي ولا يمكن تعديل بياناته أو كلمة مروره.');
        resetForm();
        return;
      }
      updateUser(editingId, { ...formData, features: formData.features, allowSystemPage: finalRole === 'ADMIN' && formData.allowSystemPage, allowedBranch: finalRole === 'ADMIN' ? '' : formData.allowedBranch, allowedAreas: finalRole === 'ADMIN' || !formData.allowedBranch ? [] : formData.allowedAreas, role: finalRole, permissions: syncLegacyFlags(formData.permissions.perms || {}, formData.permissions) });
      alert(finalRole === 'ADMIN' ? 'تم ترقية/تحديث المستخدم كمدير نظام كامل بنجاح' : 'تم تحديث بيانات المستخدم وتعديل صلاحياته كمستخدم عادي بنجاح');
    } else {
      if (users.some(u => u.username === formData.username)) {
        alert('اسم المستخدم موجود بالفعل');
        return;
      }
      addUser({
        id: Date.now().toString(),
        ...formData,
        allowSystemPage: finalRole === 'ADMIN' && formData.allowSystemPage,
        allowedBranch: finalRole === 'ADMIN' ? '' : formData.allowedBranch,
        allowedAreas: finalRole === 'ADMIN' || !formData.allowedBranch ? [] : formData.allowedAreas,
        role: finalRole,
        permissions: syncLegacyFlags(formData.permissions.perms || {}, formData.permissions)
      });
      alert('تم إضافة المستخدم بنجاح');
    }
    resetForm();
  };

  const handleEditClick = (user: User) => {
    if (!isSuperAdmin) {
      alert('عفواً، لا يملك صلاحية تعديل المستخدمين سوى السوبر أدمن الأساسي (admin).');
      return;
    }
    if (user.username === 'admin' || user.id === '1') {
      alert('حساب الأدمن الأساسي محمي ولا يمكن تعديل بياناته أو كلمة مروره.');
      return;
    }
    setIsEditing(true);
    setEditingId(user.id);
    const userPerms = user.permissions || {};
    const isAdmin = Boolean(userPerms.admin || user.role === 'ADMIN');
    setFormData({
      username: user.username,
      password: user.password,
      fullName: user.fullName,
      role: isAdmin ? 'ADMIN' : 'USER',
      allowedBranch: (user.allowedBranch === 'MARG' || user.allowedBranch === 'NOZHA') ? user.allowedBranch : '',
      allowedAreas: Array.isArray(user.allowedAreas) ? user.allowedAreas : [],
      allowSystemPage: user.allowSystemPage === true,
      features: { clearStatement: user.features?.clearStatement === true, archiveStatement: user.features?.archiveStatement === true, invoiceDiscount: user.features?.invoiceDiscount === true, voiceAssistant: user.features?.voiceAssistant === true },
      permissions: {
        canViewSales: Boolean(userPerms.canViewSales ?? userPerms.sales ?? isAdmin),
        canViewInvoicesLog: Boolean(userPerms.canViewInvoicesLog ?? userPerms.sales ?? isAdmin),
        canViewPurchases: Boolean(userPerms.canViewPurchases ?? userPerms.warehouse ?? isAdmin),
        canViewInventory: Boolean(userPerms.canViewInventory ?? userPerms.warehouse ?? isAdmin),
        canViewCustomers: Boolean(userPerms.canViewCustomers ?? userPerms.sales ?? isAdmin),
        canViewSuppliers: Boolean(userPerms.canViewSuppliers ?? userPerms.warehouse ?? isAdmin),
        canViewTreasury: Boolean(userPerms.canViewTreasury ?? userPerms.financial ?? isAdmin),
        canViewReports: Boolean(userPerms.canViewReports ?? (userPerms.dashboard || userPerms.financial) ?? isAdmin),
        canDeleteInvoices: Boolean(userPerms.canDeleteInvoices ?? isAdmin),
        canDeleteCustomers: Boolean(userPerms.canDeleteCustomers ?? isAdmin),
        canDeleteSuppliers: Boolean(userPerms.canDeleteSuppliers ?? isAdmin),
        canEditPrices: Boolean(userPerms.canEditPrices ?? isAdmin),
        canEditInvoices: Boolean(userPerms.canEditInvoices ?? isAdmin),
        canManageBackup: Boolean(userPerms.canManageBackup ?? isAdmin),
        admin: isAdmin,
        dashboard: Boolean(userPerms.dashboard),
        sales: Boolean(userPerms.sales),
        warehouse: Boolean(userPerms.warehouse),
        financial: Boolean(userPerms.financial),
        canDeleteLedgers: Boolean(userPerms.canDeleteLedgers),
        canEditWarehouse: Boolean(userPerms.canEditWarehouse),
        canManageTreasury: Boolean(userPerms.canManageTreasury),
        canEditPurchases: Boolean(userPerms.canEditPurchases),
        perms: isAdmin ? uniformMap(true) : effectiveMap(userPerms),
      }
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const initiateDelete = (id: string) => {
    if (!isSuperAdmin) {
      alert('عفواً، لا يملك صلاحية حذف المستخدمين سوى السوبر أدمن الأساسي (admin).');
      return;
    }
    const target = users.find(u => u.id === id);
    if (id === '1' || target?.username === 'admin') {
      alert('لا يمكن حذف حساب الأدمن الأساسي (admin).');
      return;
    }
    if (id === currentUser?.id) {
      alert('لا يمكنك حذف حسابك الحالي');
      return;
    }
    setDeleteConfirmId(id);
  };

  const confirmDelete = async (id: string) => {
    if (!isSuperAdmin) {
      alert('عفواً، لا يملك صلاحية حذف المستخدمين سوى السوبر أدمن الأساسي (admin).');
      return;
    }
    setLoadingActionId(id);
    const success = await deleteUser(id);
    setLoadingActionId(null);
    
    if (success) {
      alert("تم الحذف بنجاح");
      setDeleteConfirmId(null);
    }
  };

  const cancelDelete = () => {
    setDeleteConfirmId(null);
  };

  const handlePermissionChange = (key: keyof UserPermissions) => {
    setFormData(prev => {
      const nextVal = !prev.permissions[key];
      const updated: UserPermissions = {
        ...prev.permissions,
        [key]: nextVal
      };

      if (key === 'admin') {
        if (nextVal) {
          // ترقية إلى مدير نظام كامل: تفعيل كافة الصلاحيات
          updated.canViewSales = true;
          updated.canViewInvoicesLog = true;
          updated.canViewPurchases = true;
          updated.canViewInventory = true;
          updated.canViewCustomers = true;
          updated.canViewSuppliers = true;
          updated.canViewTreasury = true;
          updated.canViewReports = true;
          updated.canDeleteInvoices = true;
          updated.canDeleteCustomers = true;
          updated.canDeleteSuppliers = true;
          updated.canEditPrices = true;
          updated.canEditInvoices = true;
          updated.canManageBackup = true;
          updated.admin = true;
          updated.perms = uniformMap(true);
          return {
            ...prev,
            role: 'ADMIN',
            permissions: updated
          };
        } else {
          // إزالة علامة مدير نظام كامل: تخفيض الحساب لمستخدم عادي وإمكانية تخصيص الصلاحيات بحرية
          updated.admin = false;
          return {
            ...prev,
            role: 'USER',
            permissions: updated
          };
        }
      }

      // إذا تم إلغاء أي صلاحية فرعية وكانت admin مفعلة، يتم إلغاء admin تلقائياً وتغيير الدور إلى USER
      if (!nextVal && prev.permissions.admin) {
        updated.admin = false;
        return {
          ...prev,
          role: 'USER',
          permissions: updated
        };
      }

      return {
        ...prev,
        permissions: updated
      };
    });
  };

  const togglePerm = (key: string) => {
    setFormData(prev => {
      const perms = { ...(prev.permissions.perms || {}) };
      perms[key] = !perms[key];
      const permissions: UserPermissions = { ...prev.permissions, perms };
      // أي إلغاء لصلاحية يُنزل المستخدم من رتبة مدير النظام الكامل
      if (!perms[key] && prev.permissions.admin) {
        permissions.admin = false;
        return { ...prev, role: 'USER', permissions };
      }
      return { ...prev, permissions };
    });
  };

  const setGroup = (keys: string[], value: boolean) => {
    setFormData(prev => {
      const perms = { ...(prev.permissions.perms || {}) };
      keys.forEach(k => { perms[k] = value; });
      const permissions: UserPermissions = { ...prev.permissions, perms };
      if (!value && prev.permissions.admin) { permissions.admin = false; return { ...prev, role: 'USER', permissions }; }
      return { ...prev, permissions };
    });
  };

  const handleSeedClick = async () => {
    setIsSeeding(true);
    try {
      await seedDatabase();
    } catch (error) {
      console.error(error);
    } finally {
      setIsSeeding(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64String = reader.result as string;
        await updateSystemLogo(base64String);
        alert("تم تحديث لوجو الشركة بنجاح! سيظهر الآن في جميع الفواتير.");
      };
      reader.readAsDataURL(file);
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-red-200 p-8 md:p-12 text-center max-w-lg mx-auto my-12 animate-fade-in">
        <div className="w-20 h-20 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-5 shadow-inner">
          <Lock size={36} />
        </div>
        <h3 className="text-2xl font-black text-gray-900 mb-2">منطقة محمية - سوبر أدمن فقط</h3>
        <p className="text-gray-600 text-sm leading-relaxed mb-6 font-medium">
          هذه الصفحة مخصصة حصرياً للسوبر أدمن الأساسي (<span className="font-mono font-bold text-red-600">admin</span>) للتحكم في رتب وصلاحيات المستخدمين والمديرين.
          يُمنع أي مستخدم آخر من ترقية أو تخفيض أو تعديل الرتب.
        </p>
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-gray-500 font-bold">
          الحساب الحالي: {currentUser?.fullName} ({currentUser?.username})
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      
      {/* Header with Backup Button */}
      <div className="flex flex-col sm:flex-row justify-between items-center bg-white p-4 rounded-xl shadow-sm border border-brand-100 gap-4">
        <div>
          <h2 className="text-xl font-bold text-brand-800 flex items-center gap-2">
             <Shield className="text-brand-600" /> إدارة المستخدمين والرتب (السوبر أدمن)
          </h2>
          <p className="text-xs text-gray-500 mt-1">تحكم كامل في إضافة وترقية وتخفيض رتب وصلاحيات المستخدمين في النظام</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {canManageBackup && (
            <button 
              type="button"
              onClick={() => setIsBackupModalOpen(true)}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-brand-950 font-black rounded-lg text-sm flex items-center gap-2 transition-colors shadow-xs"
            >
              <Database size={16} /> النسخ الاحتياطي والاسترجاع
            </button>
          )}
        </div>
      </div>

      {/* System Settings (Logo) - Only for Admins */}
      {currentUser?.role === 'ADMIN' && (
        <div className="bg-white rounded-xl shadow-sm border border-brand-100 p-6">
          <h3 className="text-lg font-bold text-brand-800 mb-4 flex items-center gap-2">
            <ImageIcon size={20} /> إعدادات النظام (اللوجو)
          </h3>
          <div className="flex items-center gap-6">
             <div className="border-2 border-dashed border-gray-300 rounded-xl p-4 flex flex-col items-center justify-center w-40 h-40 bg-gray-50 relative overflow-hidden">
                {companyLogo ? (
                  <img src={companyLogo} alt="Company Logo" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-gray-400 text-xs text-center">لا يوجد لوجو</span>
                )}
             </div>
             <div>
               <p className="text-sm text-gray-600 mb-2">قم برفع لوجو الشركة ليظهر في الفواتير المطبوعة.</p>
               <label className="cursor-pointer bg-brand-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-brand-700 transition-colors flex items-center gap-2 w-fit">
                 <Upload size={18} /> رفع صورة اللوجو
                 <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
               </label>
             </div>
          </div>
        </div>
      )}

      {/* قائمة السواقين / المناديب (بتظهر في اختيار الفاتورة) - للمدير بس */}
      {currentUser?.role === 'ADMIN' && (
        <div className="bg-white rounded-xl shadow-sm border border-brand-100 p-6">
          <h3 className="text-lg font-bold text-brand-800 mb-1">السواقين والمناديب (قائمة الاختيار في الفاتورة)</h3>
          <p className="text-xs text-gray-500 mb-4">الأسماء اللي هتضيفها هنا هي اللي بتظهر في خانة «السواق / المندوب» في الفاتورة وتعديلها وفي تقرير الحصر. مفيش أي تأثير على الحسابات.</p>
          <form
            className="flex gap-2 mb-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const n = newDriverName.replace(/\s+/g, ' ').trim();
              if (!n) return;
              if ((driverNames || []).includes(n)) { setNewDriverName(''); return; }
              try { await saveDriverNames([...(driverNames || []), n]); setNewDriverName(''); } catch (err: any) { alert(err?.message || 'حصل خطأ'); }
            }}
          >
            <input value={newDriverName} onChange={e => setNewDriverName(e.target.value)} placeholder="اكتب اسم السواق أو المندوب" className="flex-1 p-2 border rounded-lg text-sm" />
            <button type="submit" className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-bold text-sm">إضافة</button>
          </form>
          <div className="flex flex-wrap gap-2">
            {(driverNames || []).length === 0 && <span className="text-xs text-gray-400">لسه مفيش أسماء — أضف أول اسم.</span>}
            {(driverNames || []).map((n: string) => (
              <span key={n} className="inline-flex items-center gap-1.5 bg-blue-50 border border-blue-200 text-blue-800 rounded-full pl-1.5 pr-3 py-1 text-sm font-bold">
                {n}
                <button
                  type="button"
                  title="شيل الاسم من القائمة (الفواتير القديمة بتفضل بأسمائها)"
                  onClick={async () => { if (!window.confirm(`تشيل «${n}» من القائمة؟ الفواتير القديمة هتفضل باسمه.`)) return; try { await saveDriverNames((driverNames || []).filter((x: string) => x !== n)); } catch (err: any) { alert(err?.message || 'حصل خطأ'); } }}
                  className="p-0.5 rounded-full hover:bg-red-100 text-red-600"
                ><X size={14} /></button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Add/Edit Form */}
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 p-6">
        <div className="flex items-center justify-between gap-3 mb-6 border-b pb-4 flex-wrap">
          <div className="flex items-center gap-3">
            <UserPlus className="text-brand-600" size={24} />
            <div>
              <h3 className="text-xl font-bold text-brand-800">
                {isEditing ? `تعديل بيانات ورتبة: ${formData.fullName || formData.username}` : 'إضافة مستخدم جديد'}
              </h3>
              {isEditing && (
                <span className="text-xs text-gray-500">
                  الرتبة الحالية في النموذج: {formData.permissions.admin ? 'مدير نظام كامل' : 'مستخدم عادي'}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={selectAllPermissions}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold transition-colors"
            >
              تحديد كافة الصلاحيات
            </button>
            <button
              type="button"
              onClick={clearAllPermissions}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold transition-colors"
            >
              إلغاء تحديد الكل
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-2">اسم المستخدم (للدخول)</label>
              <input 
                type="text" 
                required
                className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none"
                value={formData.username}
                onChange={e => setFormData({...formData, username: e.target.value})}
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-2">كلمة المرور</label>
              <input 
                type="text" 
                required
                className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none font-mono"
                value={formData.password}
                onChange={e => setFormData({...formData, password: e.target.value})}
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-2">الاسم الكامل (للعرض)</label>
              <input 
                type="text" 
                required
                className="w-full p-3 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none"
                value={formData.fullName}
                onChange={e => setFormData({...formData, fullName: e.target.value})}
              />
            </div>
          </div>

          <div className="space-y-6">
            {/* التحكم التفصيلي: كل صفحة وكل إجراء بمفتاح مستقل */}
            <div className="bg-slate-50 p-5 rounded-xl border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <Eye className="text-blue-600" size={18} />
                  <h4 className="text-sm font-bold text-gray-800">الصفحات المسموح بفتحها (الصفحة غير المسموحة تختفي من القائمة ولا تُفتح)</h4>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setGroup(PAGE_DEFS.map(d => d.key), true)} className="text-xs font-bold px-3 py-1 rounded-lg bg-white border border-gray-300 text-gray-700">تحديد الكل</button>
                  <button type="button" onClick={() => setGroup(PAGE_DEFS.map(d => d.key), false)} className="text-xs font-bold px-3 py-1 rounded-lg bg-white border border-gray-300 text-gray-700">إلغاء الكل</button>
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {PAGE_DEFS.map(d => (
                  <label key={d.key} className="flex items-center gap-2 cursor-pointer bg-white p-3 rounded-lg border border-gray-200 hover:border-blue-400 transition-colors">
                    <input type="checkbox" checked={!!formData.permissions.perms?.[d.key]} onChange={() => togglePerm(d.key)} className="w-5 h-5 text-blue-600 rounded focus:ring-blue-500" />
                    <span className="font-semibold text-gray-800 text-sm">{d.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="bg-red-50/50 p-5 rounded-xl border border-red-200">
              <div className="flex items-center gap-2 mb-1">
                <Lock className="text-red-600" size={18} />
                <h4 className="text-sm font-bold text-gray-800">الإجراءات المسموحة (إضافة وتعديل وحذف) لكل قسم</h4>
              </div>
              <p className="text-xs text-gray-600 mb-3">الإجراء غير المسموح يُمنع داخل البرنامج نفسه، حتى لو ظهر الزر في أي صفحة.</p>
              <div className="space-y-4">
                {ACTION_GROUPS.map(g => (
                  <div key={g.title} className="bg-white rounded-lg border border-red-100 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-sm text-gray-800">{g.title}</span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setGroup(g.items.map(i => i.key), true)} className="text-[11px] font-bold px-2 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-600">الكل</button>
                        <button type="button" onClick={() => setGroup(g.items.map(i => i.key), false)} className="text-[11px] font-bold px-2 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-600">لا شيء</button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {g.items.map(it => (
                        <label key={it.key} className="flex items-center gap-2 cursor-pointer p-2 rounded-lg border border-gray-100 hover:border-red-300 transition-colors">
                          <input type="checkbox" checked={!!formData.permissions.perms?.[it.key]} onChange={() => togglePerm(it.key)} className="w-5 h-5 text-red-600 rounded focus:ring-red-500" />
                          <span className="font-semibold text-gray-800 text-sm">{it.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* نطاق العمل: الفرع والمنطقة */}
            <div className="bg-slate-50 p-5 rounded-xl border border-slate-200">
              <h4 className="text-sm font-bold text-gray-800 mb-1">نطاق العمل (الفرع / المنطقة)</h4>
              <p className="text-xs text-gray-500 mb-3">اتركه "كل الفروع" ليشتغل على كل البيانات. لو اخترت فرع: المستخدم يشوف ويبيع ويشتري ويحصّل لعملاء ومبيعات ومشتريات وخزنة هذا الفرع فقط. وتقدر تحدد مناطق معينة داخله. (لا يسري على المدير الكامل)</p>
              <div className="flex flex-wrap gap-2 mb-3">
                {([['', 'كل الفروع'], ['MARG', 'إدارة المرج فقط'], ['NOZHA', 'إدارة النزهة فقط']] as const).map(([v, l]) => (
                  <button key={v || 'all'} type="button"
                    onClick={() => setFormData(prev => ({ ...prev, allowedBranch: v as any, allowedAreas: [] }))}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${formData.allowedBranch === v ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300'}`}>{l}</button>
                ))}
              </div>
              {formData.allowedBranch && (
                <div>
                  <div className="text-xs font-bold text-gray-700 mb-2">المناطق المسموحة (لو ما اخترتش أي منطقة = كل مناطق الفرع)</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {getBranchAreas(formData.allowedBranch as any, customers).map(a => (
                      <label key={a} className="flex items-center gap-2 text-xs bg-white border border-gray-200 rounded-lg px-2 py-1.5 cursor-pointer">
                        <input type="checkbox" checked={formData.allowedAreas.includes(a)}
                          onChange={() => setFormData(prev => ({ ...prev, allowedAreas: prev.allowedAreas.includes(a) ? prev.allowedAreas.filter(x => x !== a) : [...prev.allowedAreas, a] }))} />
                        <span>{a}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
              <div className="text-sm font-bold text-gray-800">أزرار اختيارية (مخفية لو ما اتفعلتش)</div>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={!!formData.features.voiceAssistant} onChange={() => setFormData(prev => ({ ...prev, features: { ...prev.features, voiceAssistant: !prev.features.voiceAssistant } }))} className="w-5 h-5 text-blue-600 rounded" />
                <span className="text-sm text-gray-800">المساعد الصوتي (فواتير بيع واستعلام أرصدة بالصوت)</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={!!formData.features.invoiceDiscount} onChange={() => setFormData(prev => ({ ...prev, features: { ...prev.features, invoiceDiscount: !prev.features.invoiceDiscount } }))} className="w-5 h-5 text-blue-600 rounded" />
                <span className="text-sm text-gray-800">خصم على فواتير البيع (جديدة وتعديل)</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={!!formData.features.clearStatement} onChange={() => setFormData(prev => ({ ...prev, features: { ...prev.features, clearStatement: !prev.features.clearStatement } }))} className="w-5 h-5 text-blue-600 rounded" />
                <span className="text-sm text-gray-800">زرار "تصفير" (بيحذف فواتير العميل لسلة المهملات ويرجّع المخزن ويشيل الدفعات من الخزنة)</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={!!formData.features.archiveStatement} onChange={() => setFormData(prev => ({ ...prev, features: { ...prev.features, archiveStatement: !prev.features.archiveStatement } }))} className="w-5 h-5 text-blue-600 rounded" />
                <span className="text-sm text-gray-800">زرار "ترحيل / كشف جديد" و"إلغاء الترحيل" (مفيش تأثير على المخزن ولا الخزنة)</span>
              </label>
            </div>

            {formData.permissions.admin && (
              <label className="flex items-center gap-3 cursor-pointer bg-slate-50 p-4 rounded-xl border border-slate-200">
                <input type="checkbox" checked={formData.allowSystemPage} onChange={() => setFormData(prev => ({ ...prev, allowSystemPage: !prev.allowSystemPage }))} className="w-5 h-5 text-blue-600 rounded" />
                <span className="text-sm font-bold text-gray-800">السماح له بصفحة "إدارة السيستم" (مخفية عنه لو ما اتفعلتش)</span>
              </label>
            )}

            {/* مدير نظام كامل */}
            <div className={`p-4 rounded-xl border transition-all ${formData.permissions.admin ? 'bg-amber-50/90 border-amber-300 ring-2 ring-amber-200' : 'bg-slate-50 border-slate-200'}`}>
              <label className="flex items-center gap-3 cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={formData.permissions.admin}
                  onChange={() => handlePermissionChange('admin')}
                  className="w-6 h-6 text-brand-700 rounded focus:ring-brand-500 cursor-pointer"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-brand-900 block text-base">مدير نظام (كامل)</span>
                    {formData.permissions.admin ? (
                      <span className="bg-red-600 text-white text-xs px-2.5 py-0.5 rounded-full font-black shadow-xs">
                        رتبة مدير نظام
                      </span>
                    ) : (
                      <span className="bg-blue-600 text-white text-xs px-2.5 py-0.5 rounded-full font-bold shadow-xs">
                        رتبة مستخدم عادي
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-gray-600 block mt-1 leading-relaxed">
                    {formData.permissions.admin
                      ? 'عند تفعيل هذا الخيار: يتم ترقية المستخدم لرتبة "مدير نظام" مع منحه كامل الصلاحيات دون استثناء.'
                      : 'عند إزالة هذا الخيار: يتم تخفيض المستخدم لرتبة "مستخدم عادي" وتستطيع تعديل كافة صلاحياته بحرية تامة من القوائم أعلاه.'}
                  </span>
                </div>
              </label>
            </div>
          </div>

          <div className="flex gap-3">
            <button 
              type="submit" 
              className={`flex-1 py-3 rounded-lg font-bold text-white shadow-sm transition-colors flex justify-center items-center gap-2
                ${isEditing ? 'bg-blue-600 hover:bg-blue-700' : 'bg-brand-600 hover:bg-brand-700'}
              `}
            >
              {isEditing ? <><Edit size={20}/> حفظ التعديلات والرتبة</> : <><UserPlus size={20}/> إضافة المستخدم</>}
            </button>
            
            {isEditing && (
               <button 
                 type="button"
                 onClick={resetForm}
                 className="px-6 py-3 bg-white border border-gray-300 text-gray-700 font-bold rounded-lg hover:bg-gray-50 transition-colors"
               >
                 إلغاء
               </button>
            )}
          </div>
        </form>
      </div>

      {/* Users List */}
      <div className="bg-white rounded-xl shadow-sm border border-brand-100 overflow-hidden">
        <div className="p-6 border-b border-brand-50 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-brand-800">سجل المستخدمين والرتب</h3>
            <p className="text-xs text-gray-500 mt-0.5">يمكن للسوبر أدمن تعديل رتبة أي مستخدم أو مدير سابق بحرية تامة</p>
          </div>
          <span className="text-xs font-bold bg-brand-50 text-brand-800 px-3 py-1 rounded-full border border-brand-200">
            إجمالي الحسابات: {users.length}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-brand-50 text-brand-700">
              <tr>
                <th className="p-4">الاسم الكامل</th>
                <th className="p-4">اسم المستخدم</th>
                <th className="p-4">الرتبة والدور</th>
                <th className="p-4">الصلاحيات</th>
                <th className="p-4 text-center">الإجراءات (سوبر أدمن)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users
                .filter((u) => currentUser?.username === 'admin' || u.username !== 'admin')
                .map(user => (
                <tr key={user.id} className="hover:bg-gray-50">
                  <td className="p-4 font-bold text-gray-800">{user.fullName}</td>
                  <td className="p-4 text-gray-600 font-mono text-sm">{user.username}</td>
                  <td className="p-4">
                    {user.username === 'admin' ? (
                      <span className="px-2.5 py-1 rounded-full text-xs font-black bg-purple-100 text-purple-800 border border-purple-200">
                        سوبر أدمن (أساسي)
                      </span>
                    ) : user.role === 'ADMIN' || user.permissions?.admin ? (
                      <span className="px-2.5 py-1 rounded-full text-xs font-black bg-red-100 text-red-700 border border-red-200">
                        مدير نظام
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700 border border-blue-200">
                        مستخدم عادي
                      </span>
                    )}
                  </td>
                  <td className="p-4 text-sm text-gray-500">
                    <div className="flex gap-1 flex-wrap max-w-md">
                       {(user.role === 'ADMIN' || user.permissions?.admin) ? (
                         <span className="bg-red-50 text-red-700 font-black px-2.5 py-1 rounded border border-red-200 text-xs">
                           صلاحيات كاملة (Admin)
                         </span>
                       ) : (
                         <>
                           {user.permissions?.canViewSales && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">فواتير البيع</span>}
                           {user.permissions?.canViewInvoicesLog && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">سجل الفواتير</span>}
                           {user.permissions?.canViewPurchases && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">المشتريات</span>}
                           {user.permissions?.canViewInventory && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">المخزن والجرد</span>}
                           {user.permissions?.canViewCustomers && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">العملاء</span>}
                           {user.permissions?.canViewSuppliers && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">الموردين</span>}
                           {user.permissions?.canViewTreasury && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">الخزينة</span>}
                           {user.permissions?.canViewReports && <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200 text-xs">التقارير</span>}
                           {user.permissions?.canDeleteInvoices && <span className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded border border-red-200 text-xs">حذف فواتير</span>}
                           {user.permissions?.canDeleteCustomers && <span className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded border border-red-200 text-xs">حذف عملاء</span>}
                           {user.permissions?.canDeleteSuppliers && <span className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded border border-red-200 text-xs">حذف موردين</span>}
                           {user.permissions?.canEditPrices && <span className="bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded border border-amber-200 text-xs">تعديل أسعار</span>}
                           {user.permissions?.canEditInvoices && <span className="bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded border border-purple-200 text-xs">تعديل فواتير</span>}
                           {user.permissions?.canManageBackup && <span className="bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded border border-amber-300 text-xs font-bold">نسخ احتياطي</span>}
                         </>
                       )}
                    </div>
                  </td>
                  <td className="p-4 text-center">
                    {user.username === 'admin' || user.id === '1' ? (
                      <span className="inline-block text-xs bg-amber-50 text-amber-800 border border-amber-300 font-bold px-3 py-1 rounded-lg">
                        حساب محمي
                      </span>
                    ) : deleteConfirmId === user.id ? (
                       <div className="flex items-center justify-center gap-2 bg-red-50 p-2 rounded animate-fade-in">
                         {loadingActionId === user.id ? (
                            <span className="text-red-600 text-xs font-bold flex items-center gap-1">
                              <Loader2 size={14} className="animate-spin" /> جاري الحذف...
                            </span>
                         ) : (
                           <>
                             <span className="text-xs text-red-600 font-bold">تأكيد الحذف؟</span>
                             <button onClick={() => confirmDelete(user.id)} className="bg-red-600 text-white p-1.5 rounded hover:bg-red-700 transition-colors" title="تأكيد">
                               <Check size={16} />
                             </button>
                             <button onClick={cancelDelete} className="bg-white text-gray-600 p-1.5 rounded border hover:bg-gray-100 transition-colors" title="إلغاء">
                               <X size={16} />
                             </button>
                           </>
                         )}
                       </div>
                    ) : (
                      <div className="flex items-center justify-center gap-2">
                        <button 
                          onClick={() => handleEditClick(user)} 
                          className="px-3 py-1.5 text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors flex items-center gap-1.5 text-xs font-bold"
                          title="تعديل الرتبة والصلاحيات"
                        >
                          <Edit size={15} /> تعديل الرتبة والصلاحيات
                        </button>
                        <button 
                          onClick={() => initiateDelete(user.id)} 
                          className="px-3 py-1.5 text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors flex items-center gap-1.5 text-xs font-bold"
                          title="حذف المستخدم"
                        >
                          <Trash2 size={15} /> حذف
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Backup & Restore Modal */}
      <BackupModal 
        isOpen={isBackupModalOpen} 
        onClose={() => setIsBackupModalOpen(false)} 
      />
    </div>
  );
};
