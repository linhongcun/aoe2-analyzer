import { Icon } from '../../shared/ui/Icon';
import { BuildingIcon, RK, StatIcon, TechIcon } from '../../shared/ui/art';
import { SupplyFeitoriaControl, SupplySimpleToggleControl } from '../../shared/ui/supply';
import { formatProductionNumber as num } from '../../domain/formatTime';
import type { ProductionConfig, ProductionContext } from '../../domain/production';
import { feitoriaRatesPerMin, isCivSupplyTechActive, paperMoneyTierState, readCivSupplyData } from '../../domain/productionCivSupply';
import { cleanCivSpecific } from '../../domain/productionCivSupplyCodec';
import { parseSupplyCount, validateProductionSupply } from '../../domain/productionSupply';
import type { ProductionEditAction, SupplyParamKey } from '../../domain/productionSupplyCodec';
import {
  DEFAULT_PRODUCTION_SUPPLY,
  LEDGER_RESOURCE_ORDER,
  type ProductionCivSupplyConfig,
  type ProductionSupplyConfig,
  type ProductionSupplyLedger,
} from '../../domain/productionSupplyTypes';
import { RES_ZH } from '../../domain/ratings';
import { SUPPLY_COUNT_ERRORS } from './productionSupplyCopy';
import { GeorgianChurchAuraCard, GurjaraMillCard, WeiTuntianCard } from './ProductionCivSupplyExtraCards';
import { SaxonsDropOffCard, type SaxonsDropOffDraftState } from './SaxonsDropOffCard';

const formatCoef = (value: number) => String(Number(value.toFixed(3)));

