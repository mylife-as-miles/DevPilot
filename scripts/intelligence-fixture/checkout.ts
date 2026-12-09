export function checkout(subtotal: number, discount: number) {
  return { total: Math.max(0, subtotal - discount), currency: 'USD' };
}
