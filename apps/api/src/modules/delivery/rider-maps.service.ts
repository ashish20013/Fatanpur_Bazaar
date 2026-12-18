import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound } from '../../common/errors';
import { RoutingService, type GeoPoint, type RouteResult } from '../location/routing.service';

type Pin = GeoPoint & { name: string };

export type RiderMaps = {
  orderNumber: string;
  /** Map 1 — where to pick up. One pin per shop in the order (default shop = the store pin snapshot). */
  pickups: (Pin & { address: string | null })[];
  /** Map 2 — the customer's confirmed handover pin, exactly as snapshotted at checkout (§11.10). */
  drop: (GeoPoint & { source: string | null; address: string | null; landmark: string | null; village: string | null; note: string | null; name: string | null }) | null;
  /** The road point a vehicle can reach — a separate marker, never a replacement for the pin (§11.6). */
  approach: (GeoPoint & { status: string; note: string | null }) | null;
  /** First pickup → approach point (if VERIFIED) or the pin. */
  route: RouteResult | null;
};

/**
 * v2 P5b — the rider's two maps (MASTER §8, §11.7, §11.9). Every coordinate comes straight from the DB as the
 * stored DECIMAL string: no rounding, no geocoding, no road-snap. Only the rider who owns the assignment gets
 * here (OwnershipGuard), and only while it is active — the customer's location is not shown after delivery.
 */
@Injectable()
export class RiderMapsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly routing: RoutingService,
  ) {}

  async forAssignment(a: { id: number; status: string; order_id: number }): Promise<RiderMaps> {
    if (!['OFFERED', 'ACCEPTED', 'PICKED_UP'].includes(a.status)) {
      throw conflict('यह डिलीवरी अब चालू नहीं है।', undefined, 'This delivery is no longer active.');
    }
    const o = (await this.db('orders as o')
      .leftJoin('order_location_snapshots as s', 's.order_id', 'o.id')
      .where('o.id', a.order_id)
      .first(
        'o.order_number', 'o.ship_name', 'o.ship_line1', 'o.ship_landmark', 'o.ship_village', 'o.ship_lat', 'o.ship_lng', 'o.customer_note',
        's.pin_lat', 's.pin_lng', 's.pin_source', 's.address_text', 's.approach_point_id', 's.pickup_lat', 's.pickup_lng',
      )) as Record<string, string | number | null> | undefined;
    if (!o) throw notFound();

    const shops = (await this.db('order_items as i')
      .leftJoin('sellers as sl', 'sl.id', 'i.seller_id')
      .where({ 'i.order_id': a.order_id, 'i.is_removed': 0 })
      .distinct('i.seller_id', 'sl.is_default', 'sl.lat', 'sl.lng', 'sl.address', this.db.raw("COALESCE(sl.name_hi, sl.name, i.seller_name, 'फतनपुर बाज़ार') AS shop"))) as {
      seller_id: number | null; is_default: number | null; lat: string | null; lng: string | null; address: string | null; shop: string;
    }[];
    const pickups: RiderMaps['pickups'] = [];
    for (const s of shops) {
      const own = s.seller_id !== null && Number(s.is_default) !== 1 && s.lat !== null && s.lng !== null;
      const lat = own ? s.lat : (o.pickup_lat as string | null);
      const lng = own ? s.lng : (o.pickup_lng as string | null);
      if (lat === null || lng === null) continue;
      if (pickups.some((p) => p.lat === String(lat) && p.lng === String(lng))) continue;
      pickups.push({ lat: String(lat), lng: String(lng), name: s.shop, address: own ? s.address : null });
    }

    // The checkout snapshot is the truth; very old orders (before the snapshot) fall back to the order's own pin.
    const pinLat = (o.pin_lat ?? o.ship_lat) as string | null;
    const pinLng = (o.pin_lng ?? o.ship_lng) as string | null;
    const drop: RiderMaps['drop'] =
      pinLat !== null && pinLng !== null
        ? {
            lat: String(pinLat), lng: String(pinLng), source: (o.pin_source as string | null) ?? null,
            address: (o.address_text as string | null) ?? (o.ship_line1 as string | null), landmark: o.ship_landmark as string | null,
            village: o.ship_village as string | null, note: o.customer_note as string | null, name: o.ship_name as string | null,
          }
        : null;

    let approach: RiderMaps['approach'] = null;
    if (o.approach_point_id) {
      const ap = (await this.db('approach_points').where({ id: o.approach_point_id }).first('lat', 'lng', 'status', 'note')) as { lat: string; lng: string; status: string; note: string | null } | undefined;
      if (ap && ap.status !== 'REJECTED') approach = { lat: String(ap.lat), lng: String(ap.lng), status: ap.status, note: ap.note };
    }

    const target = approach?.status === 'VERIFIED' ? approach : drop;
    const route = pickups[0] && target ? await this.routing.route(pickups[0], target) : null;
    return { orderNumber: String(o.order_number), pickups, drop, approach, route };
  }
}
