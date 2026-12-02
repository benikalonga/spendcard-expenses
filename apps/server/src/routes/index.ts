import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { ah } from '../http/context';

export const domainRouter = Router();

/** Spend by category and policy exceptions for a cost centre. */
domainRouter.get(
  '/reports/spend',
  ah(async (req, res) => {
    const { costCentre, from, to } = z.object({ costCentre: z.string(), from: z.string(), to: z.string() }).parse(req.query);
    const rows = await pool.query(
      `SELECT l.category, COUNT(*) AS line_count, CAST(SUM(l.base_amount) AS SIGNED) AS claimed, CAST(SUM(l.allowed) AS SIGNED) AS allowed,
              SUM(JSON_LENGTH(l.violations) > 0) AS exceptions
       FROM claim_lines l JOIN claims c ON c.id = l.claim_id
       WHERE c.cost_centre = ? AND c.status IN ('APPROVED','PAID') AND l.line_date BETWEEN ? AND ?
       GROUP BY l.category ORDER BY claimed DESC`,
      [costCentre, from, to],
    );
    res.json({ costCentre, from, to, rows });
  }),
);

/** Approval cycle time (submission order → decision) is tracked via the sync command log. */
domainRouter.get(
  '/reports/outstanding-advances',
  ah(async (req, res) => {
    const { costCentre } = z.object({ costCentre: z.string() }).parse(req.query);
    const rows = await pool.query("SELECT employee_code, amount, purpose FROM advances WHERE cost_centre = ? AND status = 'ISSUED' ORDER BY amount DESC", [costCentre]);
    res.json({ costCentre, rows });
  }),
);
