/** 同类对照表下单位 PK 一键带入操作条（切换对手完全隔离于雷达参照，不带入画像自选科技）。 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import {
  buildPeerDuelSpec,
  buildPeerManualDuelHref,
  resolveDefaultPeerPkCandidate,
  type PeerColumn,
  type PeerComparisonResult,
} from '../../../domain/unitPeers';
import { unitHasNormalAttack } from '../../../domain/duelFighter';
import { safeAtks } from '../../../domain/unitPeersMetrics';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';

function modeText(mode: string, budget: number | null): string {
  return mode === '1' ? '1v1 单挑' : `等资源 ${budget ?? 0}`;
}

export function UnitPeersPkBar({
  data,
  unitById,
  contextCiv,
  cz,
}: {
  data: PeerComparisonResult;
  unitById: Readonly<Record<number, Unit>>;
  contextCiv?: string;
  cz: (en: string) => string | undefined;
}) {
  const current = data.columns[0]!;
  const candidates = useMemo(
    () =>
      data.columns
        .slice(1)
        .filter((column) => unitHasNormalAttack({ atks: safeAtks(column.unit) }) && buildPeerDuelSpec(current, column, unitById, contextCiv)),
    [contextCiv, current, data.columns, unitById],
  );
  const [selection, setSelection] = useState<{ unitId: number; opponentId: number } | null>(null);
  const manualId = selection?.unitId === current.id ? selection.opponentId : null;
  const selected =
    (manualId !== null ? candidates.find((column) => column.id === manualId) : undefined) ?? resolveDefaultPeerPkCandidate(candidates, data.isMultiform);
  const spec = selected ? buildPeerDuelSpec(current, selected, unitById, contextCiv) : null;

  if (!spec || !selected) {
    const manualHref = buildPeerManualDuelHref(current, contextCiv);
    const isWarriorPriest = current.id === 1811;
    return (
      <div className="upeers-pk upeers-pk-unavailable ds-inset ds-row-between" data-t="peers-duel-unavailable">
        <p className="upeers-pk-note ds-text2-sm">
          {isWarriorPriest
            ? '同类中没有可与当前单位进行普通攻击对照的组合。'
            : '当前单位无普通攻击，单位 PK 模型无法计算招降胜负。'}
        </p>
        {isWarriorPriest && manualHref && (
          <Link className="ds-cta-secondary" to={manualHref} data-t="peers-duel-manual">
            前往单位 PK 手动选对手
            <Icon name="arrow-right" />
          </Link>
        )}
      </div>
    );
  }

  const civAZh = cz(spec.civA) ?? spec.civA;
  const civBZh = cz(spec.civB) ?? spec.civB;
  return (
    <div className="upeers-pk ds-inset" data-t="peers-pk">
      <div className="upeers-pk-main ds-row-between">
        <div className="upeers-pk-left">
          <div className="upeers-pk-opponents ds-wrap" role="radiogroup" aria-label="选择 PK 对手" onKeyDown={radioKeyboard}>
            {candidates.map((column: PeerColumn) => {
              const checked = column.id === selected.id;
              return (
                <button
                  key={column.id}
                  type="button"
                  role="radio"
                  tabIndex={checked ? 0 : -1}
                  aria-checked={checked}
                  className={`ds-surface ds-row-sm upeers-opponent${checked ? ' is-selected' : ''}`}
                  onClick={() => setSelection({ unitId: current.id, opponentId: column.id })}
                >
                  <span className="upeers-opponent-check ds-center" aria-hidden="true">
                    {checked && <Icon name="check" />}
                  </span>
                  <UnitIcon u={column.unit} />
                  <span className="upeers-opponent-name nw">{column.unit.zh}</span>
                </button>
              );
            })}
          </div>
          <p className="upeers-pk-summary ds-text2-sm" aria-live="polite">
            <span className="nw">
              {civAZh} {current.unit.zh}
            </span>{' '}
            对{' '}
            <span className="nw">
              {civBZh} {selected.unit.zh}
            </span>{' '}
            · <span className="nw">{AGE_SHORT_ZH[spec.age as 1 | 2 | 3 | 4]}满科技</span> ·{' '}
            <span className="num nw">{modeText(spec.mode, spec.budget)}</span>。不带入自选科技。
          </p>
          {data.freeSummonUnitId === 1260 && (
            <p className="upeers-free-note ds-tone-warn" data-t="peers-free-summon-note">
              <Icon name="triangle-alert" />
              库曼雇佣兵为免费召唤、无训练造价，等资源 PK 将按城堡训练的精锐钦察（战斗属性相同）折算。
            </p>
          )}
        </div>
        <Link className="ds-cta-primary upeers-pk-go" to={spec.href} data-t="peers-duel-cta">
          <Icon name="swords" />与{selected.unit.zh}进单位 PK
        </Link>
      </div>
    </div>
  );
}
