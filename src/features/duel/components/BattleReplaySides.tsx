/**
 * issue 2016：双侧实时战损联动卡（3 格 flex column 防折行 + 交战/绕侧/射程或盲区停火/先手齐射 + 混编 1–3 行进度条）。
 */
import { formatHp } from '../../../domain/hpFormat';
import type { Unit } from '../../../domain/types';
import { formatWeighted } from '../../../domain/weightedCost';
import { UnitIcon } from '../../../shared/ui/art';
import type { Sim2dFrameMetrics, Sim2dReplayViewModel } from '../logic/sim2dViewModel';

interface BattleReplaySidesProps {
  readonly vm: Sim2dReplayViewModel;
  readonly metrics: Sim2dFrameMetrics;
  readonly unitById: Record<number, Unit>;
  readonly budgetMode?: 'r' | 'w';
}

const r1 = (v: number) => String(Math.round(v * 10) / 10);

export function BattleReplaySides({ vm, metrics, unitById, budgetMode = 'r' }: BattleReplaySidesProps) {
  const isWeighted = budgetMode === 'w';
  const sides = [
    { key: 'a' as const, label: 'A', civZh: vm.aCivZh, rowMetas: vm.aRows, data: metrics.a },
    { key: 'b' as const, label: 'B', civZh: vm.bCivZh, rowMetas: vm.bRows, data: metrics.b },
  ];

  return (
    <div className="br-sides ds-grid-2">
      {sides.map(({ key, label, civZh, rowMetas, data }) => {
        const firstMeta = rowMetas[0]!;
        const firstUnit = unitById[firstMeta.uid];
        const pct =
          vm.kind === 'one'
            ? data.maxHp > 0
              ? Math.max(0, Math.min(100, (data.hp / data.maxHp) * 100))
              : 0
            : data.initial > 0
              ? Math.max(0, Math.min(100, (data.alive / data.initial) * 100))
              : 0;

        return (
          <div key={key} className={`ds-subcard br-side-card is-${key}`}>
            <div className="br-side-head ds-row-between">
              <span className="br-side-title ds-row-sm">
                <span className={`ds-pill br-side-badge is-${key}`}>{label}</span>
                {vm.kind !== 'mixed' && firstUnit && <UnitIcon u={firstUnit} />}
                <span>{vm.kind === 'mixed' ? `${civZh} 混编` : `${firstMeta.name}（${civZh}）`}</span>
              </span>
              <span className="br-side-val num nw" data-t={`replay-${label}`}>
                {vm.kind === 'one' ? `${formatHp(data.hp)} / ${formatHp(data.maxHp)} 生命` : `${data.alive} / ${data.initial} 个单位`}
              </span>
            </div>

            <div className="br-bar" aria-hidden="true">
              <div className={`br-bar-fill is-${key}`} style={{ width: `${pct}%` }} />
            </div>

            <dl className="br-live-grid">
              <div className="br-live-cell ds-surface">
                <dt>实时存活</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-alive-${key}`}>
                  {data.alive}
                </dd>
                <dd className="br-live-sub num nw">共 {data.initial}</dd>
              </div>
              <div className="br-live-cell ds-surface">
                <dt>剩余总血量</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-hp-${key}`}>
                  {formatHp(data.hp)}
                </dd>
                <dd className="br-live-sub num nw">共 {formatHp(data.maxHp)}</dd>
              </div>
              <div className="br-live-cell ds-surface">
                <dt>{isWeighted ? '已损加权资源' : '已损资源'}</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-lost-${key}`}>
                  {isWeighted ? formatWeighted(data.lostWeighted) : formatHp(data.lostTotal)}
                </dd>
                {isWeighted ? (
                  data.dead > 0 ? (
                    <>
                      <dd className="br-live-sub num nw">阵亡 {data.dead}</dd>
                      <dd className="br-live-sub num nw">原 {formatHp(data.lostTotal)}</dd>
                    </>
                  ) : (
                    <dd className="br-live-sub num nw">无阵亡</dd>
                  )
                ) : (
                  <dd className="br-live-sub num nw">{data.dead > 0 ? `阵亡 ${data.dead}` : '无阵亡'}</dd>
                )}
              </div>
            </dl>

            <div className="br-facts ds-wrap ds-text2-xs">
              <span className="br-fact is-active ds-surface ds-inline-sm">
                交战中 <span className="num nw">{data.engaged}</span>
              </span>
              <span className="br-fact ds-surface ds-inline-sm">
                走位 / 绕侧 <span className="num nw">{data.moving}</span>
              </span>
              {data.blind && data.blindMinRange !== null ? (
                <span className="br-fact is-warn ds-surface ds-inline-sm" data-t={`replay-blind-pill-${key}`}>
                  盲区停火（<span className="num nw">&lt; {formatHp(data.blindMinRange)} 格</span>）
                </span>
              ) : (
                vm.kind !== 'mixed' &&
                firstMeta.ranged && (
                  <span className="br-fact ds-surface ds-inline-sm">
                    射程 <span className="num nw">{r1(firstMeta.rng)} 格</span>
                  </span>
                )
              )}
              {metrics.openingSide === key && metrics.openingVolley >= 1 && (
                <span className="br-fact is-warn ds-surface ds-inline-sm">
                  先手齐射 <span className="num nw">第 {metrics.openingVolley} 轮</span>
                </span>
              )}
              {data.specialPills.map((pill) => (
                <span
                  key={pill.key}
                  className={`br-fact is-special is-${pill.tone} ds-surface ds-inline-sm`}
                  data-t={`replay-special-pill-${key}-${pill.key}`}
                >
                  {pill.label}
                </span>
              ))}
            </div>

            {vm.kind === 'mixed' && (
              <div className="br-mix-rows ds-stack-md">
                {rowMetas.map((rm, idx) => {
                  const rs = data.rows[idx];
                  const rowAlive = rs?.alive ?? 0;
                  const rowEngaged = rs?.engaged ?? 0;
                  const rowCleared = rs?.cleared ?? rowAlive === 0;
                  const rowPct = rm.initial > 0 ? Math.max(0, Math.min(100, (rowAlive / rm.initial) * 100)) : 0;
                  const u = unitById[rm.uid];
                  return (
                    <div key={`${key}-${rm.uid}`} className={`ds-surface ds-stack-md br-mix-row${rowCleared ? ' is-cleared' : ''}`}>
                      <div className="br-mix-row-top ds-row-between">
                        <span className="br-mix-row-name ds-row-sm">
                          <span className="br-row-idx num nw">{idx + 1}</span>
                          {u && <UnitIcon u={u} />}
                          <span>{rm.name}</span>
                        </span>
                        <span className="br-mix-row-meta num nw">
                          {rowCleared ? `0 / ${rm.initial} · 已清空` : `${rowAlive} / ${rm.initial} · 交战 ${rowEngaged}`}
                        </span>
                      </div>
                      <div className="br-bar" aria-hidden="true">
                        <div className={`br-bar-fill is-${key}`} style={{ width: `${rowPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
