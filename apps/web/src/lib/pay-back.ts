/** Where a payment page sends the customer back to, by the number's prefix. Unknown → null (never a free link). */
const PAGES: [RegExp, string][] = [
  [/^FB-\d{8}-\d{4,6}$/, '/mera/order/'],
  [/^DC-\d{8}-\d{4,6}$/, '/mera/consultations/'],
  [/^RD-\d{8}-\d{4,6}$/, '/mera/rides/'],
  [/^BK-\d{8}-\d{4,6}$/, '/mera/bada-order/'],
  [/^SUB-\d{8}-\d{4,6}$/, '/mera/plans/'],
  [/^DL-\d{8}-\d{4,6}$/, '/mera/deals/'],
];
export function payBackHref(ref: string | undefined): string | null {
  const page = ref ? PAGES.find(([re]) => re.test(ref)) : undefined;
  return page ? `${page[1]}${ref}?check=1` : null;
}
