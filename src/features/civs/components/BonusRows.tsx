/** 文明页常显加成正文及按需作用依据入口 */
import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';
import { getSafeSessionStorage } from '../../../shared/utils/chunkRecoveryBrowser';
import { clearBonusDialogRecoveryIntent, peekBonusDialogRecoveryIntent, type ReloadStorageLike } from '../../../domain/chunkRecovery';
import { civBonuses } from '../../../domain/civBonus';
import { civBonusInsights } from '../../../domain/insights';
import type { Civ } from '../../../domain/types';
import type { CivBonusEnt } from '../../../domain/civBonus';
import { CivBonusText } from './civBonusText';
import { CivInlineNotes } from './CivInlineNotes';
import { BonusEvidenceDialog } from './BonusEvidenceDialog';

/**
 * 一次性读取并清理跨版重载前的弹窗恢复意图（Issue 1669）：
 * - 惰性初始化阶段只读检查（兼容 React 18 StrictMode 双调用，不会在首次调用清库导致二次丢状态）；
 * - 挂载提交阶段立即移除存储记录，并恢复原滚动位置；不匹配、过期或损坏记录静默丢弃。
 */
export function useBonusDialogRecovery(
  civ: string,
  list: readonly CivBonusEnt[],
  getStorage: () => ReloadStorageLike | null = getSafeSessionStorage,
): { bonus: CivBonusEnt | null; scrollY: number } {
  const [initial] = useState(() => {
    const validIds = new Set(list.map((b) => b.id));
    const peeked = peekBonusDialogRecoveryIntent(getStorage(), civ, validIds);
    const bonus = peeked.status === 'matched' ? (list.find((b) => b.id === peeked.intent.bonusId) ?? null) : null;
    return {
      hasStoredRecord: peeked.status !== 'empty',
      bonus,
      scrollY: bonus && peeked.status === 'matched' ? peeked.intent.scrollY : 0,
    };
  });

  useEffect(() => {
    if (!initial.hasStoredRecord) return;
    clearBonusDialogRecoveryIntent(getStorage());
    if (initial.bonus && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, initial.scrollY);
    }
  }, [getStorage, initial]);

  return { bonus: initial.bonus, scrollY: initial.scrollY };
}

export function BonusRows({
  c,
  onCaptureLink = () => undefined,
}: {
  c: Civ;
  onCaptureLink?: (event: MouseEvent<HTMLElement>, bonusId: string, scrollY: number) => (() => void) | undefined;
}) {
  const list = civBonuses(c);
  const recovered = useBonusDialogRecovery(c.en, list);
  const [selected, setSelected] = useState<CivBonusEnt | null>(recovered.bonus);
  const [originScrollY, setOriginScrollY] = useState(recovered.scrollY);
  const dismiss = useCallback(() => setSelected(null), []);
  const row = (b: CivBonusEnt) => {
    const notes = !b.team && typeof b.idx === 'number' ? civBonusInsights(c.en, b.idx) : [];
    return (
      <li key={b.id} className="brow" data-bonus={b.idx} data-bonus-id={b.id}>
        <div className="brow-content">
          <p className="brow-t">
            <CivBonusText text={b.zh} />
          </p>
          <button
            type="button"
            className="brow-action"
            data-bonus-action={b.id}
            aria-haspopup="dialog"
            aria-label={`作用与依据：${b.zh}`}
            onClick={(event) => {
              setOriginScrollY(window.scrollY);
              setSelected(b);
              event.currentTarget.blur();
            }}
          >
            <span className="brow-action-label">作用与依据</span>
            <Icon name="info" className="brow-action-icon" />
          </button>
        </div>
        {b.fresh === false && <p className="civ-bonus-warning">游戏说明与游戏数据不一致</p>}
        <CivInlineNotes items={notes} variant="bonus" />
      </li>
    );
  };
  const team = list.filter((b) => b.team);
  return (
    <>
      <ul className="blrows">{list.filter((b) => !b.team).map(row)}</ul>
      {team.length > 0 && (
        <div className="civ-team" data-testid="civ-team">
          <h3 className="civ-bonus-team">团队加成</h3>
          <p className="civ-team-note">团队加成对你和所有盟友生效（包括你自己）。</p>
          <ul className="blrows">{team.map(row)}</ul>
          {c.en === 'Georgians' && (
            <p className="community-tool-row">
              <Link className="community-tool-entry" to="/building/109#repair-cost">
                查看建筑修复费用
              </Link>
            </p>
          )}
        </div>
      )}
      {selected && (
        <BonusEvidenceDialog
          key={selected.id}
          c={c}
          b={selected}
          open
          originScrollY={originScrollY}
          onClickCapture={(event) => onCaptureLink(event, selected.id, originScrollY)}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}
