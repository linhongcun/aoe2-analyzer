/** 懒加载竞技场专题一「墙外圣物争夺与千金滚雪球」面板（issue 2644）。 */
import { useMemo, useState } from 'react';
import { civByEn, type Core } from '../../../data';
import type { StrategyTopicContent } from '../../../data/mapStrategies';
import type { DistanceTier, MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import type { RelicIncomeData } from '../../../domain/relicIncome';
import { buildArenaRelicsMatrix56 } from '../../../domain/strategyArenaMatrix';
import {
  availableCarriersForCiv,
  availableRelicTechsForSide,
  basePoolForSize,
  computeArenaRelicsLedger,
  computeWarriorPriestBenchmarks,
  defaultCarrierForCiv,
  type ArenaRelicsState,
  type RelicAtheismOption,
  type RelicCarrierUnitId,
  type RelicDistSlot,
  type RelicMetricMode,
} from '../../../domain/strategyArenaRelics';
import {
  buildStrategyDuelLink,
  buildStrategyFormationsLink,
  buildStrategyMapsLink,
  buildStrategyProductionLink,
  buildStrategySandboxHref,
} from '../../../domain/strategyDeepLinks';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import type { StrategyLoadStatus, StrategyPhysicalCardItem, StrategyToolLinkItem } from '../strategyWorkbenchContract';
import { StrategyCivMatrix } from './StrategyCivMatrix';
import { StrategyEvidenceFooter } from './StrategyEvidenceFooter';
import { StrategyPhysicalStrip } from './StrategyPhysicalStrip';
import { StrategyRelicResults } from './StrategyRelicResults';

export interface StrategyRelicPanelProps {
  readonly content: StrategyTopicContent;
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly relicData: RelicIncomeData | null;
  readonly relicStatus: StrategyLoadStatus;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: ArenaRelicsState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly busyMessage: string | null;
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: ArenaRelicsState) => void;
  readonly onRetryRelic: () => void;
  readonly onBackToWorkbench: () => void;
}

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近圣物', median: '中位圣物', farthest: '最远圣物' };
const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: 'P10', typical: 'P50', max: 'P90' };
const CARRIER_LABEL: Readonly<Record<RelicCarrierUnitId, string>> = { 125: '僧侣', 775: '传教士', 1811: '牧师战士' };
const ATHEISM_LABELS: readonly [RelicAtheismOption, string][] = [
  ['none', '未生效'],
  ['one', '已生效（敌方匈奴）'],
  ['unknown', '状态未知'],
  ['changing', '期间变化'],
];

function formatRangeText(model: MapPhysicalModel | null, slot: RelicDistSlot, metric: RelicMetricMode): StrategyPhysicalCardItem {
  const id = `relic-${slot}`;
  const label = `己门至${DIST_LABEL[slot]}`;
  if (!model) return { id, label, valueText: '—', rangeOrCountText: '读取中', missingReason: undefined };
  const raw = slot === 'nearest' ? model.distances.ownGateToRelicNearestTiles : slot === 'median' ? model.distances.ownGateToRelicMedianTiles : model.distances.ownGateToRelicFarthestTiles;
  if (raw.status !== 'known') return { id, label, valueText: '—', rangeOrCountText: '', missingReason: '样本不足，暂无法估算。' };
  const r = metric === 'walk' && raw.walkableCompanion?.range ? raw.walkableCompanion.range : raw.range;
  const tag = metric === 'walk' && raw.walkableCompanion?.range ? '可通行' : '直线下界';
  return { id, label, valueText: `${fmt2(r.typical)} 格`, rangeOrCountText: `P10–P90：${fmt2(r.min)}–${fmt2(r.max)} 格`, metricTag: tag };
}

