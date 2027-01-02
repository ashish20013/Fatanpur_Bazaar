import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, Post } from '@nestjs/common';
import type { Knex } from 'knex';
import { z } from 'zod';
import { CurrentUser, RateLimit, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import type { AuthUser } from '../../common/types';
import { KNEX } from '../../database/knex.provider';
import { MedicalModule } from '../medical/medical.module';
import { MedTripsService } from '../medical/med-trips.service';
import { RidesModule } from '../rides/rides.module';
import { RidesService, rideOnNow } from '../rides/rides.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { TrackingModule } from '../tracking/tracking.module';

const PositionSchema = z.object({ lat: z.number().finite(), lng: z.number().finite(), accuracy: z.number().nonnegative().optional(), speed: z.number().optional(), ts: z.number().int().positive() });
type Position = z.infer<typeof PositionSchema>;

/**
 * C246 — one phone, one position: the rider's app or page sends it once and every customer waiting for him sees it (two orders
 * in the same bag, a ride, a medicine parcel). Which jobs are his is decided here, never by the phone; each kind keeps its
 * own filter (A19). With no job on nothing is taken in (§11.13).
 */
@Injectable()
export class RiderPositionService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly gateway: TrackingGateway,
    private readonly rides: RidesService,
    private readonly trips: MedTripsService,
  ) {}

  private async jobs(riderId: number): Promise<{ orders: number[]; rides: string[]; trips: number[] }> {
    const lead = await this.rides.lead();
    const [orders, rides, trips] = await Promise.all([
      this.db('delivery_assignments').where({ rider_id: riderId }).whereIn('status', ['ACCEPTED', 'PICKED_UP']).pluck('id') as Promise<number[]>,
      this.db('rides').where({ rider_id: riderId }).whereIn('status', ['ACCEPTED', 'ARRIVED', 'STARTED']).where((w) => rideOnNow(w, lead)).pluck('ride_number') as Promise<string[]>,
      this.db('med_trips').where({ rider_id: riderId }).whereIn('status', ['TAKEN', 'PICKED']).pluck('id') as Promise<number[]>,
    ]);
    return { orders, rides, trips };
  }

  async active(u: AuthUser): Promise<number> {
    const j = await this.jobs(u.id);
    return j.orders.length + j.rides.length + j.trips.length;
  }

  async push(u: AuthUser, p: Position): Promise<{ active: number }> {
    const j = await this.jobs(u.id);
    for (const assignmentId of j.orders) await this.gateway.ingestRest(u.id, { assignmentId, ...p });
    for (const no of j.rides) await this.rides.riderLocation(u, no, p);
    for (const id of j.trips) await this.trips.location(u, id, p);
    return { active: j.orders.length + j.rides.length + j.trips.length };
  }
}

@Controller('rider/position')
@Roles('DELIVERY_BOY')
export class RiderPositionController {
  constructor(private readonly svc: RiderPositionService) {}

  /** how many jobs need his position now; 0 → the phone stops looking for it */
  @Get()
  async active(@CurrentUser() u: AuthUser): Promise<{ active: number }> {
    return { active: await this.svc.active(u) };
  }

  @Post()
  @HttpCode(200)
  @RateLimit({ bucket: 'rider_position', by: 'user', limit: 40, windowSec: 60 })
  push(@CurrentUser() u: AuthUser, @Body(new ZodPipe(PositionSchema)) b: Position): Promise<{ active: number }> {
    return this.svc.push(u, b);
  }
}

@Module({ imports: [MedicalModule, RidesModule, TrackingModule], controllers: [RiderPositionController], providers: [RiderPositionService] })
export class RiderPositionModule {}
