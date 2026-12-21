// Shared domain code for the API and the till UI: Zod schemas, pricing and workflow.
// It must stay free of vertical words (retail, laundry, restaurant) and of any I/O.
export * from './contracts/index.js';
export * from './system/status.js';
