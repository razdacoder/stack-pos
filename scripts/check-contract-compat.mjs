// `pnpm check:contracts`: the N−1 compatibility gate for till facing contracts (spec 0002).
//
// Baseline rule: the newest release tag (`vMAJOR.MINOR.PATCH`, prereleases ignored) reachable from HEAD.
// Without a protocol bump that is the release tills run, so a breaking change fails. With a bump of exactly
// one, it passes with a loud warning (the server must then accept N and N−1 side by side, feature 9). A
// protocol that goes backwards or jumps by more than one fails. With no release tag at all, it compares
// against `git merge-base HEAD main` and only reports (nothing is deployed yet). A git failure fails.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { compareContracts, compareOpenApi, pickBaseline, verdict } from './contract-compat.mjs';

const CONTRACTS = 'packages/contracts-schema/generated/contracts.schema.json';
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
const tags = mustGit('tag', '--merged', 'HEAD', '--list', 'v*').split('\n').filter(Boolean);
let baseline = pickBaseline(tags);
let reportOnly = false;
if (!baseline) {
  baseline = tryGit('merge-base', 'HEAD', 'main') ?? tryGit('merge-base', 'HEAD', 'origin/main');
  reportOnly = true;
}
if (!baseline) {
  console.log('contracts: no release tag and no merge base with main, nothing to compare against.');
  process.exit(0);
}

const baseContracts = readAt(baseline, CONTRACTS);
const baseVersion = versionOf(baseContracts);
const breaking = [
  ...compareContracts(baseContracts, currentContracts),
  ...compareOpenApi(readAt(baseline, OPENAPI), currentOpenApi),
];

const label = reportOnly ? `merge base ${baseline.slice(0, 12)} (report only, no release tag yet)` : `tag ${baseline}`;
console.log(`contracts: comparing against ${label}, protocol ${baseVersion} → ${current}`);
const outcome = verdict(baseVersion, current, breaking.map(String), reportOnly);
console[outcome.level](outcome.message);
process.exit(outcome.code);
