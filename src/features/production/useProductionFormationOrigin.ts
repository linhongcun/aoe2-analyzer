import { useEffect, useMemo, useRef, useState } from 'react';
import { decodeFormationProductionOrigin } from '../../domain/formationProductionOrigin';
import { verifyFormationProductionOrigin, type FormationOriginCatalogIndex, type FormationOriginUiState, type VerifiedFormationProductionOrigin } from '../../domain/formationProductionBackfill';
import type { ProductionContext } from '../../domain/production';

const verifiedCache = new WeakMap<ProductionContext, Map<string, VerifiedFormationProductionOrigin>>();
const invalidCache = new WeakMap<ProductionContext, Map<string, string>>();

/** 按需核验单份 fm 快照；回调只接受最后一次请求，过期响应直接丢弃。 */
export function useProductionFormationOrigin(ctx: ProductionContext, search: string): FormationOriginUiState {
  const decoded = useMemo(() => decodeFormationProductionOrigin(search), [search]);
  const [asyncState, setAsyncState] = useState<{ rawFm: string; state: FormationOriginUiState } | null>(null);
  const seqRef = useRef(0);

  const cachedState = useMemo<FormationOriginUiState | null>(() => {
    if (decoded.kind !== 'parsed') return null;
    const hit = verifiedCache.get(ctx)?.get(decoded.rawFm);
    if (hit) return { kind: 'verified', rawFm: decoded.rawFm, verified: hit };
    const bad = invalidCache.get(ctx)?.get(decoded.rawFm);
    if (bad !== undefined) return { kind: 'invalid', reason: bad };
    return null;
  }, [ctx, decoded]);

  useEffect(() => {
    if (decoded.kind !== 'parsed' || cachedState !== null) {
      seqRef.current += 1;
      return undefined;
    }
    const rawFm = decoded.rawFm;
    const seq = ++seqRef.current;
    let cancelled = false;
    void import('../../domain/civFormations').then((mod) => {
      if (cancelled || seqRef.current !== seq) return;
      const catalogIndex: FormationOriginCatalogIndex = {
        findFormationRoute: mod.findFormationRoute,
        resolveFormationPick: mod.resolveFormationPick as unknown as FormationOriginCatalogIndex['resolveFormationPick'],
      };
      const verified = verifyFormationProductionOrigin(ctx, decoded.origin, catalogIndex);
      if (!verifiedCache.has(ctx)) verifiedCache.set(ctx, new Map());
      if (!invalidCache.has(ctx)) invalidCache.set(ctx, new Map());
      if (verified.ok) {
        invalidCache.get(ctx)!.delete(rawFm);
        verifiedCache.get(ctx)!.set(rawFm, verified.verified);
        setAsyncState({ rawFm, state: { kind: 'verified', rawFm, verified: verified.verified } });
      } else {
        verifiedCache.get(ctx)!.delete(rawFm);
        invalidCache.get(ctx)!.set(rawFm, verified.reason);
        setAsyncState({ rawFm, state: { kind: 'invalid', reason: verified.reason } });
      }
    }).catch(() => {
      if (cancelled || seqRef.current !== seq) return;
      setAsyncState({ rawFm, state: { kind: 'invalid', reason: 'catalog-load-failed' } });
    });
    return () => { cancelled = true; };
  }, [cachedState, ctx, decoded]);

  if (decoded.kind === 'absent') return { kind: 'absent' };
  if (decoded.kind === 'invalid') return { kind: 'invalid', reason: decoded.reason };
  if (cachedState !== null) return cachedState;
  return asyncState?.rawFm === decoded.rawFm ? asyncState.state : { kind: 'loading', rawFm: decoded.rawFm, origin: decoded.origin };
}
