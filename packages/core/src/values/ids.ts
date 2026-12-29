import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { contract } from '../contracts/registry.js';
import { ValueError } from './errors.js';

/** Lowercase, hyphenated UUIDv7 (version nibble 7, RFC 4122 variant). */
export const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Defines a branded UUIDv7 ID kind, registered as `<Kind>Id` and replaced by `crate::ids::<Kind>Id` in Rust. */
export function defineId<K extends string>(kind: K): z.ZodType<string & z.core.$brand<`${K}Id`>, string> {
  const schema = z.string().regex(UUID_V7) as unknown as z.ZodType<string & z.core.$brand<`${K}Id`>, string>;
  return contract(schema, { id: `${kind}Id`, boundary: 'value', rust: `crate::ids::${kind}Id` });
}

/** Generates a new ID of any kind (UUIDv7, time ordered). */
export function newId<S extends z.ZodType<string>>(schema: S): z.infer<S> {
  const parsed = schema.safeParse(uuidv7());
  if (!parsed.success) {
    throw new ValueError('id_invalid', 'generated ID failed its own schema');
  }
  return parsed.data;
}

/** A paired till (desktop device). */
export const tillIdSchema = defineId('Till');
export type TillId = z.infer<typeof tillIdSchema>;

/** A background job run by the worker. */
export const jobIdSchema = defineId('Job');
export type JobId = z.infer<typeof jobIdSchema>;

/** A shop location of the business. */
export const branchIdSchema = defineId('Branch');
export type BranchId = z.infer<typeof branchIdSchema>;

/** A named set of staff permissions. */
export const roleIdSchema = defineId('Role');
export type RoleId = z.infer<typeof roleIdSchema>;

/** A staff member who signs in to the dashboard or a till. */
export const userIdSchema = defineId('User');
export type UserId = z.infer<typeof userIdSchema>;

/** A catalog category (may nest). */
export const categoryIdSchema = defineId('Category');
export type CategoryId = z.infer<typeof categoryIdSchema>;

/** A catalog product; its variants carry the prices. */
export const productIdSchema = defineId('Product');
export type ProductId = z.infer<typeof productIdSchema>;

/** A sellable variant of a product (size, colour, or the default). */
export const variantIdSchema = defineId('Variant');
export type VariantId = z.infer<typeof variantIdSchema>;

/** A tax rate applied to products. */
export const taxRateIdSchema = defineId('TaxRate');
export type TaxRateId = z.infer<typeof taxRateIdSchema>;

/** A group of modifiers offered on a product. */
export const modifierGroupIdSchema = defineId('ModifierGroup');
export type ModifierGroupId = z.infer<typeof modifierGroupIdSchema>;

/** An option within a modifier group (extra cheese, starch). */
export const modifierIdSchema = defineId('Modifier');
export type ModifierId = z.infer<typeof modifierIdSchema>;

/** A reusable discount definition. */
export const discountIdSchema = defineId('Discount');
export type DiscountId = z.infer<typeof discountIdSchema>;

/** A customer of the business. */
export const customerIdSchema = defineId('Customer');
export type CustomerId = z.infer<typeof customerIdSchema>;

/** A sale or return recorded at a till. */
export const orderIdSchema = defineId('Order');
export type OrderId = z.infer<typeof orderIdSchema>;

/** One move of an order (its status history row), made by whoever makes the move. */
export const orderStatusEventIdSchema = defineId('OrderStatusEvent');
export type OrderStatusEventId = z.infer<typeof orderStatusEventIdSchema>;

/** One line of an order. */
export const orderItemIdSchema = defineId('OrderItem');
export type OrderItemId = z.infer<typeof orderItemIdSchema>;

/** Money in or out against an order (negative is a refund). */
export const paymentIdSchema = defineId('Payment');
export type PaymentId = z.infer<typeof paymentIdSchema>;

/** A configured payment method provider. */
export const paymentProviderIdSchema = defineId('PaymentProvider');
export type PaymentProviderId = z.infer<typeof paymentProviderIdSchema>;

/** A cashier's shift on one till. */
export const shiftIdSchema = defineId('Shift');
export type ShiftId = z.infer<typeof shiftIdSchema>;

/** Cash paid into or out of a till drawer during a shift. */
export const cashMovementIdSchema = defineId('CashMovement');
export type CashMovementId = z.infer<typeof cashMovementIdSchema>;

/** An event a till pushed through sync, keyed by the till. */
export const syncEventIdSchema = defineId('SyncEvent');
export type SyncEventId = z.infer<typeof syncEventIdSchema>;

/** The business this deployment serves. */
export const businessIdSchema = defineId('Business');
export type BusinessId = z.infer<typeof businessIdSchema>;

/** One module settings row (business wide or for one branch). */
export const moduleSettingIdSchema = defineId('ModuleSetting');
export type ModuleSettingId = z.infer<typeof moduleSettingIdSchema>;

/** A modifier chosen on an order line. */
export const orderItemModifierIdSchema = defineId('OrderItemModifier');
export type OrderItemModifierId = z.infer<typeof orderItemModifierIdSchema>;

/** A tax applied to an order line. */
export const orderItemTaxIdSchema = defineId('OrderItemTax');
export type OrderItemTaxId = z.infer<typeof orderItemTaxIdSchema>;

/** A discount applied to an order or one of its lines. */
export const orderDiscountIdSchema = defineId('OrderDiscount');
export type OrderDiscountId = z.infer<typeof orderDiscountIdSchema>;

/** One opening of a cash drawer without a sale. */
export const drawerOpeningIdSchema = defineId('DrawerOpening');
export type DrawerOpeningId = z.infer<typeof drawerOpeningIdSchema>;

/** The thing a till event is about, whatever kind it is (its `entity` says which). */
export const entityIdSchema = defineId('Entity');
export type EntityId = z.infer<typeof entityIdSchema>;
