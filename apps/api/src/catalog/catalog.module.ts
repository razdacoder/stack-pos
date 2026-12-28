import { Module } from '@nestjs/common';
import { ProductsController, TaxRatesController } from './catalog.controller.js';
import { ProductsService } from './products.service.js';

/** Products and tax rates. Api role only. */
@Module({ controllers: [ProductsController, TaxRatesController], providers: [ProductsService] })
export class CatalogModule {}
