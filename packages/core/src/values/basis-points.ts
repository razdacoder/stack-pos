import { z } from 'zod';
import { contract } from '../contracts/registry.js';
import { ValueError } from './errors.js';

/** The largest basis point value: 10000 bp = 100%. */
export const MAX_BASIS_POINTS = 10_000;

/** A rate or percentage in basis points (750 = 7.5%), an integer from 0 to 10000. */
export const basisPointsSchema = contract(z.int().min(0).max(MAX_BASIS_POINTS).brand<'BasisPoints'>(), {
  id: 'BasisPoints',
  boundary: 'value',
  rust: 'crate::BasisPoints',
});
export type BasisPoints = z.infer<typeof basisPointsSchema>;

/** Builds BasisPoints; throws a ValueError outside 0 to 10000 or when not an integer. */
export function basisPoints(value: number): BasisPoints {
  if (!Number.isInteger(value) || value < 0 || value > MAX_BASIS_POINTS) {
    throw new ValueError('basis_points_out_of_range', `basis points must be an integer from 0 to 10000, got ${value}`);
  }
  return value as BasisPoints;
}
