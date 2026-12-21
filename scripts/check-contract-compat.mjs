// `pnpm check:contracts`: the N−1 compatibility gate for till facing contracts (spec 0002).
//
// Baseline rule: among `v*` tags (newest first, by version), the newest whose `x-protocol-version` is
// lower than the current one; if none is lower, the newest `v*` tag. With no `v*` tag at all, it compares
// against `git merge-base HEAD main` and only reports (nothing is deployed yet).
// It fails on a breaking change unless PROTOCOL_VERSION is higher than the baseline's, in which case it
// passes with a loud warning (the server must then accept N and N−1 side by side, feature 9).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { compareContracts, compareOpenApi } from './contract-compat.mjs';

const CONTRACTS = 'packages/core/generated/contracts.schema.json';
const OPENAPI = 'apps/api/openapi.json';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const tryGit = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};
// A git failure must never read as "nothing to compare" (that would be a false pass), so it stops the gate.
const fail = (message) => {
  console.error(`contracts: ${message}`);
  process.exit(1);
};
const mustGit = (...args) =>
  tryGit(...args) ?? fail(`git ${args.join(' ')} failed; the gate needs full history (fetch-depth: 0).`);
// A ref that exists but has no such file yet (released before the file existed) has nothing to break.
const readAt = (ref, path) => {
  const text = tryGit('show', `${ref}:${path}`);
  if (text !== null) return text ? JSON.parse(text) : {};
  mustGit('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  return {};
};
const versionOf = (doc) => (typeof doc['x-protocol-version'] === 'number' ? doc['x-protocol-version'] : 0);

const currentContracts = JSON.parse(readFileSync(CONTRACTS, 'utf8'));
const currentOpenApi = JSON.parse(readFileSync(OPENAPI, 'utf8'));
const current = versionOf(currentContracts);

mustGit('rev-parse', '--git-dir');
const tags = mustGit('tag', '--list', 'v*', '--sort=-version:refname').split('\n').filter(Boolean);
let baseline = null;
let reportOnly = false;
if (tags.length > 0) {
  baseline = tags.find((tag) => versionOf(readAt(tag, CONTRACTS)) < current) ?? tags[0];
} else {
  baseline = tryGit('merge-base', 'HEAD', 'main') ?? tryGit('merge-base', 'HEAD', 'origin/main');
  reportOnly = true;
}
if (!baseline) {
  console.log('contracts: no v* tag and no merge base with main, nothing to compare against.');
  process.exit(0);
}

const baseContracts = readAt(baseline, CONTRACTS);
const baseVersion = versionOf(baseContracts);
const breaking = [
  ...compareContracts(baseContracts, currentContracts),
  ...compareOpenApi(readAt(baseline, OPENAPI), currentOpenApi),
];

const label = reportOnly
  ? `merge base ${String(baseline).slice(0, 12)} (report only, no v* tag yet)`
  : `tag ${baseline}`;
console.log(`contracts: comparing against ${label}, protocol ${baseVersion} → ${current}`);
if (breaking.length === 0) {
  console.log('contracts: no breaking changes.');
  process.exit(0);
}
const list = breaking.map((b) => `  - ${String(b)}`).join('\n');
if (reportOnly) {
  console.log(`contracts: breaking changes (allowed before the first release):\n${list}`);
  process.exit(0);
}
if (current > baseVersion) {
  console.warn(
    `\n!!! WARNING: breaking changes allowed by protocol bump (${baseVersion} → ${current}).\n` +
      `!!! The server must keep accepting protocol ${baseVersion} (N−1) for these:\n${list}\n`,
  );
  process.exit(0);
}
console.error(
  `contracts: breaking changes for tills one version behind:\n${list}\n` +
    'Make the change additive (optional fields, new contracts), or bump PROTOCOL_VERSION in ' +
    'packages/core/src/contracts/sync/protocol.ts and handle both versions on the server.',
);
process.exit(1);
