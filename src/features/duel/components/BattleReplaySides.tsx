/**
 * issue 2016 / issue 2027：双侧实时战损联动卡（3 格 flex column 防折行 + 骑乘/下马逐帧拆解 + 混编 1–3 行进度条）。
 */
import { formatHp } from '../../../domain/hpFormat';
import type { Unit } from '../../../domain/types';
import { formatWeighted } from '../../../domain/weightedCost';
import { UnitIcon } from '../../../shared/ui/art';
import { effectiveOneMaxHp, formatMixedDismountTag, formatMountedShort } from '../logic/dismountFormat';
import { BUILDING_PLACEMENT_META } from '../logic/mixedBuildings';
import { costBreakdownParts, getSim2dFrameLossBreakdown } from '../logic/sim2dFrameCost';
import type { Sim2dFrameMetrics, Sim2dReplayViewModel } from '../logic/sim2dViewModel';
import { BuildingThumb } from './BuildingOptionPicker';

interface BattleReplaySidesProps {
  readonly vm: Sim2dReplayViewModel;
  readonly metrics: Sim2dFrameMetrics;
  readonly unitById: Record<number, Unit>;
  readonly budgetMode?: 'r' | 'w' | 't';
}

const r1 = (v: number) => String(Math.round(v * 10) / 10);

