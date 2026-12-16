import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../../data';
import type { GatherRes } from '../../../../domain/realCost';
import type { EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import {
  computeHybridMapFoodSummary,
  computeNonVillagerPopHighlights,
  computePopGatherEfficiency,
  type HybridFoodWoodRow,
} from '../../../../domain/dashboardEconomyPassive';
import { CivIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { EconomyCard, EconomyRankedCard, EconomyRankingList, EconomySection, Num, fmt2, fmtCompact } from './economyShared';
import { useDashboardEntryState } from '../../components/useDashboardFocus';

const RES_OPTIONS: readonly { value: GatherRes; label: string }[] = Object.freeze([
  { value: 'Wood', label: '木材' },
  { value: 'Gold', label: '黄金' },
  { value: 'Food', label: '农田' },
  { value: 'Stone', label: '石头' },
]);

const RES_UNIT_LABEL: Readonly<Record<GatherRes, string>> = Object.freeze({
  Wood: '木/人口/分',
  Gold: '金/人口/分',
  Food: '食/人口/分',
  Stone: '石/人口/分',
});

function HybridWoodRowCard({ row, heavyPlowWoodPer1k }: { row: HybridFoodWoodRow; heavyPlowWoodPer1k: number }) {
  const savePct = heavyPlowWoodPer1k > 0 ? ((1 - row.woodPer1kFood / heavyPlowWoodPer1k) * 100).toFixed(1) : '0.0';
  return (
    <article className={`ds-surface-2 econ-hybrid-wood-row${row.highlight ? ' highlight' : ''}`} data-hybrid-wood-key={row.key}>
      <div className="econ-hybrid-wood-head ds-wrap">
        <strong>{row.label}</strong>
        <span className={`econ-hybrid-wood-val ${row.highlight ? 'econ-good' : 'econ-accent'}`}>
          {row.altWoodPer1kFood !== undefined ? (
            <>
              <Num>{row.woodPer1kFood.toFixed(1)}</Num> / <Num>{row.altWoodPer1kFood.toFixed(1)} 木/千食</Num>
            </>
          ) : row.highlight ? (
            <Num>{fmt2(row.woodPer1kFood)} 木/千食</Num>
          ) : (
            <Num>{row.woodPer1kFood.toFixed(1)} 木/千食</Num>
          )}
        </span>
      </div>
      <p className="econ-hybrid-wood-desc ds-text2-xs">
        {row.key === 'heavy-plow' && (
          <>
            <Num>{fmtCompact(row.woodCost)} 木</Num> / <Num>{fmtCompact(row.foodAmount)} 食</Num> · 基准 <Num>1.00×</Num>，帝王常规下限对照。
          </>
        )}
        {row.key === 'crop-rotation' && (
          <>
            <Num>{fmtCompact(row.woodCost)} 木</Num> / <Num>{fmtCompact(row.foodAmount)} 食</Num> · 较重犁省木 <Num>{savePct}%</Num>。
          </>
        )}
        {row.key === 'generic-trap' && (
          <>
            <Num>{fmtCompact(row.woodCost)} 木</Num>；游戏数据储量 <Num>{fmtCompact(row.foodAmount)} 食</Num>（<Num>{row.woodPer1kFood.toFixed(1)}</Num>
            ），社区暂估满额 <Num>{fmtCompact(row.altFoodAmount ?? 710)} 食</Num>（<Num>{(row.altWoodPer1kFood ?? 0).toFixed(1)}</Num>，待实测）。
          </>
        )}
        {row.key === 'malay-trap' && (
          <>
            约 <Num>{fmt2(row.woodCost)} 木</Num> / <Num>{fmtCompact(row.foodAmount)} 食</Num>，约为重犁农田 <Num>1/{fmt2(row.ratioVsHeavyPlow ?? 1)}</Num>
            、轮作农田 <Num>1/{fmt2(row.ratioVsCropRot ?? 1)}</Num>；钓线 + 刺网下单程 <Num>1 格</Num> <Num>{(row.depleteMinWalk1 ?? 0).toFixed(1)} 分钟</Num> /{' '}
            <Num>3 格</Num> <Num>{(row.depleteMinWalk3 ?? 0).toFixed(1)} 分钟</Num>耗尽（未计建场停工）。
          </>
        )}
      </p>
    </article>
  );
}

export default function EconomyPopHybridSection({
  ctx,
  resource,
  onResourceChange,
}: {
  ctx: EconomyContext;
  resource: GatherRes;
  onResourceChange: (resource: GatherRes) => void;
}) {
  const filterKey = resource;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('economy.pop.expanded', {});
  const expanded = expandedMap[filterKey] === true;
  const setExpanded = (next: boolean | ((current: boolean) => boolean)) =>
    setExpandedMap((current) => ({ ...current, [filterKey]: typeof next === 'function' ? next(expanded) : next }));

  const popRankings = useMemo(() => computePopGatherEfficiency(ctx), [ctx]);
  const highlights = useMemo(() => computeNonVillagerPopHighlights(ctx), [ctx]);
  const hybrid = useMemo(() => computeHybridMapFoodSummary(ctx), [ctx]);

  const currentRanking = popRankings[resource];
  const heavyPlowWoodPer1k = hybrid.woodCostRows.find((r) => r.key === 'heavy-plow')?.woodPer1kFood ?? 160;
  const danesRates = hybrid.deepFishRows.find((r) => r.civ === 'Danes')?.rates;
  const churchPct = Math.round((highlights.georgians.churchMultiplier - 1) * 100);

  return (
    <EconomySection
      id="dash-econ-pop-hybrid"
      kicker="06 · 200-POP & HYBRID FOOD"
      title="200 人口空间效率与混合图食物木耗"
      desc="把帝王采集速率除以实际占用人口，并与军队扩容/军队副产严格分栏；同步对比混合图农田与养鱼场的每千食木耗及渔船航距衰减。"
    >
      <div className={`econ-pop-grid${expanded ? ' econ-rank-layout-expanded' : ''}`}>
        <EconomyRankedCard
          icon={<Icon name="users" />}
          title={
            <>
              村民每经济人口采集榜（<Num>56 国</Num>）
            </>
          }
          note={
            <>
              帝王可用全采集科技 · 单程 <Num>3 格</Num> · 农田 <Num>1 格</Num> · 无教堂光环；孟加拉大乘佛教村民占 <Num>0.9 人口</Num>，其余 <Num>55 国</Num>占{' '}
              <Num>1.0</Num>。
            </>
          }
          expanded={expanded}
          onCollapse={() => setExpanded(false)}
          rankTitle="村民每经济人口采集榜"
          count={currentRanking.ranked.length}
          unit="国"
          conditions={['帝王', RES_OPTIONS.find((option) => option.value === resource)?.label ?? resource, resource === 'Food' ? '单程 1 格' : '单程 3 格']}
          twoColumn
          boardId="economy-pop-gather"
        >
          <DashboardSegmented<GatherRes> label="资源切换" value={resource} options={RES_OPTIONS} onChange={onResourceChange} />
          <EconomyRankingList
            ranked={currentRanking.ranked}
            collapsed={currentRanking.collapsed}
            expanded={expanded}
            onToggle={() => setExpanded((value) => !value)}
            totalUnitLabel="国"
            renderRow={({ item }) => {
              const civ = civByEn(item.civ);
              return (
                <div className="econ-pop-row" data-pop-civ={item.civ}>
                  <span className="econ-civ-inline ds-row-sm">
                    {civ && <CivIcon c={civ} />}
                    <strong>{item.civZh}</strong>
                    {item.villagerUnitPop < 1 && <span className="econ-pop-pill num nw">{fmtCompact(item.villagerUnitPop)} 人口/村</span>}
                  </span>
                  <span className="econ-pop-rate">
                    <strong className="econ-accent">
                      <Num>
                        {fmt2(item.perPopRatePerMin)} {RES_UNIT_LABEL[resource]}
                      </Num>
                    </strong>
                    {item.villagerUnitPop < 1 && (
                      <em className="econ-pop-raw">
                        原始 <Num>{fmt2(item.rawRatePerMin)}</Num>
                      </em>
                    )}
                  </span>
                  <Link className="econ-pop-link" to={item.href}>
                    复算
                  </Link>
                </div>
              );
            }}
          />
        </EconomyRankedCard>

        <EconomyCard
          icon={<Icon name="shield" />}
          title="非村民人口空间与军队副产"
          note="下列机制不改变单名村民人口，或依赖现役军队存量，分母与左侧村民榜不同，单独对照。"
        >
          <div className="econ-nonvil-list">
            <article className="econ-nonvil-item ds-subcard ds-grid-sm">
              <div className="econ-nonvil-head ds-row-wrap-between">
                <span className="econ-civ-inline ds-row-sm">
                  {civByEn('Georgians') && <CivIcon c={civByEn('Georgians')!} />}
                  <strong>格鲁吉亚 · 教堂光环 vs 阿兹瑙里骑兵</strong>
                </span>
                <span className="econ-tag-pill ds-pill">军队空间</span>
              </div>
              <p>
                强化教堂 <Num>9 格</Num>光环使陆上村民采集 <Num>+{churchPct}%</Num>（如伐木 <Num>{fmt2(highlights.georgians.baseWoodPerMin)}</Num> 至{' '}
                <Num>{fmt2(highlights.georgians.churchAuraWoodPerMin)} 木/分</Num>），但村民仍占 <Num>1.0 人口</Num>；阿兹瑙里骑兵{' '}
                <Num>{fmtCompact(highlights.georgians.aznauriCavalryPop)} 人口</Num>仅作用于适用骑兵，省出军队上限。
              </p>
              <div className="econ-actions ds-wrap">
                <Link to={highlights.georgians.href}>打开教堂光环复算</Link>
              </div>
            </article>

            <article className="econ-nonvil-item ds-subcard ds-grid-sm">
              <div className="econ-nonvil-head ds-row-wrap-between">
                <span className="econ-civ-inline ds-row-sm">
                  {civByEn('Wei') && <CivIcon c={civByEn('Wei')!} />}
                  <strong>魏 · 屯田（现役陆军副产）</strong>
                </span>
                <span className="econ-tag-pill ds-pill">军队副产</span>
              </div>
              <p>
                按已有陆军存量产食，每 <Num>100 名</Num>陆军约产 <Num>{fmtCompact(highlights.weiTuntian.foodPer100SoldiersPerMin)} 食/分</Num>（每兵{' '}
                <Num>{fmtCompact(highlights.weiTuntian.foodPerSoldierPerMin)} 食/分</Num>）；军队本身仍占总人口，不可等同于零人口食物源。
              </p>
            </article>

            <article className="econ-nonvil-item highlight ds-subcard ds-grid-sm">
              <div className="econ-nonvil-head ds-row-wrap-between">
                <span className="econ-civ-inline ds-row-sm">
                  {civByEn('Bengalis') && <CivIcon c={civByEn('Bengalis')!} />}
                  <strong>孟加拉 · 大乘佛教实景</strong>
                </span>
                <span className="econ-tag-pill good ds-pill">经济省人口</span>
              </div>
              <p>
                <Num>{highlights.bengalisShowcase.villagers} 名</Num>经济村民仅占 <Num>{fmtCompact(highlights.bengalisShowcase.effectivePop)} 人口</Num>，在{' '}
                <Num>200 人口</Num>对局中直接多出 <Num>{fmtCompact(highlights.bengalisShowcase.savedPop)} 人口</Num>给前线部队。
              </p>
              <div className="econ-actions ds-wrap">
                <Link to={highlights.bengalisShowcase.href}>
                  打开 <Num>{highlights.bengalisShowcase.villagers} 民</Num>实景复算
                </Link>
              </div>
            </article>
          </div>
        </EconomyCard>
      </div>

      <EconomyCard icon={<Icon name="compass" />} title="混合图每千食木耗与深海鱼航距曲线">
        <div className="econ-warning-note econ-hybrid-banner ds-tone-warn ds-row" role="note">
          <Icon name="triangle-alert" />
          <p>
            估算边界：每千食木耗按造价与理论储量折算，未计建场与补场停工；普通养鱼场满额实收（数据 <Num>700</Num> vs 社区 <Num>710</Num>
            ）与马来造价取整均待客户端实测，耗尽时长随航距与捕鱼科技变化，不作固定免补承诺。
          </p>
        </div>

        <div className="econ-hybrid-grid">
          <div className="econ-hybrid-wood-list ds-grid-sm">
            {hybrid.woodCostRows.map((row) => (
              <HybridWoodRowCard key={row.key} row={row} heavyPlowWoodPer1k={heavyPlowWoodPer1k} />
            ))}
          </div>

          <div className="econ-hybrid-fish">
            <div className="econ-hybrid-fish-head ds-wrap">
              <h4>深海鱼（帝王 · 钓线 + 刺网）</h4>
              <span className="econ-hybrid-fish-unit ds-muted-xs">
                单位：<Num>食/船/分</Num>
              </span>
            </div>
            <div className="econ-hybrid-fish-rows ds-grid-sm">
              {hybrid.deepFishRows.map((row) => {
                const civ = row.isGenericBaseline ? null : civByEn(row.civ);
                const w1 = row.rates[0]?.foodPerMin ?? 0;
                const barPct = Math.max(8, Math.round((w1 / hybrid.maxDeepFishRate) * 100));
                return (
                  <div key={row.civ} className="econ-hybrid-fish-row ds-surface-2" data-deep-fish-civ={row.civ}>
                    <div className="econ-hybrid-fish-top ds-row">
                      <span className="econ-civ-inline econ-hybrid-fish-civ ds-row-sm">
                        {civ && <CivIcon c={civ} />}
                        <strong>{row.civZh}</strong>
                      </span>
                      <span className="dash-bar-track econ-fish-track" aria-hidden="true">
                        <span className="dash-bar-fill" style={{ width: `${barPct}%` }} />
                      </span>
                    </div>
                    <div className="econ-hybrid-fish-cols">
                      {row.rates.map((point, idx) => {
                        const danesVal = danesRates?.[idx]?.foodPerMin;
                        const overtakesDanes = row.civ === 'Dravidians' && danesVal !== undefined && point.foodPerMin > danesVal;
                        return (
                          <div key={point.walk} className={`econ-fish-cell${overtakesDanes ? ' good' : ''}`}>
                            <span className="econ-fish-walk ds-muted-xs">
                              <Num>{point.walk} 格</Num>
                            </span>
                            <strong className="num nw">{fmt2(point.foodPerMin)}</strong>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="econ-inline-note ds-inset ds-text2-xs">
              单位：<Num>食/船/分</Num>。达罗毗荼渔船额外载重使长航距衰减最缓，<Num>5–7 格</Num>反超丹麦人。
            </p>
            <div className="econ-actions ds-wrap">
              <Link className="btn btn-secondary econ-row-btn" to={hybrid.productionHref}>
                <span className="econ-btn-label">去持续生产按航距复算</span>
                <Icon name="arrow-right" />
              </Link>
            </div>
          </div>
        </div>
      </EconomyCard>
    </EconomySection>
  );
}
