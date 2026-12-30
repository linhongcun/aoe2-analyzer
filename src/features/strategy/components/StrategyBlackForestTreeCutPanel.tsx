/** 黑森林专题二「薄林切林路线与突入」纯单方控制与结论先行面板（issue 2666 / issue 2683）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  listTreeCutRoutesForCivAge,
  type BfTreeCutState,
} from '../../../domain/strategyBlackForestTreeCut';
import { fmtCostShort, unitUsableInAge } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Cost, Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { buildCalibrationMeta, fmt0, fmt1 } from '../strategyFormatHelpers';
import '../strategy-topics.css';
import '../strategy-bf-nomad.css';

export interface StrategyBlackForestTreeCutProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: BfTreeCutState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: BfTreeCutState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

const AGE_ZH: Readonly<Record<StrategyAge, string>> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };
const BREAKTHROUGH_IDS = [569, 1813, 283, 1946, 1944, 1707, 1372, 1370, 441, 752, 753, 2554, 1134, 38, 546] as const;

const fmtSec = (sec: number) => `${fmt1(sec)} 秒`;
const sumCost = (c: Cost) => (c.Food ?? 0) + (c.Wood ?? 0) + (c.Gold ?? 0) + (c.Stone ?? 0);
const fmtTotalCost = (c: Cost) => {
  const s = sumCost(c);
  return Number.isInteger(s) ? fmt0(s) : s.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
};

function listBreakthroughZh(core: Core, trees: Trees, civ: string): readonly string[] {
  const out: string[] = [];
  for (const uid of BREAKTHROUGH_IDS) {
    if (!unitUsableInAge(core, trees, civ, uid, 4)) continue;
    const zh = core.unitById[uid]?.zh;
    if (zh && !out.includes(zh)) out.push(zh);
    if (out.length >= 2) break;
  }
  return out;
}

export function StrategyBlackForestTreeCutControls({
  core, trees, civ, age, state, invalidFields, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyBlackForestTreeCutProps, 'model' | 'size' | 'onResetTopic'>) {
  const routes = useMemo(() => listTreeCutRoutesForCivAge(core, trees, civ, age), [core, trees, civ, age]);
  const selectedId = state.unitId ?? routes[0]?.unitId ?? null;
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const pickRoute = (unitId: number) => {
    if (onPatchQuery) onPatchQuery({ u: String(unitId) });
    else onChangeState({ unitId });
  };

  return (
    <section className="st-card st-controls" aria-label="薄林切林条件">
      <h2>我的条件</h2>
      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger fixedPopover />
      </div>

      <div className="st-field">
        <span className="st-label">时代</span>
        <AgePicker
          id="strategy-age"
          label="时代"
          variant="inline"
          value={String(age)}
          options={buildAgeOptions([3, 4])}
          onChange={(next) => onChangeShared({ age: Number(next) as StrategyAge })}
        />
      </div>

      <div className="st-field">
        <span className="st-label">切林单位</span>
        {routes.length > 0 ? (
          <div id="st-treecut-u" className="st-chip-wrap" role="group" aria-label="切林单位">
            {routes.map((r) => (
              <button
                key={r.unitId}
                type="button"
                className="st-chip"
                aria-pressed={!hasErr('u') && selectedId === r.unitId}
                onClick={() => pickRoute(r.unitId)}
              >
                {r.unitZh}
              </button>
            ))}
          </div>
        ) : (
          <p className="st-muted-xs">当前时代没有可用路线。</p>
        )}
        <p className="st-muted-xs">切换文明或时代后，只保留仍可用的路线。</p>
      </div>
      <p className="st-muted-xs">后林切深未知，不估算攻击次数或开路时间。</p>
    </section>
  );
}

export function StrategyBlackForestTreeCutResults({
  core, trees, model, size, civ, age, state, invalidFields, onChangeShared, onChangeState, onPatchQuery, onResetTopic,
}: Pick<StrategyBlackForestTreeCutProps, 'core' | 'trees' | 'model' | 'size' | 'civ' | 'age' | 'state' | 'invalidFields' | 'onChangeShared' | 'onChangeState' | 'onPatchQuery' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const civZh = civByEn(civ)?.zh ?? civ;
  const ageZh = AGE_ZH[age];
  const calInfo = useMemo(() => buildCalibrationMeta('黑森林', size, model, '最薄林壁'), [size, model]);
  const routes = useMemo(() => (blocked ? [] : listTreeCutRoutesForCivAge(core, trees, civ, age)), [blocked, core, trees, civ, age]);
  const castleRoutes = useMemo(() => (blocked ? [] : listTreeCutRoutesForCivAge(core, trees, civ, 3)), [blocked, core, trees, civ]);
  const breakthroughs = useMemo(() => (blocked ? [] : listBreakthroughZh(core, trees, civ)), [blocked, core, trees, civ]);

  const pickRoute = (unitId: number) => {
    if (onPatchQuery) onPatchQuery({ u: String(unitId) });
    else onChangeState({ unitId });
  };

  if (blocked) {
    return (
      <section className="st-answer-hero" aria-label="切林路线与费用">
        <p className="st-answer-kicker">薄林切林路线与突入</p>
        <p className="st-answer-headline">存在无效条件，已暂停计算</p>
        <p className="st-answer-sub">已保留其他条件。请修正条件后再复制方案或打开相关工具。</p>
        <div>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  if (routes.length === 0) {
    return (
      <>
        <section className="st-answer-hero" aria-label="切林路线与费用">
          <p className="st-answer-kicker">{civZh} · {ageZh}</p>
          <p className="st-answer-headline">当前时代没有可用路线。</p>
          <p className="st-answer-sub">最早到帝王时代才能切林。城堡期只有高棉能切林。</p>
          {calInfo.warningLines.length > 0 && (
            <p className="st-sample-alert" role="note" style={{ marginBottom: 0 }}>{calInfo.warningLines.join(' ')}</p>
          )}
          <div className="st-seg-row">
            <button type="button" className="st-btn st-btn-secondary" onClick={() => onChangeShared({ age: 4 })}>切到帝王时代</button>
            <button type="button" className="st-btn st-btn-ghost" onClick={() => onChangeShared({ civ: 'Khmer' })}>改用高棉</button>
          </div>
        </section>

        <section className="st-card" aria-label="切开后如何突入">
          <h2>切开后如何突入</h2>
          {breakthroughs.length > 0 && (
            <div className="st-bf-access-list">
              {breakthroughs.map((u) => <span key={u} className="st-bf-tag is-accent">帝王突入：{u}</span>)}
            </div>
          )}
          <p className="st-muted-xs" style={{ marginTop: 8 }}>后林切深未知，不估算攻击次数或开路时间。</p>
        </section>
      </>
    );
  }

  const selected = routes.find((r) => r.unitId === state.unitId) ?? routes[0]!;
  const earliestAgeZh = castleRoutes.length > 0 ? '城堡' : '帝王';
  const hasUpgrade = sumCost(selected.upgradeCost) > 0;
  const singleCostBreakdown = fmtCostShort(selected.singleUnitCost);

  return (
    <>
      <section className="st-answer-hero" aria-label="切林路线与费用">
        <p className="st-answer-kicker">{civZh} · {ageZh} · 共 <span className="num nw">{routes.length} 条</span>可用路线</p>
        <p className="st-answer-headline">
          {ageZh}可用<span className="st-answer-em">{selected.unitZh}</span>切林
        </p>
        <p className="st-answer-sub">
          {hasUpgrade
            ? <>升级需 <span className="num nw">{fmtTotalCost(selected.upgradeCost)} 资</span>，研发 <span className="num nw">{fmtSec(selected.upgradeTimeSec)}</span>。</>
            : <>无需升级，单台 <span className="num nw">{singleCostBreakdown}</span>。</>}
        </p>
        {calInfo.warningLines.length > 0 && (
          <p className="st-sample-alert" role="note" style={{ marginBottom: 0 }}>{calInfo.warningLines.join(' ')}</p>
        )}
        <div className="st-answer-kpis">
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">最早时代</span>
            <strong className="st-answer-kpi-val">{earliestAgeZh}</strong>
            <span className="st-answer-kpi-sub">{castleRoutes.length > 0 ? '城堡期只有高棉能切林' : '需升至帝王时代'}</span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">单台造价</span>
            <strong className="st-answer-kpi-val num nw">{fmtTotalCost(selected.singleUnitCost)} 资</strong>
            <span className="st-answer-kpi-sub num nw">{singleCostBreakdown}</span>
          </div>
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">升级门槛</span>
            <strong className="st-answer-kpi-val num nw">{hasUpgrade ? `${fmtTotalCost(selected.upgradeCost)} 资` : '无需升级'}</strong>
            <span className="st-answer-kpi-sub">
              {hasUpgrade ? (
                <>
                  <span className="num nw">{fmtSec(selected.upgradeTimeSec)}</span>
                  {Math.abs(selected.upgradeTimeSec - selected.upgradeBaseTimeSec) > 0.05 && (
                    <>（基础 <span className="num nw">{fmtSec(selected.upgradeBaseTimeSec)}</span>）</>
                  )}
                </>
              ) : '直造即切'}
            </span>
          </div>
        </div>
      </section>

      <section className="st-card" aria-label="可用切林路线">
        <h2>可用切林路线</h2>
        <div className="st-route-list">
          {routes.map((r) => {
            const isSel = r.unitId === selected.unitId;
            const rHasUpg = sumCost(r.upgradeCost) > 0;
            return (
              <article key={r.unitId} className={`st-route-row${isSel ? ' is-selected' : ''}`}>
                <div className="st-route-head">
                  <strong>{r.unitZh}</strong>
                  <button
                    type="button"
                    className="st-mini-btn"
                    aria-pressed={isSel}
                    onClick={() => pickRoute(r.unitId)}
                  >
                    {isSel ? '当前检视' : '检视'}
                  </button>
                </div>
                <div className="st-route-costs">
                  <span>升级：<strong className="num nw">{rHasUpg ? fmtCostShort(r.upgradeCost) : '无需升级'}</strong>{r.upgradeTimeSec > 0 ? <>（<span className="num nw">{fmtSec(r.upgradeTimeSec)}</span>）</> : null}</span>
                  <span>单台：<strong className="num nw">{fmtCostShort(r.singleUnitCost)}</strong></span>
                </div>
                <span className="st-muted-xs">依据：{r.reasonLabel}</span>
              </article>
            );
          })}
        </div>
      </section>

      <section className="st-card" aria-label="切开后如何突入">
        <h2>切开后如何突入</h2>
        {breakthroughs.length > 0 && (
          <div className="st-bf-access-list">
            {breakthroughs.map((u) => <span key={u} className="st-bf-tag is-accent">帝王突入：{u}</span>)}
          </div>
        )}
        <p className="st-muted-xs" style={{ marginTop: 8 }}>后林切深未知，不估算攻击次数或开路时间。</p>
      </section>
    </>
  );
}
