import { emit } from '../sync/engine';
import { pool, withTx } from './pool';

/** Illustrative policy values; replace them with your travel policy. */
const POLICY = {
  mealsCapPerDay: 4_000, lodgingCapPerNight: { A: 15_000, B: 9_000 }, perDiem: { A: 6_000, B: 4_000 },
  partialDayBps: 7_500, mealDeductionBps: 2_000, mileageRatePerKm: 45, receiptThreshold: 2_500, fxToleranceBps: 500,
};
const CCS = [['COSTCENTRE_001', 'Field operations'], ['COSTCENTRE_002', 'Sales']] as const;
const FX = [['USD', 'CDF', '0.00035'], ['USD', 'EUR', '1.08'], ['USD', 'XAF', '0.00165']] as const;

async function main(): Promise<void> {
  await withTx(async (conn) => {
    for (const [code, name] of CCS) {
      await conn.query('INSERT IGNORE INTO cost_centres (code, name, currency, policy) VALUES (?, ?, ?, ?)', [code, name, 'USD', JSON.stringify(POLICY)]);
      await emit(conn, [{ entity: 'costCentre', id: code, scope: code, data: { id: code, code, name, currency: 'USD', policy: POLICY } }]);
    }
    for (const [base, currency, rate] of FX) {
      await conn.query('INSERT IGNORE INTO fx_reference (base_currency, currency, rate) VALUES (?, ?, ?)', [base, currency, rate]);
      await emit(conn, [{ entity: 'fxRate', id: `${base}:${currency}`, data: { id: `${base}:${currency}`, base, currency, rate } }]);
    }
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