export function BattleReplaySides({ vm, metrics, unitById, budgetMode = 'r' }: BattleReplaySidesProps) {
  const isWeighted = budgetMode === 'w';
  const sides = [
    { key: 'a' as const, label: 'A', civZh: vm.aCivZh, rowMetas: vm.aRows, data: metrics.a },
    { key: 'b' as const, label: 'B', civZh: vm.bCivZh, rowMetas: vm.bRows, data: metrics.b },
  ];

  const hasGarrison = (vm.summary.a.garrison ?? []).some((g) => g.initial > 0) || (vm.summary.b.garrison ?? []).some((g) => g.initial > 0);
  return (
    <div id="br-frame-details" className="br-sides ds-grid-2">
      <p className="br-loss-rule" data-t="replay-loss-rule">
        损失只计阵亡或损毁。{hasGarrison ? '驻军弹出时不计损失。' : '存活单位掉血不计损失。'}
      </p>
      {sides.map(({ key, label, civZh, rowMetas, data }) => {
        const firstMeta = rowMetas[0];
        const firstUnit = firstMeta ? unitById[firstMeta.uid] : undefined;
        const sideHasDismount = rowMetas.some((row) => row.hasDismount);
        const hasDis = data.dismountedAlive > 0;
        const frameLoss = getSim2dFrameLossBreakdown(vm, metrics.frameIndex, key);
        const oneMaxHp = effectiveOneMaxHp(data.aliveMaxHp, data.maxHp, data.dismountedAlive);
        const pct =
          vm.kind === 'one'
            ? oneMaxHp > 0
              ? Math.max(0, Math.min(100, (data.hp / oneMaxHp) * 100))
              : 0
            : data.initial > 0
              ? Math.max(0, Math.min(100, (data.alive / data.initial) * 100))
              : 0;
        const liveDisLabel =
          vm.kind === 'one'
            ? '下马存活'
            : vm.kind === 'mixed'
              ? formatMixedDismountTag(data.dismountedAlive)
              : `${data.mountedAlive}骑+${data.dismountedAlive}下马`;

        return (
          <div key={key} className={`ds-subcard br-side-card is-${key}`}>
            <div className="br-side-head ds-row-between">
              <span className="br-side-title ds-row-sm">
                <span className={`ds-pill br-side-badge is-${key}`}>{label}</span>
                {vm.kind !== 'mixed' && firstUnit && <UnitIcon u={firstUnit} />}
                <span>{vm.kind === 'mixed' ? `${civZh} 混编` : `${firstMeta?.name ?? ''}（${civZh}）`}</span>
              </span>
              <span className="br-side-val" data-t={`replay-${label}`}>
                <span className="num nw">
                  {vm.kind === 'one' ? `${formatHp(data.hp)} / ${formatHp(oneMaxHp)} 生命` : `${data.alive} / ${data.initial} 个单位`}
                </span>
              </span>
              {sideHasDismount && (
                <span className={`br-side-dismount-row${hasDis ? ' is-live' : ''}`}>
                  {vm.kind === 'one' && hasDis && (
                    <span className="br-dismount-chip" data-t={`replay-dismount-chip-${key}`}>
                      下马存活
                    </span>
                  )}
                  {vm.kind !== 'one' && hasDis && (
                    <span className="br-side-sub is-good num nw">
                      （{vm.kind === 'mixed' ? formatMixedDismountTag(data.dismountedAlive) : formatMountedShort(data.alive, data.dismountedAlive)}）
                    </span>
                  )}
                </span>
              )}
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
                {(data.buildingsInitial ?? 0) > 0 && (
                  <dd className="br-live-sub num nw" data-t={`replay-live-bldg-${key}`}>
                    建筑 {data.buildingsAlive ?? 0}/{data.buildingsInitial}
                  </dd>
                )}
                {(data.garrisonInitial ?? 0) > 0 && (
                  <dd className="br-live-sub num nw" data-t={`replay-live-gar-${key}`}>
                    {(data.garrisonSheltered ?? 0) > 0 && (data.garrisonEjected ?? 0) > 0
                      ? `塔内 ${data.garrisonSheltered} · 弹出 ${data.garrisonEjectedAlive ?? 0}/${data.garrisonEjected}`
                      : (data.garrisonEjected ?? 0) > 0
                        ? `弹出 ${data.garrisonEjectedAlive ?? 0}/${data.garrisonEjected}`
                        : `塔内 ${data.garrisonSheltered ?? 0}/${data.garrisonInitial}`}
                  </dd>
                )}
                {hasDis && (
                  <dd className="br-live-sub is-good num nw" data-t={`replay-live-dismount-${key}`}>
                    {liveDisLabel}
                  </dd>
                )}
              </div>
              <div className="br-live-cell ds-surface">
                <dt>剩余总血量</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-hp-${key}`}>
                  {formatHp(data.hp)}
                </dd>
                <dd className="br-live-sub num nw">共 {formatHp(vm.kind === 'one' ? oneMaxHp : data.maxHp)}</dd>
                {vm.kind === 'one' && hasDis && <dd className="br-live-sub is-good num nw">下马满血</dd>}
              </div>
              <div className="br-live-cell ds-surface">
                <dt>{isWeighted ? '已损加权资源' : '已损资源'}</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-lost-${key}`}>
                  {isWeighted ? formatWeighted(data.lostWeighted) : formatHp(data.lostTotal)}
                </dd>
                {hasDis ? (
                  <>
                    {data.dead > 0 ? (
                      <>
                        <dd className="br-live-sub num nw">阵亡 {data.dead}</dd>
                        {isWeighted && <dd className="br-live-sub num nw">原 {formatHp(data.lostTotal)}</dd>}
                      </>
                    ) : (
                      <dd className="br-live-sub num nw">0 彻底阵亡</dd>
                    )}
                    <dd className="br-live-sub is-warn num nw" data-t={`replay-live-dismount-lost-${key}`}>
                      失马 {data.dismountedTotal} 骑
                    </dd>
                    <dd className="br-live-sub is-warn num nw">
                      失马 {isWeighted ? formatWeighted(data.mountedLostWeighted) : formatHp(data.mountedLostTotal)}
                    </dd>
                  </>
                ) : isWeighted ? (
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
                {frameLoss.total > 0 && (
                  <dd className="br-live-sub br-loss-breakdown" data-t={`replay-live-lost-breakdown-${key}`}>
                    {costBreakdownParts(frameLoss).map((part, idx) => (
                      <span key={part}>
                        {idx > 0 ? ' · ' : ''}
                        <span className="num nw">{part}</span>
                      </span>
                    ))}
                  </dd>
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
                  {data.allBlind ? '盲区停火' : '部分射手盲区停火'}（<span className="num nw">&lt; {formatHp(data.blindMinRange)} 格</span>）
                </span>
              ) : (
                vm.kind !== 'mixed' &&
                firstMeta?.ranged && (
                  <span className="br-fact ds-surface ds-inline-sm">
                    射程 <span className="num nw">{r1(firstMeta.rng)} 格</span>
                  </span>
                )
              )}
              {metrics.openingSide === key && metrics.openingVolley >= 1 && (
                <span className="br-fact is-warn ds-surface ds-inline-sm" data-t={`replay-opening-pill-${key}`}>
                  {vm.opening?.isMixedRof ? '先手 · 主射手' : '先手齐射'} <span className="num nw">第 {metrics.openingVolley} 轮</span>
                </span>
              )}
              {data.specialPills.map((pill) => (
                <span key={pill.key} className={`br-fact is-special is-${pill.tone} ds-surface ds-inline-sm`} data-t={`replay-special-pill-${key}-${pill.key}`}>
                  {pill.label}
                </span>
              ))}
            </div>

            {vm.kind === 'mixed' && data.buildings && data.buildings.length > 0 && (
              <div className="br-bldg-rows">
                {data.buildings.map((bm) => {
                  const bPct = bm.maxHp > 0 ? Math.max(0, Math.min(100, (bm.hp / bm.maxHp) * 100)) : 0;
                  return (
                    <div key={`${key}-b-${bm.buildingIndex}`} className={`ds-stack-md br-bldg-row${bm.alive ? '' : ' is-collapsed'}`}>
                      <div className="br-mix-row-top ds-row-between">
                        <span className="br-mix-row-name ds-row-sm">
                          <BuildingThumb pic={bm.pic} />
                          <span>{bm.name}</span>
                          <span className="mix-bldg-pos-pill nw">{BUILDING_PLACEMENT_META[bm.placement].label}</span>
                        </span>
                        <span className="br-mix-row-meta num nw">
                          {bm.alive ? (
                            <>
                              {formatHp(bm.hp)} / {formatHp(bm.maxHp)} HP
                              {bm.sheltered > 0 ? ` · 驻 ${bm.sheltered}` : bm.relicCount > 0 ? ` · 圣 ${bm.relicCount}` : ''}
                            </>
                          ) : bm.ejected > 0 ? (
                            `已倒塌 · 弹出 ${bm.ejected} 人`
                          ) : (
                            '已倒塌'
                          )}
                        </span>
                      </div>
                      <div className="br-bar" aria-hidden="true">
                        <div className={`br-bar-fill is-${key}`} style={{ width: `${bPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {vm.kind === 'mixed' && rowMetas.length > 0 && (
              <div className="br-mix-rows ds-stack-md">
                {rowMetas.map((rm, idx) => {
                  const rs = data.rows[idx];
                  const rowAlive = rs?.alive ?? 0;
                  const rowEngaged = rs?.engaged ?? 0;
                  const rowCleared = rs?.cleared ?? rowAlive === 0;
                  const rowHasDis = Boolean(rs?.hasDismount && (rs?.dismountedAlive ?? 0) > 0 && !rowCleared);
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
                        <span className="br-mix-row-meta">
                          {rowCleared ? (
                            <span className="num nw">0 / {rm.initial} · 已清空</span>
                          ) : rowHasDis && rs ? (
                            <>
                              <span className="num nw">
                                {rowAlive} / {rm.initial}
                              </span>{' '}
                              <span className="br-mix-dismount is-good num nw">（{formatMountedShort(rowAlive, rs.dismountedAlive)}）</span>{' '}
                              <span className="num nw">· 交战 {rowEngaged}</span>
                            </>
                          ) : (
                            <span className="num nw">
                              {rowAlive} / {rm.initial} · 交战 {rowEngaged}
                            </span>
                          )}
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
