// covers: spec 0010 AC-17 (what a receipt's footer may hold).
import { describe, expect, it } from 'vitest';
import { branchUpdateSchema, footerSize } from './schemas.js';

const save = (receiptFooter?: string) => branchUpdateSchema.safeParse({ version: '7', name: ' Yaba ', receiptFooter });

describe('a branch save', () => {
  it('stores line ends as \\n and drops spaces at the end of lines', () => {
    expect(save('Thank you  \r\nNo refunds\t\rCome again').data).toMatchObject({
      name: 'Yaba',
      receiptFooter: 'Thank you\nNo refunds\nCome again',
    });
  });

  it('counts an empty footer as none', () => {
    expect(save(' \n  \r\n').data?.receiptFooter).toBeUndefined();
    expect(save().data?.receiptFooter).toBeUndefined();
    expect(footerSize(' \n ')).toEqual({ characters: 0, lines: 0 });
  });

  it('takes 300 characters and 6 lines, counted after tidying, and no more', () => {
    expect(save(`${'a'.repeat(300)}   `).success).toBe(true);
    expect(save('a'.repeat(301)).success).toBe(false);
    expect(save('1\n2\n3\n4\n5\n6').success).toBe(true);
    expect(save('1\n2\n3\n4\n5\n6\n7').success).toBe(false);
  });
});
