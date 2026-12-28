import { corePermissions, MAX_PRODUCT_NAME_LENGTH } from '@stackpos/core';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { z } from 'zod';
import { useChecked, useReading, useSessionCheck } from '../../auth/use-checked';
import { addProduct, archiveProduct, getProducts, getTaxRates, updateProduct } from '../../catalog/catalog-api';
import { ProductsPage, type ProductsActions } from '../../catalog/ProductsPage';
import { unreachable } from '../../server/answer';

export const Route = createFileRoute('/_app/products')({
  staticData: { permission: corePermissions.catalogManage },
  head: () => ({ meta: [{ title: 'Products · Stackpos' }] }),
  validateSearch: z.object({
    // The router reads a number out of ?search=12, and a SKU can be all digits.
    search: z.coerce.string().trim().max(MAX_PRODUCT_NAME_LENGTH).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ search: search.search ?? '' }),
  loader: async ({ deps }) => {
    const [products, taxRates] = await Promise.all([
      getProducts({ data: deps }).catch(() => null),
      getTaxRates().catch(() => null),
    ]);
    return products && taxRates ? { products, taxRates } : null;
  },
  component: ProductsRoute,
});

function ProductsRoute() {
  const data = Route.useLoaderData();
  const { search } = Route.useLoaderDeps();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const checked = useChecked();
  const check = useSessionCheck();
  const reading = useReading();
  const actions = useMemo<ProductsActions>(
    () => ({
      search: (text) => void navigate({ search: text === '' ? {} : { search: text }, replace: true }),
      load: (cursor) => reading(getProducts({ data: { search, cursor } })),
      add: (product) => checked(addProduct({ data: product })),
      update: (product) => updateProduct({ data: product }).catch(unreachable).then(check),
      archive: ({ id, version }) => checked(archiveProduct({ data: { id, version } })),
      retry: () => router.invalidate(),
    }),
    [navigate, search, checked, check, reading, router],
  );
  return <ProductsPage data={data} search={search} actions={actions} />;
}
