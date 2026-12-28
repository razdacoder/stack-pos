import {
  catalogErrorCodes,
  money,
  newId,
  productCreateSchema,
  productIdSchema,
  productUpdateSchema,
  type ProductCreate,
  type ProductUpdate,
  type ProductView,
  type TaxRateView,
} from '@stackpos/core';
import {
  Banner,
  Button,
  Dialog,
  DialogHeader,
  HStack,
  MoneyInput,
  MoneyText,
  Selector,
  Text,
  TextInput,
  VStack,
} from '@stackpos/ui';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import type { ApiAnswer } from '../server/answer';
import { readForm, statusOf, type FieldErrors } from '../shared/form';
import type { ProductSave } from './catalog-api';
import { draftOf, fieldsOf, productRefusal, taxOptions, type ProductDraft } from './product-view';

export interface ProductDialogProps {
  /** The product to change, or null for a new one. */
  product: ProductView | null;
  taxRates: readonly TaxRateView[];
  onAdd: (product: ProductCreate) => Promise<ApiAnswer<ProductView>>;
  onUpdate: (product: ProductUpdate & { id: string }) => Promise<ProductSave>;
  /** The product as it was saved. */
  onSaved: (product: ProductView) => void;
  onClose: () => void;
}

/** Adds a product, or changes one (spec 0009, AC-11 and AC-12). */
export function ProductDialog({ product, taxRates, onAdd, onUpdate, onSaved, onClose }: ProductDialogProps) {
  // Made once, so sending the form again after a lost answer never adds a second product.
  const [id] = useState(() => newId(productIdSchema));
  const [base, setBase] = useState(product);
  const [draft, setDraft] = useState<ProductDraft>(() => draftOf(product, taxRates));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  /** The product as someone else saved it while this form was open. */
  const [changed, setChanged] = useState<ProductView | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (part: Partial<ProductDraft>) => setDraft((was) => ({ ...was, ...part }));

  async function send(): Promise<ProductSave | null> {
    const fields = fieldsOf(draft);
    const form = base
      ? readForm(productUpdateSchema, { ...fields, version: base.version })
      : readForm(productCreateSchema, { ...fields, id });
    setErrors(form.ok ? {} : { ...form.errors, ...(draft.price === null ? { price: 'Enter a price' } : {}) });
    if (!form.ok) return null;
    return 'version' in form.data ? onUpdate({ ...form.data, id: base?.id ?? id }) : onAdd(form.data);
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setRefusal(null);
    const answer = await send();
    setBusy(false);
    if (!answer) return;
    if (answer.ok) {
      onSaved(answer.data);
      return;
    }
    if (answer.current) {
      // The next save starts from what is there now, once the person has seen it.
      setChanged(answer.current);
      setBase(answer.current);
      return;
    }
    if (answer.code === catalogErrorCodes.skuTaken) setErrors({ sku: productRefusal(answer) });
    else setRefusal(productRefusal(answer));
  }

  const now = changed && draftOf(changed, taxRates);
  const title = product ? `Edit ${product.name}` : 'Add a product';
  return (
    <Dialog isOpen onOpenChange={onClose} purpose="form" width="min(30rem, 92vw)">
      <DialogHeader
        title={title}
        subtitle={product ? 'Tills get the change at their next sync.' : 'It shows on every till after its next sync.'}
        onOpenChange={onClose}
      />
      <form onSubmit={(event) => void submit(event)} noValidate>
        <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
          {refusal && <Banner status="error" title={refusal} />}
          {changed && now && (
            <Banner
              status="warning"
              title="Someone changed this product after you opened it"
              description="Nothing is saved yet. Their values show under yours. Save to keep yours, or take theirs."
              endContent={
                <Button
                  label="Take theirs"
                  size="sm"
                  onClick={() => {
                    setDraft(now);
                    setChanged(null);
                  }}
                />
              }
            />
          )}
          <WithNow show={now !== null && now.name !== draft.name} now={now?.name}>
            <TextInput
              label="Name"
              value={draft.name}
              onChange={(name) => change({ name })}
              isRequired
              {...statusOf(errors, 'name')}
            />
          </WithNow>
          <WithNow
            show={now !== null && now.price !== draft.price}
            now={changed && <MoneyText amount={changed.price} color="inherit" />}
          >
            <MoneyInput
              label="Price"
              value={draft.price === null ? null : money(draft.price)}
              onChange={(price) => change({ price })}
              isRequired
              {...(errors.price ? { error: errors.price } : {})}
            />
          </WithNow>
          <WithNow show={now !== null && now.sku !== draft.sku} now={now?.sku || 'none'}>
            <TextInput
              label="SKU"
              description="Your own code for it, if you use one. Cashiers can search by it."
              value={draft.sku}
              onChange={(sku) => change({ sku })}
              isOptional
              {...statusOf(errors, 'sku')}
            />
          </WithNow>
          <WithNow
            show={now !== null && now.taxRateId !== draft.taxRateId}
            now={taxOptions(taxRates, changed?.taxRate ?? null).find(({ value }) => value === now?.taxRateId)?.label}
          >
            <Selector
              label="Tax"
              options={taxOptions(taxRates, product?.taxRate ?? null)}
              value={draft.taxRateId}
              onChange={(taxRateId) => taxRateId && change({ taxRateId })}
              {...(taxRates.length === 0 ? { description: 'Your shop has no tax rate yet.' } : {})}
              {...statusOf(errors, 'taxRateId')}
            />
          </WithNow>
          <HStack gap={2} justify="end">
            <Button label="Cancel" onClick={onClose} />
            <Button label={product ? 'Save' : 'Add product'} type="submit" variant="primary" isLoading={busy} />
          </HStack>
        </VStack>
      </form>
    </Dialog>
  );
}

/** A field, with what someone else saved in it when that differs from what was typed. */
function WithNow({ show, now, children }: { show: boolean; now: ReactNode; children: ReactNode }) {
  return (
    <VStack gap={1}>
      {children}
      {show && (
        <Text size="sm" color="secondary">
          Now saved: {now}
        </Text>
      )}
    </VStack>
  );
}
