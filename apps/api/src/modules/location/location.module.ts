import { Global, Module } from '@nestjs/common';
import { AdminLocationController, LocationController } from './location.controller';
import { LocationService } from './location.service';
import { MapsService } from './maps.service';
import { RoutingService } from './routing.service';

/** A52 location system. Global: users (address pin) and orders (snapshot) use LocationService. */
@Global()
@Module({ controllers: [LocationController, AdminLocationController], providers: [LocationService, MapsService, RoutingService], exports: [LocationService, MapsService, RoutingService] })
export class LocationModule {}
