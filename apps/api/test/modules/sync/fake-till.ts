// A till for the sync tests (spec 0008): it pairs, sells and syncs over HTTP the way the Rust till does.
import { randomBytes } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  buildPricingContext,
  DRAWER_OPENING_ENTITY,
  drawerOpeningIdSchema,
  entityIdSchema,
  errorResponseSchema,
  newId,
  orderIdSchema,
  orderItemIdSchema,
  orderStatusEventIdSchema,
  pairTillResponseSchema,
  paymentIdSchema,
  paymentRecordSchema,
  priceOrder,
  priceReturnLine,
  PROTOCOL_VERSION,
  resolveModuleState,
  syncEventIdSchema,
  syncPullLineSchema,
  syncPushResponseSchema,
  tillCreatedSchema,
  tillEventSchema,
  toOrderRows,
  toPricedOrder,
  toTimestamp,
  type LineInput,
  type OrderId,
  type OrderRows,
  type OrderTransition,
  type PreviousOrderRows,
  type PreviousTill,
  type PricingInput,
  type SyncPullLine,
  type SyncPushResponse,
  type TaxRateId,
  type TillEvent,
  type TillId,
  type UserId,
} from '@stackpos/core';
import { asOwner } from '../../support/sign-in.js';

export const newToken = () => `spt_${randomBytes(32).toString('base64url')}`;
export const errorOf = (res: { json(): unknown; body?: string }) => {
  const parsed = errorResponseSchema.safeParse(res.json());
  if (!parsed.success) throw new Error(`not an error: ${res.body}`);
  return parsed.data.error;
};

/** Adds a till through the dashboard route. */
export async function addTill(app: NestFastifyApplication, branchId: string, name = 'Front') {
  const res = await asOwner(app, { method: 'POST', url: '/api/v1/tills', payload: { name, branchId } });
  if (res.statusCode !== 201) throw new Error(`adding a till failed: ${res.body}`);
  return tillCreatedSchema.parse(res.json());
}

/** Sends the pairing request. Each call has its own address unless given one, to stay clear of the rate limit. */
let address = 0;
export function pairRequest(
  app: NestFastifyApplication,
  body: { code: string; token: string; protocolVersion?: number; previousTills?: PreviousTill[] },
  remoteAddress = `10.1.${Math.floor(++address / 250)}.${(address % 250) + 1}`,
) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/till/pair',
    remoteAddress,
    payload: { protocolVersion: PROTOCOL_VERSION, appVersion: '0.0.1', os: 'linux', ...body },
  });
}

/** What a test sells. */
export interface Goods {
  readonly unitPrice: number;
  readonly quantityMilli?: number;
  readonly taxRateId?: TaxRateId;
  readonly voided?: boolean;
  readonly itemId?: OrderRows['items'][number]['id'];
  readonly variantId?: OrderRows['items'][number]['variantId'];
}

const pricing = buildPricingContext({
  modules: [],
  state: resolveModuleState({ knownKeys: [], primaryModule: null, rows: [], gate: () => true, definitions: [] }),
  branchId: null as never,
  taxRates: [],
});

/** One pull, read to its end. */
export interface Pulled {
  readonly lines: SyncPullLine[];
  readonly start: Extract<SyncPullLine, { type: 'start' }>;
  readonly end: Extract<SyncPullLine, { type: 'end' }>;
  /** The rows of one table. */
  rows(table: string): Record<string, unknown>[];
}

/** Creating and dropping the databases of other test files can hold a transaction open for many seconds. */
const QUIET_WITHIN_MS = 60_000;
/** The timeout for a test file that calls `pullUntilQuiet`. */
export const QUIET_TEST_TIMEOUT_MS = 90_000;

export class FakeTill {
  epoch = '';
  cursor: string | undefined;
  unsent = 0;
  /** How far this till's clock runs ahead of the server's. */
  clockAheadMs = 12;
  protocolVersion = PROTOCOL_VERSION;
  private seq = 0;
  private orderSeq = 0;

  private constructor(
    private readonly app: NestFastifyApplication,
    readonly id: TillId,
    readonly code: string,
    readonly branchId: OrderRows['order']['branchId'],
    readonly token: string,
    readonly userId: UserId,
  ) {}

  /** Adds, pairs and pulls. */
  static async pair(
    app: NestFastifyApplication,
    branchId: string,
    userId: UserId,
    previousTills?: PreviousTill[],
  ): Promise<FakeTill> {
    const { pairingCode } = await addTill(app, branchId);
    const token = newToken();
    const res = await pairRequest(app, { code: pairingCode, token, ...(previousTills ? { previousTills } : {}) });
    if (res.statusCode !== 200) throw new Error(`pairing failed: ${res.body}`);
    const paired = pairTillResponseSchema.parse(res.json());
    const till = new FakeTill(app, paired.tillId, paired.tillCode, paired.branchId, token, userId);
    await till.pull();
    return till;
  }

