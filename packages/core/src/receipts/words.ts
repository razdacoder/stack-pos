/** Every fixed word a receipt prints. English only until the app has more languages. */
export const receiptWords = {
  copy: 'COPY',
  order: 'Order',
  cashier: 'Cashier',
  subtotal: 'Subtotal',
  discount: 'Discount',
  total: 'TOTAL',
  change: 'Change',
  includes: (tax: string) => `Includes ${tax}`,
  phone: (number: string) => `Tel: ${number}`,
  testTitle: 'Test print',
  till: 'Till',
  testEdges: 'The bars below must touch both sides of the paper. If one is missing, choose a narrower paper.',
  testLetters: 'Signs and letters',
} as const;

/** What a payment method is called on paper. A method this version does not know shows its own name. */
export function paymentMethodName(method: string): string {
  const words = method.replaceAll('_', ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
