import {
  parseMoneyInput,
  setupBranchSchema,
  setupBusinessSchema,
  setupCodeCheckSchema,
  setupCurrency,
  setupErrorCodes,
  setupOwnerSchema,
  setupRequestSchema,
  setupTaxSchema,
  suggestBranchCode,
  type SetupRequest,
  type SetupStatus,
} from '@stackpos/core';
import type { ApiRefusal } from '../server/answer';
import { readForm, type FieldErrors } from '../shared/form';

export const STEPS = ['code', 'business', 'branch', 'tax', 'owner', 'review'] as const;
export type StepKey = (typeof STEPS)[number];

export const STEP_NAMES: Record<StepKey, string> = {
  code: 'Setup code',
  business: 'Your business',
  branch: 'First branch',
  tax: 'Tax',
  owner: 'You, the owner',
  review: 'Review',
};

/** Every answer as it was typed. It lives in the page only; a reload starts again (spec 0009). */
export interface Draft {
  readonly code: string;
  readonly business: {
    readonly name: string;
    readonly type: string;
    readonly currencyCode: string;
    readonly timezone: string;
    readonly locale: string;
  };
  readonly branch: {
    readonly name: string;
    /** Null until someone types one: then the suggestion from the name no longer counts. */
    readonly code: string | null;
    readonly address: string;
    readonly phoneNumber: string;
  };
  readonly tax: {
    readonly charges: boolean;
    readonly name: string;
    readonly rate: string;
    readonly inclusive: boolean | null;
  };
  readonly owner: { readonly name: string; readonly email: string; readonly password: string; readonly pin: string };
}

/** Naira shops start with VAT filled in; elsewhere tax starts off. */
const taxFor = (currencyCode: string): Draft['tax'] =>
  currencyCode === 'NGN'
    ? { charges: true, name: 'VAT', rate: '7.5', inclusive: null }
    : { charges: false, name: '', rate: '', inclusive: null };

export function emptyDraft(businessTypes: SetupStatus['businessTypes']): Draft {
  const available = businessTypes.filter((type) => type.available);
  const [only] = available;
  return {
    code: '',
    business: {
      name: '',
      type: only && available.length === 1 ? only.key : '',
      currencyCode: 'NGN',
      timezone: '',
      locale: setupCurrency('NGN')?.locale ?? 'en-NG',
    },
    branch: { name: '', code: null, address: '', phoneNumber: '' },
    tax: taxFor('NGN'),
    owner: { name: '', email: '', password: '', pin: '' },
  };
}

/** Picking a currency also suggests how amounts are written, and whether tax starts on. */
export function withCurrency(draft: Draft, currencyCode: string): Draft {
  const { business, tax } = draft;
  const before = taxFor(business.currencyCode);
  const untouched =
    tax.charges === before.charges &&
    tax.name === before.name &&
    tax.rate === before.rate &&
    tax.inclusive === before.inclusive;
  return {
    ...draft,
    business: { ...business, currencyCode, locale: setupCurrency(currencyCode)?.locale ?? business.locale },
    tax: untouched ? taxFor(currencyCode) : tax,
  };
}

export const branchCode = ({ name, code }: Draft['branch']): string => code ?? suggestBranchCode(name);

/** A typed percentage as basis points (7.5 is 750), or a reason it can't be read. No floats on the way. */
export function readRate(text: string): number | string {
  const read = parseMoneyInput(text.replace('%', '').trim(), { minorUnitDigits: 2, decimalSeparator: ',' });
  if (!read.ok) return read.reason === 'too_many_decimals' ? 'Use at most 2 decimals' : 'Enter a number, such as 7.5';
  return read.minor ?? 'Enter a rate';
}

const branchOf = ({ branch }: Draft) => ({ ...branch, code: branchCode(branch) });

function taxOf({ tax }: Draft) {
  const rateBp = readRate(tax.rate);
  return {
    name: tax.name,
    rateBp: typeof rateBp === 'number' ? rateBp : 0,
    ...(tax.inclusive === null ? {} : { inclusive: tax.inclusive }),
  };
}

/** What one step still needs, read with the schemas the server uses. */
export function stepErrors(step: StepKey, draft: Draft): FieldErrors {
  const check = (): ReturnType<typeof readForm> | null => {
    switch (step) {
      case 'code':
        return readForm(setupCodeCheckSchema, draft);
      case 'business':
        return readForm(setupBusinessSchema, draft.business);
      case 'branch':
        return readForm(setupBranchSchema, branchOf(draft));
      case 'tax':
        return draft.tax.charges ? readForm(setupTaxSchema, taxOf(draft)) : null;
      case 'owner':
        return readForm(setupOwnerSchema, draft.owner);
      case 'review':
        return null;
    }
  };
  const result = check();
  const errors = !result || result.ok ? {} : result.errors;
  const rate = step === 'tax' && draft.tax.charges ? readRate(draft.tax.rate) : 0;
  return typeof rate === 'string' ? { ...errors, rateBp: rate } : errors;
}

/** Everything the review sends, or the first step that needs another look. */
export function requestOf(draft: Draft): { ok: true; request: SetupRequest } | { ok: false; step: StepKey } {
  const step = STEPS.find((key) => Object.keys(stepErrors(key, draft)).length > 0);
  if (step) return { ok: false, step };
  const form = readForm(setupRequestSchema, {
    code: draft.code,
    business: draft.business,
    branch: branchOf(draft),
    ...(draft.tax.charges ? { tax: taxOf(draft) } : {}),
    owner: draft.owner,
  });
  return form.ok ? { ok: true, request: form.data } : { ok: false, step: 'code' };
}

/** The step a refused answer belongs to, with its messages by field. */
export function refusedStep({ code, issues }: ApiRefusal): { step: StepKey; errors: FieldErrors } | null {
  if (code === setupErrorCodes.codeInvalid) return { step: 'code', errors: { code: setupRefusal(code, '') } };
  if (code === setupErrorCodes.typeUnavailable) return { step: 'business', errors: { type: setupRefusal(code, '') } };
  const step = STEPS.find((key) => key === issues?.[0]?.path[0]);
  if (!step) return null;
  const errors: Record<string, string> = {};
  for (const { path, message } of issues ?? []) {
    if (path[0] === step) errors[path.slice(1).join('.') || step] ??= message;
  }
  return { step, errors };
}

/** Plain words for each refusal of the setup routes. */
export function setupRefusal(code: string, message: string): string {
  switch (code) {
    case setupErrorCodes.codeInvalid:
      return 'This is not the setup code. Check it and type it again.';
    case setupErrorCodes.codeMissing:
      return 'The server has no setup code yet. Set SETUP_CODE in its settings, restart it, then come back here.';
    case setupErrorCodes.typeUnavailable:
      return 'This type of business is not ready yet. Pick another one.';
    case 'too_many_requests':
      return 'Too many tries. Wait a minute, then try again.';
    case 'unreachable':
      return 'The server did not answer. Your answers are still here: try again.';
    default:
      return message;
  }
}