export default function StrategyRelicPanel({
  content, core, trees, model, relicData, relicStatus, size, civ, opp, age, state, invalidFields,
  busyMessage, onChangeShared, onChangeState, onRetryRelic, onBackToWorkbench,
}: StrategyRelicPanelProps) {
  const [oppOpen, setOppOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  const pool = basePoolForSize(size, model);
  const selfArm = civ === 'Armenians', oppArm = opp === 'Armenians';
  const isArmMirror = selfArm && oppArm;
  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';

  const ledger = useMemo(
    () => (relicData ? computeArenaRelicsLedger({ ...state, metric }, size, civ, opp, age, model, core, trees, relicData) : null),
    [relicData, state, metric, size, civ, opp, age, model, core, trees],
  );
  const matrix56 = useMemo(() => buildArenaRelicsMatrix56(core, trees, age, relicData), [core, trees, age, relicData]);
  const wpBenchmarks = useMemo(() => (selfArm || oppArm ? computeWarriorPriestBenchmarks(core, trees) : []), [selfArm, oppArm, core, trees]);
  const selfTechs = useMemo(() => availableRelicTechsForSide(core, trees, civ, age, state.cua), [core, trees, civ, age, state.cua]);
  const oppTechs = useMemo(() => availableRelicTechsForSide(core, trees, opp, age, state.cub), [core, trees, opp, age, state.cub]);

  const selfZh = civByEn(civ)?.zh ?? civ;

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = useMemo(() => {
    const extraGift = selfArm || oppArm ? 1 : 0;
    const split = size === '1v1' ? model?.enclosureProfile?.relicSplit1v1 : undefined;
    const first: StrategyPhysicalCardItem = {
      id: 'relic-pool',
      label: extraGift ? '圣物总池' : '墙外圣物',
      valueText: extraGift ? `${pool} + ${extraGift} 件` : `${pool} 件`,
      rangeOrCountText: extraGift
        ? `地图 ${pool} + 强化教堂 1`
        : split
          ? `3:2 ${Math.round(split.split32Ratio.ratio * 1000) / 10}% · 4:1 ${Math.round(split.split41Ratio.ratio * 1000) / 10}%`
          : '墙内总金 8,800',
    };
    return [first, formatRangeText(model, 'nearest', metric), formatRangeText(model, 'median', metric), formatRangeText(model, 'farthest', metric)];
  }, [model, size, pool, selfArm, oppArm, metric]);

  const sampleMetaLine = model
    ? `${size === '1v1' ? '单挑' : size} · ${model.distances.ownGateToRelicNearestTiles.status === 'known' ? model.distances.ownGateToRelicNearestTiles.samples?.sampleMatchCount ?? 32 : 32} 局 · ${model.distances.ownGateToRelicNearestTiles.status === 'known' ? model.distances.ownGateToRelicNearestTiles.samples?.observedCount ?? 64 : 64} 个出生位 · ${metric === 'walk' ? '可通行' : '直线下界'}中位数与 P10–P90`
    : `正在读取竞技场 ${size} 物理数据…`;

  const toolLinks: readonly StrategyToolLinkItem[] = useMemo(() => {
    const maps = buildStrategyMapsLink('arena', size, 'relics');
    const selfSite = ledger?.self.buildingId ?? (state.cua === 1811 ? 1806 : 104);
    const sandbox = buildStrategySandboxHref({ mapId: 'arena', civ, size, buildingId: selfSite, buildingCount: 1 });
    const duelWp = buildStrategyDuelLink(core, trees, {
      a: { uid: 1811, civ: 'Armenians', age: 3, techs: [] },
      b: { uid: 448, civ: 'Spanish', age: 3, techs: [] },
      note: '示例：空手牧师战士对斥候骑兵（无额外科技）。',
    });
    const duelLit = civ === 'Lithuanians'
      ? buildStrategyDuelLink(core, trees, {
          a: { uid: 38, civ: 'Lithuanians', age, techs: [] },
          b: { uid: 38, civ: opp, age, techs: [] },
          ra: Math.min(4, Math.max(0, ledger?.self.totalRelics ?? 0)),
          note: '示例：立陶宛骑士携带圣物攻击加成对比。',
        })
      : null;
    const formations = buildStrategyFormationsLink(civ, age, ledger?.self.totalRelics ?? 0);
    const prod = buildStrategyProductionLink(core, trees, civ, age, state.cua, selfSite, []);
    return [
      { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...maps },
      { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 直城开局）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
      { key: 'duel', tool: 'duel', label: duelLit ? `单位 PK（${selfZh}骑士）` : '单位 PK（牧师战士对斥候）', ...(duelLit ?? duelWp) },
      { key: 'formations', tool: 'formations', label: age === 4 ? `阵容推荐（帝王时代 · ${Math.min(20, ledger?.self.totalRelics ?? 0)} 件圣物）` : `阵容推荐（${selfZh}）`, ...formations },
      { key: 'production', tool: 'production', label: `生产与费用（${core.buildingById[selfSite]?.zh ?? '修道院'} · 1 座）`, ...prod },
    ];
  }, [size, ledger, state.cua, civ, opp, age, core, trees, selfZh]);

  const pairSummary = useMemo(() => [
    { label: '携带移速', selfValue: ledger ? `${fmt2(ledger.self.carryingSpeed)} 格/秒` : '—', oppValue: ledger ? `${fmt2(ledger.opp.carryingSpeed)} 格/秒` : '—' },
    { label: '每件基础产金', selfValue: ledger?.self.perRelicGoldPerMin !== null && ledger ? `${fmt2(ledger.self.perRelicGoldPerMin)} 金/分` : '暂停/待核实', oppValue: ledger?.opp.perRelicGoldPerMin !== null && ledger ? `${fmt2(ledger.opp.perRelicGoldPerMin)} 金/分` : '暂停/待核实' },
    { label: '额外圣物', selfValue: ledger ? `${ledger.self.giftRelics} 件` : '—', oppValue: ledger ? `${ledger.opp.giftRelics} 件` : '—' },
  ], [ledger]);

  const toggleTech = (side: 'ta' | 'tb', id: number) => {
    const cur = state[side];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].sort((a, b) => a - b);
    onChangeState({ ...state, [side]: next });
  };

  const hasFieldErr = (param: string) => invalidFields.some((f) => f.param === param);

  return (
    <div className="st-topic-wrap">
      <StrategyPhysicalStrip
        cards={physicalCards}
        sampleMetaLine={sampleMetaLine}
        sampleLimitsLines={[
          ...content.boundaries,
          size === '1v1'
            ? '按距离划分的地图样本，3:2 占 84.4%、4:1 占 15.6%、5:0 占 0%。不代表实战归属。'
            : '团战没有单挑的分布样本。商路可补充黄金，本账只算圣物。',
        ]}
        busyMessage={busyMessage}
      />

      {relicStatus === 'error' && (
        <div className="st-banner st-banner-bad" role="alert">
          <span>圣物数据加载失败。请重试。</span>
          <button type="button" className="st-btn st-btn-secondary" onClick={onRetryRelic}>重试</button>
        </div>
      )}

      <div className="st-workbench-grid">
        <aside className="st-card st-controls" aria-label="争夺条件">
          <h2>争夺条件</h2>

          <div className="st-field-pair">
            <div className="st-field">
              <span className="st-label">己方文明</span>
              <CivPicker
                id="strategy-civ-self"
                label="己方文明"
                value={civ}
                onChange={(nextCiv) => {
                  onChangeShared({ civ: nextCiv });
                  onChangeState({ ...state, cua: defaultCarrierForCiv(nextCiv), ta: [], ea: null, gtra: nextCiv === 'Hindustanis' ? state.gtra : false });
                }}
              />
            </div>
            <div className="st-field">
              <span className="st-label">对手文明</span>
              <CivPicker
                id="strategy-civ-opp"
                label="对手文明"
                value={opp}
                onChange={(nextOpp) => {
                  onChangeShared({ opp: nextOpp });
                  onChangeState({ ...state, cub: defaultCarrierForCiv(nextOpp), tb: [], eb: null, gtrb: nextOpp === 'Hindustanis' ? state.gtrb : false });
                }}
              />
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">时代</span>
            <AgePicker id="strategy-age" label="时代" variant="inline" value={String(age)} options={buildAgeOptions([3, 4])} onChange={(v) => onChangeShared({ age: Number(v) as StrategyAge })} />
          </div>

          <div className="st-field">
            <span className="st-label">己方载体</span>
            <div className="st-seg-row" role="group" aria-label="己方载体">
              {availableCarriersForCiv(civ).map((uid) => (
                <button key={uid} type="button" className="st-chip" aria-pressed={state.cua === uid} onClick={() => onChangeState({ ...state, cua: uid, ta: [] })}>
                  {CARRIER_LABEL[uid]}
                </button>
              ))}
            </div>
            {ledger && (
              <p className="st-muted-xs">
                空手 / 携带：<span className="num nw">{fmt2(ledger.self.emptySpeed)} / {fmt2(ledger.self.carryingSpeed)} 格/秒</span>
                {state.cua === 775 && ' · 携带比普通僧侣快 28.6%。'}
                {state.cua === 1811 && ' · 携带时不能攻击或治疗。'}
              </p>
            )}
          </div>

          <div className="st-field">
            <label className="st-label" htmlFor="relic-own">墙外分配（己方 : 对手）</label>
            <div className="st-stepper-row">
              <button type="button" className="st-step-btn" aria-label="减少己方墙外圣物" disabled={state.own <= 0} onClick={() => onChangeState({ ...state, own: Math.max(0, state.own - 1) })}>
                <Icon name="minus" className="ic" />
              </button>
              <input
                id="relic-own"
                type="number"
                className="st-num-input num"
                min={0}
                max={pool}
                step={1}
                value={state.own}
                aria-invalid={hasFieldErr('own') ? 'true' : undefined}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isInteger(n)) onChangeState({ ...state, own: n });
                }}
              />
              <button type="button" className="st-step-btn" aria-label="增加己方墙外圣物" disabled={state.own >= pool} onClick={() => onChangeState({ ...state, own: Math.min(pool, state.own + 1) })}>
                <Icon name="plus" className="ic" />
              </button>
              <span className="st-muted-xs num nw">对手 {Math.max(0, pool - state.own)} 件</span>
            </div>
            {size === '1v1' && (
              <div className="st-seg-row" role="group" aria-label="墙外分配快捷档">
                {([[3, '3:2'], [4, '4:1'], [5, '5:0']] as const).map(([val, lbl]) => (
                  <button key={lbl} type="button" className="st-chip" aria-pressed={state.own === val} onClick={() => onChangeState({ ...state, own: val })}>
                    <span className="num nw">{lbl}</span>
                  </button>
                ))}
              </div>
            )}
            {(selfArm || oppArm) && !isArmMirror && (
              <p className="st-note-info">亚美尼亚首座强化教堂赠送 1 件，计入{selfArm ? '己方' : '对手'}，无需外出争夺。</p>
            )}
            {isArmMirror && (
              <div className="st-mirror-box" role="group" aria-label="亚美尼亚镜像赠送圣物归属">
                <p className="st-note-warn">双方都有首座教堂。本模型只计 1 件额外圣物，请选择归属。</p>
                <div className="st-seg-row">
                  <button type="button" className="st-chip" aria-pressed={state.gift === 'self'} onClick={() => onChangeState({ ...state, gift: 'self' })}>计入己方</button>
                  <button type="button" className="st-chip" aria-pressed={state.gift === 'opp'} onClick={() => onChangeState({ ...state, gift: 'opp' })}>计入对手</button>
                </div>
              </div>
            )}
          </div>

          <div className="st-field">
            <label className="st-label" htmlFor="relic-minutes">全部交存后持有时间（分钟）</label>
            <div className="st-stepper-row">
              <button type="button" className="st-step-btn" aria-label="减少持有时间" disabled={state.minutes <= 0} onClick={() => onChangeState({ ...state, minutes: Math.max(0, state.minutes - 1) })}>
                <Icon name="minus" className="ic" />
              </button>
              <input
                id="relic-minutes"
                type="number"
                className="st-num-input num"
                min={0}
                max={1_000_000}
                step="any"
                value={state.minutes}
                aria-invalid={hasFieldErr('min') ? 'true' : undefined}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) onChangeState({ ...state, minutes: n });
                }}
              />
              <button type="button" className="st-step-btn" aria-label="增加持有时间" onClick={() => onChangeState({ ...state, minutes: Math.min(1_000_000, state.minutes + 1) })}>
                <Icon name="plus" className="ic" />
              </button>
            </div>
            <div className="st-seg-row" role="group" aria-label="持有时间快捷档">
              {[10, 20, 30, 40].map((m) => (
                <button key={m} type="button" className="st-chip" aria-pressed={state.minutes === m} onClick={() => onChangeState({ ...state, minutes: m })}>
                  <span className="num nw">{m} 分</span>
                </button>
              ))}
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">己方出发人数</span>
            <div className="st-seg-row" role="group" aria-label="己方出发人数">
              {([1, 2] as const).map((n) => (
                <button key={n} type="button" className="st-chip" aria-pressed={state.ca === n} onClick={() => onChangeState({ ...state, ca: n })}>
                  <span className="num nw">{n} 名载体</span>
                </button>
              ))}
            </div>
          </div>

          <button type="button" className="st-disclosure-btn" aria-expanded={detailOpen} onClick={() => setDetailOpen((v) => !v)}>
            <span>路程、科技与护送</span>
            <Icon name={detailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
          </button>
          {detailOpen && (
            <div className="st-disclosure-body">
              {size === '1v1' && (
                <div className="st-field">
                  <span className="st-label">距离口径</span>
                  <div className="st-seg-row">
                    {([['straight', '直线下界'], ['walk', '可通行']] as const).map(([v, lbl]) => (
                      <button key={v} type="button" className="st-chip" aria-pressed={metric === v} onClick={() => onChangeState({ ...state, metric: v })}>{lbl}</button>
                    ))}
                  </div>
                </div>
              )}
              <div className="st-field">
                <span className="st-label">目标圣物档位</span>
                <div className="st-seg-row">
                  {(['nearest', 'median', 'farthest'] as const).map((d) => (
                    <button key={d} type="button" className="st-chip" aria-pressed={state.dist === d} onClick={() => onChangeState({ ...state, dist: d })}>{DIST_LABEL[d]}</button>
                  ))}
                </div>
                <div className="st-seg-row">
                  {(['min', 'typical', 'max'] as const).map((t) => (
                    <button key={t} type="button" className="st-chip" aria-pressed={state.tier === t} onClick={() => onChangeState({ ...state, tier: t })}>{TIER_LABEL[t]}</button>
                  ))}
                </div>
              </div>
              <div className="st-field">
                <span className="st-label">己方科技</span>
                <div className="st-chip-wrap">
                  {selfTechs.map((t) => (
                    <button key={t.id} type="button" className="st-chip" aria-pressed={state.ta.includes(t.id)} onClick={() => toggleTech('ta', t.id)}>{t.zh}</button>
                  ))}
                </div>
              </div>
              {civ === 'Hindustanis' && (
                <button type="button" className="st-chip" aria-pressed={state.gtra} onClick={() => onChangeState({ ...state, gtra: !state.gtra })}>
                  大干道（己方圣物金 +10%）
                </button>
              )}
              {opp === 'Huns' && (
                <div className="st-field">
                  <span className="st-label">对手匈奴无神论状态（作用于己方）</span>
                  <div className="st-chip-wrap">
                    {ATHEISM_LABELS.map(([val, lbl]) => (
                      <button key={val} type="button" className="st-chip" aria-pressed={state.atha === val} onClick={() => onChangeState({ ...state, atha: val })}>{lbl}</button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <button type="button" className="st-disclosure-btn" aria-expanded={oppOpen} onClick={() => setOppOpen((v) => !v)}>
            <span>调整对手条件</span>
            <Icon name={oppOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
          </button>
          {!oppOpen ? (
            <p className="st-muted-xs">对手使用{CARRIER_LABEL[state.cub]}，按 <span className="num nw">{state.cb} 人</span>、{state.tb.length ? `${state.tb.length} 项科技` : '无额外科技'}起算。</p>
          ) : (
            <div className="st-disclosure-body">
              <div className="st-seg-row">
                {availableCarriersForCiv(opp).map((uid) => (
                  <button key={uid} type="button" className="st-chip" aria-pressed={state.cub === uid} onClick={() => onChangeState({ ...state, cub: uid, tb: [] })}>
                    {CARRIER_LABEL[uid]}
                  </button>
                ))}
              </div>
              <div className="st-seg-row">
                {([1, 2] as const).map((n) => (
                  <button key={n} type="button" className="st-chip" aria-pressed={state.cb === n} onClick={() => onChangeState({ ...state, cb: n })}>
                    对手 <span className="num nw">{n} 人</span>
                  </button>
                ))}
              </div>
              <div className="st-chip-wrap">
                {oppTechs.map((t) => (
                  <button key={t.id} type="button" className="st-chip" aria-pressed={state.tb.includes(t.id)} onClick={() => toggleTech('tb', t.id)}>{t.zh}</button>
                ))}
              </div>
              {opp === 'Hindustanis' && (
                <button type="button" className="st-chip" aria-pressed={state.gtrb} onClick={() => onChangeState({ ...state, gtrb: !state.gtrb })}>
                  大干道（对手圣物金 +10%）
                </button>
              )}
              {civ === 'Huns' && (
                <div className="st-field">
                  <span className="st-label">己方匈奴无神论状态（作用于对手）</span>
                  <div className="st-chip-wrap">
                    {ATHEISM_LABELS.map(([val, lbl]) => (
                      <button key={val} type="button" className="st-chip" aria-pressed={state.athb === val} onClick={() => onChangeState({ ...state, athb: val })}>{lbl}</button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>

        <StrategyRelicResults
          ledger={ledger}
          state={state}
          model={model}
          metric={metric}
          civ={civ}
          wpBenchmarks={wpBenchmarks}
        />
      </div>

      <StrategyCivMatrix
        columns={content.columns}
        highlights={content.highlights}
        rows56={matrix56.map((r) => ({ civEn: r.civEn, civZh: r.civZh, cols: r.cols, evidenceItems: [] }))}
        pairSummary={pairSummary}
        selfCiv={civ}
        oppCiv={opp}
        onAssignCiv={(role, civEn) => {
          if (role === 'self') {
            onChangeShared({ civ: civEn });
            onChangeState({ ...state, cua: defaultCarrierForCiv(civEn), ta: [], ea: null, gtra: civEn === 'Hindustanis' ? state.gtra : false });
          } else {
            onChangeShared({ opp: civEn });
            onChangeState({ ...state, cub: defaultCarrierForCiv(civEn), tb: [], eb: null, gtrb: civEn === 'Hindustanis' ? state.gtrb : false });
          }
        }}
        onBackToWorkbench={onBackToWorkbench}
      />

      <StrategyEvidenceFooter
        methodologyNotes={content.methodologyNotes ?? []}
        boundaries={content.boundaries}
        toolLinks={toolLinks}
      />
    </div>
  );
}
