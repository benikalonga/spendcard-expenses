import type { Claim } from '../db/local';

export function ClaimView({ claim, fmt }: { claim: Claim; fmt: (n: number) => string }) {
  return (
    <>
      <ul className="list">
        {claim.lines.map((l) => (
          <li key={l.id}>
            <div>
              <strong>{l.category}</strong> {l.date} {l.currency !== 'USD' && <span className="muted">{l.amount / 100} {l.currency} @ {l.fxRate}</span>}
              {l.violations.map((v) => <p key={v} className="error">{v}</p>)}
              {l.justification && <p className="muted">“{l.justification}”</p>}
            </div>
            <span>{fmt(l.allowed)}{l.allowed !== l.baseAmount && <span className="muted"> of {fmt(l.baseAmount)}</span>}</span>
          </li>
        ))}
      </ul>
      <p>Claimed {fmt(claim.claimed)} · allowed by policy <strong>{fmt(claim.allowed)}</strong></p>
    </>
  );
}
