import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { evaluateLine, toMinor, type Category, type LineInput, type Tier } from '@spendcard/shared';
import { Card, Field } from '../components/ui';
import { db, type Draft } from '../db/local';
import { today, useCc } from '../hooks/useCc';
import { syncManager } from '../sync/manager';

const CATS: Category[] = ['MEALS', 'LODGING', 'TRANSPORT', 'MILEAGE', 'PER_DIEM', 'OTHER'];
const DRAFT_ID = 'current';

export function ClaimEditor() {
  const { code, cc, currency, fmt, actorId } = useCc();
  const nav = useNavigate();
  const rates = useLiveQuery(() => db.fxRates.toArray(), [], []);
  const advances = useLiveQuery(() => db.advances.where('employeeCode').equals(actorId).filter((a) => a.status === 'ISSUED').toArray(), [actorId], []);
  const saved = useLiveQuery(() => db.drafts.get(DRAFT_ID), []);
  const [draft, setDraft] = useState<Draft>({ id: DRAFT_ID, costCentre: code, purpose: '', startDate: today(), endDate: today(), advanceId: null, lines: [] });
  const [line, setLine] = useState({ category: 'MEALS' as Category, date: today(), currency: currency as string, amount: '', tier: 'A' as Tier, mealsProvided: 0, receiptRef: '', justification: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    if (saved) setDraft(saved);
  }, [saved?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const persist = (d: Draft) => {
    setDraft(d);
    void db.drafts.put(d);
  };

  if (!cc) return <Card><p className="muted">Cost centre not synced yet.</p></Card>;
  const refRate = (c: string) => rates.find((r) => r.currency === c)?.rate;
  const evaluated = draft.lines.map((l) => ({ l, r: evaluateLine(cc.policy, l, refRate(l.currency)) }));

  const addLine = () => {
    setError('');
    try {
      let amount: number;
      if (line.category === 'MILEAGE') amount = Math.round(Number(line.amount));
      else if (line.category === 'PER_DIEM') amount = Math.round(Number(line.amount) * 100);
      else amount = toMinor(line.amount, line.currency === 'XAF' ? 'XAF' : 'USD');
      const fxRate = line.currency === currency ? '1' : refRate(line.currency) ?? '';
      if (!fxRate) return setError(`No reference rate for ${line.currency}; enter the amount in ${currency}`);
      const l: LineInput & { id: string } = { id: crypto.randomUUID(), category: line.category, date: line.date, currency: line.category === 'MILEAGE' || line.category === 'PER_DIEM' ? currency : line.currency, amount, fxRate: line.category === 'MILEAGE' || line.category === 'PER_DIEM' ? '1' : fxRate, tier: line.tier, mealsProvided: line.mealsProvided, receiptRef: line.receiptRef ? line.receiptRef.toUpperCase() : null, justification: line.justification };
      persist({ ...draft, lines: [...draft.lines, l] });
      setLine({ ...line, amount: '', receiptRef: '', justification: '' });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const submit = async () => {
    setError('');
    if (draft.purpose.length < 5) return setError('Describe the trip purpose');
    const blocking = evaluated.find((x) => x.r.blocking);
    if (blocking) return setError(`${blocking.l.category} ${blocking.l.date}: ${blocking.r.violations.join('; ')} - justify or fix`);
    const id = crypto.randomUUID();
    const payload = { id, costCentre: code, purpose: draft.purpose, startDate: draft.startDate, endDate: draft.endDate, advanceId: draft.advanceId, lines: draft.lines };
    await db.transaction('rw', db.claims, db.drafts, db.outbox, async () => {
      await db.claims.add({
        ...payload, claimNo: null, employeeCode: actorId, claimed: evaluated.reduce((a, x) => a + x.r.baseAmount, 0), allowed: evaluated.reduce((a, x) => a + x.r.allowed, 0),
        status: 'SUBMITTED', approver: null, decisionNote: null, reimbursed: null, employeeOwes: null, paidRef: null, lines: evaluated.map(({ l, r }) => ({ ...l, ...r })), _pending: 1,
      });
      await db.drafts.delete(DRAFT_ID);
      await syncManager.enqueue('claim', 'submit', payload, { table: 'claims', id });
    });
    nav('/');
  };

  const unitLabel = line.category === 'MILEAGE' ? 'Distance (km)' : line.category === 'PER_DIEM' ? 'Days (e.g. 2.5)' : `Amount (${line.currency})`;
  return (
    <>
      <Card title="Trip">
        <div className="form">
          <Field label="Purpose"><input value={draft.purpose} onChange={(e) => persist({ ...draft, purpose: e.target.value })} placeholder="Site visit PROJECT_SITE" /></Field>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Field label="From"><input type="date" value={draft.startDate} onChange={(e) => persist({ ...draft, startDate: e.target.value })} /></Field>
            <Field label="To"><input type="date" value={draft.endDate} onChange={(e) => persist({ ...draft, endDate: e.target.value })} /></Field>
          </div>
          {advances.length > 0 && (
            <Field label="Advance to settle">
              <select value={draft.advanceId ?? ''} onChange={(e) => persist({ ...draft, advanceId: e.target.value || null })}>
                <option value="">None</option>{advances.map((a) => <option key={a.id} value={a.id}>{a.purpose} · {fmt(a.amount)}</option>)}
              </select>
            </Field>
          )}
        </div>
      </Card>
      <Card title="Add expense">
        <div className="form">
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Field label="Category"><select value={line.category} onChange={(e) => setLine({ ...line, category: e.target.value as Category })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Date"><input type="date" value={line.date} onChange={(e) => setLine({ ...line, date: e.target.value })} /></Field>
            {!['MILEAGE', 'PER_DIEM'].includes(line.category) && (
              <Field label="Currency"><select value={line.currency} onChange={(e) => setLine({ ...line, currency: e.target.value })}>{[currency, ...rates.map((r) => r.currency)].map((c) => <option key={c}>{c}</option>)}</select></Field>
            )}
            <Field label={unitLabel}><input inputMode="decimal" value={line.amount} onChange={(e) => setLine({ ...line, amount: e.target.value })} /></Field>
            {['LODGING', 'PER_DIEM'].includes(line.category) && <Field label="City tier"><select value={line.tier} onChange={(e) => setLine({ ...line, tier: e.target.value as Tier })}><option>A</option><option>B</option></select></Field>}
            {line.category === 'PER_DIEM' && <Field label="Meals provided"><input type="number" min={0} max={3} value={line.mealsProvided} onChange={(e) => setLine({ ...line, mealsProvided: Number(e.target.value) })} /></Field>}
            {!['MILEAGE', 'PER_DIEM'].includes(line.category) && <Field label="Receipt no."><input value={line.receiptRef} onChange={(e) => setLine({ ...line, receiptRef: e.target.value })} /></Field>}
          </div>
          <Field label="Justification (needed for exceptions)"><input value={line.justification} maxLength={300} onChange={(e) => setLine({ ...line, justification: e.target.value })} /></Field>
          <button onClick={addLine} disabled={!line.amount}>Add</button>
        </div>
      </Card>
      <Card title={`Lines (${draft.lines.length})`}>
        <ul className="list">
          {evaluated.map(({ l, r }) => (
            <li key={l.id}>
              <div>
                <strong>{l.category}</strong> {l.date}
                {r.violations.map((v) => <p key={v} className={r.blocking ? 'error' : 'muted'}>{v}</p>)}
              </div>
              <span className="row">{fmt(r.allowed)}<button className="danger" onClick={() => persist({ ...draft, lines: draft.lines.filter((x) => x.id !== l.id) })}>✕</button></span>
            </li>
          ))}
        </ul>
        <p>Total allowed <strong>{fmt(evaluated.reduce((a, x) => a + x.r.allowed, 0))}</strong></p>
        <button className="primary" style={{ width: '100%' }} disabled={!draft.lines.length} onClick={() => void submit()}>Submit claim</button>
        {error && <p className="error">{error}</p>}
        <p className="muted">Drafts are kept on this phone only until you submit.</p>
      </Card>
    </>
  );
}
