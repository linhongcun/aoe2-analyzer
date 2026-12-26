/** 懒加载竞技场专题二「隔墙前置拍堡与破墙攻防账」面板（issue 2644，零 relicIncome 依赖）。 */
import { useMemo, useState } from 'react';
import { civByEn, type Core } from '../../../data';
import type { StrategyTopicContent } from '../../../data/mapStrategies';
import type { DistanceTier, MapEnemyGoldPosition, MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  availableRangeTechsForCiv,
  availableSiegeUnitsForCiv,
  computeArenaCastleDropLedger,
  type ArenaCastleDropState,
  type CastleDropTaskParam,
} from '../../../domain/strategyArenaCastleDrop';
import { buildArenaCastleDropMatrix56 } from '../../../domain/strategyArenaMatrix';
import {
  buildStrategyConstructionLink,
  buildStrategyDuelLink,
  buildStrategyMapsLink,
  buildStrategySandboxHref,
  buildStrategySiegeLink,
} from '../../../domain/strategyDeepLinks';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import type { StrategyPhysicalCardItem, StrategyToolLinkItem } from '../strategyWorkbenchContract';
import { StrategyCivMatrix } from './StrategyCivMatrix';
import { StrategyEvidenceFooter } from './StrategyEvidenceFooter';
import { StrategyPhysicalStrip } from './StrategyPhysicalStrip';

export interface StrategyCastleDropPanelProps {
  readonly content: StrategyTopicContent;
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: ArenaCastleDropState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly busyMessage: string | null;
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: ArenaCastleDropState) => void;
  readonly onBackToWorkbench: () => void;
}

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSigned2 = (n: number) => (n > 0 ? `+${fmt2(n)}` : n < 0 ? `−${fmt2(Math.abs(n))}` : '0.00');

const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: '偏近 P10', typical: '典型 P50', max: '偏远 P90' };
const TASK_OPTIONS: readonly [CastleDropTaskParam, string][] = [
  ['wood', '伐木'],
  ['farm', '农田食物'],
  ['gold', '采金'],
  ['stone', '采石'],
  ['none', '不采集'],
];
const TASK_RES_LABEL: Readonly<Record<CastleDropTaskParam, string>> = { wood: '木', farm: '食', gold: '金', stone: '石', none: '资源' };
const GP_OPTIONS: readonly [MapEnemyGoldPosition, string][] = [
  ['unknown', '未知'],
  ['forward', '前置'],
  ['back', '后置'],
];

