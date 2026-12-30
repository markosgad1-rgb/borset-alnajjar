import { invoiceTotalQty } from './invoiceQty';
import { SalesInvoice, Purchase } from '../types';

export function getInvoicePrintStyle(): string {
  return `
    @page { 
      size: A4 portrait; 
      margin: 8mm; 
    }
    * { 
      box-sizing: border-box !important; 
      -webkit-print-color-adjust: exact !important; 
      print-color-adjust: exact !important; 
    }
    body { 
      font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; 
      direction: rtl; 
      margin: 0; 
      padding: 0; 
      color: #000; 
      background-color: #fff;
      font-size: 14px; 
      line-height: 1.3; 
    }
    .invoice-container { 
      width: 100%; 
      max-width: 860px;
      margin: 0 auto; 
      padding: 16px; 
      background: #fff; 
      display: flex;
      flex-direction: column;
      min-height: 1050px;
      justify-content: space-between;
      box-sizing: border-box;
    }
    .header { 
      display: flex; 
      justify-content: space-between; 
      align-items: center; 
      border-bottom: 2.5px solid #000; 
      padding-bottom: 10px; 
      margin-bottom: 12px; 
    }
    .company-info h1 { 
      margin: 0; 
      font-size: 26px; 
      font-weight: 900; 
      line-height: 1.3; 
      color: #000;
    }
    .company-info p { 
      margin: 10px 0 0 0; 
      font-size: 15px; 
      font-weight: 800; 
      color: #1f2937; 
    }
    .logo-box { 
      display: flex; 
      justify-content: center; 
      align-items: center; 
    }
    .logo-box img { 
      max-height: 75px; 
      max-width: 220px; 
      object-fit: contain; 
    }
    .statement-title { 
      text-align: left; 
    }
    .invoice-title h2, .statement-title h2 {
      margin: 0 !important;
      font-size: 22px !important;
      border: 2.5px solid #000 !important;
      padding-top: 1px !important;
      padding-bottom: 15px !important;
      padding-left: 24px !important;
      padding-right: 24px !important;
      line-height: 1.1 !important;
      font-weight: 900 !important;
      border-radius: 8px !important;
      background-color: #f8fafc !important;
      color: #000 !important;
      display: inline-block !important;
    }
    .info-bar { 
      display: flex; 
      justify-content: space-between; 
      align-items: center; 
      border: 2.5px solid #000; 
      padding-top: 4px !important;
      padding-bottom: 12px !important;
      padding-left: 16px;
      padding-right: 16px;
      border-radius: 8px; 
      background: #f8fafc; 
      margin-bottom: 12px; 
      flex-wrap: wrap; 
      gap: 10px; 
    }
    .info-item { 
      display: flex; 
      flex-direction: column; 
      align-items: center; 
    }
    .info-label { 
      font-weight: 800; 
      color: #475569; 
      font-size: 12px; 
      margin-bottom: 2px;
    }
    .info-value { 
      font-weight: 900; 
      font-size: 16px; 
      color: #000;
      line-height: 1.1 !important;
      margin-top: 2px !important;
    }
    table { 
      width: 100%; 
      border-collapse: collapse; 
      table-layout: fixed;
      margin-top: 6px; 
      margin-bottom: 12px; 
      border: 2.5px solid #000;
      direction: rtl;
    }
    thead tr {
      height: 38px !important;
    }
    tbody tr {
      height: 36px !important;
    }
    table th, table td {
      padding: 0 !important;
      margin: 0 !important;
      text-align: center !important;
      vertical-align: middle !important;
      box-sizing: border-box !important;
      height: 38px !important;
    }
    th { 
      border: 2px solid #000; 
      background-color: #e2e8f0; 
      font-weight: 900; 
      font-size: 13.5px; 
      color: #000;
      white-space: nowrap;
      overflow: hidden;
    }
    td { 
      border: 1.5px solid #000; 
      font-weight: 800; 
      font-size: 13.5px; 
      color: #000; 
      white-space: nowrap;
      overflow: hidden;
    }
    tr:nth-child(even) td {
      background-color: #f8fafc;
    }
    .cell-content {
      display: block !important;
      width: 100% !important;
      text-align: center !important;
      margin: 0 auto !important;
      padding-top: 2px !important;
      padding-bottom: 7px !important;
      line-height: 1.2 !important;
      box-sizing: border-box !important;
    }
    th .cell-content {
      padding-top: 3px !important;
      padding-bottom: 7px !important;
    }
    .totals-summary { 
      display: flex; 
      justify-content: flex-end; 
      margin-top: 10px; 
      margin-bottom: 14px; 
    }
    .totals-section { 
      display: flex; 
      justify-content: flex-end; 
      align-items: flex-start; 
      margin-top: 10px; 
      width: 100%; 
    }
    .totals-box { 
      width: 390px; 
      border: 3px solid #000; 
      border-radius: 6px; 
      overflow: hidden; 
      background-color: #fff; 
    }
    .total-row {
      display: flex !important;
      justify-content: space-between !important;
      align-items: center !important;
      padding-top: 2px !important;
      padding-bottom: 14px !important;
      padding-left: 12px !important;
      padding-right: 12px !important;
      border-bottom: 1.5px solid #cbd5e1 !important;
      font-size: 16px !important;
      font-weight: 800 !important;
      line-height: 1.1 !important;
    }
    .total-row.main {
      padding-top: 2px !important;
      padding-bottom: 14px !important;
      font-weight: 900 !important;
      font-size: 18px !important;
      border-bottom: 2.5px solid #000 !important;
      background-color: #f1f5f9 !important;
    }
    .total-row.final {
      padding-top: 3px !important;
      padding-bottom: 16px !important;
      background-color: #000 !important;
      color: #fff !important;
      border-bottom: none !important;
      font-size: 20px !important;
      font-weight: 900 !important;
    }
    .invoice-bottom-pinned { 
      width: 100%; 
      margin-top: auto; 
      padding-top: 16px;
    }
    .signatures { 
      margin-bottom: 14px; 
      display: flex; 
      justify-content: space-between; 
      padding: 0 45px; 
      font-size: 16px; 
      font-weight: 900; 
    }
    .sig-box { 
      text-align: center; 
      width: 170px; 
    }
    .sig-line { 
      border-top: 2.5px solid #000; 
      margin-top: 25px; 
      width: 100%; 
    }
    .footer-bar { 
      padding-top: 8px; 
      border-top: 2.5px solid #000; 
      width: 100%; 
      display: flex; 
      justify-content: center; 
      align-items: center; 
      font-size: 13.5px; 
      font-weight: 800; 
      color: #000; 
    }
  `;
}

