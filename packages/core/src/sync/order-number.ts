/** The digits an order number shows at least: `T03-000127`. A till past 999,999 orders just gets longer numbers. */
const SEQ_DIGITS = 6;

/** The number people read on an order: the code of the till that made it and that till's own counter (spec 0008). */
export function orderNumber(tillCode: string, orderSeq: number): string {
  return `${tillCode}-${String(orderSeq).padStart(SEQ_DIGITS, '0')}`;
}
