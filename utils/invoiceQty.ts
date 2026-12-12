// إجمالي كمية الأطباق في فاتورة: بنجمع كل الأصناف ما عدا الإكرامية (كود 116)
export const QTY_EXCLUDED_CODES = ['116'];
export const invoiceTotalQty = (items: { itemCode?: string; quantity?: number }[] | undefined | null): number => {
  const sum = (items || []).reduce((a, i) => QTY_EXCLUDED_CODES.includes(String(i.itemCode ?? '').trim()) ? a : a + (Number(i.quantity) || 0), 0);
  return Math.round(sum * 100) / 100;
};
