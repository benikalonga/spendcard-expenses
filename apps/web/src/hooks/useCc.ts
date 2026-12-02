import { useLiveQuery } from 'dexie-react-hooks';
import { formatMinor } from '@spendcard/shared';
import { db } from '../db/local';
import { useScope } from './useScope';

export const today = () => new Date().toISOString().slice(0, 10);

export function useCc() {
  const scope = useScope();
  const cc = useLiveQuery(() => db.costCentres.get(scope.code), [scope.code]);
  const currency = cc?.currency ?? 'USD';
  return { ...scope, cc, currency, fmt: (n: number) => formatMinor(n, currency) };
}
