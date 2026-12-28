import type { ProductCreate, ProductUpdate, ProductView, TaxRateView } from '@stackpos/core';
import {
  AlertDialog,
  Banner,
  Button,
  EmptyState,
  HStack,
  MoneyText,
  TableCell,
  TableRow,
  Text,
  TextInput,
  VStack,
} from '@stackpos/ui';
import { useEffect, useState } from 'react';
import type { ApiAnswer } from '../server/answer';
import { PageHeader } from '../shared/PageHeader';
import { ScrollTable } from '../shared/ScrollTable';
import { usePagedList, type LoadPage, type Page } from '../shared/use-paged-list';
import type { ProductSave } from './catalog-api';
import { ProductDialog } from './ProductDialog';
import { productRefusal, taxRateLabel } from './product-view';

export interface ProductsActions {
  search: (text: string) => void;
  load: LoadPage<ProductView>;
  add: (product: ProductCreate) => Promise<ApiAnswer<ProductView>>;
  update: (product: ProductUpdate & { id: string }) => Promise<ProductSave>;
  archive: (product: ProductView) => Promise<ApiAnswer<null>>;
  /** Reads the page again after it could not be loaded. */
  retry: () => Promise<void>;
}

export interface ProductsPageData {
  readonly products: Page<ProductView>;
  readonly taxRates: readonly TaxRateView[];
}

type Notice = { readonly status: 'success' | 'error'; readonly title: string };

const SEARCH_WAIT_MS = 250;
const COLUMNS = [
  { label: 'Name' },
  { label: 'SKU' },
  { label: 'Tax' },
  { label: 'Price', isNumber: true },
  { label: 'Actions' },
];

/** `/products`: what the shop sells (spec 0009, AC-11 and AC-12). */
export function ProductsPage({
  data,
  search,
  actions,
}: {
  data: ProductsPageData | null;
  search: string;
  actions: ProductsActions;
}) {
  const [form, setForm] = useState<{ product: ProductView | null } | null>(null);
  return (
    <VStack gap={5} padding={6} className="w-full max-w-7xl">
      <PageHeader
        title="Products"
        about="What your tills sell, with its price and tax."
        action={data && <Button label="Add a product" variant="primary" onClick={() => setForm({ product: null })} />}
      />
      {data === null ? (
        <Banner
          status="error"
          title="The products could not be loaded"
          description="The server did not answer. Your tills keep selling what they have."
          endContent={<Button label="Try again" clickAction={() => actions.retry()} />}
        />
      ) : (
        <ProductList data={data} search={search} actions={actions} form={form} setForm={setForm} />
      )}
    </VStack>
  );
}

function ProductList({
  data,
  search,
  actions,
  form,
  setForm,
}: {
  data: ProductsPageData;
  search: string;
  actions: ProductsActions;
  form: { product: ProductView | null } | null;
  setForm: (form: { product: ProductView | null } | null) => void;
}) {
  const list = usePagedList(data.products, actions.load);
  const [text, setText] = useState(search);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [leaving, setLeaving] = useState<ProductView | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (text.trim() === search) return;
    const timer = setTimeout(() => actions.search(text.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [text, search, actions]);

  async function archive(product: ProductView) {
    setBusy(true);
    const answer = await actions.archive(product);
    setBusy(false);
    setLeaving(null);
    setNotice(
      answer.ok
        ? { status: 'success', title: `${product.name} is archived` }
        : { status: 'error', title: productRefusal(answer) },
    );
    await list.refresh();
  }

  const isEmptyShop = list.items.length === 0 && search === '';
  return (
    <>
      {notice && <Banner key={notice.title} status={notice.status} title={notice.title} isDismissable />}
      {isEmptyShop ? (
        <EmptyState
          title="No products yet"
          headingLevel={2}
          description="Add the first thing you sell. It shows on your tills after their next sync."
          actions={<Button label="Add your first product" onClick={() => setForm({ product: null })} />}
        />
      ) : (
        <>
          <TextInput
            label="Search"
            isLabelHidden
            type="search"
            placeholder="Search by name or SKU"
            startIcon="search"
            hasClear
            value={text}
            onChange={setText}
            width="min(24rem, 100%)"
          />
          {list.items.length === 0 ? (
            <EmptyState
              title={`Nothing matches “${search}”`}
              headingLevel={2}
              description="Try part of the name, or the SKU."
              actions={<Button label="Clear the search" onClick={() => setText('')} />}
            />
          ) : (
            <ScrollTable label="Products" columns={COLUMNS}>
              {list.items.map((product) => (
                <TableRow key={product.id}>
                  <TableCell scope="row">
                    <Text weight="semibold">{product.name}</Text>
                  </TableCell>
                  <TableCell>{product.sku ?? <Text color="secondary">None</Text>}</TableCell>
                  <TableCell>
                    {product.taxRate ? taxRateLabel(product.taxRate) : <Text color="secondary">No tax</Text>}
                  </TableCell>
                  <TableCell className="text-end">
                    <MoneyText amount={product.price} />
                  </TableCell>
                  <TableCell>
                    <HStack gap={2}>
                      <Button
                        label={`Edit ${product.name}`}
                        size="sm"
                        isDisabled={busy}
                        onClick={() => setForm({ product })}
                      >
                        Edit
                      </Button>
                      <Button
                        label={`Archive ${product.name}`}
                        size="sm"
                        variant="ghost"
                        isDisabled={busy}
                        onClick={() => setLeaving(product)}
                      >
                        Archive
                      </Button>
                    </HStack>
                  </TableCell>
                </TableRow>
              ))}
            </ScrollTable>
          )}
          {list.failed && <Banner status="error" title="The server did not answer. Try again." />}
          {list.hasMore && (
            <HStack justify="center">
              <Button label="Load more" isLoading={list.isLoadingMore} onClick={() => void list.more()} />
            </HStack>
          )}
        </>
      )}

      {form && (
        <ProductDialog
          product={form.product}
          taxRates={data.taxRates}
          onAdd={actions.add}
          onUpdate={actions.update}
          onSaved={(saved) => {
            setNotice({ status: 'success', title: `${saved.name} is ${form.product ? 'saved' : 'added'}` });
            setForm(null);
            void list.refresh();
          }}
          onClose={() => setForm(null)}
        />
      )}
      {leaving && (
        <AlertDialog
          isOpen
          onOpenChange={() => setLeaving(null)}
          title={`Archive ${leaving.name}?`}
          description="Tills stop selling it at their next sync. Past sales keep it, and its SKU can be used again. It can’t be brought back yet."
          actionLabel="Archive"
          isActionLoading={busy}
          onAction={() => void archive(leaving)}
        />
      )}
    </>
  );
}
