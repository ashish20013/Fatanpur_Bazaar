import { Global, Module } from '@nestjs/common';
import { AdminCatalogController, AdminSellersController, CatalogController } from './catalog.controller';
import { SellersAdminService } from './sellers-admin.service';
import { VariantsAdminService } from './variants-admin.service';
import { CatalogService } from './catalog.service';
import { ComplianceService } from './compliance.service';
import { SearchService } from './search.service';
import { HowVideosService } from './how-videos.service';
import { ImagesService } from './images.service';
import { InventoryService } from './inventory.service';
import { AdminCatalogService } from './admin-catalog.service';
import { OffersService } from './offers.service';
import { ShopsService } from './shops.service';

@Global()
@Module({
  controllers: [CatalogController, AdminCatalogController, AdminSellersController],
  providers: [CatalogService, ComplianceService, SearchService, ImagesService, HowVideosService, InventoryService, AdminCatalogService, OffersService, SellersAdminService, VariantsAdminService, ShopsService],
  exports: [CatalogService, ComplianceService, InventoryService, ImagesService, OffersService, SellersAdminService, AdminCatalogService, ShopsService],
})
export class CatalogModule {}
