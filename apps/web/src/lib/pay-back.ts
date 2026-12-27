/** Where a payment page sends the customer back to, by the number's prefix. Unknown → null (never a free link). */
const PAGES: [RegExp, string][] = [
  [/^FB-\d{8}-\d{4,6}$/, '/mera/order/'],
  [/^DC-\d{8}-\d{4,6}$/, '/mera/consultations/'],
  [/^RD-\d{8}-\d{4,6}$/, '/mera/rides/'],
  [/^BK-\d{8}-\d{4,6}$/, '/mera/bada-order/'],
  [/^SUB-\d{8}-\d{4,6}$/, '/mera/plans/'],
  [/^CB-\d{8}-\d{4,6}$/, '/mera/jaanch/'],
  [/^MD-\d{8}-\d{4,6}$/, '/mera/dawa/'],
  [/^DL-\d{8}-\d{4,6}$/, '/mera/deals/'],
];
/** DX-…-n is extra money of the booking DL-… */
const EXTRA = /^DX-(\d{8}-\d{4,6})-\d{1,2}$/;
export function payBackHref(ref: string | undefined): string | null {
  const extra = ref?.match(EXTRA);
  if (extra) return `/mera/deals/DL-${extra[1]}?check=1`;
  const page = ref ? PAGES.find(([re]) => re.test(ref)) : undefined;
  return page ? `${page[1]}${ref}?check=1` : null;
}
