import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound } from '../../common/errors';
import { RoutingService, type GeoPoint, type Leg, type RouteResult } from '../location/routing.service';
import { TrackingService } from '../tracking/tracking.service';
import type { AuthUser } from '../../common/types';

type Pin = GeoPoint & { name: string };

export type RiderMaps = {
  orderNumber: string;
  status: string;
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
    private readonly tracking: TrackingService,
  ) {}

  async forAssignment(a: { id: number; status: string; order_id: number }): Promise<RiderMaps> {
    const { target, ...p } = await this.places(a);
    return { ...p, route: p.pickups[0] && target ? await this.routing.route(p.pickups[0], target) : null };
  }

  /** The part of the delivery that is on now, for its rider or for the person who ordered (C253). */
  async leg(u: AuthUser, orderNumber: string): Promise<Leg> {
    const a = (await this.db('orders as o')
      .join('delivery_assignments as d', 'd.order_id', 'o.id')
      .where('o.order_number', orderNumber)
      .where((w) => w.where('o.customer_id', u.id).orWhere('d.rider_id', u.id))
      .orderBy('d.id', 'desc')
      .first('d.id', 'd.status', 'd.order_id', 'd.rider_id')) as { id: number; status: string; order_id: number; rider_id: number } | undefined;
    if (!a) throw notFound();
    const rider = Number(a.rider_id) === u.id;
    if (!['ACCEPTED', 'PICKED_UP'].includes(a.status)) return { rider, at: null, to: null, target: null };
    const [{ pickups, target }, s] = await Promise.all([this.places(a), this.tracking.snapshot(orderNumber)]);
    const at = s && s.isLive && s.lat !== null && s.lng !== null ? { lat: String(s.lat), lng: String(s.lng) } : null;
    // the way to the shop is the rider's business; the customer sees the road to his own door
    if (a.status === 'PICKED_UP') return { rider, at, to: 'DROP', target };
    return { rider, at, to: rider ? 'PICKUP' : null, target: rider ? (pickups[0] ?? null) : null };
  }

  private async places(a: { status: string; order_id: number }): Promise<Omit<RiderMaps, 'route'> & { target: GeoPoint | null }> {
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
    return { orderNumber: String(o.order_number), status: a.status, pickups, drop, approach, target };
  }
}
