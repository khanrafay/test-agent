/** Total price of a cart, with an optional percentage discount. */
export function cartTotal(items, discountPercent = 0) {
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return Math.round(total * (100 - discountPercent)) / 100;
}