  post(path: string, body: object, token = this.token) {
    return this.app.inject({
      method: 'POST',
      url: `/api/v1/till/${path}`,
      headers: { authorization: `Bearer ${token}` },
      payload: body,
    });
  }

  envelope(tillId = this.id) {
    return {
      protocolVersion: this.protocolVersion,
      tillId,
      sentAt: toTimestamp(new Date(Date.now() + this.clockAheadMs)),
    };
  }

  health() {
    return { appVersion: '0.0.1', os: 'linux', unsentCount: this.unsent, clockDriftMs: this.clockAheadMs };
  }

  sendPush(events: readonly TillEvent[], extra: { tillId?: TillId; epoch?: string } = {}) {
    return this.post('sync/push', {
      envelope: this.envelope(extra.tillId),
      health: this.health(),
      epoch: extra.epoch ?? this.epoch,
      events,
    });
  }

  async push(events: readonly TillEvent[], extra: { tillId?: TillId } = {}): Promise<SyncPushResponse> {
    const res = await this.sendPush(events, extra);
    if (res.statusCode !== 200) throw new Error(`push failed: ${res.statusCode} ${res.body}`);
    return syncPushResponseSchema.parse(res.json());
  }

  /** The outcomes of a push, in the order sent. */
  async outcomes(events: readonly TillEvent[], extra: { tillId?: TillId } = {}): Promise<string[]> {
    return (await this.push(events, extra)).results.map((result) => result.outcome);
  }

  sendPull(extra: { cursor?: string; epoch?: string; refreshOrderIds?: OrderId[] } = {}) {
    const { cursor = this.cursor, epoch = this.epoch, refreshOrderIds = [] } = extra;
    return this.post('sync/pull', {
      envelope: this.envelope(),
      health: this.health(),
      ...(cursor === undefined ? {} : { cursor, epoch }),
      refreshOrderIds,
    });
  }

  async pull(refreshOrderIds: OrderId[] = []): Promise<Pulled> {
    const pulled = parsePull(await this.sendPull({ refreshOrderIds }));
    this.cursor = pulled.end.cursor;
    this.epoch = pulled.start.epoch;
    return pulled;
  }

