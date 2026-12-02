import { z } from 'zod';
import { applyBps } from './money';
import { codeSchema, idSchema, isoDateSchema } from './sync';

/** Travel & expense policy engine. Amounts are minor units of the cost centre's base currency unless stated. */
export type Category = 'MEALS' | 'LODGING' | 'TRANSPORT' | 'MILEAGE' | 'PER_DIEM' | 'OTHER';
export type Tier = 'A' | 'B';

export interface Policy {
  mealsCapPerDay: number;
  lodgingCapPerNight: Record<Tier, number>;
  perDiem: Record<Tier, number>;
  /** Partial travel days (departure/return) are paid at this share of the per-diem. */
  partialDayBps: number;
  /** Per-diem deduction for each meal provided (breakfast, lunch, dinner). */
  mealDeductionBps: number;
  mileageRatePerKm: number;
  receiptThreshold: number;
  fxToleranceBps: number;
}

export interface LineInput {
  category: Category;
  date: string;
  currency: string;
  /** Amount in the receipt currency (minor units); for MILEAGE the distance in km, for PER_DIEM the number of days ×100 (e.g. 150 = 1.5 days). */
  amount: number;
  /** Units of base currency per 1 unit of receipt currency (decimal string), "1" for base currency. */
  fxRate: string;
  tier: Tier;
  mealsProvided: number;
  receiptRef: string | null;
  justification: string;
}

export interface LineResult {
  baseAmount: number;
  allowed: number;
  violations: string[];
  /** A blocking violation cannot be approved even with justification. */
  blocking: boolean;
}

/** Convert with a decimal-string rate without floating drift (rate up to 8 decimals). */
export function convert(amount: number, rate: string): number {
  const [i = '0', f = ''] = rate.split('.');
  const scale = 10 ** Math.min(8, f.length);
  const r = Number(i + f.slice(0, 8).padEnd(Math.min(8, f.length), '0'));
  return Math.round((amount * r) / scale);
}

export function evaluateLine(p: Policy, l: LineInput, referenceRate?: string): LineResult {
  const violations: string[] = [];
  let blocking = false;
  let baseAmount: number;
  let cap = Number.POSITIVE_INFINITY;
  switch (l.category) {
    case 'MILEAGE':
      baseAmount = l.amount * p.mileageRatePerKm;
      break;
    case 'PER_DIEM': {
      const fullDays = Math.floor(l.amount / 100);
      const partial = l.amount % 100 ? 1 : 0;
      const rate = p.perDiem[l.tier];
      const gross = fullDays * rate + partial * applyBps(rate, p.partialDayBps);
      baseAmount = Math.max(0, gross - l.mealsProvided * applyBps(rate, p.mealDeductionBps));
      break;
    }
    default:
      baseAmount = convert(l.amount, l.fxRate);
  }
  if (l.category === 'MEALS') cap = p.mealsCapPerDay;
  if (l.category === 'LODGING') cap = p.lodgingCapPerNight[l.tier];
  if (baseAmount > cap) violations.push(`${l.category} above the ${cap} cap`);
  if (!['MILEAGE', 'PER_DIEM'].includes(l.category) && baseAmount >= p.receiptThreshold && !l.receiptRef) {
    violations.push('Receipt required');
    blocking = true;
  }
  if (referenceRate && l.fxRate !== '1') {
    const ref = Number(referenceRate);
    if (Math.abs(Number(l.fxRate) - ref) > (ref * p.fxToleranceBps) / 10_000) violations.push(`Exchange rate ${l.fxRate} differs from reference ${referenceRate} by more than ${p.fxToleranceBps / 100}%`);
  }
  if (l.category === 'OTHER' && l.justification.trim().length < 10) {
    violations.push('OTHER expenses need a justification');
    blocking = true;
  }
  if (violations.length && !blocking && l.justification.trim().length < 10) blocking = true;
  return { baseAmount, allowed: Math.min(baseAmount, cap), violations, blocking };
}

export function settlement(approvedTotal: number, advance: number): { reimburse: number; employeeOwes: number } {
  const net = approvedTotal - advance;
  return { reimburse: Math.max(0, net), employeeOwes: Math.max(0, -net) };
}

export const claimSchema = z.object({
  id: idSchema,
  costCentre: codeSchema,
  purpose: z.string().min(5).max(160),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  advanceId: idSchema.nullable().optional(),
  lines: z
    .array(z.object({
      id: idSchema,
      category: z.enum(['MEALS', 'LODGING', 'TRANSPORT', 'MILEAGE', 'PER_DIEM', 'OTHER']),
      date: isoDateSchema,
      currency: z.string().regex(/^[A-Z]{3}$/),
      amount: z.number().int().positive(),
      fxRate: z.string().regex(/^\d{1,9}(\.\d{1,8})?$/),
      tier: z.enum(['A', 'B']),
      mealsProvided: z.number().int().min(0).max(3),
      receiptRef: z.string().regex(/^[A-Z0-9][A-Z0-9_/-]{2,39}$/i).nullable(),
      justification: z.string().max(300).default(''),
    }))
    .min(1)
    .max(100),
});
export type ClaimInput = z.infer<typeof claimSchema>;
