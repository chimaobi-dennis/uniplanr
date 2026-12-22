/** Instants are ISO strings with offsets; comparisons use epoch ms. */
export const ms = (iso: string): number => Date.parse(iso);
export const dayMs = 86_400_000;
export function addMonths(isoDate: string, months: number): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y, m - 1 + months, d, 23, 59, 59);
}
export const dateEnd = (isoDate: string): number => Date.parse(`${isoDate}T23:59:59Z`);
