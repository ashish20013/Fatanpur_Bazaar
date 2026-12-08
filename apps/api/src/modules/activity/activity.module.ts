import { Global, Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ActivityController } from './activity.controller';
import { ActivityMiddleware } from './activity.middleware';
import { ActivityService } from './activity.service';

@Global()
@Module({ controllers: [ActivityController], providers: [ActivityService], exports: [ActivityService] })
export class ActivityModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ActivityMiddleware).forRoutes('{*path}');
  }
}
