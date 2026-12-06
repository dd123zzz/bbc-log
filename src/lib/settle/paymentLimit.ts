export const MAX_ORDER_PAYMENTS = 500;

export function paymentLimitMessage(title?: string): string {
  const order = title ? '“' + title + '”' : 'This order';
  return (
    order + ' can have at most 500 payments. Remove a payment from the order before adding another.'
  );
}
