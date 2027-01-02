import type { Knex } from 'knex';

type Conn = Knex | Knex.Transaction;
export interface OfferMedia {
  photo: { sm: string; url: string; status: string } | null;
  youtubeId: string | null;
}

/** What the reviewer sees beside an offer: the newest photo and video the shop sent, accepted or not. */
export async function offerMedia(conn: Conn, ids: number[]): Promise<Map<number, OfferMedia>> {
  const out = new Map<number, OfferMedia>(ids.map((id) => [id, { photo: null, youtubeId: null }]));
  if (!ids.length) return out;
  const of = (table: string): Knex.QueryBuilder => conn(table).where({ subject: 'OFFER' }).whereIn('subject_id', ids).whereNot('status', 'REJECTED').orderBy('id');
  for (const p of (await of('service_photos').select('subject_id', 'url', 'url_sm', 'status')) as { subject_id: number; url: string; url_sm: string; status: string }[]) out.get(Number(p.subject_id))!.photo = { sm: p.url_sm, url: p.url, status: p.status };
  for (const v of (await of('service_videos').select('subject_id', 'youtube_id')) as { subject_id: number; youtube_id: string }[]) out.get(Number(v.subject_id))!.youtubeId = v.youtube_id;
  return out;
}

/** The accepted photo of an offer stands in the product's gallery, its video behind the product's "see the video". */
export async function showOfferMedia(conn: Conn, offerId: number): Promise<void> {
  const o = (await conn('seller_offers as o').join('products as p', 'p.id', 'o.product_id').where('o.id', offerId).first('o.product_id', 'o.status', 'p.name', 'p.name_hi')) as { product_id: number; status: string; name: string; name_hi: string | null } | undefined;
  await conn('product_images').where({ offer_id: offerId }).delete();
  if (!o) return;
  const ok = { subject: 'OFFER', subject_id: offerId, status: 'APPROVED' };
  const photo = (await conn('service_photos').where(ok).orderBy('id', 'desc').first('url', 'url_sm')) as { url: string; url_sm: string } | undefined;
  // after our own pictures of the product; the first and only one when we have none
  if (photo && o.status !== 'REMOVED') await conn('product_images').insert({ product_id: o.product_id, url: photo.url, url_sm: photo.url_sm, width: 600, height: 600, alt: o.name_hi ?? o.name, sort_order: 50, offer_id: offerId });
  const video = (await conn('service_videos').where(ok).orderBy('id', 'desc').first('youtube_id')) as { youtube_id: string } | undefined;
  if (video) await conn('seller_offers').where({ id: offerId }).update({ video_url: `https://youtu.be/${video.youtube_id}` });
}

/** The offer is accepted with what it came with: nobody looks at the same photo twice. Returns the files nothing points at any more. */
export async function acceptOfferMedia(conn: Conn, offerId: number, by: number): Promise<string[]> {
  const gone: string[] = [];
  for (const table of ['service_photos', 'service_videos']) {
    const waiting = (await conn(table).where({ subject: 'OFFER', subject_id: offerId, status: 'PENDING' }).orderBy('id', 'desc').first('id')) as { id: number } | undefined;
    if (!waiting) continue;
    const old = conn(table).where({ subject: 'OFFER', subject_id: offerId }).whereNot({ id: waiting.id });
    if (table === 'service_photos') gone.push(...((await old.clone().pluck('url')) as string[]));
    await old.delete();
    await conn(table).where({ id: waiting.id }).update({ status: 'APPROVED', reason: null, reviewed_by: by, reviewed_at: conn.fn.now() });
  }
  await showOfferMedia(conn, offerId);
  return gone;
}
