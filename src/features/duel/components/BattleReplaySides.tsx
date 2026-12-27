/** 双侧实时战损联动卡（3 格防折行 + 骑乘/下马逐帧拆解 + 混编进度条）。 */
import { formatHp } from '../../../domain/hpFormat';
import type { Unit } from '../../../domain/types';
import { formatWeighted } from '../../../domain/weightedCost';
import { BuildingThumb, UnitIcon } from '../../../shared/ui/art';
import { effectiveOneMaxHp, formatMixedDismountTag, formatMountedShort } from '../logic/dismountFormat';
import { BUILDING_PLACEMENT_META } from '../logic/mixedBuildingMeta';
import { costBreakdownParts, getSim2dFrameLossBreakdown } from '../logic/sim2dFrameCost';
import type { Sim2dFrameMetrics, Sim2dReplayViewModel } from '../logic/sim2dViewModel';
import { RowFormationShapeIcon } from './RowFormationShapeIcon';

const r1 = (v: number) => String(Math.round(v * 10) / 10);
const clampPct = (num: number, den: number) => (den > 0 ? Math.max(0, Math.min(100, (num / den) * 100)) : 0);

export function BattleReplaySides({
  vm, metrics, unitById, budgetMode = 'r',
}: {
  readonly vm: Sim2dReplayViewModel; readonly metrics: Sim2dFrameMetrics; readonly unitById: Record<number, Unit>; readonly budgetMode?: 'r' | 'w' | 't';
}) {
  const isWeighted = budgetMode === 'w';
  const sides = [
    { key: 'a' as const, label: 'A', civZh: vm.aCivZh, rowMetas: vm.aRows, data: metrics.a },
    { key: 'b' as const, label: 'B', civZh: vm.bCivZh, rowMetas: vm.bRows, data: metrics.b },
  ];
  const hasGarrison = (vm.summary.a.garrison ?? []).some((g) => g.initial > 0) || (vm.summary.b.garrison ?? []).some((g) => g.initial > 0);

  return (
    <div id="br-frame-details" className="br-sides ds-grid-2">
      <p className="br-loss-rule" data-t="replay-loss-rule">损失只计阵亡或损毁。{hasGarrison ? '驻军弹出时不计损失。' : '存活单位掉血不计损失。'}</p>
      {sides.map(({ key, label, civZh, rowMetas, data }) => {
        const firstMeta = rowMetas[0];
        const firstUnit = firstMeta ? unitById[firstMeta.uid] : undefined;
        const sideHasDismount = rowMetas.some((row) => row.hasDismount);
        const hasDis = data.dismountedAlive > 0;
        const frameLoss = getSim2dFrameLossBreakdown(vm, metrics.frameIndex, key);
        const oneMaxHp = effectiveOneMaxHp(data.aliveMaxHp, data.maxHp, data.dismountedAlive);
        const pct = vm.kind === 'one' ? clampPct(data.hp, oneMaxHp) : clampPct(data.alive, data.initial);
        const liveDisLabel = vm.kind === 'one' ? '下马存活' : vm.kind === 'mixed' ? formatMixedDismountTag(data.dismountedAlive) : `${data.mountedAlive}骑+${data.dismountedAlive}下马`;

        return (
          <div key={key} role="group" aria-labelledby={`replay-side-title-${key}`} className={`ds-subcard br-side-card is-${key}`}>
            <div className="br-side-head ds-row-between">
              <span id={`replay-side-title-${key}`} className="br-side-title ds-row-sm">
                <span className={`ds-pill br-side-badge is-${key}`}>{label}</span>
                {vm.kind !== 'mixed' && firstUnit && <UnitIcon u={firstUnit} />}
                <span>{vm.kind === 'mixed' ? `${civZh} 混编` : `${firstMeta?.name ?? ''}（${civZh}）`}</span>
              </span>
              <span className="br-side-val" data-t={`replay-${label}`}>
                <span className="num nw">{vm.kind === 'one' ? `${formatHp(data.hp)} / ${formatHp(oneMaxHp)} 生命` : `${data.alive} / ${data.initial} 个单位`}</span>
              </span>
              {sideHasDismount && (
                <span className={`br-side-dismount-row${hasDis ? ' is-live' : ''}`}>
                  {hasDis && (vm.kind === 'one'
                    ? <span className="br-dismount-chip" data-t={`replay-dismount-chip-${key}`}>下马存活</span>
                    : <span className="br-side-sub is-good num nw">（{vm.kind === 'mixed' ? formatMixedDismountTag(data.dismountedAlive) : formatMountedShort(data.alive, data.dismountedAlive)}）</span>)}
                </span>
              )}
            </div>

            <div className="br-bar" aria-hidden="true"><div className={`br-bar-fill is-${key}`} style={{ width: `${pct}%` }} /></div>

            <dl className="br-live-grid">
              <div className="br-live-cell">
                <dt>实时存活</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-alive-${key}`}>{data.alive}</dd>
                <dd className="br-live-sub num nw">共 {data.initial}</dd>
                {(data.buildingsInitial ?? 0) > 0 && <dd className="br-live-sub num nw" data-t={`replay-live-bldg-${key}`}>建筑 {data.buildingsAlive ?? 0}/{data.buildingsInitial}</dd>}
                {(data.garrisonInitial ?? 0) > 0 && (
                  <dd className="br-live-sub num nw" data-t={`replay-live-gar-${key}`}>
                    {(() => {
                      const ramS = data.garrisonRamSheltered ?? 0;
                      const bldS = data.garrisonBuildingSheltered ?? 0;
                      const totalS = data.garrisonSheltered ?? 0;
                      const ej = data.garrisonEjected ?? 0;
                      const ejAlive = data.garrisonEjectedAlive ?? 0;
                      const init = data.garrisonInitial ?? 0;
                      const shelterText =
                        ramS > 0 && bldS > 0
                          ? `车内 ${ramS} · 塔内 ${bldS}`
                          : ramS > 0
                            ? `车内 ${ramS}`
                            : `塔内 ${bldS || totalS}`;
                      if (totalS > 0 && ej > 0) return `${shelterText} · 弹出 ${ejAlive}/${ej}`;
                      if (ej > 0) return `弹出 ${ejAlive}/${ej}`;
                      const onlyRam = ramS > 0 && bldS === 0;
                      return ramS > 0 && bldS > 0 ? shelterText : `${onlyRam ? '车内' : '塔内'} ${totalS}/${init}`;
                    })()}
                  </dd>
                )}
                {hasDis && <dd className="br-live-sub is-good num nw" data-t={`replay-live-dismount-${key}`}>{liveDisLabel}</dd>}
              </div>
              <div className="br-live-cell">
                <dt>剩余总血量</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-hp-${key}`}>{formatHp(data.hp)}</dd>
                <dd className="br-live-sub num nw">共 {formatHp(vm.kind === 'one' ? oneMaxHp : data.maxHp)}</dd>
                {vm.kind === 'one' && hasDis && <dd className="br-live-sub is-good num nw">下马满血</dd>}
              </div>
              <div className="br-live-cell">
                <dt>{isWeighted ? '已损加权资源' : '已损资源'}</dt>
                <dd className="br-live-val num nw" data-t={`replay-live-lost-${key}`}>{isWeighted ? formatWeighted(data.lostWeighted) : formatHp(data.lostTotal)}</dd>
                {data.dead > 0 ? (
                  <>
                    <dd className="br-live-sub num nw">阵亡 {data.dead}</dd>
                    {isWeighted && <dd className="br-live-sub num nw">原 {formatHp(data.lostTotal)}</dd>}
                  </>
                ) : (
                  <dd className="br-live-sub num nw">{hasDis ? '0 彻底阵亡' : '无阵亡'}</dd>
                )}
                {hasDis && (
                  <>
                    <dd className="br-live-sub is-warn num nw" data-t={`replay-live-dismount-lost-${key}`}>失马 {data.dismountedTotal} 骑</dd>
                    <dd className="br-live-sub is-warn num nw">失马 {isWeighted ? formatWeighted(data.mountedLostWeighted) : formatHp(data.mountedLostTotal)}</dd>
                  </>
                )}
                {frameLoss.total > 0 && (
                  <dd className="br-live-sub br-loss-breakdown" data-t={`replay-live-lost-breakdown-${key}`}>
                    {costBreakdownParts(frameLoss).map((part, idx) => <span key={part}>{idx > 0 ? ' · ' : ''}<span className="num nw">{part}</span></span>)}
                  </dd>
                )}
              </div>
            </dl>

            <div className="br-facts ds-wrap ds-text2-xs">
              <span className="br-fact is-active ds-surface ds-inline-sm">交战中 <span className="num nw">{data.engaged}</span></span>
              <span className="br-fact ds-surface ds-inline-sm">走位 / 绕侧 <span className="num nw">{data.moving}</span></span>
              {data.blind && data.blindMinRange !== null ? (
                <span className="br-fact is-warn ds-surface ds-inline-sm" data-t={`replay-blind-pill-${key}`}>
                  {data.allBlind ? '盲区停火' : '部分射手盲区停火'}（<span className="num nw">&lt; {formatHp(data.blindMinRange)} 格</span>）
                </span>
              ) : vm.kind !== 'mixed' && firstMeta?.ranged && (
                <span className="br-fact ds-surface ds-inline-sm">射程 <span className="num nw">{r1(firstMeta.rng)} 格</span></span>
              )}
              {metrics.openingSide === key && metrics.openingVolley >= 1 && (
                <span className="br-fact is-warn ds-surface ds-inline-sm" data-t={`replay-opening-pill-${key}`}>
                  {vm.opening?.isMixedRof ? '先手 · 主射手' : '先手齐射'} <span className="num nw">第 {metrics.openingVolley} 轮</span>
                </span>
              )}
              {data.specialPills.map((pill) => (
                <span key={pill.key} className={`br-fact is-special is-${pill.tone} ds-surface ds-inline-sm`} data-t={`replay-special-pill-${key}-${pill.key}`}>{pill.label}</span>
              ))}
            </div>

            {vm.kind === 'mixed' && data.buildings && data.buildings.length > 0 && (
              <div className="br-bldg-rows">
                {data.buildings.map((bm) => (
                  <div key={`${key}-b-${bm.buildingIndex}`} className={`ds-stack-md br-bldg-row${bm.alive ? '' : ' is-collapsed'}`}>
                    <div className="br-mix-row-top ds-row-between">
                      <span className="br-mix-row-name ds-row-sm">
                        <BuildingThumb pic={bm.pic} />
                        <span>{bm.name}</span>
                        <span className="mix-bldg-pos-pill nw">{BUILDING_PLACEMENT_META[bm.placement].label}</span>
                      </span>
                      <span className="br-mix-row-meta num nw">
                        {bm.alive ? `${formatHp(bm.hp)} / ${formatHp(bm.maxHp)} HP${bm.sheltered > 0 ? ` · 驻 ${bm.sheltered}` : bm.relicCount > 0 ? ` · 圣 ${bm.relicCount}` : ''}` : bm.ejected > 0 ? `已倒塌 · 弹出 ${bm.ejected} 人` : '已倒塌'}
                      </span>
                    </div>
                    <div className="br-bar" aria-hidden="true"><div className={`br-bar-fill is-${key}`} style={{ width: `${clampPct(bm.hp, bm.maxHp)}%` }} /></div>
                  </div>
                ))}
              </div>
            )}

            {vm.kind === 'mixed' && rowMetas.length > 0 && (
              <div className="br-mix-rows ds-stack-md">
                {rowMetas.map((rm, idx) => {
                  const rs = data.rows[idx];
                  const rowAlive = rs?.alive ?? 0, rowEngaged = rs?.engaged ?? 0, rowCleared = rs?.cleared ?? rowAlive === 0;
                  const rowHasDis = Boolean(rs?.hasDismount && (rs?.dismountedAlive ?? 0) > 0 && !rowCleared);
                  const u = unitById[rm.uid];
                  return (
                    <div key={`${key}-${rm.uid}`} className={`ds-stack-md br-mix-row${rowCleared ? ' is-cleared' : ''}`}>
                      <div className="br-mix-row-top ds-row-between">
                        <span className="br-mix-row-name ds-row-sm">
                          <span className="br-row-idx num nw">{idx + 1}</span>
                          {rowMetas.length > 1 && <RowFormationShapeIcon rowIndex={idx} ranged={Boolean(rm.ranged)} side={key} />}
                          {u && <UnitIcon u={u} />}
                          <span>{rm.name}</span>
                        </span>
                        <span className="br-mix-row-meta">
                          {rowCleared ? <span className="num nw">0 / {rm.initial} · 已清空</span> : rowHasDis && rs ? (
                            <><span className="num nw">{rowAlive} / {rm.initial}</span> <span className="br-mix-dismount is-good num nw">（{formatMountedShort(rowAlive, rs.dismountedAlive)}）</span> <span className="num nw">· 交战 {rowEngaged}</span></>
                          ) : <span className="num nw">{rowAlive} / {rm.initial} · 交战 {rowEngaged}</span>}
                        </span>
                      </div>
                      <div className="br-bar" aria-hidden="true"><div className={`br-bar-fill is-${key}`} style={{ width: `${clampPct(rowAlive, rm.initial)}%` }} /></div>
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
