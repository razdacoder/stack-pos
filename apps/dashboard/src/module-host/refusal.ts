import { moduleErrorCodes } from '@stackpos/core';
import type { ApiFailure } from './modules-api';

/** What to tell the owner when the API refuses a module change (spec 0004, AC-6 to AC-9). */
export function refusalMessage(moduleName: string, failure: ApiFailure): string {
  switch (failure.code) {
    case moduleErrorCodes.primaryModule:
      return `${moduleName} is this business's main module, so it always stays on.`;
    case moduleErrorCodes.moduleHasOpenOrders: {
      const count = failure.openOrders;
      const orders = count === undefined ? 'open orders' : `${count} open ${count === 1 ? 'order' : 'orders'}`;
      return `${moduleName} still has ${orders}. Complete or void them, then try again.`;
    }
    case moduleErrorCodes.invalidSettings: {
      if (!failure.issues?.length) return 'Some settings are not valid.';
      const fields = failure.issues.map((i) => `${i.path.join('.') || 'settings'} (${i.message})`).join(', ');
      return `Some settings are not valid: ${fields}.`;
    }
    case moduleErrorCodes.restartTooSoon:
      return 'A restart was just requested. Wait half a minute, then try again.';
    default:
      return failure.message || 'The change could not be saved.';
  }
}
