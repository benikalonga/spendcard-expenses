import type { Table } from 'dexie';
import type { Category, LineInput, Policy } from '@spendcard/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface CostCentre { id: string; code: string; name: string; currency: 'USD' | 'CDF' | 'EUR' | 'XAF'; policy: Policy }
export interface FxRate { id: string; base: string; currency: string; rate: string }
export interface Advance { id: string; costCentre: string; employeeCode: string; amount: number; purpose: string; status: 'ISSUED' | 'SETTLED'; issuedBy: string }
export interface ClaimLine extends LineInput { id: string; category: Category; baseAmount: number; allowed: number; violations: string[] }
export interface Claim extends Pending {
  id: string; costCentre: string; claimNo: number | null; employeeCode: string; purpose: string; startDate: string; endDate: string; advanceId: string | null;
  claimed: number; allowed: number; status: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'PAID'; approver: string | null; decisionNote: string | null;
  reimbursed: number | null; employeeOwes: number | null; paidRef: string | null; lines: ClaimLine[];
}
/** Local-only draft, never synced until submitted. */
export interface Draft { id: string; costCentre: string; purpose: string; startDate: string; endDate: string; advanceId: string | null; lines: Array<LineInput & { id: string }> }

class SpendDb extends BaseDb {
  declare costCentres: Table<CostCentre, string>;
  declare fxRates: Table<FxRate, string>;
  declare advances: Table<Advance, string>;
  declare claims: Table<Claim, string>;
  declare drafts: Table<Draft, string>;

  constructor() {
    super('spendcard');
    this.version(1).stores({
      ...BASE_STORES,
      costCentres: 'id',
      fxRates: 'id',
      advances: 'id, employeeCode, status',
      claims: 'id, costCentre, employeeCode, status',
      drafts: 'id',
    });
  }
}

export const db = new SpendDb();

export const ENTITY_TABLES: Record<string, string> = {
  costCentre: 'costCentres',
  fxRate: 'fxRates',
  advance: 'advances',
  claim: 'claims',
};
