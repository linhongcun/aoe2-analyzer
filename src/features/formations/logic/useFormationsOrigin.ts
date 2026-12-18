import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { civs } from '../../../data';
import { catalogCivByRouteEn } from '../../../domain/civRoute';
import { useLastRouteTransition } from '../../../shared/utils/navigationEntry';

export type FormationAge = 2 | 3 | 4;

interface EntryCivDetail {
  readonly civEn: string;
  readonly path: string;
  readonly hash: string;
  readonly idx: number | null;
}

function parseCivFromDetailPath(pathname: string | undefined): string | null {
  if (!pathname || !pathname.startsWith('/civ/')) return null;
  const raw = pathname.slice('/civ/'.length).split('/')[0] ?? '';
  if (!raw) return null;
  return catalogCivByRouteEn(civs, raw)?.en ?? null;
}

function currentHistoryIdx(): number | null {
  if (typeof window === 'undefined') return null;
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
}

export function useFormationsOrigin(activeCivEn: string) {
  const navigate = useNavigate();
  const transition = useLastRouteTransition();

  const [entryCivDetail] = useState<EntryCivDetail | null>(() => {
    if (!transition || transition.navType !== 'PUSH') return null;
    const fromCiv = parseCivFromDetailPath(transition.from?.pathname);
    if (!fromCiv) return null;
    const curIdx = currentHistoryIdx();
    const fromIdx = typeof transition.from?.idx === 'number' ? transition.from.idx : null;
    if (curIdx !== null && fromIdx !== null && curIdx !== fromIdx + 1) return null;
    return {
      civEn: fromCiv,
      path: transition.from?.pathname ?? `/civ/${fromCiv}`,
      hash: transition.from?.hash || '#more',
      idx: fromIdx,
    };
  });

  // 不可逆标志：一旦从原文明详情换走其他文明，再换回也不误恢复「返回详情」按钮。
  const [hasChangedCiv, setHasChangedCiv] = useState(false);
  if (!hasChangedCiv && entryCivDetail && activeCivEn && activeCivEn !== entryCivDetail.civEn) {
    setHasChangedCiv(true);
  }

  const isFromMatchingCivDetail = Boolean(entryCivDetail && !hasChangedCiv && entryCivDetail.civEn === activeCivEn);

  const handleBackToCivDetail = useCallback(() => {
    if (!entryCivDetail) return;
    const curIdx = currentHistoryIdx();
    if (entryCivDetail.idx !== null && curIdx !== null && curIdx === entryCivDetail.idx + 1) {
      navigate(-1);
      return;
    }
    navigate({ pathname: entryCivDetail.path, hash: entryCivDetail.hash });
  }, [entryCivDetail, navigate]);

  return {
    isFromMatchingCivDetail,
    handleBackToCivDetail,
  };
}
