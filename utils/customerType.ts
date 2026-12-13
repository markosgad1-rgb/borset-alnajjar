// نوع العميل: جملة / قطاعي. أي عميل من غير تحديد بيتعامل كـ "قطاعي".
export type CustomerType = 'WHOLESALE' | 'RETAIL';
export const isWholesale = (c: { customerType?: string } | null | undefined): boolean => !!c && c.customerType === 'WHOLESALE';
export const customerTypeLabel = (c: { customerType?: string } | null | undefined): string => (isWholesale(c) ? 'جملة' : 'قطاعي');