export function getSalesInvoiceHtml(invoice: SalesInvoice, companyLogo?: string): string {
  const paymentMethodLabel = invoice.paymentMethod === 'BANK_AHLY'
    ? 'البنك الأهلي'
    : invoice.paymentMethod === 'BANK_MISR'
    ? 'بنك مصر'
    : invoice.paymentMethod === 'VF_CASH_AYMAN'
    ? 'فودافون كاش أيمن'
    : invoice.paymentMethod === 'VF_CASH_KYRILLOS'
    ? 'فودافون كاش كيرلس'
    : invoice.paymentMethod === 'INSTA_AYMAN'
    ? 'انستا أيمن'
    : invoice.paymentMethod === 'INSTA_KYRILLOS'
    ? 'انستا كيرلس'
    : 'خزنة (كاش)';

  const linkedPaid = Number((invoice as any).linkedPaid || 0);
  const basePaid = invoice.paidAmount !== undefined ? invoice.paidAmount : (invoice.paid || 0);
  const paidAmount = basePaid + linkedPaid;
  const remainingAmount = Math.max(0, (invoice.remainingAmount !== undefined 
    ? invoice.remainingAmount 
    : (invoice.total - basePaid)) - linkedPaid);
  const displayCustomerBalance = (invoice as any).liveCustomerBalance !== undefined 
    ? (invoice as any).liveCustomerBalance 
    : (invoice.currentBalance !== undefined ? invoice.currentBalance : 0);

  // 1. حساب قديم / مديونية سابقة: الاعتماد على القيمة المسجلة وقت إصدار الفاتورة
  let oldDebt = invoice.previousBalance !== undefined ? invoice.previousBalance : 0;
  if (Object.is(oldDebt, -0) || Math.abs(oldDebt) < 0.0001) oldDebt = 0;

  // 2. إجمالي الحساب بعد الفاتورة = الحساب القديم + المتبقي من الفاتورة
  let totalAfterInvoice = invoice.currentBalance !== undefined 
    ? invoice.currentBalance 
    : (oldDebt - remainingAmount);
  // لو الأرقام اتحسبت من كشف الحساب نفسه نستخدمها (تطابق الكشف دايماً)
  if ((invoice as any).statementPrev !== undefined && (invoice as any).statementAfter !== undefined) {
    oldDebt = Number((invoice as any).statementPrev);
    totalAfterInvoice = Number((invoice as any).statementAfter);
    if (Object.is(oldDebt, -0) || Math.abs(oldDebt) < 0.0001) oldDebt = 0;
  }
  if (Object.is(totalAfterInvoice, -0) || Math.abs(totalAfterInvoice) < 0.0001) totalAfterInvoice = 0;

  return `
    <div style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: 860px; padding: 0; background: #ffffff; color: #0f172a; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>${getInvoicePrintStyle()}</style>
      <div class="invoice-container">
        <div>
          <div class="header">
            <div class="company-info">
              <h1>بورصة النجار</h1>
              <p>لتجارة البيض</p>
            </div>
            <div class="logo-box">
              <img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 75px; max-width: 200px; object-fit: contain;"/>
            </div>
            <div class="invoice-title">
              <h2>فاتورة مبيعات</h2>
            </div>
          </div>
          
          <div class="info-bar">
             <div class="info-item"><span class="info-label">العميل</span><span class="info-value">${invoice.customerName}</span></div>
             <div class="info-item"><span class="info-label">كود العميل</span><span class="info-value">${invoice.customerCode}</span></div>
             <div class="info-item"><span class="info-label">رقم الفاتورة</span><span class="info-value">${invoice.id}</span></div>
             <div class="info-item"><span class="info-label">التاريخ</span><span class="info-value">${invoice.date}</span></div>
             <div class="info-item"><span class="info-label">الوقت</span><span class="info-value">${invoice.time || '-'}</span></div>
          </div>

          <table>
            <colgroup>
              <col style="width: 7%;">
              <col style="width: 45%;">
              <col style="width: 16%;">
              <col style="width: 16%;">
              <col style="width: 16%;">
            </colgroup>
            <thead>
              <tr>
                <th><div class="cell-content">م</div></th>
                <th><div class="cell-content">الصنف</div></th>
                <th><div class="cell-content">الكمية</div></th>
                <th><div class="cell-content">السعر</div></th>
                <th><div class="cell-content">الإجمالي</div></th>
              </tr>
            </thead>
            <tbody>
              ${(invoice.items || []).map((item, index) => `
                <tr>
                  <td><div class="cell-content">${index + 1}</div></td>
                  <td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${item.itemName}</div></td>
                  <td><div class="cell-content">${item.quantity.toLocaleString()}</div></td>
                  <td><div class="cell-content">${item.price.toLocaleString()}</div></td>
                  <td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${(item.quantity * item.price).toLocaleString()}</div></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          
          <div class="totals-section" style="gap: 10px;">
            <div style="border: 2px solid #000; border-radius: 6px; padding: 0 10px; text-align: center; min-width: 78px; height: 50px; box-sizing: border-box; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; align-self: flex-start;">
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
                <span dir="ltr">${oldDebt.toLocaleString()} ج.م</span>
              </div>
              <div class="total-row" style="color: #1f2937; font-weight: 800;">
                <span>الإجمالي قبل الدفعة:</span>
                <span dir="ltr">${(() => { const v = Math.round((totalAfterInvoice - paidAmount) * 100) / 100; return (Math.abs(v) < 0.005 ? 0 : v).toLocaleString(); })()} ج.م</span>
              </div>
              <div class="total-row" style="color: ${paidAmount > 0 ? '#047857' : '#4b5563'};">
                <span>دفعة مسددة:</span>
                <strong>${paidAmount.toLocaleString()} ج.م</strong>
              </div>
              <div class="total-row final">
                <span>الإجمالي:</span>
                <span dir="ltr">${totalAfterInvoice.toLocaleString()} ج.م</span>
              </div>
              ${(invoice as any).liveCustomerBalance !== undefined ? `<div class="total-row" style="background: #f1f5f9; color: #1f2937; font-size: 14px; border-top: 2px solid #000;">
                <span>الرصيد الحالي:</span>
                <span dir="ltr">${Number((invoice as any).liveCustomerBalance).toLocaleString()} ج.م</span>
              </div>` : ''}
            </div>

          </div>
        </div>

        <div class="invoice-bottom-pinned">
          <div class="signatures" style="align-items:flex-end;">
            <div class="sig-box"><strong>المستلم / العميل</strong><div class="sig-line"></div></div>
            ${(invoice as any).driverName ? `<div class="sig-box"><strong>${(invoice as any).driverKind === 'PLATE' ? 'المندوب' : 'السائق'}</strong><div style="font-weight:700;font-size:13px;margin-top:2px;">${String((invoice as any).driverName).replace(/[<>&]/g, '')}</div><div class="sig-line"></div></div>` : ''}
            <div class="sig-box"><strong>توقيع إدارة البورصة</strong><div class="sig-line"></div></div>
          </div>

          <div class="footer-bar">
            للمبيعات والاستفسارات: 01280808532 - 01274688088 - 01000285428
          </div>
        </div>
      </div>
    </div>
  `;
}

export function getPurchaseInvoiceHtml(purchase: Purchase, companyLogo?: string): string {
  const paid = purchase.paid || 0;
  const remaining = purchase.remaining !== undefined ? purchase.remaining : (purchase.total - paid);

  return `
    <div style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: 860px; padding: 20px; background: #fff; color: #000; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>${getInvoicePrintStyle()}</style>
      <div class="invoice-container">
        <div>
          <div class="header">
            <div class="company-info">
              <h1>بورصة النجار</h1>
              <p>لتجارة البيض</p>
            </div>
            <div class="logo-box">
              <img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 75px; max-width: 200px; object-fit: contain;"/>
            </div>
            <div class="invoice-title">
              <h2>فاتورة مشتريات</h2>
            </div>
          </div>
          
          <div class="info-bar">
             <div class="info-item"><span class="info-label">المورد</span><span class="info-value">${purchase.supplierName}</span></div>
             <div class="info-item"><span class="info-label">كود المورد</span><span class="info-value">${purchase.supplierCode}</span></div>
             <div class="info-item"><span class="info-label">رقم الفاتورة</span><span class="info-value">${purchase.id}</span></div>
             <div class="info-item"><span class="info-label">التاريخ</span><span class="info-value">${purchase.date}</span></div>
          </div>

          <table>
            <colgroup>
              <col style="width: 7%;">
              <col style="width: 45%;">
              <col style="width: 16%;">
              <col style="width: 16%;">
              <col style="width: 16%;">
            </colgroup>
            <thead>
              <tr>
                <th><div class="cell-content">م</div></th>
                <th><div class="cell-content">الصنف</div></th>
                <th><div class="cell-content">الكمية</div></th>
                <th><div class="cell-content">السعر</div></th>
                <th><div class="cell-content">الإجمالي</div></th>
              </tr>
            </thead>
            <tbody>
              ${(purchase.items || []).map((item, index) => `
                <tr>
                  <td><div class="cell-content">${index + 1}</div></td>
                  <td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${item.itemName}</div></td>
                  <td><div class="cell-content">${item.quantity.toLocaleString()}</div></td>
                  <td><div class="cell-content">${item.price.toLocaleString()}</div></td>
                  <td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${(item.quantity * item.price).toLocaleString()}</div></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          
          <div class="totals-section">
            <div class="totals-box">
              <div class="total-row main"><span>إجمالي الفاتورة:</span><strong>${purchase.total.toLocaleString()} ج.م</strong></div>
              ${paid > 0 ? `
                <div class="total-row" style="color: #047857;"><span>المدفوع للمورد:</span><strong>${paid.toLocaleString()} ج.م</strong></div>
                <div class="total-row" style="color: #b91c1c;"><span>المتبقي:</span><strong>${remaining.toLocaleString()} ج.م</strong></div>
              ` : `
                <div class="total-row" style="color: #374151;"><span>حالة السداد:</span><span>آجل بالكامل على الحساب</span></div>
              `}
              ${purchase.previousBalance !== undefined ? `
                <div class="total-row" style="color: #1f2937;"><span>رصيد سابق:</span><span>${purchase.previousBalance.toLocaleString()} ج.م</span></div>
              ` : ''}
              ${purchase.currentBalance !== undefined ? `
                <div class="total-row final"><span>الرصيد الحالي:</span><span dir="ltr">${purchase.currentBalance.toLocaleString()} ج.م</span></div>
              ` : ''}
            </div>
          </div>
        </div>

        <div class="invoice-bottom-pinned">
          <div class="signatures">
            <div class="sig-box"><strong>المستلم / إدارة البورصة</strong><div class="sig-line"></div></div>
            <div class="sig-box"><strong>توقيع المورد</strong><div class="sig-line"></div></div>
          </div>

          <div class="footer-bar">
            للمبيعات والاستفسارات: 01280808532 - 01274688088 - 01000285428
          </div>
        </div>
      </div>
    </div>
  `;
}

export function getLedgerHtml(options: {
  title: string;
  entityName: string;
  entityCode: string;
  entityPhone?: string;
  type: 'CUSTOMER' | 'SUPPLIER';
  forWhatsApp?: boolean;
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
}, companyLogo?: string): string {
  const { title, entityName, entityCode, entityPhone, type, rows, totalDebit, totalCredit, finalBalance, dateRange, forWhatsApp } = options;
  const isCustomer = type === 'CUSTOMER';
  const isSupplierWhatsApp = type === 'SUPPLIER' && Boolean(forWhatsApp);
  const colDebitTitle = 'مدين';
  const colCreditTitle = 'دائن';
  const numCellExtraStyle = isSupplierWhatsApp ? 'font-size: 12px; white-space: nowrap;' : '';

  return `
    <div style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: 860px; padding: 20px; background: #fff; color: #000; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>${getInvoicePrintStyle()}</style>

      <div class="header">
        <div class="company-info">
          <h1>بورصة النجار</h1>
          <p>لتجارة البيض</p>
        </div>
        <div class="logo-box">
          <img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 70px; max-width: 190px; object-fit: contain;"/>
        </div>
        <div class="statement-title">
          <h2>كشف حساب</h2>
        </div>
      </div>

      <div class="info-bar">
        <div class="info-item"><span class="info-label">${isCustomer ? 'العميل' : 'المورد'}</span><span class="info-value">${entityName}</span></div>
        <div class="info-item"><span class="info-label">الكود</span><span class="info-value">${entityCode}</span></div>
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
        <colgroup>
          ${isSupplierWhatsApp ? `
            <col style="width: 4%;">     <!-- م -->
            <col style="width: 12.5%;">  <!-- التاريخ -->
            <col style="width: 8%;">     <!-- الفاتورة -->
            <col style="width: 19.5%;">  <!-- الصنف / البيان -->
            <col style="width: 6.5%;">   <!-- الكمية -->
            <col style="width: 6.5%;">   <!-- السعر -->
            <col style="width: 10%;">    <!-- الإجمالي -->
            <col style="width: 10%;">    <!-- مدين -->
            <col style="width: 10%;">    <!-- دائن -->
            <col style="width: 13%;">    <!-- الرصيد -->
          ` : `
            <col style="width: 4.5%;">   <!-- م -->
            <col style="width: 14%;">    <!-- التاريخ -->
            <col style="width: 9%;">     <!-- الفاتورة -->
            <col style="width: 24.5%;">  <!-- الصنف / البيان -->
            <col style="width: 7%;">     <!-- الكمية -->
            <col style="width: 7%;">     <!-- السعر -->
            <col style="width: 10%;">    <!-- الإجمالي -->
            <col style="width: 8%;">     <!-- مدين -->
            <col style="width: 8%;">     <!-- دائن -->
            <col style="width: 8%;">     <!-- الرصيد -->
          `}
        </colgroup>
        <thead>
          <tr>
            <th><div class="cell-content">م</div></th>
            <th><div class="cell-content">التاريخ</div></th>
            <th><div class="cell-content">الفاتورة</div></th>
            <th><div class="cell-content">الصنف / البيان</div></th>
            <th><div class="cell-content">الكمية</div></th>
            <th><div class="cell-content">السعر</div></th>
            <th><div class="cell-content">الإجمالي</div></th>
            <th><div class="cell-content">${colDebitTitle}</div></th>
            <th><div class="cell-content">${colCreditTitle}</div></th>
            <th><div class="cell-content">الرصيد</div></th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => {
            const cleanItemName = (r.itemName || '')
              .replace(/فودافون كاش أيمن/g, 'فودافون كاش')
              .replace(/فودافون كاش كيرلس/g, 'فودافون كاش');

            return `
            <tr>
              <td><div class="cell-content">${r.num}</div></td>
              <td dir="ltr"><div class="cell-content" dir="ltr">${r.date}</div></td>
              <td><div class="cell-content">${r.ref ? (r.ref.includes('تسوية') ? 'تسوية' : r.ref) : '-'}</div></td>
              ${cleanItemName.length > 15
                ? `<td style="font-weight: 900; white-space: normal; overflow: visible; word-break: break-word;"><div class="cell-content" style="font-weight: 900; white-space: normal; word-break: break-word; font-size: 12px; line-height: 1.3 !important; padding: 3px 3px 6px !important;">${cleanItemName}</div></td>`
                : `<td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${cleanItemName}</div></td>`}
              <td><div class="cell-content">${typeof r.quantity === 'number' ? r.quantity.toLocaleString() : r.quantity}</div></td>
              <td><div class="cell-content">${typeof r.price === 'number' ? r.price.toLocaleString() : r.price}</div></td>
              <td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${r.lineTotal !== undefined && r.lineTotal !== '-' ? (typeof r.lineTotal === 'number' ? r.lineTotal.toLocaleString() : r.lineTotal) : '-'}</div></td>
              <td style="color: #b91c1c; font-weight: 900; ${numCellExtraStyle}"><div class="cell-content" style="color: #b91c1c; font-weight: 900; ${numCellExtraStyle}">${r.debit > 0 ? r.debit.toLocaleString() : '-'}</div></td>
              <td style="color: #15803d; font-weight: 900; ${numCellExtraStyle}"><div class="cell-content" style="color: #15803d; font-weight: 900; ${numCellExtraStyle}">${r.credit > 0 ? r.credit.toLocaleString() : '-'}</div></td>
              <td style="font-weight: 900; ${numCellExtraStyle}" dir="ltr"><div class="cell-content" style="font-weight: 900; ${numCellExtraStyle}" dir="ltr">${r.runningBalance.toLocaleString()}</div></td>
            </tr>
          `;}).join('')}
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
    </div>
  `;
}

export function getConsolidatedLedgerHtml(options: {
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
}, companyLogo?: string): string {
  const { title, reportType, dateRange, mode, balanceRows = [], movementRows = [], totalDebit, totalCredit, finalBalance } = options;
  const isCustomerReport = reportType === 'CUSTOMERS';
  const isSupplierReport = reportType === 'SUPPLIERS';
  const typeLabel = isCustomerReport ? 'كشف حساب مجمع للعملاء' : isSupplierReport ? 'كشف حساب مجمع للموردين' : 'كشف حساب مجمع شامل (عملاء وموردين)';

  return `
    <div style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: ${mode === 'MOVEMENTS' ? '1060px' : '880px'}; padding: 20px; background: #fff; color: #000; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>${getInvoicePrintStyle()}</style>

      <div class="header">
        <div class="company-info">
          <h1>بورصة النجار</h1>
          <p>لتجارة البيض</p>
        </div>
        <div class="logo-box">
          <img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 70px; max-width: 190px; object-fit: contain;"/>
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
          <colgroup>
            <col style="width: 5%;">
            <col style="width: 10%;">
            <col style="width: 25%;">
            <col style="width: 13%;">
            ${reportType === 'ALL' ? '<col style="width: 7%;">' : ''}
            <col style="width: 10%;">
            <col style="width: 10%;">
            <col style="width: 10%;">
            <col style="width: 10%;">
          </colgroup>
          <thead>
            <tr>
              <th><div class="cell-content">م</div></th>
              <th><div class="cell-content">الكود</div></th>
              <th><div class="cell-content">الاسم</div></th>
              <th><div class="cell-content">الهاتف</div></th>
              ${reportType === 'ALL' ? '<th><div class="cell-content">النوع</div></th>' : ''}
              <th><div class="cell-content">رصيد سابق</div></th>
              <th><div class="cell-content">إجمالي مدين</div></th>
              <th><div class="cell-content">إجمالي دائن</div></th>
              <th><div class="cell-content">الرصيد النهائي</div></th>
            </tr>
          </thead>
          <tbody>
            ${balanceRows.map(r => `
              <tr>
                <td><div class="cell-content">${r.num}</div></td>
                <td style="font-weight: 800;"><div class="cell-content" style="font-weight: 800;">${r.code}</div></td>
                <td style="font-weight: 800;"><div class="cell-content" style="font-weight: 800;">${r.name}</div></td>
                <td dir="ltr"><div class="cell-content" dir="ltr">${r.phone || '-'}</div></td>
                ${reportType === 'ALL' ? `<td><div class="cell-content">${r.entityType === 'CUSTOMER' ? 'عميل' : 'مورد'}</div></td>` : ''}
                <td dir="ltr"><div class="cell-content" dir="ltr">${r.priorBalance.toLocaleString()}</div></td>
                <td dir="ltr" style="color: #b91c1c; font-weight: 900;"><div class="cell-content" dir="ltr" style="color: #b91c1c; font-weight: 900;">${r.debit > 0 ? r.debit.toLocaleString() : '-'}</div></td>
                <td dir="ltr" style="color: #15803d; font-weight: 900;"><div class="cell-content" dir="ltr" style="color: #15803d; font-weight: 900;">${r.credit > 0 ? r.credit.toLocaleString() : '-'}</div></td>
                <td dir="ltr" style="font-weight: 900;"><div class="cell-content" dir="ltr" style="font-weight: 900;">${r.finalBalance.toLocaleString()}</div></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      ` : `
        <table>
          <colgroup>
            <col style="width: 4%;">
            <col style="width: 12%;">
            <col style="width: 16%;">
            <col style="width: 8%;">
            <col style="width: 20%;">
            <col style="width: 7%;">
            <col style="width: 7%;">
            <col style="width: 9%;">
            <col style="width: 8.5%;">
            <col style="width: 8.5%;">
          </colgroup>
          <thead>
            <tr>
              <th><div class="cell-content">م</div></th>
              <th><div class="cell-content">التاريخ</div></th>
              <th><div class="cell-content">الطرف</div></th>
              <th><div class="cell-content">الفاتورة</div></th>
              <th><div class="cell-content">الصنف / البيان</div></th>
              <th><div class="cell-content">الكمية</div></th>
              <th><div class="cell-content">السعر</div></th>
              <th><div class="cell-content">الإجمالي</div></th>
              <th><div class="cell-content">مدين</div></th>
              <th><div class="cell-content">دائن</div></th>
            </tr>
          </thead>
          <tbody>
            ${movementRows.map(r => `
              <tr>
                <td><div class="cell-content">${r.num}</div></td>
                <td dir="ltr"><div class="cell-content" dir="ltr">${r.date}</div></td>
                <td style="font-weight: 800;"><div class="cell-content" style="font-weight: 800;">${r.entityName} <span style="font-size: 11px; color: #64748b;">(${r.entityCode})</span></div></td>
                <td><div class="cell-content">${r.ref ? (r.ref.includes('تسوية') ? 'تسوية' : r.ref) : '-'}</div></td>
                <td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${r.itemName}</div></td>
                <td><div class="cell-content">${typeof r.quantity === 'number' ? r.quantity.toLocaleString() : r.quantity}</div></td>
                <td><div class="cell-content">${typeof r.price === 'number' ? r.price.toLocaleString() : r.price}</div></td>
                <td style="font-weight: 900;"><div class="cell-content" style="font-weight: 900;">${r.lineTotal !== undefined && r.lineTotal !== '-' ? (typeof r.lineTotal === 'number' ? r.lineTotal.toLocaleString() : r.lineTotal) : '-'}</div></td>
                <td style="color: #b91c1c; font-weight: 900;"><div class="cell-content" dir="ltr" style="color: #b91c1c; font-weight: 900;">${r.debit > 0 ? r.debit.toLocaleString() : '-'}</div></td>
                <td style="color: #15803d; font-weight: 900;"><div class="cell-content" dir="ltr" style="color: #15803d; font-weight: 900;">${r.credit > 0 ? r.credit.toLocaleString() : '-'}</div></td>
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
    </div>
  `;
}

export interface GeneralReportPrintOptions {
  title: string;
  reportType: 'SALES' | 'PURCHASES' | 'CUSTOMERS';
  branchLabel: string;
  areaLabel: string;
  dateLabel: string;
  kpis: {
    totalSalesAmount: number;
    invoicesCount: number;
    totalSalesPaid: number;
    totalPurchasesAmount: number;
    purchasesCount: number;
    grossProfit: number;
    totalCostOfSoldItems: number;
    totalCustomerDebt: number;
    customersCount: number;
    totalSalesRemaining: number;
  };
  topProducts?: Array<{
    code: string;
    name: string;
    quantity: number;
    totalRevenue: number;
    profit: number;
  }>;
  salesInvoices?: Array<{
    id: string;
    date: string;
    time: string;
    customerName: string;
    branchName: string;
    area: string;
    itemsCount: number;
    total: number;
    paid: number;
    remaining: number;
    status: string;
  }>;
  purchases?: Array<{
    id: string;
    date: string;
    supplierName: string;
    branchName: string;
    itemsSummary: string;
    total: number;
    isPending: boolean;
    status: string;
  }>;
  customers?: Array<{
    code: string;
    name: string;
    branchName: string;
    area: string;
    phone: string;
    totalPurchased: number;
    invoiceCount: number;
    balance: number;
    lastDate: string;
  }>;
}

export function getGeneralReportHtml(options: GeneralReportPrintOptions, companyLogo?: string): string {
  const { title, reportType, branchLabel, areaLabel, dateLabel, kpis } = options;
  const printDateStr = `${new Date().toLocaleDateString('ar-EG')} - ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`;

  return `
    <div style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: 880px; padding: 18px; background: #fff; color: #000; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>${getInvoicePrintStyle()}</style>

      <div class="header">
        <div class="company-info">
          <h1>بورصة النجار</h1>
          <p>لتجارة البيض وتوزيعه</p>
        </div>
        <div class="logo-box">
          <img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 70px; max-width: 190px; object-fit: contain;" onerror="this.style.display='none'"/>
        </div>
        <div class="statement-title">
          <h2>${title}</h2>
        </div>
      </div>

      <div class="info-bar">
        <div class="info-item"><span class="info-label">الفترة المحددة</span><span class="info-value" style="color: #0369a1;">${dateLabel}</span></div>
        <div class="info-item"><span class="info-label">الإدارة / الفرع</span><span class="info-value">${branchLabel}</span></div>
        <div class="info-item"><span class="info-label">المنطقة الجغرافية</span><span class="info-value">${areaLabel}</span></div>
        <div class="info-item"><span class="info-label">تاريخ الاستخراج</span><span class="info-value" style="font-size: 13px;">${printDateStr}</span></div>
      </div>

      <!-- KPI Summary Cards -->
      <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px;">
        <div style="border: 2px solid #000; border-radius: 6px; padding: 6px 10px; background: #f8fafc;">
          <div style="font-size: 11px; font-weight: 800; color: #475569;">إجمالي المبيعات المفلترة</div>
          <div style="font-size: 17px; font-weight: 900; color: #1e3a8a; font-family: monospace; direction: ltr; margin: 2px 0;">${kpis.totalSalesAmount.toLocaleString()} ج.م</div>
          <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 800; border-top: 1px dashed #cbd5e1; padding-top: 3px; margin-top: 3px;">
            <span>الفواتير: ${kpis.invoicesCount}</span>
            <span>المحصل: ${kpis.totalSalesPaid.toLocaleString()}</span>
          </div>
        </div>

        <div style="border: 2px solid #000; border-radius: 6px; padding: 6px 10px; background: #f8fafc;">
          <div style="font-size: 11px; font-weight: 800; color: #475569;">إجمالي المشتريات (الوارد)</div>
          <div style="font-size: 17px; font-weight: 900; color: #3730a3; font-family: monospace; direction: ltr; margin: 2px 0;">${kpis.totalPurchasesAmount.toLocaleString()} ج.م</div>
          <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 800; border-top: 1px dashed #cbd5e1; padding-top: 3px; margin-top: 3px;">
            <span>الفواتير: ${kpis.purchasesCount}</span>
            <span>الفرع: ${branchLabel}</span>
          </div>
        </div>

        <div style="border: 2px solid #000; border-radius: 6px; padding: 6px 10px; background: #f8fafc;">
          <div style="font-size: 11px; font-weight: 800; color: #475569;">صافي الأرباح التقديري</div>
          <div style="font-size: 17px; font-weight: 900; color: #065f46; font-family: monospace; direction: ltr; margin: 2px 0;">${kpis.grossProfit.toLocaleString()} ج.م</div>
          <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 800; border-top: 1px dashed #cbd5e1; padding-top: 3px; margin-top: 3px;">
            <span>التكلفة: ${kpis.totalCostOfSoldItems.toLocaleString()}</span>
            <span>الهامش: ${kpis.totalSalesAmount > 0 ? ((kpis.grossProfit / kpis.totalSalesAmount) * 100).toFixed(1) : 0}%</span>
          </div>
        </div>

        <div style="border: 2px solid #000; border-radius: 6px; padding: 6px 10px; background: #f8fafc;">
          <div style="font-size: 11px; font-weight: 800; color: #475569;">مديونيات العملاء (في النطاق)</div>
          <div style="font-size: 17px; font-weight: 900; color: #92400e; font-family: monospace; direction: ltr; margin: 2px 0;">${kpis.totalCustomerDebt.toLocaleString()} ج.م</div>
          <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 800; border-top: 1px dashed #cbd5e1; padding-top: 3px; margin-top: 3px;">
            <span>العملاء: ${kpis.customersCount}</span>
            <span>الآجل: ${kpis.totalSalesRemaining.toLocaleString()}</span>
          </div>
        </div>
      </div>

      ${reportType === 'SALES' ? `
        ${options.topProducts && options.topProducts.length > 0 ? `
          <div style="margin-bottom: 12px;">
            <div style="font-size: 13px; font-weight: 900; border-bottom: 2px solid #000; padding-bottom: 4px; margin-bottom: 6px; color: #1e3a8a;">
              ⭐ الأصناف الأكثر مبيعاً وتحقيقاً للإيراد (${options.topProducts.length} صنف)
            </div>
            <table>
              <colgroup>
                <col style="width: 6%;">
                <col style="width: 12%;">
                <col style="width: 38%;">
                <col style="width: 14%;">
                <col style="width: 15%;">
                <col style="width: 15%;">
              </colgroup>
              <thead>
                <tr>
                  <th><div class="cell-content">م</div></th>
                  <th><div class="cell-content">الكود</div></th>
                  <th><div class="cell-content">اسم الصنف</div></th>
                  <th><div class="cell-content">الكمية المباعة</div></th>
                  <th><div class="cell-content">إجمالي الإيراد</div></th>
                  <th><div class="cell-content">الربح التقديري</div></th>
                </tr>
              </thead>
              <tbody>
                ${options.topProducts.map((p, idx) => `
                  <tr>
                    <td><div class="cell-content">${idx + 1}</div></td>
                    <td style="font-weight: 800;"><div class="cell-content">${p.code}</div></td>
                    <td style="font-weight: 900; text-align: right !important; padding-right: 8px !important;"><div class="cell-content" style="text-align: right;">${p.name}</div></td>
                    <td dir="ltr" style="font-weight: 900;"><div class="cell-content">${p.quantity.toLocaleString()}</div></td>
                    <td dir="ltr" style="font-weight: 900; color: #065f46;"><div class="cell-content">${p.totalRevenue.toLocaleString()} ج.م</div></td>
                    <td dir="ltr" style="font-weight: 900; color: #1e3a8a;"><div class="cell-content">${p.profit.toLocaleString()} ج.م</div></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}

        <div style="font-size: 13px; font-weight: 900; border-bottom: 2px solid #000; padding-bottom: 4px; margin-bottom: 6px; margin-top: 10px;">
          📋 بيان فواتير المبيعات (${options.salesInvoices?.length || 0} فاتورة)
        </div>
        <table>
          <colgroup>
            <col style="width: 4%;">
            <col style="width: 9%;">
            <col style="width: 14%;">
            <col style="width: 21%;">
            <col style="width: 8%;">
            <col style="width: 10%;">
            <col style="width: 6%;">
            <col style="width: 10%;">
            <col style="width: 9%;">
            <col style="width: 9%;">
          </colgroup>
          <thead>
            <tr>
              <th><div class="cell-content">م</div></th>
              <th><div class="cell-content"># الفاتورة</div></th>
              <th><div class="cell-content">التاريخ</div></th>
              <th><div class="cell-content">العميل</div></th>
              <th><div class="cell-content">الإدارة</div></th>
              <th><div class="cell-content">المنطقة</div></th>
              <th><div class="cell-content">أصناف</div></th>
              <th><div class="cell-content">الإجمالي</div></th>
              <th><div class="cell-content">المدفوع</div></th>
              <th><div class="cell-content">المتبقي</div></th>
            </tr>
          </thead>
          <tbody>
            ${(options.salesInvoices || []).map((inv, idx) => `
              <tr>
                <td><div class="cell-content">${idx + 1}</div></td>
                <td style="font-weight: 900; font-family: monospace;"><div class="cell-content">${inv.id}</div></td>
                <td dir="ltr" style="font-size: 11px;"><div class="cell-content">${inv.date}</div></td>
                <td style="font-weight: 900; text-align: right !important; padding-right: 6px !important;"><div class="cell-content" style="text-align: right;">${inv.customerName}</div></td>
                <td><div class="cell-content">${inv.branchName}</div></td>
                <td><div class="cell-content">${inv.area}</div></td>
                <td><div class="cell-content">${inv.itemsCount}</div></td>
                <td dir="ltr" style="font-weight: 900;"><div class="cell-content">${inv.total.toLocaleString()}</div></td>
                <td dir="ltr" style="color: #065f46; font-weight: 800;"><div class="cell-content">${inv.paid.toLocaleString()}</div></td>
                <td dir="ltr" style="color: ${inv.remaining > 0 ? '#b91c1c' : '#475569'}; font-weight: 900;"><div class="cell-content">${inv.remaining.toLocaleString()}</div></td>
              </tr>
            `).join('')}
            ${(!options.salesInvoices || options.salesInvoices.length === 0) ? `
              <tr><td colspan="10" style="padding: 16px !important; color: #64748b;">لا توجد فواتير مبيعات في الفترة والفلاتر المحددة</td></tr>
            ` : ''}
          </tbody>
        </table>
      ` : reportType === 'PURCHASES' ? `
        <div style="font-size: 13px; font-weight: 900; border-bottom: 2px solid #000; padding-bottom: 4px; margin-bottom: 6px;">
          📦 بيان فواتير المشتريات والتوريد (${options.purchases?.length || 0} فاتورة)
        </div>
        <table>
          <colgroup>
            <col style="width: 5%;">
            <col style="width: 11%;">
            <col style="width: 12%;">
            <col style="width: 24%;">
            <col style="width: 12%;">
            <col style="width: 21%;">
            <col style="width: 15%;">
          </colgroup>
          <thead>
            <tr>
              <th><div class="cell-content">م</div></th>
              <th><div class="cell-content"># الفاتورة</div></th>
              <th><div class="cell-content">التاريخ</div></th>
              <th><div class="cell-content">اسم المورد</div></th>
              <th><div class="cell-content">المخزن المستلم</div></th>
              <th><div class="cell-content">بيان الأصناف الموردة</div></th>
              <th><div class="cell-content">إجمالي الفاتورة</div></th>
            </tr>
          </thead>
          <tbody>
            ${(options.purchases || []).map((p, idx) => `
              <tr>
                <td><div class="cell-content">${idx + 1}</div></td>
                <td style="font-weight: 900; font-family: monospace;"><div class="cell-content">${p.id}</div></td>
                <td dir="ltr" style="font-size: 11px;"><div class="cell-content">${p.date}</div></td>
                <td style="font-weight: 900; text-align: right !important; padding-right: 6px !important;"><div class="cell-content" style="text-align: right;">${p.supplierName}</div></td>
                <td><div class="cell-content">${p.branchName}</div></td>
                <td style="font-size: 11px; text-align: right !important; padding-right: 6px !important;"><div class="cell-content" style="text-align: right;">${p.itemsSummary}</div></td>
                <td dir="ltr" style="font-weight: 900;"><div class="cell-content">${p.isPending ? 'معلق السعر' : `${p.total.toLocaleString()} ج.م`}</div></td>
              </tr>
            `).join('')}
            ${(!options.purchases || options.purchases.length === 0) ? `
              <tr><td colspan="7" style="padding: 16px !important; color: #64748b;">لا توجد فواتير مشتريات في الفترة والفلاتر المحددة</td></tr>
            ` : ''}
          </tbody>
        </table>
      ` : `
        <div style="font-size: 13px; font-weight: 900; border-bottom: 2px solid #000; padding-bottom: 4px; margin-bottom: 6px;">
          👥 بيان العملاء والمديونيات (${options.customers?.length || 0} عميل)
        </div>
        <table>
          <colgroup>
            <col style="width: 4%;">
            <col style="width: 9%;">
            <col style="width: 22%;">
            <col style="width: 9%;">
            <col style="width: 12%;">
            <col style="width: 12%;">
            <col style="width: 12%;">
            <col style="width: 8%;">
            <col style="width: 12%;">
          </colgroup>
          <thead>
            <tr>
              <th><div class="cell-content">م</div></th>
              <th><div class="cell-content">الكود</div></th>
              <th><div class="cell-content">اسم العميل</div></th>
              <th><div class="cell-content">الإدارة</div></th>
              <th><div class="cell-content">المنطقة</div></th>
              <th><div class="cell-content">الهاتف</div></th>
              <th><div class="cell-content">المسحوبات</div></th>
              <th><div class="cell-content">فواتير</div></th>
              <th><div class="cell-content">الرصيد / المديونية</div></th>
            </tr>
          </thead>
          <tbody>
            ${(options.customers || []).map((c, idx) => `
              <tr>
                <td><div class="cell-content">${idx + 1}</div></td>
                <td style="font-weight: 800; font-family: monospace;"><div class="cell-content">${c.code}</div></td>
                <td style="font-weight: 900; text-align: right !important; padding-right: 6px !important;"><div class="cell-content" style="text-align: right;">${c.name}</div></td>
                <td><div class="cell-content">${c.branchName}</div></td>
                <td><div class="cell-content">${c.area}</div></td>
                <td dir="ltr" style="font-size: 11px;"><div class="cell-content">${c.phone || '-'}</div></td>
                <td dir="ltr" style="font-weight: 800;"><div class="cell-content">${c.totalPurchased.toLocaleString()}</div></td>
                <td><div class="cell-content">${c.invoiceCount}</div></td>
                <td dir="ltr" style="font-weight: 900; color: ${c.balance < 0 ? '#b91c1c' : c.balance > 0 ? '#065f46' : '#475569'};"><div class="cell-content">${c.balance.toLocaleString()} ج.م</div></td>
              </tr>
            `).join('')}
            ${(!options.customers || options.customers.length === 0) ? `
              <tr><td colspan="9" style="padding: 16px !important; color: #64748b;">لا يوجد عملاء مطابقين للفلاتر المحددة</td></tr>
            ` : ''}
          </tbody>
        </table>
      `}

      <div class="signatures" style="margin-top: 25px;">
        <div class="sig-box"><strong>توقيع المستخرج / المسؤول</strong><div class="sig-line"></div></div>
        <div class="sig-box"><strong>توقيع إدارة البورصة</strong><div class="sig-line"></div></div>
      </div>

      <div class="footer-bar" style="margin-top: 15px;">
        للمبيعات والاستفسارات: 01280808532 - 01274688088 - 01000285428
      </div>
    </div>
  `;
}
// ================= كشف جرد الكاش (الدرج) — طباعة / PDF / واتساب =================
export interface CashDrawerPrintOptions {
  title: string;
  accountLabel: string;
  branchLabel: string;
  dayLabel: string;
  windowLabel: string;
  summary?: Array<{ label: string; value: number; sign?: boolean }>;
  expectedLabel?: string;
  expected?: number;
  summaryNote?: string;
  filterNote?: string;
  rows: Array<{ time: string; type: string; party: string; invoice: string; desc: string; credit: number; debit: number }>;
  byType: Array<{ label: string; count: number; inc: number; out: number }>;
  totalIn: number;
  totalOut: number;
}

// ترقيم الصفحات بالوزن: الصف العادي = 1، والصف اللي بيانه طويل = أكتر. الصفحة الأولى بتتخصم منها مساحة الملخص، وآخر صفحة بتحجز مساحة للإجماليات.
const CD_PAGE_UNITS = 38;
const CD_TOTALS_UNITS = 7;
const cdRowWeight = (r: { desc?: string; party?: string }) => 1 + ((r.desc || '').length > 55 ? 0.8 : 0) + ((r.party || '').length > 28 ? 0.4 : 0);

export function splitCashDrawerPages(rows: Array<{ desc?: string; party?: string }>, summaryLines = 0): Array<{ from: number; to: number }> {
  const pages: Array<{ from: number; to: number }> = [];
  const budgetOf = (idx: number) => CD_PAGE_UNITS - (idx === 0 ? (summaryLines > 0 ? 4 + summaryLines * 1.1 : 0) : 0);
  let from = 0, used = 0, pageIdx = 0;
  for (let k = 0; k < rows.length; k++) {
    const w = cdRowWeight(rows[k]);
    if (used + w > budgetOf(pageIdx) && k > from) { pages.push({ from, to: k }); from = k; used = 0; pageIdx++; }
    used += w;
  }
  pages.push({ from, to: rows.length });
  // آخر صفحة لازم يبقى فيها مكان للإجماليات
  const lastBudget = budgetOf(pages.length - 1) - CD_TOTALS_UNITS;
  for (;;) {
    const last = pages[pages.length - 1];
    let u = 0; for (let k = last.from; k < last.to; k++) u += cdRowWeight(rows[k]);
    if (u <= lastBudget || last.to - last.from <= 1) break;
    // انقل الصفوف الزيادة لصفحة جديدة
    let acc = 0, cut = last.to;
    while (cut > last.from + 1 && u - acc > lastBudget) { cut--; acc += cdRowWeight(rows[cut]); }
    pages[pages.length - 1] = { from: last.from, to: cut };
    pages.push({ from: cut, to: last.to });
    break;
  }
  return pages;
}

const cdEsc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cdN = (n: number) => Math.round(n || 0).toLocaleString('en-US');

/** page = undefined → كل الصفوف في مستند واحد (للطباعة). page = {from,to,index,count} → صفحة واحدة (للـ PDF). */
export function getCashDrawerHtml(
  o: CashDrawerPrintOptions,
  companyLogo?: string,
  page?: { from: number; to: number; index: number; count: number }
): string {
  const printDateStr = `${new Date().toLocaleDateString('ar-EG')} - ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`;
  const from = page ? page.from : 0;
  const to = page ? page.to : o.rows.length;
  const isFirst = !page || page.index === 0;
  const isLast = !page || page.index === page.count - 1;
  const rowsHtml = o.rows.slice(from, to).map((r, i) => `
    <tr>
      <td class="cd-c">${from + i + 1}</td>
      <td class="cd-c cd-mono">${cdEsc(r.time)}</td>
      <td class="cd-c cd-b">${cdEsc(r.type)}</td>
      <td class="cd-r">${cdEsc(r.party || '-')}</td>
      <td class="cd-c cd-mono">${cdEsc(r.invoice || '-')}</td>
      <td class="cd-r cd-small">${cdEsc(r.desc || '-')}</td>
      <td class="cd-c cd-mono cd-in">${r.credit ? cdN(r.credit) : '-'}</td>
      <td class="cd-c cd-mono cd-out">${r.debit ? cdN(r.debit) : '-'}</td>
    </tr>`).join('');

  const summaryHtml = isFirst && o.summary && o.summary.length ? `
    <div class="cd-sum">
      ${o.summary.map(s => `<div class="cd-sum-row"><span>${cdEsc(s.label)}</span><span class="cd-mono ${s.sign ? (s.value >= 0 ? 'cd-in' : 'cd-out') : ''}" dir="ltr">${s.sign && s.value > 0 ? '+' : ''}${cdN(s.value)}</span></div>`).join('')}
      ${typeof o.expected === 'number' ? `<div class="cd-sum-row cd-sum-total"><span>${cdEsc(o.expectedLabel || 'المفروض في الدرج')}</span><span class="cd-mono" dir="ltr">${cdN(o.expected)}</span></div>` : ''}
      ${o.summaryNote ? `<div class="cd-note">${cdEsc(o.summaryNote)}</div>` : ''}
    </div>` : '';

  const totalsHtml = isLast ? `
    <div class="cd-types">
      ${o.byType.map(t => `<div class="cd-type"><b>${cdEsc(t.label)}</b> <span>(${t.count})</span>${t.inc > 0 ? ` <span class="cd-mono cd-in" dir="ltr">+${cdN(t.inc)}</span>` : ''}${t.out > 0 ? ` <span class="cd-mono cd-out" dir="ltr">-${cdN(t.out)}</span>` : ''}</div>`).join('')}
    </div>
    <div class="cd-total">
      <div><span>إجمالي الوارد</span><b class="cd-mono cd-in" dir="ltr">${cdN(o.totalIn)}</b></div>
      <div><span>إجمالي الصادر</span><b class="cd-mono cd-out" dir="ltr">${cdN(o.totalOut)}</b></div>
      <div class="cd-total-net"><span>الصافي (${o.rows.length} حركة)</span><b class="cd-mono" dir="ltr">${cdN(o.totalIn - o.totalOut)}</b></div>
    </div>
    ${typeof o.expected === 'number' ? `<div class="cd-expected"><span>${cdEsc(o.expectedLabel || 'المفروض في الدرج')}</span><b class="cd-mono" dir="ltr">${cdN(o.expected)} ج.م</b></div>` : ''}` : '';

  return `
    <div class="cd" style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: ${page ? '880px' : '100%; max-width: 880px'}; padding: 18px; background: #fff; color: #000; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>
        ${getInvoicePrintStyle()}
        .cd table.cd-t { table-layout: auto; margin-top: 6px; margin-bottom: 10px; border: 2px solid #000; width: 100%; border-collapse: collapse; }
        .cd table.cd-t thead tr { height: auto !important; }
        .cd table.cd-t tbody tr { height: auto !important; page-break-inside: avoid; }
        .cd table.cd-t thead { display: table-header-group; }
        .cd table.cd-t th { height: auto !important; padding: 5px 4px !important; font-size: 12px; background: #e2e8f0; border: 1.5px solid #000; white-space: nowrap; }
        .cd table.cd-t td { height: auto !important; padding: 4px 5px !important; font-size: 12px; font-weight: 700; border: 1px solid #333; white-space: normal !important; overflow: visible !important; line-height: 1.35; }
        .cd .cd-c { text-align: center !important; }
        .cd .cd-r { text-align: right !important; }
        .cd .cd-b { font-weight: 900; }
        .cd .cd-small { font-size: 11px !important; color: #333; }
        .cd .cd-mono { font-family: 'Courier New', monospace; font-weight: 900; }
        .cd .cd-in { color: #047857; }
        .cd .cd-out { color: #b91c1c; }
        .cd .cd-sum { border: 2px solid #000; border-radius: 8px; padding: 6px 14px; margin-bottom: 8px; background: #f8fafc; }
        .cd .cd-sum-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: 14px; font-weight: 800; border-bottom: 1px dashed #cbd5e1; }
        .cd .cd-sum-total { font-size: 18px; font-weight: 900; border-top: 2px solid #000; border-bottom: none; margin-top: 4px; padding-top: 6px; }
        .cd .cd-note { font-size: 11px; color: #475569; font-weight: 700; margin-top: 4px; }
        .cd .cd-types { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
        .cd .cd-type { border: 1.5px solid #000; border-radius: 6px; padding: 3px 9px; font-size: 12px; font-weight: 800; background: #f8fafc; }
        .cd .cd-total { display: flex; gap: 10px; }
        .cd .cd-total > div { flex: 1; border: 2px solid #000; border-radius: 8px; padding: 6px 12px; display: flex; justify-content: space-between; align-items: center; font-size: 14px; font-weight: 900; }
        .cd .cd-total-net { background: #ecfdf5; font-size: 17px !important; }
        .cd .cd-expected { margin-top: 10px; border: 3px solid #000; border-radius: 10px; background: #fef9c3; padding: 8px 18px; display: flex; justify-content: space-between; align-items: center; font-size: 20px; font-weight: 900; }
        .cd .cd-expected b { font-size: 26px; }
        ${page ? `
        /* تعويض نزول النص في الـ PDF (html2canvas) عشان يتسنتر جوه الخانات */
        .cd table.cd-t td { padding: 1px 5px 7px !important; }
        .cd table.cd-t th { padding: 2px 4px 8px !important; }
        .cd .cd-type { padding: 1px 9px 7px !important; }
        .cd .cd-total > div { padding: 3px 12px 9px !important; }
        .cd .cd-sum-row { padding: 2px 0 6px !important; }
        .cd .cd-expected { padding: 4px 18px 14px !important; }` : ''}
        .cd .cd-foot { text-align: center; font-size: 10px; color: #64748b; font-weight: 700; margin-top: 8px; }
      </style>

      <div class="header">
        <div class="company-info">
          <h1>بورصة النجار</h1>
          <p>لتجارة البيض وتوزيعه</p>
        </div>
        <div class="logo-box">
          <img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 70px; max-width: 190px; object-fit: contain;" onerror="this.style.display='none'"/>
        </div>
        <div class="statement-title"><h2>${cdEsc(o.title)}</h2></div>
      </div>

      <div class="info-bar">
        <div class="info-item"><span class="info-label">الحساب</span><span class="info-value">${cdEsc(o.accountLabel)}</span></div>
        <div class="info-item"><span class="info-label">الفرع</span><span class="info-value">${cdEsc(o.branchLabel)}</span></div>
        <div class="info-item"><span class="info-label">يوم العمل</span><span class="info-value" style="color: #0369a1;">${cdEsc(o.dayLabel)}</span></div>
        <div class="info-item"><span class="info-label">تاريخ الاستخراج</span><span class="info-value" style="font-size: 13px;">${printDateStr}</span></div>
      </div>
      <div style="font-size: 11px; font-weight: 700; color: #475569; margin: -4px 0 8px;">${cdEsc(o.windowLabel)}${o.filterNote ? ` — ${cdEsc(o.filterNote)}` : ''}</div>

      ${summaryHtml}

      <table class="cd-t">
        <thead>
          <tr><th>م</th><th>الوقت</th><th>النوع</th><th>العميل / الطرف</th><th>رقم الفاتورة</th><th>البيان</th><th>وارد</th><th>صادر</th></tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="8" class="cd-c">مفيش حركات</td></tr>'}
        </tbody>
      </table>

      ${totalsHtml}
      <div class="cd-foot">${page ? `صفحة ${page.index + 1} من ${page.count} — ` : ''}بورصة النجار</div>
    </div>`;
}

// ===== كشف تسليم الموزع (عهدة الموزعين) =====
export interface RouteSettlementOptions {
  distributor: string;
  branchLabel: string;
  areaLabel?: string;
  dateLabel: string;
  statusLabel: string;
  plates: Array<{ name: string; out: number; ret: number; expected: number; entered: number; left: number }>;
  money: Array<{ label: string; value: number; tone?: 'good' | 'bad' | 'warn'; text?: string }>;
  rows: Array<{ time: string; customer: string; items: string; total: number; paid: number; method: string; owe: number; status: string; after?: string }>;
  totals: { total: number; paid: number; owe: number; count: number };
  note?: string;
  field?: RouteFieldTable;
}
export interface RouteFieldTable {
  cols: Array<{ key: string; name: string }>;
  rows: Array<{ customer: string; qty: Record<string, number>; before: number; cash: number; other: number; otherLabel?: string; after: number }>;
}

export function splitRoutePages(rows: Array<{ items?: string; customer?: string }>, headUnits: number): Array<{ from: number; to: number }> {
  const FIRST = Math.max(6, 40 - headUnits), OTHER = 40, RESERVE = 6;
  const w = (r: { items?: string; customer?: string }) => 1 + Math.floor(String(r.items || '').length / 46);
  const pages: Array<{ from: number; to: number }> = [];
  let i = 0; let first = true;
  while (i < rows.length || pages.length === 0) {
    const cap = first ? FIRST : OTHER; let used = 0; const from = i;
    while (i < rows.length && used + w(rows[i]) <= cap) { used += w(rows[i]); i++; }
    if (i === from && i < rows.length) i++;
    pages.push({ from, to: i }); first = false;
    if (i >= rows.length) break;
  }
  const last = pages[pages.length - 1];
  const lastUsed = rows.slice(last.from, last.to).reduce((a, r) => a + w(r), 0);
  const lastCap = pages.length === 1 ? FIRST : OTHER;
  if (lastUsed + RESERVE > lastCap && last.to > last.from) pages.push({ from: last.to, to: last.to });
  return pages;
}


const rfBal = (bal: number) => { const owed = -Math.round(bal || 0); if (owed > 0) return `<span class="cd-out">${owed.toLocaleString('en-US')}</span>`; if (owed < 0) return `<span class="cd-in">له ${(-owed).toLocaleString('en-US')}</span>`; return '<span class="cd-small">-</span>'; };
export function getRouteFieldTableHtml(f: RouteFieldTable, from = 0, to = f.rows.length, showFoot = true): string {
  const vis = f.rows.slice(from, to);
  if (!vis.length) return '';
  const hasOther = f.rows.some(r => r.other > 0);
  const colTot = (k: string) => f.rows.reduce((a, r) => a + (r.qty[k] || 0), 0);
  const sum = (fn: (r: RouteFieldTable['rows'][0]) => number) => f.rows.reduce((a, r) => a + fn(r), 0);
  const q = (n: number) => n ? `<b class="cd-mono">${n}</b>` : '';
  const m = (n: number) => n ? cdN(n) : '';
  return `
    <div class="rf-title">جدول العملاء (حسب الميدان)</div>
    <table class="cd-t rf-t">
      <thead><tr><th class="rf-cust">العميل</th>${f.cols.map(c => `<th class="rf-q">${cdEsc(c.name)}</th>`).join('')}<th>حساب قديم</th><th>مدفوع</th>${hasOther ? '<th>فودافون / تحويل</th>' : ''}<th>الباقي</th></tr></thead>
      <tbody>${vis.map((r, k) => { const i = from + k; return `<tr><td class="cd-r cd-b"><span class="rf-n">${i + 1}</span>${cdEsc(r.customer)}</td>${f.cols.map(c => `<td class="cd-c rf-qc">${q(r.qty[c.key] || 0)}</td>`).join('')}<td class="cd-c cd-mono">${rfBal(r.before)}</td><td class="cd-c cd-mono cd-in">${m(r.cash)}</td>${hasOther ? `<td class="cd-c cd-mono cd-in">${r.other ? cdN(r.other) + (r.otherLabel ? `<div class="cd-small">${cdEsc(r.otherLabel)}</div>` : '') : ''}</td>` : ''}<td class="cd-c cd-mono">${rfBal(r.after)}</td></tr>`; }).join('')}</tbody>
      ${showFoot ? `<tfoot><tr class="rf-foot"><td class="cd-r">الإجمالي (${f.rows.length} عميل)</td>${f.cols.map(c => `<td class="cd-c cd-mono">${colTot(c.key) || ''}</td>`).join('')}<td class="cd-c cd-mono">${cdN(Math.max(0, -sum(r => r.before)))}</td><td class="cd-c cd-mono cd-in">${cdN(sum(r => r.cash))}</td>${hasOther ? `<td class="cd-c cd-mono cd-in">${cdN(sum(r => r.other))}</td>` : ''}<td class="cd-c cd-mono cd-out">${cdN(Math.max(0, -sum(r => r.after)))}</td></tr></tfoot>` : ''}
    </table>`;
}

export function splitFieldPages(n: number): Array<{ from: number; to: number }> {
  const FIRST = 20, OTHER = 28, RESERVE = 11;
  const pages: Array<{ from: number; to: number }> = [];
  let i = 0; let first = true;
  while (i < n || pages.length === 0) {
    const cap = first ? FIRST : OTHER; const from = i; i = Math.min(n, i + cap);
    pages.push({ from, to: i }); first = false;
    if (i >= n) break;
  }
  const last = pages[pages.length - 1];
  const cap = pages.length === 1 ? FIRST : OTHER;
  if (last.to - last.from + RESERVE > cap && last.to > last.from) pages.push({ from: n, to: n });
  return pages;
}

export function getRouteSettlementHtml(
  o: RouteSettlementOptions,
  companyLogo?: string,
  page?: { from: number; to: number; index: number; count: number }
): string {
  const printDateStr = `${new Date().toLocaleDateString('ar-EG')} - ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`;
  const from = page ? page.from : 0;
  const to = page ? page.to : (o.field && o.field.rows.length ? o.field.rows.length : o.rows.length);
  const isFirst = !page || page.index === 0;
  const isLast = !page || page.index === page.count - 1;
  const toneCls = (t?: string) => t === 'good' ? 'rs-good' : t === 'bad' ? 'rs-bad' : t === 'warn' ? 'rs-warn' : '';
  const useField = !!(o.field && o.field.rows.length);
  const showBoxes = useField ? isLast : isFirst;
  const platesHtml = showBoxes ? `
    <table class="cd-t rs-t">
      <thead><tr><th>الصنف</th><th>خرج</th><th>رجع</th><th>المباع المفروض</th><th>اللي اتسجل</th><th>الباقي تسجيله</th></tr></thead>
      <tbody>${o.plates.map(p => `<tr><td class="cd-r cd-b">${cdEsc(p.name)}</td><td class="cd-c cd-mono">${p.out}</td><td class="cd-c cd-mono">${p.ret}</td><td class="cd-c cd-mono">${p.expected}</td><td class="cd-c cd-mono">${p.entered}</td><td class="cd-c cd-mono ${Math.abs(p.left) < 0.001 ? 'rs-good' : p.left > 0 ? 'rs-warn' : 'rs-bad'}">${Math.abs(p.left) < 0.001 ? '✓' : p.left > 0 ? 'باقي ' + p.left : 'زيادة ' + (-p.left)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="cd-sum">${o.money.map(m => `<div class="cd-sum-row"><span>${cdEsc(m.label)}</span><span class="cd-mono ${toneCls(m.tone)}" dir="ltr">${m.text ? cdEsc(m.text) : cdN(m.value)}</span></div>`).join('')}${o.note ? `<div class="cd-note">${cdEsc(o.note)}</div>` : ''}</div>` : '';
  const rowsHtml = o.rows.slice(from, to).map((r, i) => `
    <tr>
      <td class="cd-c">${from + i + 1}</td>
      <td class="cd-c cd-mono">${cdEsc(r.time)}</td>
      <td class="cd-r cd-b">${cdEsc(r.customer)}</td>
      <td class="cd-r cd-small">${cdEsc(r.items)}</td>
      <td class="cd-c cd-mono">${r.total ? cdN(r.total) : '-'}</td>
      <td class="cd-c cd-mono cd-in">${r.paid ? cdN(r.paid) : '-'}${r.method ? `<div class="cd-small">${cdEsc(r.method)}</div>` : ''}</td>
      <td class="cd-c cd-mono cd-out">${r.owe > 0.005 ? cdN(r.owe) : '-'}</td>
      <td class="cd-c cd-small">${cdEsc(r.status)}${r.after ? `<div>${cdEsc(r.after)}</div>` : ''}</td>
    </tr>`).join('');
  const totalsHtml = isLast ? `
    <div class="cd-total">
      <div><span>إجمالي الفواتير</span><b class="cd-mono" dir="ltr">${cdN(o.totals.total)}</b></div>
      <div><span>إجمالي المدفوع</span><b class="cd-mono cd-in" dir="ltr">${cdN(o.totals.paid)}</b></div>
      <div class="cd-total-net"><span>الآجل (${o.totals.count} عملية)</span><b class="cd-mono cd-out" dir="ltr">${cdN(o.totals.owe)}</b></div>
    </div>` : '';
  return `
    <div class="cd" style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: ${page ? '880px' : '100%; max-width: 880px'}; padding: 18px; background: #fff; color: #000; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>
        ${getInvoicePrintStyle()}
        .cd table.cd-t { table-layout: auto; margin-top: 6px; margin-bottom: 10px; border: 2px solid #000; width: 100%; border-collapse: collapse; }
        .cd table.cd-t thead tr { height: auto !important; }
        .cd table.cd-t tbody tr { height: auto !important; page-break-inside: avoid; }
        .cd table.cd-t thead { display: table-header-group; }
        .cd table.cd-t th { height: auto !important; padding: 5px 4px !important; font-size: 12px; background: #e2e8f0; border: 1.5px solid #000; white-space: nowrap; }
        .cd table.cd-t td { height: auto !important; padding: 4px 5px !important; font-size: 12px; font-weight: 700; border: 1px solid #333; white-space: normal !important; overflow: visible !important; line-height: 1.35; }
        .cd .cd-c { text-align: center !important; } .cd .cd-r { text-align: right !important; } .cd .cd-b { font-weight: 900; }
        .cd .cd-small { font-size: 11px !important; color: #333; }
        .cd .cd-mono { font-family: 'Courier New', monospace; font-weight: 900; }
        .cd .cd-in, .cd .rs-good { color: #047857; } .cd .cd-out, .cd .rs-bad { color: #b91c1c; } .cd .rs-warn { color: #b45309; }
        .cd .cd-sum { border: 2px solid #000; border-radius: 8px; padding: 6px 14px; margin-bottom: 8px; background: #f8fafc; }
        .cd .cd-sum-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: 14px; font-weight: 800; border-bottom: 1px dashed #cbd5e1; }
        .cd .cd-note { font-size: 11px; color: #475569; font-weight: 700; margin-top: 4px; }
        .cd .cd-total { display: flex; gap: 10px; margin-top: 6px; }
        .cd .cd-total > div { flex: 1; border: 2px solid #000; border-radius: 8px; padding: 6px 12px; display: flex; justify-content: space-between; align-items: center; font-size: 14px; font-weight: 900; }
        .cd .cd-total-net { background: #fef9c3; font-size: 16px !important; }
        ${page ? `
        .cd table.cd-t td { padding: 1px 5px 7px !important; }
        .cd table.cd-t th { padding: 2px 4px 8px !important; }
        .cd .cd-total > div { padding: 3px 12px 9px !important; }
        .cd .cd-sum-row { padding: 2px 0 6px !important; }` : ''}
        .cd .rf-title { font-size: 15px; font-weight: 900; margin: 10px 0 2px; }
        .cd table.rf-t th { font-size: 13px; }
        .cd table.rf-t th.rf-q { width: 84px; } .cd table.rf-t th.rf-cust { width: 190px; }
        .cd table.rf-t td { font-size: 16px; padding: 6px 6px !important; } .cd table.rf-t tbody tr:nth-child(even) { background: #f8fafc; }
        .cd table.rf-t td.rf-qc b { font-size: 18px; }
        .cd .rf-n { display: inline-block; width: 22px; color: #64748b; font-size: 11px; }
        .cd table.rf-t tfoot { display: table-row-group; }
        .cd table.rf-t thead { display: table-header-group; }
        .cd table.rf-t tr { page-break-inside: avoid; break-inside: avoid; }
        .cd table.rf-t tfoot td { background: #fef9c3; border-top: 2px solid #000; font-weight: 900; font-size: 16px; }
        .cd .cd-foot { text-align: center; font-size: 10px; color: #64748b; font-weight: 700; margin-top: 8px; }
      </style>
      <div class="header">
        <div class="company-info"><h1>بورصة النجار</h1><p>لتجارة البيض وتوزيعه</p></div>
        <div class="logo-box"><img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 70px; max-width: 190px; object-fit: contain;" onerror="this.style.display='none'"/></div>
        <div class="statement-title"><h2>كشف تسليم موزع</h2></div>
      </div>
      <div class="info-bar">
        <div class="info-item"><span class="info-label">الموزع</span><span class="info-value">${cdEsc(o.distributor)}</span></div>
        ${o.areaLabel ? `<div class="info-item"><span class="info-label">المنطقة</span><span class="info-value">${cdEsc(o.areaLabel)}</span></div>` : ''}
        <div class="info-item"><span class="info-label">الفرع</span><span class="info-value">${cdEsc(o.branchLabel)}</span></div>
        <div class="info-item"><span class="info-label">التاريخ</span><span class="info-value" style="color: #0369a1;">${cdEsc(o.dateLabel)}</span></div>
        <div class="info-item"><span class="info-label">الحالة</span><span class="info-value">${cdEsc(o.statusLabel)}</span></div>
      </div>
      ${useField ? getRouteFieldTableHtml(o.field!, from, to, to >= o.field!.rows.length) : ''}
      ${platesHtml}
      ${useField ? '' : `<table class="cd-t">
        <thead><tr><th>م</th><th>الوقت</th><th>العميل</th><th>الأصناف</th><th>الإجمالي</th><th>المدفوع</th><th>الآجل</th><th>الحالة</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="8" class="cd-c">مفيش فواتير</td></tr>'}</tbody>
      </table>`}
      ${totalsHtml}
      <div class="cd-foot">${page ? `صفحة ${page.index + 1} من ${page.count} — ` : ''}تاريخ الاستخراج ${printDateStr} — بورصة النجار</div>
    </div>`;
}

// ===== كشف حصر مبيعات الموزعين (عدد الأطباق + العمولة) =====
export interface DistSalesPrintOptions {
  periodLabel: string;
  branchLabel: string;
  basisLabel: string;
  countedLabel: string;
  rate: number;
  colLabels: string[];
  rows: { name: string; branch: string; cols: number[]; other: number; counted: number; commission: number; pending: number }[];
  totals: { cols: number[]; other: number; counted: number; commission: number };
}
export function splitDistSalesPages(n: number): { from: number; to: number }[] {
  const FIRST = 16, REST = 24, RESERVE = 3;
  const pages: { from: number; to: number }[] = [];
  let i = 0;
  while (i < n || pages.length === 0) {
    const cap = pages.length === 0 ? FIRST : REST;
    const to = Math.min(n, i + cap);
    pages.push({ from: i, to });
    i = to;
    if (i >= n) break;
  }
  const last = pages[pages.length - 1];
  const cap = pages.length === 1 ? FIRST : REST;
  if (last.to - last.from + RESERVE > cap && last.to > last.from) pages.push({ from: n, to: n });
  return pages;
}
export function getDistSalesReportHtml(
  o: DistSalesPrintOptions,
  companyLogo?: string,
  page?: { from: number; to: number; index: number; count: number }
): string {
  const printDateStr = `${new Date().toLocaleDateString('ar-EG')} - ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`;
  const from = page ? page.from : 0;
  const to = page ? page.to : o.rows.length;
  const isLast = !page || page.index === page.count - 1;
  const hasRate = o.rate > 0;
  const q = (v: number) => (v ? cdN(v) : '-');
  const f2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US');
  const rowsHtml = o.rows.slice(from, to).map((r, i) => `
    <tr>
      <td class="cd-c">${from + i + 1}</td>
      <td class="cd-r cd-b">${cdEsc(r.name)}<div class="cd-small">${cdEsc(r.branch)}${r.pending > 0 ? ` — لسه غير معتمد: ${cdN(r.pending)} طبق (مش محسوب)` : ''}</div></td>
      ${r.cols.map(v => `<td class="cd-c cd-mono">${q(v)}</td>`).join('')}
      <td class="cd-c cd-mono">${q(r.other)}</td>
      <td class="cd-c cd-mono cd-in">${cdN(r.counted)}</td>
      ${hasRate ? `<td class="cd-c cd-mono">${f2(r.commission)}</td>` : ''}
    </tr>`).join('');
  const footHtml = isLast ? `<tfoot><tr>
      <td class="cd-c" colspan="2">الإجمالي</td>
      ${o.totals.cols.map(v => `<td class="cd-c cd-mono">${q(v)}</td>`).join('')}
      <td class="cd-c cd-mono">${q(o.totals.other)}</td>
      <td class="cd-c cd-mono cd-in">${cdN(o.totals.counted)}</td>
      ${hasRate ? `<td class="cd-c cd-mono">${f2(o.totals.commission)}</td>` : ''}
    </tr></tfoot>` : '';
  return `
    <div class="cd" style="font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; direction: rtl; width: ${page ? '880px' : '100%; max-width: 880px'}; padding: 18px; background: #fff; color: #000; box-sizing: border-box; margin: 0 auto;">
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800;900&display=swap" rel="stylesheet">
      <style>
        ${getInvoicePrintStyle()}
        .cd table.cd-t { table-layout: auto; margin-top: 8px; margin-bottom: 10px; border: 2px solid #000; width: 100%; border-collapse: collapse; }
        .cd table.cd-t thead { display: table-header-group; }
        .cd table.cd-t tfoot { display: table-row-group; }
        .cd table.cd-t tr { page-break-inside: avoid; break-inside: avoid; height: auto !important; }
        .cd table.cd-t th { height: auto !important; padding: 5px 4px !important; font-size: 12px; background: #e2e8f0; border: 1.5px solid #000; white-space: nowrap; }
        .cd table.cd-t td { height: auto !important; padding: 5px 5px !important; font-size: 14px; font-weight: 800; border: 1px solid #333; white-space: normal !important; overflow: visible !important; line-height: 1.35; }
        .cd table.cd-t tbody tr:nth-child(even) { background: #f8fafc; }
        .cd table.cd-t tfoot td { background: #fef9c3; border-top: 2px solid #000; font-weight: 900; font-size: 15px; }
        .cd .cd-c { text-align: center !important; } .cd .cd-r { text-align: right !important; } .cd .cd-b { font-weight: 900; }
        .cd .cd-small { font-size: 10px !important; color: #555; font-weight: 700; }
        .cd .cd-mono { font-family: 'Courier New', monospace; font-weight: 900; }
        .cd .cd-in { color: #047857; }
        .cd .cd-note { font-size: 11px; color: #475569; font-weight: 700; margin-top: 4px; }
        .cd .cd-foot { text-align: center; font-size: 10px; color: #64748b; font-weight: 700; margin-top: 8px; }
        ${page ? `
        .cd table.cd-t td { padding: 2px 5px 8px !important; }
        .cd table.cd-t th { padding: 2px 4px 8px !important; }` : ''}
      </style>
      <div class="header">
        <div class="company-info"><h1>بورصة النجار</h1><p>لتجارة البيض وتوزيعه</p></div>
        <div class="logo-box"><img src="${companyLogo || '/logo.png'}" alt="Logo" style="max-height: 70px; max-width: 190px; object-fit: contain;" onerror="this.style.display='none'"/></div>
        <div class="statement-title"><h2>كشف حصر مبيعات الموزعين</h2></div>
      </div>
      <div class="info-bar">
        <div class="info-item"><span class="info-label">الفترة</span><span class="info-value" style="color: #0369a1;">${cdEsc(o.periodLabel)}</span></div>
        <div class="info-item"><span class="info-label">الفرع</span><span class="info-value">${cdEsc(o.branchLabel)}</span></div>
        <div class="info-item"><span class="info-label">المحسوب</span><span class="info-value">${cdEsc(o.basisLabel)}</span></div>
        ${hasRate ? `<div class="info-item"><span class="info-label">عمولة الطبق</span><span class="info-value">${f2(o.rate)} ج</span></div>` : ''}
      </div>
      <table class="cd-t">
        <thead><tr><th>م</th><th>الموزع</th>${o.colLabels.map(l => `<th>${cdEsc(l)}</th>`).join('')}<th>أخرى</th><th>أطباق محسوبة</th>${hasRate ? '<th>العمولة (ج)</th>' : ''}</tr></thead>
        <tbody>${rowsHtml || `<tr><td colspan="${o.colLabels.length + (hasRate ? 5 : 4)}" class="cd-c">مفيش مبيعات في الفترة دي</td></tr>`}</tbody>
        ${footHtml}
      </table>
      ${isLast ? `<div class="cd-note">الأطباق المحسوبة: ${cdEsc(o.countedLabel)}. الأطباق من فواتير العهدة بدون الإكرامية (كود 116).</div>` : ''}
      <div class="cd-foot">${page ? `صفحة ${page.index + 1} من ${page.count} — ` : ''}تاريخ الاستخراج ${printDateStr} — بورصة النجار</div>
    </div>`;
}

// ===== ملخص الخزنة: أرصدة كل الخزن × كل الحسابات (تصميم جديد بلوجو الشركة) =====
export interface TreasurySummaryOptions {
  stamp: string;
  partial?: boolean; // المستخدم شايف بعض الخزن بس
  methods: Array<{ id: string; name: string }>;
  boxes: Array<{ key: string; name: string; vals: number[]; total: number }>;
  colTotals: number[];
  grand: number;
  cash: number;
  other: number;
}
export function getTreasurySummaryHtml(o: TreasurySummaryOptions, companyLogo?: string): string {
  const n = (v: number) => { const r = Math.round((v || 0) * 100) / 100; return r === 0 ? '0' : Math.abs(r).toLocaleString('en-US'); };
  const cellH = (v: number, bold = false, extra = '') => {
    const r = Math.round((v || 0) * 100) / 100;
    if (r === 0) return `<td class="${extra} ts-z">${extra ? '0' : '—'}</td>`;
    return `<td class="${extra} ${r < 0 ? 'ts-neg' : ''}${bold ? ' ts-b' : ''}" dir="ltr">${r < 0 ? '(' + n(r) + ')' : n(r)}</td>`;
  };
  const dot: Record<string, string> = { MAIN: '#0369a1', MG: '#0891b2', WS: '#0d9488', NOZHA: '#7c3aed' };
  return `
  <div class="ts" style="font-family:'Cairo','Segoe UI',Tahoma,sans-serif;direction:rtl;width:100%;max-width:1040px;margin:0 auto;padding:18px 20px;background:#fff;color:#0f172a;box-sizing:border-box;">
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@500;600;700;800;900&display=swap" rel="stylesheet">
    <style>
      @page { size: A4 landscape; margin: 8mm; }
      .ts, .ts * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { margin: 0; background: #fff; }
      .ts-head { display:flex; align-items:center; gap:16px; padding:14px 18px; border-radius:14px; background:linear-gradient(135deg,#0c4a6e 0%,#075985 60%,#0369a1 100%); color:#fff; }
      .ts-logo { width:78px; height:78px; border-radius:14px; background:#fff; display:flex; align-items:center; justify-content:center; padding:6px; flex:none; }
      .ts-logo img { max-width:100%; max-height:100%; object-fit:contain; }
      .ts-co h1 { margin:0; font-size:26px; font-weight:900; line-height:1.25; }
      .ts-co p { margin:2px 0 0; font-size:13px; font-weight:600; color:#bae6fd; }
      .ts-title { margin-right:auto; text-align:left; }
      .ts-title b { display:inline-block; background:#f59e0b; color:#1c1917; font-size:18px; font-weight:900; padding:6px 18px; border-radius:999px; }
      .ts-title div { margin-top:6px; font-size:12px; font-weight:600; color:#e0f2fe; }
      .ts-note { margin:8px 2px 0; font-size:11px; font-weight:700; color:#b45309; }
      table.ts-t { width:100%; border-collapse:separate; border-spacing:0; margin-top:14px; border:1.5px solid #0c4a6e; border-radius:12px; overflow:hidden; }
      .ts-t th { background:#0c4a6e; color:#fff; font-size:12.5px; font-weight:800; padding:9px 6px 11px; text-align:center; border-left:1px solid rgba(255,255,255,.18); white-space:nowrap; }
      .ts-t th.ts-tot { background:#f59e0b; color:#1c1917; }
      .ts-t td { padding:8px 6px 10px; text-align:center; font-size:14px; font-weight:700; border-top:1px solid #e2e8f0; border-left:1px solid #eef2f7; font-variant-numeric:tabular-nums; }
      .ts-t tbody tr:nth-child(even) td { background:#f8fafc; }
      .ts-t td.ts-name { text-align:right; font-weight:900; font-size:14px; padding-right:12px; white-space:nowrap; background:#f1f5f9 !important; }
      .ts-t td.ts-name i { display:inline-block; width:10px; height:10px; border-radius:50%; margin-left:8px; vertical-align:middle; }
      .ts-t td.ts-rt { background:#fef3c7 !important; font-weight:900; font-size:15px; }
      .ts-t td.ts-z { color:#cbd5e1; font-weight:600; }
      .ts-t td.ts-neg { color:#b91c1c; }
      .ts-t tfoot td { background:#e0f2fe; border-top:2.5px solid #0c4a6e; font-weight:900; font-size:15px; }
      .ts-t tfoot td.ts-name { background:#bae6fd !important; }
      .ts-t tfoot td.ts-rt { background:#fde68a !important; font-size:17px; }
      .ts-cards { display:flex; gap:12px; margin-top:16px; }
      .ts-card { flex:1; border-radius:12px; padding:10px 14px 12px; background:#f8fafc; border:1px solid #e2e8f0; border-top:5px solid var(--c); text-align:center; }
      .ts-card span { display:block; font-size:12.5px; font-weight:800; color:#475569; }
      .ts-card b { display:block; font-size:24px; font-weight:900; color:var(--c); margin-top:2px; font-variant-numeric:tabular-nums; }
      .ts-card small { font-size:12px; font-weight:700; color:#64748b; }
      .ts-foot { margin-top:14px; text-align:center; font-size:10.5px; color:#94a3b8; font-weight:700; }
    </style>
    <div class="ts-head">
      <div class="ts-logo"><img src="${companyLogo || '/logo.png'}" alt="" onerror="this.style.display='none'"/></div>
      <div class="ts-co"><h1>بورصة النجار</h1><p>لتجارة البيض وتوزيعه</p></div>
      <div class="ts-title"><b>ملخص الخزنة</b><div>${cdEsc(o.stamp)}</div></div>
    </div>
    ${o.partial ? '<div class="ts-note">الملخص ده بيشمل الخزن المسموح لك تشوفها بس.</div>' : ''}
    <table class="ts-t">
      <thead><tr><th style="text-align:right;padding-right:12px">الخزنة</th>${o.methods.map(m => `<th>${cdEsc(m.name)}</th>`).join('')}<th class="ts-tot">الإجمالي</th></tr></thead>
      <tbody>${o.boxes.map(b => `<tr><td class="ts-name"><i style="background:${dot[b.key] || '#64748b'}"></i>${cdEsc(b.name)}</td>${b.vals.map(v => cellH(v)).join('')}${cellH(b.total, true, 'ts-rt')}</tr>`).join('')}</tbody>
      <tfoot><tr><td class="ts-name">الإجمالي</td>${o.colTotals.map(v => cellH(v, true)).join('')}${cellH(o.grand, true, 'ts-rt')}</tr></tfoot>
    </table>
    <div class="ts-cards">
      <div class="ts-card" style="--c:#047857"><span>إجمالي الكاش</span><b dir="ltr">${n(o.cash)}</b><small>جنيه</small></div>
      <div class="ts-card" style="--c:#0369a1"><span>إجمالي البنوك والمحافظ</span><b dir="ltr">${n(o.other)}</b><small>جنيه</small></div>
      <div class="ts-card" style="--c:#b45309"><span>إجمالي كل الخزن</span><b dir="ltr">${o.grand < 0 ? '(' + n(o.grand) + ')' : n(o.grand)}</b><small>جنيه</small></div>
    </div>
    <div class="ts-foot">تم استخراج الملخص من نظام بورصة النجار · الأرقام الحالية وقت الطباعة</div>
  </div>`;
}

// ===== كشف مديونية المنطقة (عهدة الموزع) — نفس ستايل ملخص الخزنة =====
export interface AreaDebtPrintOptions {
  distributor: string;
  dateLabel: string;
  areasLabel: string;
  rows: Array<{ name: string; code: string; area: string; phone: string; last: string; bal: number; visited: boolean }>;
  totalDebt: number;
  debtors: number;
}
export function getAreaDebtHtml(o: AreaDebtPrintOptions, companyLogo?: string): string {
  const n = (v: number) => (Math.round(Math.abs(v || 0) * 100) / 100).toLocaleString('en-US');
  const rowsHtml = o.rows.map((r, i) => `<tr class="${r.visited ? 'ad-v' : ''}">
      <td class="ad-i">${i + 1}</td>
      <td class="ad-nm">${cdEsc(r.name)}${r.visited ? ' <span class="ad-ok">✔</span>' : ''}<small>#${cdEsc(r.code)}</small></td>
      <td>${cdEsc(r.area)}</td>
      <td dir="ltr" class="ad-ph">${cdEsc(r.phone)}</td>
      <td class="ad-dt">${cdEsc(r.last)}</td>
      <td class="ad-bal ${r.bal < 0 ? 'ad-d' : r.bal > 0 ? 'ad-c' : 'ad-z'}" dir="ltr">${r.bal < 0 ? n(r.bal) : r.bal > 0 ? n(r.bal) + ' (له)' : '0'}</td>
      <td class="ad-col"></td>
    </tr>`).join('');
  return `
  <div class="ad" style="font-family:'Cairo','Segoe UI',Tahoma,sans-serif;direction:rtl;width:100%;max-width:820px;margin:0 auto;padding:14px 16px;background:#fff;color:#0f172a;box-sizing:border-box;">
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@500;600;700;800;900&display=swap" rel="stylesheet">
    <style>
      @page { size: A4 portrait; margin: 8mm; }
      .ad, .ad * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { margin: 0; background: #fff; }
      .ad-head { display:flex; align-items:center; gap:14px; padding:12px 16px; border-radius:14px; background:linear-gradient(135deg,#0c4a6e 0%,#075985 60%,#0369a1 100%); color:#fff; }
      .ad-logo { width:70px; height:70px; border-radius:12px; background:#fff; display:flex; align-items:center; justify-content:center; padding:5px; flex:none; }
      .ad-logo img { max-width:100%; max-height:100%; object-fit:contain; }
      .ad-co h1 { margin:0; font-size:24px; font-weight:900; line-height:1.3; }
      .ad-co p { margin:2px 0 0; font-size:12.5px; font-weight:700; color:#bae6fd; }
      .ad-ttl { margin-right:auto; text-align:center; }
      .ad-ttl b { display:inline-block; background:#f59e0b; color:#1c1917; font-size:16px; font-weight:900; padding:4px 16px 8px; border-radius:999px; }
      .ad-ttl div { margin-top:4px; font-size:11px; font-weight:700; color:#e0f2fe; }
      .ad-info { display:flex; gap:8px; margin-top:10px; }
      .ad-info > div { flex:1; border:1.5px solid #cbd5e1; border-top:4px solid #0369a1; border-radius:10px; background:#f8fafc; padding:4px 10px 8px; text-align:center; }
      .ad-info span { display:block; font-size:11px; font-weight:800; color:#64748b; }
      .ad-info b { display:block; font-size:14px; font-weight:900; color:#0f172a; }
      .ad-info .red { border-top-color:#dc2626; } .ad-info .red b { color:#b91c1c; font-size:17px; }
      table.ad-t { width:100%; border-collapse:collapse; margin-top:12px; border:2px solid #0c4a6e; }
      .ad-t thead { display:table-header-group; }
      .ad-t tr { page-break-inside:avoid; break-inside:avoid; }
      .ad-t th { background:#0c4a6e; color:#fff; font-size:12px; font-weight:800; padding:7px 5px 9px; border:1px solid #075985; white-space:nowrap; }
      .ad-t td { padding:5px 6px 8px; font-size:12.5px; font-weight:700; text-align:center; border:1px solid #cbd5e1; vertical-align:middle; }
      .ad-t tbody tr:nth-child(even) td { background:#f1f5f9; }
      .ad-t tr.ad-v td { background:#ecfdf5 !important; }
      .ad-t td.ad-i { width:28px; color:#64748b; font-size:11px; }
      .ad-t td.ad-nm { text-align:right; font-weight:900; font-size:13.5px; }
      .ad-t td.ad-nm small { display:block; font-size:10px; font-weight:700; color:#94a3b8; }
      .ad-ok { color:#047857; font-size:12px; }
      .ad-t td.ad-ph { font-family:'Courier New',monospace; font-size:12px; }
      .ad-t td.ad-dt { font-size:11.5px; color:#475569; }
      .ad-t td.ad-bal { font-weight:900; font-size:14px; font-variant-numeric:tabular-nums; }
      .ad-d { color:#b91c1c; } .ad-c { color:#047857; } .ad-z { color:#94a3b8; }
      .ad-t td.ad-col { width:90px; }
      .ad-t tfoot td { background:#fde68a !important; border-top:3px solid #0c4a6e; font-weight:900; font-size:14px; }
      .ad-foot { margin-top:10px; text-align:center; font-size:10px; color:#94a3b8; font-weight:700; }
    </style>
    <div class="ad-head">
      <div class="ad-logo"><img src="${companyLogo || '/logo.png'}" alt="" onerror="this.style.display='none'"/></div>
      <div class="ad-co"><h1>بورصة النجار</h1><p>لتجارة البيض وتوزيعه</p></div>
      <div class="ad-ttl"><b>سجل المديونية للمنطقة</b><div>${cdEsc(new Date().toLocaleDateString('ar-EG'))} - ${cdEsc(new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</div></div>
    </div>
    <div class="ad-info">
      <div><span>الموزع</span><b>${cdEsc(o.distributor)}</b></div>
      <div><span>المناطق</span><b>${cdEsc(o.areasLabel)}</b></div>
      <div><span>التاريخ</span><b>${cdEsc(o.dateLabel)}</b></div>
      <div><span>عملاء عليهم فلوس</span><b>${o.debtors}</b></div>
      <div class="red"><span>إجمالي المديونية</span><b dir="ltr">${n(o.totalDebt)}</b></div>
    </div>
    <table class="ad-t">
      <thead><tr><th>م</th><th style="text-align:right">العميل</th><th>المنطقة</th><th>التليفون</th><th>آخر حركة</th><th>المديونية</th><th>تحصيل</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="7">مفيش عملاء</td></tr>'}</tbody>
      <tfoot><tr><td colspan="5" style="text-align:right;padding-right:12px">الإجمالي (${o.rows.length} عميل)</td><td class="ad-d" dir="ltr">${n(o.totalDebt)}</td><td></td></tr></tfoot>
    </table>
    <div class="ad-foot">✔ = اتزار في العهدة دي · الأرصدة هي رصيد الكشف المعتمد وقت الطباعة</div>
  </div>`;
}
