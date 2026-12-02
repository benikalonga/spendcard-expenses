import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { ClaimView } from '../components/ClaimView';
import { Card, Empty, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { useCc } from '../hooks/useCc';

const TONE = { SUBMITTED: 'tag-warn', APPROVED: 'tag-ok', REJECTED: 'tag-danger', PAID: 'tag-ok' } as const;

export function MyClaims() {
  const { actorId, fmt } = useCc();
  const claims = useLiveQuery(() => db.claims.where('employeeCode').equals(actorId).reverse().sortBy('startDate'), [actorId], []);
  const advances = useLiveQuery(() => db.advances.where('employeeCode').equals(actorId).filter((a) => a.status === 'ISSUED').toArray(), [actorId], []);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {advances.length > 0 && (
        <Card title="Open advances">
          <ul className="list">{advances.map((a) => <li key={a.id}><span>{a.purpose}</span><strong>{fmt(a.amount)}</strong></li>)}</ul>
          <p className="muted">Attach the advance to your trip claim so it is netted at payment.</p>
        </Card>
      )}
      <Card title="My claims">
        {claims.length === 0 && <Empty>No claims yet - tap “New”.</Empty>}
        <ul className="list">
          {claims.map((c) => (
            <li key={c.id} style={{ display: 'block' }}>
              <div className="row" style={{ justifyContent: 'space-between' }} onClick={() => setOpen(open === c.id ? null : c.id)}>
                <span><strong>{c.claimNo ? `#${c.claimNo}` : 'Queued'}</strong> {c.purpose} <PendingTag pending={c._pending} /></span>
                <span><span className={`tag ${TONE[c.status]}`}>{c.status}</span> {fmt(c.allowed)}</span>
              </div>
              {open === c.id && (
                <>
                  <ClaimView claim={c} fmt={fmt} />
                  {c.decisionNote && <p className="muted">Approver: “{c.decisionNote}”</p>}
                  {c.status === 'PAID' && <p>Reimbursed {fmt(c.reimbursed ?? 0)}{c.employeeOwes ? ` · you owe ${fmt(c.employeeOwes)}` : ''} · ref {c.paidRef}</p>}
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
