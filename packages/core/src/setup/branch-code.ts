const MAX_LENGTH = 6;

/** A code to start from: the first word of the branch's name in capitals, or `MAIN` when little is left of it. */
export function suggestBranchCode(name: string): string {
  const [word = ''] = name.normalize('NFD').replace(/\p{M}/gu, '').trim().split(/\s+/);
  const code = word
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, MAX_LENGTH);
  return code.length < 2 ? 'MAIN' : code;
}
