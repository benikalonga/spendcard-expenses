import { describe, expect, it } from 'vitest';
import { convert, evaluateLine, settlement, type LineInput, type Policy } from './expenses';

const policy: Policy = {
  mealsCapPerDay: 4_000, lodgingCapPerNight: { A: 15_000, B: 9_000 }, perDiem: { A: 6_000, B: 4_000 },
  partialDayBps: 7_500, mealDeductionBps: 2_000, mileageRatePerKm: 45, receiptThreshold: 2_500, fxToleranceBps: 500,
};
const line = (o: Partial<LineInput>): LineInput => ({ category: 'MEALS', date: '2026-11-10', currency: 'USD', amount: 3_000, fxRate: '1', tier: 'A', mealsProvided: 0, receiptRef: 'R-001', justification: '', ...o });

describe('convert', () => {
  it('uses decimal-string rates exactly', () => {
    expect(convert(1_000_000, '0.00035')).toBe(350);
    expect(convert(12_345, '1.1')).toBe(13_580);
  });
});

describe('evaluateLine', () => {
  it('passes a compliant meal', () => {
    expect(evaluateLine(policy, line({}))).toEqual({ baseAmount: 3_000, allowed: 3_000, violations: [], blocking: false });
  });
  it('caps lodging by tier and blocks unexplained violations', () => {
    const r = evaluateLine(policy, line({ category: 'LODGING', amount: 12_000, tier: 'B' }));
    expect(r).toMatchObject({ allowed: 9_000, blocking: true });
    expect(evaluateLine(policy, line({ category: 'LODGING', amount: 12_000, tier: 'B', justification: 'Only hotel available near site' })).blocking).toBe(false);
  });
  it('requires receipts above the threshold (blocking)', () => {
    expect(evaluateLine(policy, line({ receiptRef: null })).violations).toContain('Receipt required');
    expect(evaluateLine(policy, line({ amount: 2_000, receiptRef: null })).violations).toEqual([]);
  });
  it('computes mileage and per-diem with partial days and meal deductions', () => {
    expect(evaluateLine(policy, line({ category: 'MILEAGE', amount: 120, receiptRef: null })).baseAmount).toBe(5_400);
    // 2.5 days tier A: 2 × 60 + 75 % × 60 = 165.00, minus 2 meals × 20 % × 60 = 24.00 → 141.00
    expect(evaluateLine(policy, line({ category: 'PER_DIEM', amount: 250, mealsProvided: 2, receiptRef: null })).baseAmount).toBe(14_100);
  });
  it('flags exchange rates outside tolerance', () => {
    const r = evaluateLine(policy, line({ currency: 'CDF', amount: 5_000_000, fxRate: '0.0004', justification: 'Rate from airport exchange office' }), '0.00035');
    expect(r.violations.join()).toMatch(/differs from reference/);
    expect(r.baseAmount).toBe(2_000);
  });
});

describe('settlement', () => {
  it('nets the advance', () => {
    expect(settlement(50_000, 30_000)).toEqual({ reimburse: 20_000, employeeOwes: 0 });
    expect(settlement(20_000, 30_000)).toEqual({ reimburse: 0, employeeOwes: 10_000 });
  });
});
