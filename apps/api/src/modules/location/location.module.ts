import { Global, Module } from '@nestjs/common';
import { AdminLocationController, LocationController } from './location.controller';
import { LocationService } from './location.service';

/** A52 location system. Global: users (address pin) and orders (snapshot) use LocationService. */
@Global()
@Module({ controllers: [LocationController, AdminLocationController], providers: [LocationService], exports: [LocationService] })
export class LocationModule {}