export default function StrategyCastleDropPanel({
  content, core, trees, model, size, civ, opp, age, state, invalidFields, busyMessage,
  onChangeShared, onChangeState, onBackToWorkbench,
}: StrategyCastleDropPanelProps) {
  const [detailOpen, setDetailOpen] = useState(false);

  const ledger = useMemo(
    () => computeArenaCastleDropLedger(state, size, civ, opp, age, model, core, trees),
    [state, size, civ, opp, age, model, core, trees],
  );
  const matrix56 = useMemo(() => buildArenaCastleDropMatrix56(core, trees, age, state.builders), [core, trees, age, state.builders]);
  const siegeUnits = useMemo(() => availableSiegeUnitsForCiv(core, trees, civ, age), [core, trees, civ, age]);
  const rangeTechs = useMemo(() => availableRangeTechsForCiv(core, trees, civ, age), [core, trees, civ, age]);
  const selfZh = civByEn(civ)?.zh ?? civ;

  const physicalCards: readonly [StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem, StrategyPhysicalCardItem] = useMemo(() => {
    const insideStone = model ? model.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles * model.zones.inside.stone.perTileAmount, 0) : 1750;
    const tcRaw = model?.distances.ownTcToEnemyWallTiles;
    const gateRaw = model?.distances.ownGateToEnemyGateTiles;
    const tcR = tcRaw?.status === 'known' ? (tcRaw.walkableCompanion?.range ?? tcRaw.range) : null;
    const gateR = gateRaw?.status === 'known' ? (gateRaw.walkableCompanion?.range ?? gateRaw.range) : null;
    const ge = ledger.goldExposure;
    return [
      { id: 'cd-wall', label: '预置防线', valueText: '石墙与城门', rangeOrCountText: `墙内主石 ${fmt0(insideStone)}` },
      { id: 'cd-gold', label: '主金朝前', valueText: ge ? `${fmt1(ge.forwardRatioPct)}%` : '—', rangeOrCountText: ge ? `${ge.forwardCount}/${ge.totalSpawns} · 墙外 10 格内 ${ge.within10Count}/${ge.within10Total}` : '读取中' },
      { id: 'cd-tc', label: '城镇中心至敌墙', valueText: tcR ? `${fmt2(tcR.typical)} 格` : '—', rangeOrCountText: tcR ? `P10–P90：${fmt2(tcR.min)}–${fmt2(tcR.max)} 格` : '', metricTag: tcRaw?.status === 'known' && tcRaw.walkableCompanion ? '可通行' : undefined },
      { id: 'cd-gate', label: '己门至敌墙', valueText: gateR ? `${fmt2(gateR.typical)} 格` : '—', rangeOrCountText: gateR ? `P10–P90：${fmt2(gateR.min)}–${fmt2(gateR.max)} 格` : '', metricTag: gateRaw?.status === 'known' && gateRaw.walkableCompanion ? '可通行' : undefined },
    ];
  }, [model, ledger.goldExposure]);

  const sampleMetaLine = model
    ? `${size === '1v1' ? '单挑' : size} · 敌墙含最近的敌方前墙或城门 · 可通行中位数与 P10–P90`
    : `正在读取竞技场 ${size} 物理数据…`;

  const toolLinks: readonly StrategyToolLinkItem[] = useMemo(() => {
    const maps = buildStrategyMapsLink('arena', size, 'castle-drop');
    const cons = buildStrategyConstructionLink(ledger.forwardDrop.constructionConfig);
    const siegeWall = buildStrategySiegeLink(ledger.breachWall.siegeConfig, ledger.breachWall.siegeToolSupported);
    const siegeGate = buildStrategySiegeLink(ledger.breachGate.siegeConfig, ledger.breachGate.siegeToolSupported);
    const sandbox = buildStrategySandboxHref({ mapId: 'arena', civ, size, buildingId: 82, buildingCount: 1 });
    const duel = buildStrategyDuelLink(core, trees, {
      a: { uid: 38, civ, age, techs: [] },
      b: { uid: 93, civ: opp, age, techs: [] },
      note: '示例：单位对战不含城堡火力。',
    });
    return [
      { key: 'maps', tool: 'maps', label: '地图资料（竞技场）', ...maps },
      { key: 'construction', tool: 'construction', label: `多人施工（${state.builders} 名村民 · 不含跑图）`, ...cons },
      { key: 'siege-wall', tool: 'siege', label: '复算破石墙', ...siegeWall },
      { key: 'siege-gate', tool: 'siege', label: '复算拆城门', ...siegeGate },
      { key: 'sandbox', tool: 'sandbox', label: size === '1v1' ? `沙盘（${selfZh} · 拍堡）` : `沙盘（${selfZh} · 改用 1v1）`, ...sandbox },
      { key: 'duel', tool: 'duel', label: '单位 PK（骑士对长枪兵）', ...duel },
    ];
  }, [size, ledger, civ, opp, age, state.builders, core, trees, selfZh]);

  const pairSummary = useMemo(() => {
    const fd = ledger.forwardDrop;
    const red = core.techById[316];
    const selfRed = Boolean(red && red.civs.includes(civ));
    const oppRed = Boolean(red && red.civs.includes(opp));
    return [
      { label: `建堡 · ${state.builders} 名村民`, selfValue: fd.buildSeconds !== null ? `约 ${fmt2(fd.buildSeconds)} 秒` : '不可建造', oppValue: matrix56.find((r) => r.civEn === opp)?.cols[0] ?? '—' },
      { label: '城堡射程', selfValue: ledger.rangeCoverage.effectiveRange !== null ? `${ledger.rangeCoverage.effectiveRange} 格` : '—', oppValue: '按通用墙血估算' },
      { label: '救赎', selfValue: selfRed ? '可研究' : '不可研究', oppValue: oppRed ? '可研究' : '不可研究' },
    ];
  }, [ledger, core, civ, opp, state.builders, matrix56]);

  const toggleRangeTech = (id: number) => {
    const has = state.rt.includes(id);
    if (id === 199 && has) {
      // 取消箭羽同步清空锥子箭
      onChangeState({ ...state, rt: state.rt.filter((x) => x !== 199 && x !== 200) });
      return;
    }
    if (id === 200 && !has) {
      onChangeState({ ...state, rt: [...new Set([...state.rt, 199, 200])].sort((a, b) => a - b) });
      return;
    }
    onChangeState({ ...state, rt: has ? state.rt.filter((x) => x !== id) : [...state.rt, id].sort((a, b) => a - b) });
  };

  const hasErr = (param: string) => invalidFields.some((f) => f.param === param);
  const fd = ledger.forwardDrop;
  const rc = ledger.rangeCoverage;
  const bw = ledger.breachWall;
  const bg = ledger.breachGate;

  return (
    <div className="st-topic-wrap">
      <StrategyPhysicalStrip
        cards={physicalCards}
        sampleMetaLine={sampleMetaLine}
        sampleLimitsLines={[
          ...content.boundaries,
          size === '1v1'
            ? '单挑主金朝前的 16 个出生位均在墙外缘 10 格内。'
            : '团战前置攻城厂至敌墙距离尚缺实测，破墙表仅保留纯攻击时间。',
        ]}
        busyMessage={busyMessage}
      />

      <div className="st-workbench-grid">
        <aside className="st-card st-controls" aria-label="前置条件">
          <h2>前置条件</h2>

          <div className="st-field-pair">
            <div className="st-field">
              <span className="st-label">进攻方文明</span>
              <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(nextCiv) => onChangeShared({ civ: nextCiv })} />
            </div>
            <div className="st-field">
              <span className="st-label">防守方文明</span>
              <CivPicker id="strategy-civ-opp" label="对手文明" value={opp} onChange={(nextOpp) => onChangeShared({ opp: nextOpp })} />
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">时代</span>
            <AgePicker id="strategy-age" label="时代" variant="inline" value={String(age)} options={buildAgeOptions([3, 4])} onChange={(v) => onChangeShared({ age: Number(v) as StrategyAge })} />
          </div>

          <div className="st-field">
            <span className="st-label">村民出发点</span>
            <div className="st-seg-row" role="group" aria-label="村民出发点">
              <button type="button" className="st-chip" aria-pressed={state.from === 'tc'} onClick={() => onChangeState({ ...state, from: 'tc' })}>城镇中心</button>
              <button type="button" className="st-chip" aria-pressed={state.from === 'gate'} onClick={() => onChangeState({ ...state, from: 'gate' })}>己门</button>
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">可通行距离</span>
            <div className="st-seg-row" role="group" aria-label="可通行距离">
              {(['min', 'typical', 'max'] as const).map((t) => (
                <button key={t} type="button" className="st-chip" aria-pressed={state.tier === t} onClick={() => onChangeState({ ...state, tier: t })}>{TIER_LABEL[t]}</button>
              ))}
            </div>
          </div>

          <div className="st-field">
            <label className="st-label" htmlFor="cd-builders">施工村民（人）</label>
            <div className="st-stepper-row">
              <button type="button" className="st-step-btn" aria-label="减少施工村民" disabled={state.builders <= 1} onClick={() => onChangeState({ ...state, builders: Math.max(1, state.builders - 1) })}>
                <Icon name="minus" className="ic" />
              </button>
              <input
                id="cd-builders"
                type="number"
                className="st-num-input num"
                min={1}
                max={200}
                step={1}
                value={state.builders}
                aria-invalid={hasErr('b') ? 'true' : undefined}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isInteger(n)) onChangeState({ ...state, builders: n });
                }}
              />
              <button type="button" className="st-step-btn" aria-label="增加施工村民" disabled={state.builders >= 200} onClick={() => onChangeState({ ...state, builders: Math.min(200, state.builders + 1) })}>
                <Icon name="plus" className="ic" />
              </button>
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">原采集任务</span>
            <div className="st-chip-wrap" role="group" aria-label="原采集任务">
              {TASK_OPTIONS.map(([val, lbl]) => (
                <button key={val} type="button" className="st-chip" aria-pressed={state.task === val} onClick={() => onChangeState({ ...state, task: val })}>{lbl}</button>
              ))}
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">敌方主金位置</span>
            <div className="st-seg-row" role="group" aria-label="敌方主金位置">
              {GP_OPTIONS.map(([val, lbl]) => (
                <button key={val} type="button" className="st-chip" aria-pressed={state.gp === val} onClick={() => onChangeState({ ...state, gp: val })}>{lbl}</button>
              ))}
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">射程科技</span>
            <div className="st-seg-row" role="group" aria-label="射程科技">
              {rangeTechs.map((t) => (
                <button key={t.id} type="button" className="st-chip" aria-pressed={state.rt.includes(t.id)} onClick={() => toggleRangeTech(t.id)}>{t.zh}</button>
              ))}
            </div>
          </div>

          <button type="button" className="st-disclosure-btn" aria-expanded={detailOpen} onClick={() => setDetailOpen((v) => !v)}>
            <span>墙外退距与采集条件</span>
            <Icon name={detailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
          </button>
          {detailOpen && (
            <div className="st-disclosure-body">
              <div className="st-field">
                <label className="st-label" htmlFor="cd-setback">墙外退距（格）</label>
                <input id="cd-setback" type="number" className="st-num-input num" min={0} max={100} step="any" value={state.sb} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0) onChangeState({ ...state, sb: n }); }} />
              </div>
              <div className="st-field-pair">
                <div className="st-field">
                  <label className="st-label" htmlFor="cd-walk">木金石步距（0–10）</label>
                  <input id="cd-walk" type="number" className="st-num-input num" min={0} max={10} step="0.5" value={state.wk} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0 && n <= 10) onChangeState({ ...state, wk: n }); }} />
                </div>
                <div className="st-field">
                  <label className="st-label" htmlFor="cd-farm">农田步距（0–10）</label>
                  <input id="cd-farm" type="number" className="st-num-input num" min={0} max={10} step="0.5" value={state.fm} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0 && n <= 10) onChangeState({ ...state, fm: n }); }} />
                </div>
              </div>
            </div>
          )}

          <div className="st-field">
            <span className="st-label">攻城单位与数量</span>
            <div className="st-chip-wrap">
              {siegeUnits.map((u) => (
                <button key={u.id} type="button" className="st-chip" aria-pressed={state.su === u.id} onClick={() => onChangeState({ ...state, su: u.id })}>{u.zh}</button>
              ))}
            </div>
            <div className="st-stepper-row">
              <button type="button" className="st-step-btn" aria-label="减少攻城数量" disabled={state.sn <= 1} onClick={() => onChangeState({ ...state, sn: Math.max(1, state.sn - 1) })}>
                <Icon name="minus" className="ic" />
              </button>
              <input id="cd-siege-qty" type="number" className="st-num-input num" min={1} max={40} step={1} value={state.sn} aria-label="攻城单位数量" onChange={(e) => { const n = Number(e.target.value); if (Number.isInteger(n)) onChangeState({ ...state, sn: n }); }} />
              <button type="button" className="st-step-btn" aria-label="增加攻城数量" disabled={state.sn >= 40} onClick={() => onChangeState({ ...state, sn: Math.min(40, state.sn + 1) })}>
                <Icon name="plus" className="ic" />
              </button>
            </div>
          </div>
        </aside>

        <div id="strategy-results" className="st-results" tabIndex={-1}>
          <section className="st-card st-hero-result" aria-label="拍堡时间账">
            <h2>拍堡时间账</h2>
            {fd.status === 'unavailable' ? (
              <p className="st-note-warn">当前条件下无法建造城堡。</p>
            ) : (
              <>
                <div className="st-kpi-main">
                  <span className="st-kpi-kicker">从出发到完工（{TIER_LABEL[state.tier]}）</span>
                  <strong className="st-kpi-val num nw">{ledger.totalTierSeconds !== null ? `${fmt2(ledger.totalTierSeconds)} 秒` : '—'}</strong>
                  <span className="st-kpi-sub num nw">
                    跑图 {ledger.travelTierSeconds !== null ? `${fmt2(ledger.travelTierSeconds)} 秒` : '—'} · 施工 {fd.buildSeconds !== null ? `${fmt2(fd.buildSeconds)} 秒` : '—'}
                  </span>
                </div>
                <div className="st-eq-grid">
                  <div className="st-eq-cell">
                    <span className="st-muted-xs">城堡石费 / 占比</span>
                    <strong className="num nw">{fd.effectiveBuildingCost?.Stone ?? 650} 石 · {ledger.stoneSharePct !== null ? `${fmt1(ledger.stoneSharePct)}%` : '—'}</strong>
                  </div>
                  <div className="st-eq-cell">
                    <span className="st-muted-xs">停采工时</span>
                    <strong className="num nw">{fd.totalVillagerSeconds ? `${fmt2(fd.totalVillagerSeconds[state.tier])} 人秒` : '—'}</strong>
                  </div>
                  <div className="st-eq-cell">
                    <span className="st-muted-xs">少采{TASK_RES_LABEL[state.task]}</span>
                    <strong className="num nw">{fd.totalForgone ? `${fmt2(fd.totalForgone[state.tier])} ${TASK_RES_LABEL[state.task]}` : state.task === 'none' ? '不采集' : '暂不折算'}</strong>
                  </div>
                </div>
                <p className="st-muted-xs">不含返程、遇敌和卡位。</p>
              </>
            )}
          </section>

          <section className="st-card" aria-label="能否压住主金">
            <h2>能否压住主金</h2>
            {state.gp !== 'forward' ? (
              <div className="st-empty-box">
                <p>{rc.reason ?? '主金位置未前置，暂无法判定覆盖。'}</p>
                <button type="button" className="st-btn st-btn-secondary" onClick={() => onChangeState({ ...state, gp: 'forward' })}>改看前置主金</button>
              </div>
            ) : (
              <div className="st-table-wrap">
                <table className="st-table">
                  <caption>前置主金射程覆盖判定（当前射程 {rc.effectiveRange ?? '—'} 格）</caption>
                  <thead>
                    <tr>
                      <th scope="col">距离档位</th>
                      <th scope="col">隔墙距离</th>
                      <th scope="col">射程余量</th>
                      <th scope="col">覆盖</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['min', 'typical', 'max'] as const).map((tier) => (
                      <tr key={tier}>
                        <th scope="row">{TIER_LABEL[tier]}</th>
                        <td className="num nw">{rc.effectiveShotDistance ? `${fmt2(rc.effectiveShotDistance[tier])} 格` : '—'}</td>
                        <td className="num nw">{rc.marginByDistanceTier ? `${fmtSigned2(rc.marginByDistanceTier[tier])} 格` : '—'}</td>
                        <td>{rc.coveredByDistanceTier?.[tier] ? '可覆盖' : '未覆盖'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="st-muted-xs">按城堡边缘到最近矿格判定，不保证矿工站位、实际落堡位置或命中。</p>
          </section>

          <section className="st-card" aria-label="破墙与拆门">
            <h2>破墙与拆门</h2>
            {bw.breachStatus === 'unavailable' ? (
              <p className="st-note-warn">当前文明或时代无法训练该单位。</p>
            ) : bw.breachStatus === 'unsupported' ? (
              <p className="st-note-info">{bw.reason ?? `${core.unitById[state.su]?.zh ?? ''}的破墙规则未核实，只能查看造价和行军。`}</p>
            ) : (
              <div className="st-table-wrap">
                <table className="st-table">
                  <caption>按通用墙血估算（{core.unitById[state.su]?.zh} × {state.sn}）</caption>
                  <thead>
                    <tr>
                      <th scope="col">目标</th>
                      <th scope="col">生命值</th>
                      <th scope="col">攻击时间</th>
                      <th scope="col">连同行军</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">石墙</th>
                      <td className="num nw">{bw.targetHp !== null ? fmt0(bw.targetHp) : '—'}</td>
                      <td className="num nw">{bw.breachSeconds !== null ? `${fmt2(bw.breachSeconds)} 秒` : '—'}</td>
                      <td className="num nw">{!ledger.workshopTravelUnknown && bw.totalSeconds ? `${fmt2(bw.totalSeconds[state.tier])} 秒` : '缺实测距离，暂不合计'}</td>
                    </tr>
                    <tr>
                      <th scope="row">城门</th>
                      <td className="num nw">{bg.targetHp !== null ? fmt0(bg.targetHp) : '—'}</td>
                      <td className="num nw">{bg.breachSeconds !== null ? `${fmt2(bg.breachSeconds)} 秒` : '—'}</td>
                      <td className="num nw">{!ledger.workshopTravelUnknown && bg.totalSeconds ? `${fmt2(bg.totalSeconds[state.tier])} 秒` : '缺实测距离，暂不合计'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            {ledger.defenderCaveats.length > 0 && (
              <ul className="st-bullet-list">
                {ledger.defenderCaveats.map((c) => (
                  <li key={c.key}>{c.caveat.message}</li>
                ))}
              </ul>
            )}
            <p className="st-muted-xs">单独算攻城单位出发后的时间，不与拍堡工期相加。未计守方文明墙血加成、维修或二次补墙。</p>
          </section>
        </div>
      </div>

      <StrategyCivMatrix
        columns={content.columns}
        highlights={content.highlights}
        rows56={matrix56.map((r) => ({ civEn: r.civEn, civZh: r.civZh, cols: r.cols, evidenceItems: [] }))}
        pairSummary={pairSummary}
        selfCiv={civ}
        oppCiv={opp}
        onAssignCiv={(role, civEn) => onChangeShared(role === 'self' ? { civ: civEn } : { opp: civEn })}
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
