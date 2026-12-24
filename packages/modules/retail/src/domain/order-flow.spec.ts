// covers: spec 0007 AC-17 (state keys and moves are permanent).
import { readFileSync } from 'node:fs';
import { flowKeys, missingFlowKeys, type FlowKeys } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { retailOrderFlow } from './index.js';

const committed = JSON.parse(readFileSync(new URL('order-flow.keys.json', import.meta.url), 'utf8')) as FlowKeys;

describe('retail order flow', () => {
  it('still has every committed state and move', () => {
    expect(missingFlowKeys(retailOrderFlow, committed), 'retire a state instead of removing it').toEqual([]);
  });

  it('lists every state and move it has, so new ones become permanent too', () => {
    expect(flowKeys(retailOrderFlow), 'add the new keys to order-flow.keys.json').toEqual(committed);
  });
});
