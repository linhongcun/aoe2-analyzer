/**
 * 竞技场 1v1 五类全数据驱动实算战术推演卡面板（issue 1868）。
 * 严守：零 <article>（守卫 .map-guide article 计数恒为 1）、类名不含 map-tactics、
 * 避让 issue 1867 全局选择器、全部链接与按钮 min-height >= 44px、数值与单位 .num.nw 不折行。
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { buildMapArenaTacticsModel, type BackForestCutTier } from '../../../domain/mapArenaTactics';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { MapWorkbenchSlotContext } from '../mapWorkbenchContract';
import { formatCostCompact, formatNumber, formatSeedLabel, formatSignedTiles } from '../mapWorkbenchFormat';
import './map-arena-tactics.css';

const AGE_ZH: Readonly<Record<2 | 3 | 4, string>> = { 2: '封建', 3: '城堡', 4: '帝王' };
const CUT_TIER_META: Readonly<Record<BackForestCutTier, { readonly label: string; readonly tone: 'good' | 'link' | 'warn' }>> = {
  range_aoe: { label: '高效范围切树', tone: 'good' },
  castle_early_elephant: { label: '高棉城堡即可切树', tone: 'good' },
  point_fallback: { label: '点状保底切树', tone: 'warn' },
};

const toCost = (c: { readonly food: number; readonly wood: number; readonly gold: number; readonly stone: number }) => ({
  Food: c.food,
  Wood: c.wood,
  Gold: c.gold,
  Stone: c.stone,
});

function BoundaryStrip({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <div className="map-tactic-boundary">
      <strong className="map-tactic-boundary-title">
        <Icon name="info" className="ic map-wb-inline-ic" />
        {title}
      </strong>
      <ul className="map-tactic-boundary-list">
        {items.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </div>
  );
}

export function MapArenaTacticsPanel({ ctx }: { ctx: MapWorkbenchSlotContext }) {
  const { model, state, analysisCtx, derived, actions, relicStatus } = ctx;
  const selfZh = civByEn(state.civ)?.zh ?? state.civ;
  const oppZh = civByEn(state.opp)?.zh ?? state.opp;
  const ageZh = AGE_ZH[state.age];
  const seedZh = formatSeedLabel(state.seed);

  const tactics = useMemo(
    () =>
      buildMapArenaTacticsModel({
        model,
        analysisCtx,
        civ: state.civ,
        opp: state.opp,
        age: state.age,
        seed: state.seed,
        builders: state.builders,
        relics: state.relics,
        rmin: state.rmin,
        castleOffenseMainGoldCoverage: derived.castleOffenseMainGoldCoverage,
        forwardDrop: derived.forwardDrop,
        breachWall: derived.breachWall,
        breachGate: derived.breachGate,
        relicControl: derived.relicControl,
        relicEscortNearest: derived.relicEscortNearest,
        relicEscortFarthest: derived.relicEscortFarthest,
        zoneSummary: derived.zoneSummary,
        startingAssetsSelf: derived.startingAssetsSelf,
        relicStatus,
      }),
    [model, analysisCtx, state, derived, relicStatus],
  );

  const { castleDrop, wallBreach, relicControl, insideBoom, backForestCut } = tactics;
  const seed = state.seed;
  const shotDist = castleDrop.coverage.effectiveShotDistance?.[seed] ?? null;
  const shotMargin = castleDrop.coverage.marginByDistanceTier?.[seed] ?? null;
  const castleCoveredThisTier =
    castleDrop.coverage.status === 'covered' ||
    (castleDrop.coverage.status === 'seedDependent' && Boolean(castleDrop.coverage.coveredByDistanceTier?.[seed]));
  const castleStatusPill = castleDrop.ageLocked
    ? { tone: 'warn', text: '封建未解锁' }
    : castleCoveredThisTier
      ? { tone: 'good', text: castleDrop.coverage.status === 'seedDependent' ? '当前档位覆盖敌主金' : '射程压制敌主金' }
      : castleDrop.coverage.status === 'seedDependent'
        ? { tone: 'warn', text: '射程随种子档位波动' }
        : { tone: 'neutral', text: '射程未覆敌主金' };

  const breachStatusPill = wallBreach.feudalLocked
    ? { tone: 'warn', text: '封建无常规破墙单位' }
    : wallBreach.verifiedRows.length > 0
      ? { tone: 'good', text: `${wallBreach.verifiedRows.length} 项实算路线` }
      : { tone: 'warn', text: '仅未核实候选' };

  const relicStatusPill = !relicControl.stoneWallEnclosure.allowed
    ? { tone: 'bad', text: '禁用石墙围圣物' }
    : relicControl.feudalMonkLocked
      ? { tone: 'warn', text: '僧侣城堡解锁' }
      : { tone: 'link', text: '5 圣物争夺模型' };

  const cutStatusPill = backForestCut.earlyCastleCapable
    ? { tone: 'good', text: '高棉城堡即可切树' }
    : backForestCut.fallbackOnly
      ? { tone: 'warn', text: '仅点状保底切树（效率较低）' }
      : backForestCut.unlockedNow
        ? { tone: 'good', text: '当前时代已解锁切树' }
        : { tone: 'warn', text: '须升至帝王时代解锁' };

  return (
    <section className="map-wb-section map-model-tactics-section" aria-labelledby="map-arena-tactics-head" data-testid="map-arena-tactics">
      <div className="map-wb-section-head">
        <h4 id="map-arena-tactics-head" className="map-wb-section-title">
          <span className="ds-diamond" aria-hidden="true" />
          竞技场实算战术推演（5 类模型）
        </h4>
        <span className="map-wb-pill map-wb-pill-good nw">
          <Icon name="database" className="ic map-wb-pill-ic" />
          物理模型 + .dat 实算 · 零手写榜单
        </span>
      </div>
      <p className="note map-wb-intro">
        以下 5 类战术卡直接消费上方工作台物理模型与 DE 188329 固定数据实算，不含手写文明排名；模型实算结论、下游单段复算工具与未建模实战变量严格分离。
      </p>
      <div className="map-tactic-sync-bar" data-testid="map-arena-tactics-sync">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>
          当前同步条件：<strong>{selfZh}</strong> vs <strong>{oppZh}</strong> · <span className="nw">{ageZh}时代</span> ·{' '}
          <span className="nw">{seedZh}档位</span>｜不另设独立选择器，修改上方条件即刻刷新
        </span>
      </div>

      <div className="map-tactic-stack">
        {/* 卡 1：前置拍堡压墙 */}
        <div className="map-tactic-card" data-tactics-card="castleDrop">
          <div className="map-tactic-head">
            <span className="map-tactic-idx num nw">1</span>
            <Icon name="castle" className="ic map-wb-head-ic" />
            <h5 className="map-tactic-title">前置拍堡压墙</h5>
            <span className={`map-wb-pill map-wb-pill-${castleStatusPill.tone} nw`}>{castleStatusPill.text}</span>
          </div>
          <div className="map-tactic-body">
            {castleDrop.ageLocked || !castleDrop.forwardCastle ? (
              <div className="map-tactic-degrade">
                <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                <span>当前为封建时代，城堡尚未解锁，暂不推演前置拍堡与施工计算器复算。</span>
                <button type="button" className="map-tactic-btn" onClick={() => actions.switchAge(3)}>
                  切至城堡时代推演拍堡
                </button>
              </div>
            ) : (
              <>
                <div className="map-tactic-metrics">
                  <div className="map-tactic-metric">
                    <span className="map-tactic-k">有效射程 vs 敌墙内主金</span>
                    <strong className="map-tactic-v num nw">
                      {castleDrop.coverage.effectiveRange !== null ? `${formatNumber(castleDrop.coverage.effectiveRange, 1)} 格` : '—'} /{' '}
                      {shotDist !== null ? `${formatNumber(shotDist, 1)} 格` : '—'}
                    </strong>
                    <span className="map-tactic-sub">
                      {shotMargin !== null ? (
                        <>
                          格差 <span className="num nw">{formatSignedTiles(shotMargin)}</span>（{seedZh}档位跨墙）
                        </>
                      ) : (
                        castleDrop.coverage.reason ?? '—'
                      )}
                    </span>
                  </div>
                  <div className="map-tactic-metric">
                    <span className="map-tactic-k">
                      行军 + 施工合计（<span className="num nw">{state.builders} 名</span>村民）
                    </span>
                    <strong className="map-tactic-v num nw">
                      约 {formatNumber(castleDrop.forwardCastle.totalSeconds?.[seed] ?? 0, 1)} 秒
                    </strong>
                    <span className="map-tactic-sub">
                      行军 <span className="num nw">{formatNumber(castleDrop.forwardCastle.travelSeconds?.[seed] ?? 0, 1)} 秒</span> + 施工{' '}
                      <span className="num nw">{formatNumber(castleDrop.forwardCastle.buildSeconds ?? 0, 1)} 秒</span> · 停采约{' '}
                      <span className="num nw">{formatNumber(castleDrop.forwardCastle.totalForgone?.[seed] ?? 0, 0)} 资源</span>
                    </span>
                  </div>
                  <div className="map-tactic-metric">
                    <span className="map-tactic-k">拍堡石料占墙内主石</span>
                    <strong className="map-tactic-v num nw">
                      {formatNumber(castleDrop.forwardCastle.effectiveBuildingCost?.Stone ?? 0, 0)} /{' '}
                      {castleDrop.insideStoneCap !== null ? `${formatNumber(castleDrop.insideStoneCap, 0)} 石` : '—'}
                    </strong>
                    <span className="map-tactic-sub">
                      {castleDrop.castleStoneShare !== null ? (
                        <>
                          占名义主石 <span className="num nw">{formatNumber(castleDrop.castleStoneShare * 100, 1)}%</span>（RMS 估算）
                        </>
                      ) : (
                        '墙内石量待核验'
                      )}
                    </span>
                  </div>
                </div>
                {castleDrop.civHighlights.length > 0 && (
                  <ul className="map-tactic-notes">
                    {castleDrop.civHighlights.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <BoundaryStrip title="未建模实战变量" items={castleDrop.boundaries} />
          </div>
          <div className="map-tactic-footer">
            <span className="note">施工计算器仅复算到场施工段（不含行军耗时、射程覆盖与墙内石矿占比）。</span>
            {castleDrop.constructionLink && (
              <Link className="map-tactic-link" to={castleDrop.constructionLink}>
                <span>在施工计算器复算施工段</span>
                <Icon name="arrow-right" className="ic map-wb-link-ic" />
              </Link>
            )}
          </div>
        </div>

        {/* 卡 2：封建 / 城堡破墙进攻 */}
        <div className="map-tactic-card" data-tactics-card="wallBreach">
          <div className="map-tactic-head">
            <span className="map-tactic-idx num nw">2</span>
            <Icon name="swords" className="ic map-wb-head-ic" />
            <h5 className="map-tactic-title">封建 / 城堡破墙进攻</h5>
            <span className={`map-wb-pill map-wb-pill-${breachStatusPill.tone} nw`}>{breachStatusPill.text}</span>
          </div>
          <div className="map-tactic-body">
            <p className="map-tactic-hp-line">
              对手（<strong>{oppZh}</strong>）{ageZh}时代目标血量：石墙{' '}
              <span className="num nw">{wallBreach.wallHp !== null ? `${formatNumber(wallBreach.wallHp, 0)} HP` : '—'}</span> · 城门{' '}
              <span className="num nw">{wallBreach.gateHp !== null ? `${formatNumber(wallBreach.gateHp, 0)} HP` : '—'}</span>
            </p>
            {wallBreach.feudalLocked ? (
              <div className="map-tactic-degrade">
                <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                <span>{selfZh}在封建时代无已核实攻城破墙单位（库曼封建冲车除外），请升至城堡时代推演破墙路线。</span>
                <button type="button" className="map-tactic-btn" onClick={() => actions.switchAge(3)}>
                  切至城堡时代推演破墙
                </button>
              </div>
            ) : (
              <div className="map-tactic-rows">
                {wallBreach.verifiedRows.map((row) => {
                  const unit = analysisCtx.core.unitById[row.unitId];
                  return (
                    <div className="map-tactic-unit-row" key={row.unitId} data-tactics-breach-unit={row.unitId}>
                      <div className="map-tactic-unit-main">
                        {unit && <UnitIcon u={unit} />}
                        <div className="map-tactic-unit-info">
                          <div className="map-tactic-unit-title">
                            <strong>{row.unitName}</strong>
                            <span className="map-wb-pill map-wb-pill-good nw">已核实实算</span>
                            <span className="note num nw">{formatCostCompact(row.wall.unitCost?.exact)}</span>
                          </div>
                          <p className="map-tactic-unit-desc">
                            单程行军 <span className="num nw">{formatNumber(row.wall.travel?.gameSeconds?.[seed] ?? 0, 1)} 秒</span> + 破石墙{' '}
                            <span className="num nw">{formatNumber(row.wall.breachSeconds ?? 0, 1)} 秒</span> = 合计{' '}
                            <strong className="num nw">约 {formatNumber(row.wall.totalSeconds?.[seed] ?? 0, 1)} 秒</strong>
                            {row.gate?.breachSeconds !== null && row.gate?.breachSeconds !== undefined && (
                              <>
                                {' '}
                                ｜破城门 <span className="num nw">{formatNumber(row.gate.breachSeconds, 1)} 秒</span>（合计{' '}
                                <span className="num nw">{formatNumber(row.gate.totalSeconds?.[seed] ?? 0, 1)} 秒</span>）
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="map-tactic-unit-actions">
                        {row.wallSiegeLink && (
                          <Link className="map-tactic-link" to={row.wallSiegeLink}>
                            <span>攻城工具复算破口段</span>
                            <Icon name="arrow-right" className="ic map-wb-link-ic" />
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
                {wallBreach.unverifiedRows.map((row) => {
                  const unit = analysisCtx.core.unitById[row.unitId];
                  return (
                    <div className="map-tactic-unit-row is-unverified" key={row.unitId} data-tactics-breach-unit={row.unitId}>
                      <div className="map-tactic-unit-main">
                        {unit && <UnitIcon u={unit} />}
                        <div className="map-tactic-unit-info">
                          <div className="map-tactic-unit-title">
                            <strong>{row.unitName}</strong>
                            <span className="map-wb-pill map-wb-pill-warn nw">破墙规则未核实，暂不计算</span>
                          </div>
                          <p className="map-tactic-unit-desc">
                            单价 <span className="num nw">{formatCostCompact(row.wall.unitCost?.exact)}</span> · 移速{' '}
                            <span className="num nw">{formatNumber(row.wall.effectiveSpeed ?? 0, 2)} 格/秒</span> · 单程行军约{' '}
                            <span className="num nw">{formatNumber(row.wall.travel?.gameSeconds?.[seed] ?? 0, 1)} 秒</span>（不伪造破墙秒数、不替换单位）
                          </p>
                        </div>
                      </div>
                      <div className="map-tactic-unit-actions">
                        <Link className="map-tactic-link is-secondary" to={row.unitLink}>
                          <Icon name="book-open" className="ic map-wb-link-ic" />
                          <span>查看单位百科</span>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {wallBreach.defenderCaveats.length > 0 && (
              <div className="map-tactic-caveats">
                {wallBreach.defenderCaveats.map((c) => (
                  <div className="map-tactic-caveat" key={c.key}>
                    <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                    <span>
                      {c.targetLabel}：{c.caveat.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <BoundaryStrip title="未核实与未建模边界" items={wallBreach.boundaries} />
          </div>
          <div className="map-tactic-footer">
            <span className="note">攻城工具仅复算接敌破口段（不含行军与守方文明墙血/科技）；未核实单位仅提供百科入口。</span>
          </div>
        </div>

        {/* 卡 3：中场 5 圣物争夺与石墙围圣物 */}
        <div className="map-tactic-card" data-tactics-card="relicControl">
          <div className="map-tactic-head">
            <span className="map-tactic-idx num nw">3</span>
            <Icon name="church" className="ic map-wb-head-ic" />
            <h5 className="map-tactic-title">中场 5 圣物争夺与石墙围圣物</h5>
            <span className={`map-wb-pill map-wb-pill-${relicStatusPill.tone} nw`}>{relicStatusPill.text}</span>
          </div>
          <div className="map-tactic-body">
            <div className="map-tactic-two-stage">
              <div className="map-tactic-stage">
                <h6>阶段 1 · 行军抢夺与交存（入库前不产金）</h6>
                <p className="map-tactic-stage-line">
                  探路骑兵至中场圣物：近点约{' '}
                  <strong className="num nw">
                    {relicControl.escortNearest?.gameSeconds ? `${formatNumber(relicControl.escortNearest.gameSeconds[seed], 1)} 秒` : '—'}
                  </strong>{' '}
                  · 远点约{' '}
                  <strong className="num nw">
                    {relicControl.escortFarthest?.gameSeconds ? `${formatNumber(relicControl.escortFarthest.gameSeconds[seed], 1)} 秒` : '—'}
                  </strong>
                </p>
                {relicControl.feudalMonkLocked ? (
                  <p className="note">当前为封建时代，僧侣须城堡时代修道院解锁，入库前持续产金为 0。</p>
                ) : (
                  <p className="map-tactic-stage-line">
                    僧侣单件往返交存：约{' '}
                    <strong className="num nw">
                      {relicControl.relicControl?.collection.firstRelicCollectionSec
                        ? `${formatNumber(relicControl.relicControl.collection.firstRelicCollectionSec[seed], 1)} 秒`
                        : '—'}
                    </strong>
                    （仅计算往返移动，不含招降交战停顿）
                  </p>
                )}
              </div>
              <div className="map-tactic-stage">
                <h6>
                  阶段 2 · 已存放持续收益（<span className="num nw">{state.relics} 件</span> · <span className="num nw">{state.rmin} 分钟</span>）
                </h6>
                {relicControl.relicStatus === 'loading' ? (
                  <p className="note" role="status">
                    正在加载圣物收益数据分包…
                  </p>
                ) : relicControl.relicStatus === 'error' ? (
                  <div className="map-tactic-degrade">
                    <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                    <span>圣物收益数据分包加载失败，暂无法计算存放收益。</span>
                    <button type="button" className="map-tactic-btn" onClick={actions.retryRelic}>
                      <Icon name="refresh-cw" className="ic map-wb-inline-ic" />
                      <span>重试加载圣物数据</span>
                    </button>
                  </div>
                ) : relicControl.relicControl ? (
                  <p className="map-tactic-stage-line">
                    黄金产出{' '}
                    <strong className="num nw">
                      {formatNumber(relicControl.relicControl.income.resources.Gold.perMinute ?? 0, 1)} 金/分
                    </strong>
                    （累计 <strong className="num nw">{formatNumber(relicControl.relicControl.income.resources.Gold.total ?? 0, 0)} 金</strong>）
                    {relicControl.relicControl.income.resources.Food.perMinute ? (
                      <>
                        {' '}
                        + 勃艮第食物{' '}
                        <strong className="num nw">
                          {formatNumber(relicControl.relicControl.income.resources.Food.perMinute, 1)} 食/分
                        </strong>
                      </>
                    ) : null}
                  </p>
                ) : null}
                {!relicControl.stoneWallEnclosure.allowed ? (
                  <div className="map-tactic-alert-bad" role="status">
                    <Icon name="circle-alert" className="ic map-wb-inline-ic" />
                    <span>{relicControl.stoneWallEnclosure.blockedReasonZh}</span>
                  </div>
                ) : (
                  <p className="map-tactic-stage-line">
                    石墙围圣物（<span className="num nw">{relicControl.stoneWallEnclosure.tileCount} 格</span>石墙参考）：需{' '}
                    <span className="num nw">{formatNumber(relicControl.stoneWallEnclosure.totalStone, 0)} 石</span> · 单民施工约{' '}
                    <span className="num nw">{formatNumber(relicControl.stoneWallEnclosure.singleVilBuildSec, 1)} 秒</span>
                    {relicControl.stoneWallEnclosure.civNote ? `（${relicControl.stoneWallEnclosure.civNote}）` : ''}
                  </p>
                )}
              </div>
            </div>
            {relicControl.civNotes.length > 0 && (
              <ul className="map-tactic-notes">
                {relicControl.civNotes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
            <BoundaryStrip title="未建模实战变量" items={relicControl.boundaries} />
          </div>
          <div className="map-tactic-footer">
            <span className="note">圣物收益计算器仅复算已存放产出（不含行军抢夺、入库前阶段与围圣物石墙工时）。</span>
            {relicControl.relicToolLink && (
              <Link className="map-tactic-link" to={relicControl.relicToolLink}>
                <span>在圣物收益计算器复算</span>
                <Icon name="arrow-right" className="ic map-wb-link-ic" />
              </Link>
            )}
          </div>
        </div>

        {/* 卡 4：墙内安全发育与内矿枯竭拐点 */}
        <div className="map-tactic-card" data-tactics-card="insideBoom">
          <div className="map-tactic-head">
            <span className="map-tactic-idx num nw">4</span>
            <Icon name="trending-up" className="ic map-wb-head-ic" />
            <h5 className="map-tactic-title">墙内安全发育与内矿枯竭拐点</h5>
            <span className="map-wb-pill map-wb-pill-good nw">已衔接开局规划器</span>
          </div>
          <div className="map-tactic-body">
            <div className="map-tactic-boom-grid">
              <div className="map-tactic-metric">
                <span className="map-tactic-k">墙内自然食物与封闭前提</span>
                <strong className="map-tactic-v num nw">
                  约 {formatNumber(insideBoom.naturalFoodBaseNet, 0)} 食物
                </strong>
                <span className="map-tactic-sub">
                  <span className="num nw">8 羊 · 2 猪 · 6 浆果 + 3–4 鹿</span>（含模型腐损估算）
                  {insideBoom.naturalFoodCivNet !== null && (
                    <>
                      {' '}
                      · {selfZh}修正约 <span className="num nw">{formatNumber(insideBoom.naturalFoodCivNet, 0)} 食物</span>
                    </>
                  )}
                  ；{insideBoom.freeEarlyEnclosure ? '墙内封闭默认免早期木栅栏围家。' : ''}
                </span>
              </div>
              <div className="map-tactic-metric">
                <span className="map-tactic-k">墙内名义矿源上限（RMS 名义毛量估算）</span>
                <strong className="map-tactic-v num nw">
                  {insideBoom.insideGoldCap !== null ? `${formatNumber(insideBoom.insideGoldCap, 0)} 金` : '—'} /{' '}
                  {insideBoom.insideStoneCap !== null ? `${formatNumber(insideBoom.insideStoneCap, 0)} 石` : '—'}
                </strong>
                <span className="map-tactic-sub">
                  <span className="num nw">80%</span> 预警线：
                  <span className="num nw">{insideBoom.insideGoldWarnAt !== null ? `${formatNumber(insideBoom.insideGoldWarnAt, 0)} 金` : '—'}</span> /{' '}
                  <span className="num nw">{insideBoom.insideStoneWarnAt !== null ? `${formatNumber(insideBoom.insideStoneWarnAt, 0)} 石` : '—'}</span>
                  ，触顶即须开门控墙外近矿或转中场圣物。
                </span>
              </div>
            </div>
            <BoundaryStrip title="未建模实战变量" items={insideBoom.boundaries} />
          </div>
          <div className="map-tactic-footer">
            <span className="note">一键携竞技场 1v1 约束、当前文明与生成档位进入开局规划器测算墙内矿枯竭拐点。</span>
            <div className="map-tactic-footer-actions">
              <Link className="map-tactic-link is-primary" to={insideBoom.customPlannerLink}>
                <span>带竞技场条件进入自定义规划</span>
                <Icon name="arrow-right" className="ic map-wb-link-ic" />
              </Link>
              <Link className="map-tactic-link is-secondary" to={insideBoom.fcTemplateLink}>
                <span>打开竞技场速城暴经济模板</span>
                <Icon name="arrow-right" className="ic map-wb-link-ic" />
              </Link>
            </div>
          </div>
        </div>

        {/* 卡 5：帝王背靠树林切树突袭 */}
        <div className="map-tactic-card" data-tactics-card="backForestCut">
          <div className="map-tactic-head">
            <span className="map-tactic-idx num nw">5</span>
            <Icon name="tree-deciduous" className="ic map-wb-head-ic" />
            <h5 className="map-tactic-title">帝王背靠树林切树突袭</h5>
            <span className={`map-wb-pill map-wb-pill-${cutStatusPill.tone} nw`}>{cutStatusPill.text}</span>
          </div>
          <div className="map-tactic-body">
            {!backForestCut.unlockedNow && (
              <div className="map-tactic-degrade">
                <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                <span>{selfZh}当前时代尚未解锁切树单位（须升至帝王时代解锁），下方预览帝王时代可用切树路线。</span>
                <button type="button" className="map-tactic-btn" onClick={() => actions.switchAge(4)}>
                  切至帝王时代查看切树
                </button>
              </div>
            )}
            <div className="map-tactic-rows">
              {backForestCut.options.map((opt) => {
                const unit = analysisCtx.core.unitById[opt.unitId];
                const meta = CUT_TIER_META[opt.tier];
                return (
                  <div className="map-tactic-unit-row" key={opt.unitId} data-tactics-cut-unit={opt.unitId}>
                    <div className="map-tactic-unit-main">
                      {unit && <UnitIcon u={unit} />}
                      <div className="map-tactic-unit-info">
                        <div className="map-tactic-unit-title">
                          <strong>{opt.unitName}</strong>
                          <span className={`map-wb-pill map-wb-pill-${meta.tone} nw`}>{meta.label}</span>
                          <span className="map-wb-pill map-wb-pill-neutral nw">
                            {opt.unlockAge === 3 ? '城堡解锁' : '帝王解锁'}
                          </span>
                        </div>
                        <p className="map-tactic-unit-desc">
                          单价 <span className="num nw">{formatCostCompact(toCost(opt.cost))}</span> · 移速{' '}
                          <span className="num nw">{formatNumber(opt.speed, 2)} 格/秒</span>
                          {!opt.unlockedAtCurrentAge ? ' · 当前时代未解锁（帝王预览）' : ''}
                        </p>
                      </div>
                    </div>
                    <div className="map-tactic-unit-actions">
                      <Link className="map-tactic-link is-secondary" to={opt.unitLink}>
                        <Icon name="book-open" className="ic map-wb-link-ic" />
                        <span>查看单位百科</span>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
            <BoundaryStrip title="未核实与未建模边界" items={backForestCut.boundaries} />
          </div>
          <div className="map-tactic-footer">
            <span className="note">背林厚度与开路秒数未建模，仅提供对应切树单位百科入口，严禁以拆墙秒数代填。</span>
          </div>
        </div>
      </div>
    </section>
  );
}
