import { useLiveQuery } from 'dexie-react-hooks';
import { ClaimView } from '../components/ClaimView';
import { Card, Empty } from '../components/ui';
import { db } from '../db/local';
import { useCc } from '../hooks/useCc';
import { syncManager } from '../sync/manager';

export function Approvals() {
  const { code, actorId, fmt, hasRole } = useCc();
  const queue = useLiveQuery(() => db.claims.where('costCentre').equals(code).filter((c) => c.status === 'SUBMITTED' && c.employeeCode !== actorId && !c._pending).toArray(), [code, actorId], []);
  if (!hasRole('APPROVER')) return <Card><Empty>Approvals are for approvers.</Empty></Card>;
  const decide = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    const note = decision === 'REJECT' ? prompt('Reason') ?? '' : '';
    if (decision === 'REJECT' && note.length < 5) return;
    await db.claims.update(id, { status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', approver: actorId, decisionNote: note, _pending: 1 });
    await syncManager.enqueue('claim', 'decide', { id, decision, note });
  };
  return (
    <>
      {queue.length === 0 && <Card><Empty>Nothing to approve.</Empty></Card>}
      {queue.map((c) => (
        <Card key={c.id} title={`#${c.claimNo} · ${c.employeeCode}`}>
          <p className="muted">{c.purpose} · {c.startDate} → {c.endDate}</p>
          <ClaimView claim={c} fmt={fmt} />
          <div className="row">
            <button className="primary" onClick={() => void decide(c.id, 'APPROVE')}>Approve</button>
            <button className="danger" onClick={() => void decide(c.id, 'REJECT')}>Reject</button>
          </div>
        </Card>
      ))}
    </>
  );
}