  /**
   * Pulls until nothing is left. A cursor never passes the oldest transaction still running on the whole Postgres
   * server, so a busy one (other test files) makes a pull repeat rows; that is harmless, but not to a test that counts.
   */
  async pullUntilQuiet(): Promise<void> {
    const deadline = Date.now() + QUIET_WITHIN_MS;
    while (Date.now() < deadline) {
      if ((await this.pull()).end.rowCount === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('the pull never came back empty');
  }

  event(type: string, entityId: string, payload: unknown, entity = 'order'): TillEvent {
    this.seq += 1;
    return tillEventSchema.parse({
      id: newId(syncEventIdSchema),
      seq: this.seq,
      entity,
      entityId: entityIdSchema.parse(entityId),
      type,
      payload,
    });
  }

  transition(orderId: OrderId, from: string | undefined, to: string, extra: Partial<OrderTransition> = {}) {
    return {
      id: newId(orderStatusEventIdSchema),
      orderId,
      ...(from === undefined ? {} : { from }),
      to,
      occurredAt: toTimestamp(new Date()),
      userId: this.userId,
      overrides: [],
      automatic: false,
      ...extra,
    };
  }

  /** Prices goods into order rows, as the selling screen will. */
  rows(
    goods: readonly Goods[],
    options: {
      orderId?: OrderId;
      previous?: OrderRows;
      discounts?: PricingInput['orderDiscounts'];
      order?: Partial<OrderRows['order']>;
    } = {},
  ): OrderRows {
    const orderId = options.orderId ?? options.previous?.order.id ?? newId(orderIdSchema);
    const ids = goods.map((g, i) => g.itemId ?? options.previous?.items[i]?.id ?? newId(orderItemIdSchema));
    const lines: LineInput[] = goods.map((g, i) => ({
      type: 'item',
      itemId: ids[i]!,
      lineNo: i + 1,
      strategy: 'unit',
      strategyInput: { unitPrice: g.unitPrice, quantityMilli: g.quantityMilli ?? 1000 },
      ...(g.taxRateId ? { taxes: [{ taxRateId: g.taxRateId, name: 'VAT', rateBp: 750, inclusive: false }] } : {}),
      ...(g.voided ? { voided: true } : {}),
    }));
    return this.toRows({ kind: 'sale', lines, orderDiscounts: options.discounts ?? [] }, orderId, {
      ...(options.previous ? { previous: options.previous } : {}),
      names: new Map(ids.map((id, i) => [id, goods[i]!])),
      order: options.order ?? {},
    });
  }

  /** A full return of a sale. */
  returnOf(sale: OrderRows): OrderRows {
    const lines: LineInput[] = toPricedOrder(sale).lines.map((line, i) => {
      const result = priceReturnLine(line, 0 - line.quantityMilli, newId(orderItemIdSchema), i + 1);
      if (!result.ok) throw new Error(JSON.stringify(result.issues));
      return { type: 'returned', line: result.line };
    });
    return this.toRows({ kind: 'return', lines, orderDiscounts: [] }, newId(orderIdSchema), {
      names: new Map(),
      order: { originalOrderId: sale.order.id },
    });
  }

  private toRows(
    input: Pick<PricingInput, 'kind' | 'lines'> & { orderDiscounts: NonNullable<PricingInput['orderDiscounts']> },
    orderId: OrderId,
    extra: {
      previous?: PreviousOrderRows;
      names: ReadonlyMap<string, Goods>;
      order: Partial<OrderRows['order']>;
    },
  ): OrderRows {
    const priced = priceOrder({ ...input, module: 'retail' }, pricing);
    if (!priced.ok) throw new Error(JSON.stringify(priced.issues));
    const occurredAt = toTimestamp(new Date());
    const rows = toOrderRows(
      priced.order,
      {
        orderId,
        module: 'retail',
        branchId: this.branchId,
        userId: this.userId,
        occurredAt,
        lines: new Map(
          priced.order.lines.map((line) => {
            const goods = extra.names.get(line.itemId);
            const variantId = goods?.variantId;
            return [
              line.itemId,
              {
                productName: 'Zobo',
                ...(variantId ? { variantId } : {}),
                ...(goods?.voided ? { voidedAt: occurredAt, voidedByUserId: this.userId } : {}),
              },
            ];
          }),
        ),
      },
      extra.previous,
    );
    return { ...rows, order: { ...rows.order, ...extra.order } };
  }

  saved(order: OrderRows): TillEvent {
    this.orderSeq += 1;
    const { id } = order.order;
    const transition = this.transition(id, undefined, 'open');
    return this.event('order.saved', id, { order, orderSeq: this.orderSeq, transition });
  }

  edited(order: OrderRows, baseRevision = 1): TillEvent {
    return this.event('order.edited', order.order.id, { order, baseRevision, userId: this.userId });
  }

  paid(orderId: OrderId, amount: number, extra: object = {}): TillEvent {
    const payment = paymentRecordSchema.parse({
      id: newId(paymentIdSchema),
      orderId,
      method: 'cash',
      amount,
      status: 'succeeded',
      userId: this.userId,
      occurredAt: toTimestamp(new Date()),
      ...extra,
    });
    return this.event('payment.recorded', orderId, { payment });
  }

  /** The drawer opened without a sale (spec 0010). */
  drawerOpened(userId: string = this.userId, at = new Date()): TillEvent {
    return this.event(
      'drawer.opened',
      newId(drawerOpeningIdSchema),
      { userId, occurredAt: toTimestamp(at) },
      DRAWER_OPENING_ENTITY,
    );
  }

  completed(orderId: OrderId): TillEvent {
    return this.event('order.moved', orderId, {
      transition: this.transition(orderId, 'open', 'completed', { automatic: true }),
    });
  }

  /** A whole cash sale: its rows and its three events. */
  sale(goods: readonly Goods[] = [{ unitPrice: 1000 }]) {
    const order = this.rows(goods);
    const { id, total } = order.order;
    return { id, order, events: [this.saved(order), this.paid(id, total), this.completed(id)] };
  }
}

/** Reads a finished pull. Throws when it broke off. */
export function parsePull(res: { statusCode: number; body: string }): Pulled {
  if (res.statusCode !== 200) throw new Error(`pull failed: ${res.statusCode} ${res.body}`);
  const lines = res.body
    .split('\n')
    .filter((text) => text !== '')
    .map((text) => syncPullLineSchema.parse(JSON.parse(text)));
  const start = lines[0];
  const end = lines.at(-1);
  if (start?.type !== 'start' || end?.type !== 'end') throw new Error('the pull broke off');
  const rowLines = lines.filter((line) => line.type === 'row');
  if (rowLines.length !== end.rowCount) throw new Error('the pull lost rows');
  return {
    lines,
    start,
    end,
    rows: (table) => rowLines.filter((l) => l.table === table).map((l) => l.row as Record<string, unknown>),
  };
}
