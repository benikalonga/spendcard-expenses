import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { settlement, toMinor } from '@spendcard/shared';
import { Card, Empty, Field } from '../components/ui';
import { db } from '../db/local';
import { useCc } from '../hooks/useCc';
import { syncManager } from '../sync/manager';

export function Finance() {
  const { code, currency, fmt, hasRole, actorId } = useCc();
  const approved = useLiveQuery(() => db.claims.where('costCentre').equals(code).filter((c) => c.status === 'APPROVED').toArray(), [code], []);
  const advances = useLiveQuery(() => db.advances.toArray(), [], []);
  const [a, setA] = useState({ employeeCode: 'EMPLOYEE_', amount: '', purpose: '' });
  if (!hasRole('FINANCE')) return <Card><Empty>Finance only.</Empty></Card>;
  const pay = (id: string) => {
    const ref = prompt('Payment / transfer reference');
    if (ref) void syncManager.enqueue('claim', 'pay', { id, paymentRef: ref });
  };
  return (
    <>
      <Card title="Approved claims to pay">
        {approved.length === 0 && <Empty>None.</Empty>}
        <ul className="list">
          {approved.map((c) => {
            const adv = advances.find((x) => x.id === c.advanceId)?.amount ?? 0;
            const s = settlement(c.allowed, adv);
            return (
              <li key={c.id}>
                <span>#{c.claimNo} · {c.employeeCode} · allowed {fmt(c.allowed)}{adv ? ` − advance ${fmt(adv)}` : ''}</span>
                <span className="row"><strong>{s.employeeOwes ? `owes ${fmt(s.employeeOwes)}` : fmt(s.reimburse)}</strong>{c.approver !== actorId && c.employeeCode !== actorId && <button className="primary" onClick={() => pay(c.id)}>Pay</button>}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card title="Issue travel advance">
        <div className="grid">
          <Field label="Employee code"><input value={a.employeeCode} onChange={(e) => setA({ ...a, employeeCode: e.target.value.toUpperCase() })} /></Field>
          <Field label={`Amount (${currency})`}><input inputMode="decimal" value={a.amount} onChange={(e) => setA({ ...a, amount: e.target.value })} /></Field>
          <Field label="Purpose"><input value={a.purpose} onChange={(e) => setA({ ...a, purpose: e.target.value })} /></Field>
        </div>
        <button disabled={!a.amount || a.purpose.length < 5} onClick={() => { void syncManager.enqueue('advance', 'issue', { id: crypto.randomUUID(), costCentre: code, employeeCode: a.employeeCode, amount: toMinor(a.amount, currency), purpose: a.purpose }); setA({ employeeCode: 'EMPLOYEE_', amount: '', purpose: '' }); }}>Issue advance</button>
      </Card>
    </>
  );
}
