// نوع العميل: جملة / مناطق / قطاعي. أي عميل من غير تحديد بيتعامل كـ "قطاعي".
export type CustomerType = 'WHOLESALE' | 'MEDIUM' | 'RETAIL';
export const customerKind = (c: { customerType?: string } | null | undefined): CustomerType => (c?.customerType === 'WHOLESALE' ? 'WHOLESALE' : c?.customerType === 'MEDIUM' ? 'MEDIUM' : 'RETAIL');
export const isWholesale = (c: { customerType?: string } | null | undefined): boolean => customerKind(c) === 'WHOLESALE';
export const isMedium = (c: { customerType?: string } | null | undefined): boolean => customerKind(c) === 'MEDIUM';
export const CUSTOMER_KIND_LABEL: Record<CustomerType, string> = { WHOLESALE: 'جملة', RETAIL: 'قطاعي', MEDIUM: 'مناطق' };
export const customerTypeLabel = (c: { customerType?: string } | null | undefined): string => CUSTOMER_KIND_LABEL[customerKind(c)];
export const nextCustomerKind = (c: { customerType?: string } | null | undefined): CustomerType => ({ WHOLESALE: 'RETAIL', RETAIL: 'MEDIUM', MEDIUM: 'WHOLESALE' } as const)[customerKind(c)];
