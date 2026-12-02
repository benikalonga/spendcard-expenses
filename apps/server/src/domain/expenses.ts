import { z } from 'zod';
import { claimSchema, codeSchema, evaluateLine, idSchema, settlement, type Policy } from '@spendcard/shared';
import { parseJson, type Conn } from '../db/pool';
import { DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

const EMPLOYEE = 'EMPLOYEE';
const APPROVER = 'APPROVER';
const FINANCE = 'FINANCE';

function requireRole(ctx: RequestContext, ...roles: string[]): void {
  if (!roles.some((r) => ctx.roles.includes(r))) throw new DomainError(`Requires role ${roles.join(' or ')}`, 'FORBIDDEN');
}
async function lockCc(conn: Conn, code: string, ctx: RequestContext) {
  if (!ctx.scopes.includes(code)) throw new DomainError(`Device is not scoped to cost centre ${code}`, 'FORBIDDEN');
  const [c] = await conn.query('SELECT * FROM cost_centres WHERE code = ? FOR UPDATE', [code]);
  if (!c) throw new NotFoundError(`Cost centre ${code}`);
  return c;
}
async function claimChange(conn: Conn, id: string): Promise<Change> {
  const [c] = await conn.query('SELECT * FROM claims WHERE id = ?', [id]);
  const lines = await conn.query('SELECT * FROM claim_lines WHERE claim_id = ? ORDER BY line_date, id', [id]);
  return {
    entity: 'claim', id, scope: c.cost_centre,
    data: {
      id, costCentre: c.cost_centre, claimNo: Number(c.claim_no), employeeCode: c.employee_code, purpose: c.purpose, startDate: c.start_date, endDate: c.end_date, advanceId: c.advance_id,
      claimed: Number(c.claimed), allowed: Number(c.allowed), status: c.status, approver: c.approver, decisionNote: c.decision_note, reimbursed: c.reimbursed === null ? null : Number(c.reimbursed), employeeOwes: c.employee_owes === null ? null : Number(c.employee_owes), paidRef: c.paid_ref,
      lines: lines.map((l: Record<string, unknown>) => ({ id: l.id, category: l.category, date: l.line_date, currency: l.currency, amount: Number(l.amount), fxRate: l.fx_rate, tier: l.tier, mealsProvided: Number(l.meals_provided), receiptRef: l.receipt_ref, justification: l.justification, baseAmount: Number(l.base_amount), allowed: Number(l.allowed), violations: parseJson(l.violations) })),
    },
  };
}
const advanceChange = (a: Record<string, unknown>): Change => ({ entity: 'advance', id: String(a.id), scope: String(a.cost_centre), data: { id: a.id, costCentre: a.cost_centre, employeeCode: a.employee_code, amount: Number(a.amount), purpose: a.purpose, status: a.status, issuedBy: a.issued_by } });

const advanceSchema = z.object({ id: idSchema, costCentre: codeSchema, employeeCode: z.string().regex(/^EMPLOYEE_[A-Z0-9]{3,12}$/), amount: z.number().int().positive(), purpose: z.string().min(5).max(160) });
const decideSchema = z.object({ id: idSchema, decision: z.enum(['APPROVE', 'REJECT']), note: z.string().max(255).default('') });
const paySchema = z.object({ id: idSchema, paymentRef: z.string().min(3).max(60) });

export const expenseCommands: CommandRegistry = {
  async 'advance.issue'(conn, raw, ctx) {
    requireRole(ctx, FINANCE);
    const d = advanceSchema.parse(raw);
    await lockCc(conn, d.costCentre, ctx);
    const [open] = await conn.query("SELECT COUNT(*) AS n FROM advances WHERE employee_code = ? AND status = 'ISSUED'", [d.employeeCode]);
    invariant(Number(open.n) === 0, 'The employee has an unsettled advance');
    await conn.query('INSERT INTO advances (id, cost_centre, employee_code, amount, purpose, issued_by) VALUES (?, ?, ?, ?, ?, ?)', [d.id, d.costCentre, d.employeeCode, d.amount, d.purpose, ctx.actorId]);
    const [a] = await conn.query('SELECT * FROM advances WHERE id = ?', [d.id]);
    return [advanceChange(a)];
  },

  /** Employees submit a complete claim; the server re-evaluates every line against policy. */
  async 'claim.submit'(conn, raw, ctx) {
    requireRole(ctx, EMPLOYEE);
    const d = claimSchema.parse(raw);
    const cc = await lockCc(conn, d.costCentre, ctx);
    invariant(d.endDate >= d.startDate, 'End date before start date');
    const policy = parseJson<Policy>(cc.policy);
    if (d.advanceId) {
      const [a] = await conn.query('SELECT * FROM advances WHERE id = ? FOR UPDATE', [d.advanceId]);
      invariant(a && a.employee_code === ctx.actorId && a.status === 'ISSUED', 'Advance is not an open advance of yours');
      const [used] = await conn.query("SELECT id FROM claims WHERE advance_id = ? AND status <> 'REJECTED'", [d.advanceId]);
      invariant(!used, 'Advance already attached to another claim');
    }
    const refs = await conn.query('SELECT currency, rate FROM fx_reference WHERE base_currency = ?', [cc.currency]);
    let claimed = 0;
    let allowed = 0;
    const evaluated = d.lines.map((l) => {
      invariant(l.date >= d.startDate && l.date <= d.endDate, `Line dated ${l.date} is outside the trip dates`);
      if (l.currency === cc.currency) invariant(l.fxRate === '1', 'Base-currency lines must use rate 1');
      const r = evaluateLine(policy, l, refs.find((x: { currency: string }) => x.currency === l.currency)?.rate);
      if (r.blocking) throw new DomainError(`${l.category} on ${l.date}: ${r.violations.join('; ')}${r.violations.length ? ' - add a justification or fix the line' : ''}`);
      claimed += r.baseAmount;
      allowed += r.allowed;
      return { l, r };
    });
    const mealsByDay = new Map<string, number>();
    for (const { l, r } of evaluated) if (l.category === 'MEALS') mealsByDay.set(l.date, (mealsByDay.get(l.date) ?? 0) + r.baseAmount);
    for (const [day, total] of mealsByDay) invariant(total <= policy.mealsCapPerDay * 2, `Meals on ${day} exceed twice the daily cap - split by attendee or justify separately`);
    const no = Number(cc.next_claim_no);
    await conn.query('UPDATE cost_centres SET next_claim_no = next_claim_no + 1 WHERE code = ?', [d.costCentre]);
    await conn.query('INSERT INTO claims (id, cost_centre, claim_no, employee_code, purpose, start_date, end_date, advance_id, claimed, allowed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      d.id, d.costCentre, no, ctx.actorId, d.purpose, d.startDate, d.endDate, d.advanceId ?? null, claimed, allowed,
    ]);
    for (const { l, r } of evaluated) {
      await conn.query(
        `INSERT INTO claim_lines (id, claim_id, category, line_date, currency, amount, fx_rate, tier, meals_provided, receipt_ref, justification, base_amount, allowed, violations)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [l.id, d.id, l.category, l.date, l.currency, l.amount, l.fxRate, l.tier, l.mealsProvided, l.receiptRef ? l.receiptRef.toUpperCase() : null, l.justification, r.baseAmount, r.allowed, JSON.stringify(r.violations)],
      );
    }
    return [await claimChange(conn, d.id)];
  },

  async 'claim.decide'(conn, raw, ctx) {
    requireRole(ctx, APPROVER);
    const d = decideSchema.parse(raw);
    const [c] = await conn.query('SELECT * FROM claims WHERE id = ?', [d.id]);
    if (!c) throw new NotFoundError('Claim');
    await lockCc(conn, c.cost_centre, ctx);
    const [locked] = await conn.query('SELECT * FROM claims WHERE id = ? FOR UPDATE', [d.id]);
    invariant(locked.status === 'SUBMITTED', `Claim is ${locked.status}`);
    invariant(locked.employee_code !== ctx.actorId, 'You cannot approve your own claim');
    if (d.decision === 'REJECT') invariant(d.note.trim().length >= 5, 'Explain the rejection');
    await conn.query('UPDATE claims SET status = ?, approver = ?, decision_note = ? WHERE id = ?', [d.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', ctx.actorId, d.note || null, d.id]);
    return [await claimChange(conn, d.id)];
  },

  /** Finance pays the approved (policy-capped) amount net of any advance. */
  async 'claim.pay'(conn, raw, ctx) {
    requireRole(ctx, FINANCE);
    const d = paySchema.parse(raw);
    const [c] = await conn.query('SELECT * FROM claims WHERE id = ?', [d.id]);
    if (!c) throw new NotFoundError('Claim');
    await lockCc(conn, c.cost_centre, ctx);
    const [locked] = await conn.query('SELECT * FROM claims WHERE id = ? FOR UPDATE', [d.id]);
    invariant(locked.status === 'APPROVED', `Claim is ${locked.status}`);
    invariant(locked.employee_code !== ctx.actorId && locked.approver !== ctx.actorId, 'Payer must differ from claimant and approver');
    let advance = 0;
    const changes: Change[] = [];
    if (locked.advance_id) {
      const [a] = await conn.query('SELECT * FROM advances WHERE id = ? FOR UPDATE', [locked.advance_id]);
      advance = Number(a.amount);
      await conn.query("UPDATE advances SET status = 'SETTLED' WHERE id = ?", [a.id]);
      changes.push(advanceChange({ ...a, status: 'SETTLED' }));
    }
    const s = settlement(Number(locked.allowed), advance);
    await conn.query("UPDATE claims SET status = 'PAID', reimbursed = ?, employee_owes = ?, paid_ref = ? WHERE id = ?", [s.reimburse, s.employeeOwes, d.paymentRef, d.id]);
    changes.push(await claimChange(conn, d.id));
    return changes;
  },
};
