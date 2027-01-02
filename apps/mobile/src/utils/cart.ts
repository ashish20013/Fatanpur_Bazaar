import type { CartView, ProductCard } from '@fb/shared-types';

/** The bag line of the pack a card shows (C184: the cheapest one, not always the base pack). */
export const lineOf = (cart: CartView | null, p: Pick<ProductCard, 'id' | 'variantId'>): CartView['items'][number] | undefined => cart?.items.find((i) => i.productId === p.id && (i.variantId ?? null) === (p.variantId ?? null));
