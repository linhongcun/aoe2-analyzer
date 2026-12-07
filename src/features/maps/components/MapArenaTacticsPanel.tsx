/**
 * 竞技场 1v1 五类全数据驱动实算战术推演卡面板。
 * 严守：零 <article>（守卫 .map-guide article 计数恒为 1）、类名不含 map-tactics、
 * 避让全局选择器、全部链接与按钮 min-height >= 44px、数值与单位 .num.nw 不折行。
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { buildMapArenaTacticsModel, type BackForestCutTier } from '../../../domain/mapArenaTactics';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { MapWorkbenchSlotContext } from '../mapWorkbenchContract';
import { formatCostCompact, formatNumber, formatSeedLabel } from '../mapWorkbenchFormat';
import { formatGoldposSyncLabel } from '../mapWorkbenchGoldpos';
import { ArenaTacticBoundaryStrip, CastleDropCard, RelicControlCard, WallBreachCard } from './MapArenaTacticsCards';
import './map-arena-tactics.css';

const AGE_ZH: Readonly<Record<2 | 3 | 4, string>> = { 2: '封建', 3: '城堡', 4: '帝王' };
const CUT_TIER_META: Readonly<Record<BackForestCutTier, { readonly label: string; readonly tone: 'good' | 'link' | 'warn' }>> = {
  range_aoe: { label: '高效范围切树', tone: 'good' },
  castle_early_elephant: { label: '重弩战象切树', tone: 'good' },
  point_fallback: { label: '点状保底切树', tone: 'warn' },
};

const toCost = (c: { readonly food: number; readonly wood: number; readonly gold: number; readonly stone: number }) => ({
  Food: c.food,
  Wood: c.wood,
  Gold: c.gold,
  Stone: c.stone,
});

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
        herd: state.herd,
        goldpos: state.goldpos,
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
  const herdShortLabel = insideBoom.herdPreset?.shortLabelZh ?? (state.herd === 'cow' ? '7 牛' : '8 羊');
  const herdCount = insideBoom.herdPreset?.count ?? (state.herd === 'cow' ? 7 : 8);
  const herdUnitFood = insideBoom.herdPreset?.unitFood ?? (state.herd === 'cow' ? 150 : 100);
  const herdGrossFood = insideBoom.herdPreset?.grossFood ?? herdCount * herdUnitFood;
  const goldposSyncLabel = formatGoldposSyncLabel(state.goldpos);
  const cutTargetAge: 3 | 4 = backForestCut.earliestAge <= 3 ? 3 : 4;
  const cutTargetAgeZh = AGE_ZH[cutTargetAge];
  const cutStatusPill =
    backForestCut.earlyCastleCapable && backForestCut.unlockedNow
      ? { tone: 'good', text: '高棉城堡即可切树' }
      : backForestCut.earlyCastleCapable
        ? { tone: 'warn', text: `须升至${cutTargetAgeZh}时代解锁` }
        : backForestCut.fallbackOnly
          ? { tone: 'warn', text: '仅点状保底切树（效率较低）' }
          : backForestCut.unlockedNow
            ? { tone: 'good', text: '当前时代已解锁切树' }
            : { tone: 'warn', text: `须升至${cutTargetAgeZh}时代解锁` };

  return (
    <section className="map-wb-section map-model-tactics-section ds-stack-md" aria-labelledby="map-arena-tactics-head" data-testid="map-arena-tactics">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-arena-tactics-head" className="map-wb-section-title ds-row">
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
      <div className="map-tactic-sync-bar ds-subcard ds-row" data-testid="map-arena-tactics-sync">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>
          当前同步条件：<strong>{selfZh}</strong> vs <strong>{oppZh}</strong> · <span className="nw">{ageZh}时代</span> ·{' '}
          <span className="nw">{seedZh}档位</span> · <span className="num nw">{herdShortLabel}</span> · <span className="nw">{goldposSyncLabel}</span>
          ｜不另设独立选择器，修改上方条件即刻刷新
        </span>
      </div>

      <div className="map-tactic-stack ds-stack-md">
        <CastleDropCard castleDrop={castleDrop} seed={state.seed} seedZh={seedZh} builders={state.builders} actions={actions} />
        <WallBreachCard
          wallBreach={wallBreach}
          selfZh={selfZh}
          oppZh={oppZh}
          ageZh={ageZh}
          seed={state.seed}
          unitById={analysisCtx.core.unitById}
          actions={actions}
        />
        <RelicControlCard relicControl={relicControl} seed={state.seed} relics={state.relics} rmin={state.rmin} actions={actions} />

        {/* 卡 4：墙内安全发育与内矿枯竭拐点 */}
        <div className="map-tactic-card ds-surface" data-tactics-card="insideBoom">
          <div className="map-tactic-head ds-row-wrap">
            <span className="map-tactic-idx num nw">4</span>
            <Icon name="trending-up" className="ic map-wb-head-ic" />
            <h5 className="map-tactic-title">墙内安全发育与内矿枯竭拐点</h5>
            <span className="map-wb-pill map-wb-pill-good nw">已衔接开局规划器</span>
          </div>
          <div className="map-tactic-body ds-stack-md">
            <div className="map-tactic-boom-grid ds-grid-2">
              <div className="map-tactic-metric ds-subcard ds-stack-md">
                <span className="map-tactic-k ds-muted-xs">墙内自然食物与封闭前提</span>
                <strong className="map-tactic-v num nw">约 {formatNumber(insideBoom.naturalFoodBaseNet, 0)} 食物</strong>
                <span className="map-tactic-sub ds-muted-xs">
                  <span className="num nw">{herdShortLabel} · 2 猪 · 6 浆果 + 3–4 鹿</span>（含模型腐损估算）；其中牲畜{' '}
                  <span className="num nw">
                    {herdCount} × {herdUnitFood} = {formatNumber(herdGrossFood, 0)} 毛食物
                  </span>
                  {insideBoom.naturalFoodCivNet !== null && (
                    <>
                      {' '}
                      · {selfZh}修正约 <span className="num nw">{formatNumber(insideBoom.naturalFoodCivNet, 0)} 食物</span>
                    </>
                  )}
                  ；{insideBoom.freeEarlyEnclosure ? '墙内封闭默认免早期木栅栏围家。' : ''}
                </span>
              </div>
              <div className="map-tactic-metric ds-subcard ds-stack-md">
                <span className="map-tactic-k ds-muted-xs">墙内名义矿源上限（RMS 名义毛量估算）</span>
                <strong className="map-tactic-v num nw">
                  {insideBoom.insideGoldCap !== null ? `${formatNumber(insideBoom.insideGoldCap, 0)} 金` : '—'} /{' '}
                  {insideBoom.insideStoneCap !== null ? `${formatNumber(insideBoom.insideStoneCap, 0)} 石` : '—'}
                </strong>
                <span className="map-tactic-sub ds-muted-xs">
                  <span className="num nw">80%</span> 预警线：
                  <span className="num nw">{insideBoom.insideGoldWarnAt !== null ? `${formatNumber(insideBoom.insideGoldWarnAt, 0)} 金` : '—'}</span> /{' '}
                  <span className="num nw">{insideBoom.insideStoneWarnAt !== null ? `${formatNumber(insideBoom.insideStoneWarnAt, 0)} 石` : '—'}</span>
                  ，触顶即须开门控墙外近矿或转中场圣物。
                </span>
              </div>
            </div>
            <ArenaTacticBoundaryStrip title="未建模实战变量" items={insideBoom.boundaries} />
          </div>
          <div className="map-tactic-footer ds-row-wrap-between">
            <span className="note">一键携竞技场 1v1 约束、当前文明、生成档位与起始牲畜进入开局规划器测算墙内矿枯竭拐点。</span>
            <div className="map-tactic-footer-actions ds-row-wrap">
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
        <div className="map-tactic-card ds-surface" data-tactics-card="backForestCut">
          <div className="map-tactic-head ds-row-wrap">
            <span className="map-tactic-idx num nw">5</span>
            <Icon name="tree-deciduous" className="ic map-wb-head-ic" />
            <h5 className="map-tactic-title">帝王背靠树林切树突袭</h5>
            <span className={`map-wb-pill map-wb-pill-${cutStatusPill.tone} nw`}>{cutStatusPill.text}</span>
          </div>
          <div className="map-tactic-body ds-stack-md">
            {!backForestCut.unlockedNow && (
              <div className="map-tactic-degrade ds-row-wrap">
                <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
                <span>
                  {selfZh}当前时代尚未解锁切树单位（须升至{cutTargetAgeZh}时代解锁），下方预览
                  {cutTargetAge === 3 ? '城堡/帝王' : '帝王'}时代可用切树路线。
                </span>
                <button type="button" className="map-tactic-btn" onClick={() => actions.switchAge(cutTargetAge)}>
                  切至{cutTargetAgeZh}时代查看切树
                </button>
              </div>
            )}
            <div className="map-tactic-rows ds-stack-md">
              {backForestCut.options.map((opt) => {
                const unit = analysisCtx.core.unitById[opt.unitId];
                const meta = CUT_TIER_META[opt.tier];
                return (
                  <div className="map-tactic-unit-row ds-subcard ds-row-wrap-between" key={opt.unitId} data-tactics-cut-unit={opt.unitId}>
                    <div className="map-tactic-unit-main ds-row">
                      {unit && <UnitIcon u={unit} />}
                      <div className="map-tactic-unit-info ds-stack-md">
                        <div className="map-tactic-unit-title ds-row-wrap">
                          <strong>{opt.unitName}</strong>
                          <span className={`map-wb-pill map-wb-pill-${meta.tone} nw`}>{meta.label}</span>
                          <span className="map-wb-pill map-wb-pill-neutral nw">{opt.unlockAge === 3 ? '城堡解锁' : '帝王解锁'}</span>
                        </div>
                        <p className="map-tactic-unit-desc ds-muted-xs">
                          单价 <span className="num nw">{formatCostCompact(toCost(opt.cost))}</span> · 移速{' '}
                          <span className="num nw">{formatNumber(opt.speed, 2)} 格/秒</span>
                          {!opt.unlockedAtCurrentAge ? ` · 当前时代未解锁（${opt.unlockAge === 3 ? '城堡' : '帝王'}预览）` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="map-tactic-unit-actions ds-row-wrap">
                      <Link className="map-tactic-link is-secondary" to={opt.unitLink}>
                        <Icon name="book-open" className="ic map-wb-link-ic" />
                        <span>查看单位百科</span>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
            <ArenaTacticBoundaryStrip title="未核实与未建模边界" items={backForestCut.boundaries} />
          </div>
          <div className="map-tactic-footer ds-row-wrap-between">
            <span className="note">背林厚度与开路秒数未建模，仅提供对应切树单位百科入口，严禁以拆墙秒数代填。</span>
          </div>
        </div>
      </div>
    </section>
  );
}