export function ProductionCivSupplySection({
  ctx,
  config,
  selected,
  ledger,
  onSupply,
  onToggleCivTech,
  netLedgerUnknown = false,
  mode,
  syncedTechs = new Set<number>(),
  fromFormationOrigin = false,
  sdropDraftState,
  onSdropDraftStateChange,
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  selected: ReadonlySet<number>;
  ledger?: ProductionSupplyLedger;
  onSupply: (next: ProductionSupplyConfig, action?: ProductionEditAction) => void;
  onToggleCivTech?: (id: number, checked: boolean) => void;
  netLedgerUnknown?: boolean;
  mode: 'legacy' | 'army';
  syncedTechs?: ReadonlySet<number>;
  fromFormationOrigin?: boolean;
  sdropDraftState?: SaxonsDropOffDraftState;
  onSdropDraftStateChange?: (next: SaxonsDropOffDraftState) => void;
}) {
  const cs = readCivSupplyData();
  if (!cs) return null;
  const supply = config.supply ?? { ...DEFAULT_PRODUCTION_SUPPLY };
  const validation = validateProductionSupply(ctx, config, supply);
  const patchCiv = (part: Partial<ProductionCivSupplyConfig>) => {
    const merged: ProductionCivSupplyConfig = { ...supply.civSpecific, ...part };
    const cleaned = cleanCivSpecific(merged);
    const next: ProductionSupplyConfig = { ...supply, enabled: true };
    if (cleaned) next.civSpecific = cleaned;
    else delete next.civSpecific;
    const keys: SupplyParamKey[] = [];
    if ('feitoria' in part) keys.push('feit');
    if ('churchAura' in part) keys.push('fc');
    if ('millSheep' in part) keys.push('msheep');
    if ('millCows' in part) keys.push('mcow');
    if ('tuntian' in part || 'tuntianSoldiers' in part) keys.push('tunt');
    if ('saxonsDropOffRate' in part) keys.push('sdrop');
    onSupply(next, keys.length ? { kind: 'supply-keys', keys } : { kind: 'supply-keys', keys: ['sup'] });
  };

  if (config.civ === cs.feitoria.civ && config.age === cs.feitoria.age) {
    const rates = feitoriaRatesPerMin()!;
    const feitoriaBld = ctx.core.buildingById[cs.feitoria.building];
    const raw = supply.civSpecific?.feitoria ?? '0';
    const invalid = Boolean(validation.fieldErrors.feitoria);
    const count = parseSupplyCount(raw) ?? 0;
    return (
      <SupplyFeitoriaControl
        variant="full"
        value={count}
        rawValue={raw}
        invalid={invalid}
        errorText={SUPPLY_COUNT_ERRORS.feitoria}
        onChange={(next) => patchCiv({ feitoria: String(next) })}
        onRawChange={(feitoria) => patchCiv({ feitoria })}
        headerSlot={
          <div className="supply-section-head ds-row-wrap-between">
            <h3 id="supply-civ-title">
              {feitoriaBld ? <BuildingIcon b={feitoriaBld} /> : <Icon name="building-2" />}
              <span>葡萄牙专属 · 大商站供给</span>
            </h3>
            <span className={`supply-badge num nw${invalid ? ' is-error' : count > 0 ? ' is-active' : ''}`} data-testid="supply-civ-badge">
              {invalid ? '待修正座数' : `每座 ${rates.population} 人口 · 四资源外供`}
            </span>
          </div>
        }
        noteBoxSlot={
          <div className="supply-civ-note-box ds-subcard">
            <strong>单座人口与条件</strong>
            <p className="note">
              仅帝王时代可用；每座占 <span className="num nw">{rates.population} 人口</span>，独立计入供给总人口，不并入所需村民数。
            </p>
          </div>
        }
        ratesSlot={
          <div className="feitoria-rates-grid ds-grid-2">
            {LEDGER_RESOURCE_ORDER.map((res) => (
              <div key={res} className="supply-fact-card ds-subcard">
                <span className="supply-fact-label ds-inline-sm ds-muted-xs">
                  <StatIcon k={RK[res] ?? ''} t="" />
                  {RES_ZH[res]}
                </span>
                <strong className="num nw">+{num(rates[res])} / 分</strong>
              </div>
            ))}
          </div>
        }
        footerSlot={
          !invalid && count > 0 ? (
            <p className="supply-civ-banner is-good" data-testid="supply-feitoria-summary">
              当前 <span className="num nw">{count} 座</span>大商站合计外供：
              <span className="num nw">+{num(rates.Food * count)} 食/分</span> · <span className="num nw">+{num(rates.Wood * count)} 木/分</span> ·{' '}
              <span className="num nw">+{num(rates.Gold * count)} 金/分</span> · <span className="num nw">+{num(rates.Stone * count)} 石/分</span>，占用{' '}
              <span className="num nw">{count * rates.population} 人口</span>。
            </p>
          ) : null
        }
      />
    );
  }

  if ((config.civ === cs.vineyards.civ && config.age >= cs.vineyards.age) || (config.civ === cs.paperMoney.civ && config.age === cs.paperMoney.age)) {
    const isVineyards = config.civ === cs.vineyards.civ;
    const techId = isVineyards ? cs.vineyards.tech : cs.paperMoney.tech;
    const tech = ctx.core.techById[techId];
    const checked = isCivSupplyTechActive(isVineyards ? 'vineyards' : 'paperMoney', config.civ, config.age, selected, supply.civSpecific);
    const edge = ledger?.byproductItems.find((item) => item.kind === (isVineyards ? 'vineyards' : 'paper-money'));
    const resRow = ledger?.resources.find((item) => item.key === (isVineyards ? 'Food' : 'Wood'));
    const activeByproduct = Boolean(checked && edge && edge.amount > 0 && resRow && resRow.netGap > 0);
    const tierState = isVineyards ? null : paperMoneyTierState(selected)!;
    const tierHeadLabel = tierState ? (tierState.tierIndex === 0 ? tierState.tierLabel : `${tierState.tierLabel}档位`) : '';
    const toggle = (nextChecked: boolean) => {
      if (mode === 'legacy' && onToggleCivTech) onToggleCivTech(techId, nextChecked);
      else patchCiv(isVineyards ? { vineyards: nextChecked } : { paperMoney: nextChecked });
    };
    const syncHint =
      mode === 'legacy' ? (
        <>与「已研究科技<Icon name="arrow-right" className="ic supply-inline-arrow" />城堡」同步，不进经济科技全研究</>
      ) : (
        '不改写原阵容'
      );
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-civ-title">
            {tech ? <TechIcon t={tech} /> : <Icon name="info" />}
            <span>{isVineyards ? '勃艮第专属 · 勃艮第葡萄园' : '越南专属 · 纸币（伐木副产黄金）'}</span>
          </h3>
          <span
            className={`supply-badge${isVineyards ? (activeByproduct ? ' is-active' : ' num nw') : ` num nw${checked ? ' is-active' : ''}`}`}
            data-testid="supply-civ-badge"
          >
            {!checked
              ? '未研究'
              : isVineyards
                ? netLedgerUnknown
                  ? '贡献待计算'
                  : activeByproduct
                    ? <>已生效 · 食<Icon name="arrow-right" className="ic supply-inline-arrow" />金</>
                    : '当前贡献 0'
                : `${tierHeadLabel} · 系数 ${formatCoef(tierState!.res266)}`}
          </span>
        </div>
        <SupplySimpleToggleControl
          variant="full"
          checked={checked}
          testId={isVineyards ? 'production-supply-vineyards' : 'production-supply-paper-money'}
          onChange={toggle}
          label={
            <>
              {isVineyards ? <>已研究勃艮第葡萄园（{syncHint}）</> : <>已研究纸币（帝王时代可用，{syncHint}）</>}
              {mode === 'army' && checked && syncedTechs.has(techId) && <em className="supply-synced">同步自原账本</em>}
            </>
          }
        />
        {tierState && (
          <div className="papermoney-tiers ds-grid-2" data-testid="supply-papermoney-tiers">
            {tierState.tiers.map((tier) => (
              <div key={tier.label} className={`ds-subcard supply-fact-card papermoney-tier${tier.active ? ' is-current' : ''}`}>
                <span className="supply-fact-label ds-inline-sm ds-muted-xs">
                  {tier.label}
                  {tier.active && <small> · 当前</small>}
                </span>
                <strong className="num nw">{formatCoef(tier.value)}</strong>
              </div>
            ))}
          </div>
        )}
        {!netLedgerUnknown &&
          checked &&
          (activeByproduct && edge && resRow ? (
            <p className="supply-civ-banner is-good" data-testid={isVineyards ? 'supply-vineyards-banner' : 'supply-papermoney-banner'}>
              当前有效{isVineyards ? '耕作' : '伐木'}副产：每名{isVineyards ? '农夫' : '伐木工'}{' '}
              <span className="num nw">+{num(edge.perWorkerPerMin ?? 0)} 金/分</span>（每 <span className="num nw">100</span>{' '}
              {isVineyards ? '农田食物' : '木材'}净缺口副产 <span className="num nw">{num(edge.ratio * 100)} 金</span>）；已对{' '}
              <span className="num nw">{num(resRow.netGap)} / 分钟</span>
              {isVineyards ? '农田净缺口' : '净木缺口'}抵扣 <span className="num nw">{num(edge.amount)} 金/分</span>。
            </p>
          ) : (
            <p className="supply-civ-banner is-info" data-testid={isVineyards ? 'supply-vineyards-banner' : 'supply-papermoney-banner'}>
              {isVineyards ? '当前农田净食物缺口为 0（或未使用农田），葡萄园暂不产生副产黄金。' : '当前木材净缺口为 0，纸币暂不产生副产黄金。'}
            </p>
          ))}
        <p className="note">
          {isVineyards
            ? '仅食物来源为农田且外供抵扣后仍有正向农田净缺口时生效；若外供覆盖全部食物或改非农田，贡献自动为 0。不含田内微走动与补田停顿。'
            : '伐木升级同步提升采木工作率与纸币系数，按有效伐木耗时占比统一结算，不重复放大同一伐木科技。'}
        </p>
      </section>
    );
  }

  if (config.civ === cs.fortifiedChurch.civ && config.age >= cs.fortifiedChurch.age) {
    return <GeorgianChurchAuraCard ctx={ctx} config={config} supply={supply} mode={mode} patchCiv={patchCiv} />;
  }
  if (config.civ === cs.gurjaraMill.civ && config.age >= cs.gurjaraMill.age) {
    return <GurjaraMillCard ctx={ctx} config={config} supply={supply} fieldErrors={validation.fieldErrors} patchCiv={patchCiv} />;
  }
  if (config.civ === cs.tuntian.civ && config.age >= cs.tuntian.age) {
    return (
      <WeiTuntianCard
        ctx={ctx}
        config={config}
        supply={supply}
        selected={selected}
        fieldErrors={validation.fieldErrors}
        mode={mode}
        syncedTechs={syncedTechs}
        patchCiv={patchCiv}
        onToggleCivTech={onToggleCivTech}
      />
    );
  }
  if (config.civ === cs.khitanPasture.civ) {
    const p = cs.khitanPasture;
    const pastureBld = ctx.core.buildingById[p.building];
    const herder = p.herders.female;
    const ageLabels = ['黑暗', '封建', '城堡', '帝王'] as const;
    const ageConds = ['初始', '驯化术', '畜牧业', '畜牧季移'] as const;
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-civ-title">
            {pastureBld ? <BuildingIcon b={pastureBld} /> : <Icon name="info" />}
            <span>契丹牧场 · 口径说明与固定数据</span>
          </h3>
          <span className="supply-badge" data-testid="supply-civ-badge">
            按农田估算 · 暂不替代
          </span>
        </div>
        <p className="supply-civ-banner is-warn" data-testid="supply-pasture-notice">
          食物人数暂按农田速率估算。场内游走、宰杀切换和双牧民共用时的损耗尚未实测，不能用单人产量翻倍推算双人实收。
        </p>
        <div className="pasture-facts-grid ds-grid-2" data-testid="supply-pasture-facts">
          {[
            ['建造费用 / 工期', `${p.cost.Wood ?? 0} 木 · ${p.buildTime} 秒`],
            ['同时工作 / 占地', `最多 ${p.maxWorkers} 人 · ${p.footprintTiles}×${p.footprintTiles} 格`],
            ['牧工工作率', `${herder.workRate} / 秒`],
            ['携带 / 移速', `${herder.carry} 食 · ${herder.speed} 格/秒`],
          ].map(([label, val]) => (
            <div key={label} className="supply-fact-card ds-subcard">
              <span className="supply-fact-label ds-inline-sm ds-muted-xs">{label}</span>
              <strong className="num nw">{val}</strong>
            </div>
          ))}
        </div>
        <div className="pasture-storage-wrap" data-testid="supply-pasture-storage">
          <p className="pasture-storage-title ds-muted-xs">每座牧场储量 · 按各时代研究齐全计算</p>
          <div className="pasture-storage-grid">
            {ageLabels.map((ageName, idx) => (
              <div key={ageName} className="supply-fact-card ds-subcard pasture-storage-cell">
                <span className="ds-muted-xs">{ageName}</span>
                <strong className="num nw">{(p.ageFood[idx] ?? 0).toLocaleString('en-US')} 食</strong>
                <small className="ds-muted-xs">{ageConds[idx]}</small>
              </div>
            ))}
          </div>
          <p className="note">
            两人共用时人均 <span className="num nw">{(p.footprintTiles * p.footprintTiles) / p.maxWorkers} 格</span>。在牧场中心的附属建筑（<span className="num nw">{p.annexBuilding}</span>）交存，不因外圈离城镇中心或磨坊更远而减速。
          </p>
          <p className="note">DE 188329 固定数据。牧工工作率不等于每秒实际入库量。</p>
        </div>
      </section>
    );
  }
  if (config.civ === cs.saxonsDropOff.civ && mode === 'legacy') {
    return (
      <SaxonsDropOffCard
        ctx={ctx}
        config={config}
        rawRate={supply.civSpecific?.saxonsDropOffRate ?? '0'}
        invalid={Boolean(validation.fieldErrors.saxonsDropOffRate)}
        errorText={validation.fieldErrors.saxonsDropOffRate}
        ledger={ledger}
        fromFormationOrigin={fromFormationOrigin}
        draftState={sdropDraftState ?? { draft: null, error: null, pendingCommit: null }}
        onDraftStateChange={onSdropDraftStateChange ?? (() => {})}
        onPatchCiv={patchCiv}
      />
    );
  }
  return null;
}
