export function formatCents(c: number): string {
  const neg = c < 0;
  const abs = Math.abs(Math.round(c));
  const dollars = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}$${dollars}.${cents}`;
}

export function formatGrams(g: number): string {
  return `${g.toFixed(1)} g`;
}

export function formatPerGram(cents: number): string {
  return `$${(cents / 100).toFixed(3)}/g`;
}
