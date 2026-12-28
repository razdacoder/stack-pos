import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  corePermissions,
  productArchiveSchema,
  productCreateSchema,
  productQuerySchema,
  productsResponseSchema,
  productUpdateSchema,
  productViewSchema,
  taxRatesResponseSchema,
  type ProductArchive,
  type ProductCreate,
  type ProductQuery,
  type ProductsResponse,
  type ProductUpdate,
  type ProductView,
  type TaxRatesResponse,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { RequirePermission } from '../auth/access.js';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { ProductsService } from './products.service.js';

/** The dashboard's product routes (spec 0009, API surface). */
@ApiTags('products')
@Controller('products')
@RequirePermission(corePermissions.catalogManage)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ description: 'Live products by name, 50 a page.', schema: openApi(productsResponseSchema) })
  list(@Query({ schema: productQuerySchema }) query: ProductQuery): Promise<ProductsResponse> {
    return this.products.list(query);
  }

  @Post()
  @ApiCreatedResponse({ description: 'The new product.', schema: openApi(productViewSchema) })
  add(@Body({ schema: productCreateSchema }) body: ProductCreate, @Req() request: FastifyRequest) {
    return this.products.add(body, changeContext(request));
  }

  @Get(':id')
  @ApiOkResponse({ description: 'One product.', schema: openApi(productViewSchema) })
  get(@Param('id') id: string): Promise<ProductView> {
    return this.products.get(id);
  }

  @Put(':id')
  @ApiOkResponse({ description: 'The product after the change.', schema: openApi(productViewSchema) })
  update(
    @Param('id') id: string,
    @Body({ schema: productUpdateSchema }) body: ProductUpdate,
    @Req() request: FastifyRequest,
  ): Promise<ProductView> {
    return this.products.update(id, body, changeContext(request));
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The product is archived.' })
  archive(
    @Param('id') id: string,
    @Body({ schema: productArchiveSchema }) body: ProductArchive,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    return this.products.archive(id, body.version, changeContext(request));
  }
}

/** The tax rates the product form offers. */
@ApiTags('products')
@Controller('tax-rates')
@RequirePermission(corePermissions.catalogManage)
export class TaxRatesController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ApiOkResponse({ description: 'Live tax rates.', schema: openApi(taxRatesResponseSchema) })
  list(): Promise<TaxRatesResponse> {
    return this.products.taxRates();
  }
}
