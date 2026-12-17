import type { CartView } from '@fb/shared-types';
import { call } from './client';

/** Add, change or remove one cart line (0 removes). Shared by the buy sheet and the qty stepper. */
export async function setLine(
  productId: number,
  itemId: number | undefined,
  quantity: number,
  /** P3a — the shop to buy from (null/absent = default seller); only a NEW line takes it. */
  offerId?: number | null,
): Promise<CartView> {
  if (itemId && quantity <= 0) return call<CartView>(`/cart/items/${itemId}`, { method: 'DELETE' });
  if (itemId) return call<CartView>(`/cart/items/${itemId}`, { method: 'PATCH', body: { quantity } });
  return call<CartView>('/cart/items', { method: 'POST', body: offerId ? { productId, quantity, offerId } : { productId, quantity } });
}
