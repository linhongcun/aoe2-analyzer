/** 阿拉伯半岛专题一「高地控坡」纯单方控制与结果懒加载面板（issue 2666）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import {
  ARABIA_HILL_DEFAULT_UNIT_ID,
  computeArabiaHill,
  HILL_NEUTRAL_TARGET_CIV,
  hillPosToElevation,
  type ArabiaHillState,
  type HillPosition,
  type HillTechTier,
} from '../../../domain/strategyArabiaHill';
import { buildStrategyDuelLink } from '../../../domain/strategyDeepLinks';
import { unitUsableInAge } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { fmt2 } from '../strategyFormatHelpers';
import '../strategy-topics.css';

export interface StrategyArabiaHillProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: ArabiaHillState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: ArabiaHillState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

const POS_OPTIONS: readonly [HillPosition, string][] = [
  ['high', '己方居高'],
  ['flat', '平地基准'],
  ['low', '己方坡下'],
];

const TECH_OPTIONS: readonly [HillTechTier, string][] = [
  ['full', '满时代科技'],
  ['none', '零科技'],
];

const ELEV_TITLE: Readonly<Record<HillPosition, string>> = {
  high: '己方居高',
  flat: '平地基准',
  low: '己方坡下',
};

export function StrategyArabiaHillControls({
  core, trees, civ, age, state, invalidFields, onChangeShared, onChangeState, onPatchQuery,
}: Omit<StrategyArabiaHillProps, 'onResetTopic'>) {
  const unitList = useMemo(
    () => core.units.filter((u) => unitUsableInAge(core, trees, civ, u.id, age) || u.id === state.unitId).map((u) => ({ u })),
    [core, trees, civ, age, state.unitId],
  );
  const selfUnit = core.unitById[state.unitId];
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);

  const patchParam = (key: 'u' | 'hi' | 't', val: string | undefined, next: ArabiaHillState) => {
    if (onPatchQuery) onPatchQuery({ [key]: val });
    else onChangeState(next);
  };

  return (
    <section className="st-card st-controls" aria-label="高地控坡推演条件">
      <h2>控坡推演条件</h2>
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
          options={buildAgeOptions([2, 3, 4])}
          onChange={(next) => onChangeShared({ age: Number(next) as StrategyAge })}
        />
      </div>

      <div className="st-field">
        <span className="st-label">己方单位</span>
        <UnitPicker
          id="st-hill-u"
          label="己方单位"
          civ={civ}
          value={selfUnit}
          list={unitList}
          rawValue={state.unitId}
          invalid={hasErr('u')}
          onChange={(u) => patchParam('u', u.id !== ARABIA_HILL_DEFAULT_UNIT_ID ? String(u.id) : undefined, { ...state, unitId: u.id })}
        />
      </div>

      <div className="st-field">
        <span className="st-label">站位</span>
        <div id="st-hill-side" className="st-seg-row" role="group" aria-label="站位">
          {POS_OPTIONS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('hi') && state.hillPos === val}
              onClick={() => patchParam('hi', val !== 'high' ? val : undefined, { ...state, hillPos: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">科技档位</span>
        <div id="st-hill-tech" className="st-seg-row" role="group" aria-label="科技档位">
          {TECH_OPTIONS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('t') && state.techTier === val}
              onClick={() => patchParam('t', val !== 'full' ? val : undefined, { ...state, techTier: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="st-muted-xs">通用标靶（以中国代入，该兵种与时代科技下 100% 无文明战斗与造价加成）。</p>
    </section>
  );
}

export function StrategyArabiaHillResults({
  core, trees, civ, age, state, invalidFields, onResetTopic,
}: Pick<StrategyArabiaHillProps, 'core' | 'trees' | 'civ' | 'age' | 'state' | 'invalidFields' | 'onResetTopic'>) {
  const blocked = invalidFields.length > 0;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const res = useMemo(
    () => (blocked ? null : computeArabiaHill(state, civ, age, core, trees)),
    [blocked, state, civ, age, core, trees],
  );

  if (blocked || !res) {
    return (
      <section className="st-card" aria-label="控坡结果">
        <h2>控坡结果</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }
  if (!res.ok || !res.scenarios || !res.activeScenario) {
    return (
      <section className="st-card" aria-label="控坡结果">
        <h2>控坡结果</h2>
        <p className="st-note-warn">{res.unavailableReason ?? '当前单位不可用。'}</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  const active = res.activeScenario;
  const techLabel = state.techTier === 'full' ? '满时代科技' : '零科技';
  const duelRes = res.canRun2dDuel && res.selfUnit
    ? buildStrategyDuelLink(core, trees, {
        a: { uid: res.selfUnit.id, civ, age, techs: state.techTier === 'full' ? 'c' : [] },
        b: { uid: res.selfUnit.id, civ: HILL_NEUTRAL_TARGET_CIV, age, techs: state.techTier === 'full' ? 'c' : [] },
        elevation: hillPosToElevation(state.hillPos),
      })
    : { href: null };

  const kpiMainText = active.simStatus === 'win' && active.hpLeftA !== null && active.hpLeftB !== null
    ? `${fmt2(active.winner === 'a' ? active.hpLeftA : active.hpLeftB)} HP`
    : active.summaryText;

  return (
    <section className="st-card" aria-label="高地控坡三档对比">
      <h2>高地控坡三档对比</h2>
      <div className="st-kpi-main">
        <span className="st-kpi-kicker">{ELEV_TITLE[state.hillPos]} · {selfZh} {res.selfUnit?.zh}（{techLabel}）</span>
        {!res.targetCheck.neutral ? (
          <span className="st-kpi-val st-hill-mul-pair">
            <span className="num nw">输出 ×{fmt2(active.kAB)}</span>
            <span className="num nw">承伤 ×{fmt2(active.kBA)}</span>
          </span>
        ) : (
          <span className="st-kpi-val num nw">{kpiMainText}</span>
        )}
        <span className="st-kpi-sub">{res.targetCheck.neutral ? active.summaryText : '此组合尚未核实通用标靶，暂不复验。'}</span>
      </div>

      {res.isGeorgians && (
        <p className="st-note-info">只有居高时承受坡下攻击才减伤。坡下承伤仍为 <span className="num nw">1.25×</span>。</p>
      )}
      <p className="st-note-info">{res.flatBaselineDiffNote}</p>
      {res.targetCheck.neutral ? (
        res.canRun2dDuel ? (
          <p className="st-muted-xs" style={{ marginTop: 8 }}>
            通用标靶（以中国代入，该兵种与时代科技下 100% 无文明战斗与造价加成）
            {res.hasRandomAccuracy ? ' · 默认单局（种子 188329），随机弹道样本请点入单位 PK 运行 10 局蒙特卡洛复验。' : ''}
          </p>
        ) : (
          <p className="st-note-warn" style={{ marginTop: 8 }}>
            {active.simStatus === 'both-no-attack'
              ? '双方均无法普攻，无法进行 2D 战斗复核。'
              : '当前单位仅支持静态伤害，无法进行 2D 战斗复核。'}
          </p>
        )
      ) : (
        <p className="st-note-warn" style={{ marginTop: 8 }}>此组合尚未核实通用标靶，暂不复验。</p>
      )}

      <div className="st-table-wrap" tabIndex={0}>
        <table className="st-table">
          <caption>己方居高、平地基准与己方坡下对照</caption>
          <thead>
            <tr>
              <th>站位</th>
              <th>倍率（己/靶）</th>
              <th>单击伤害</th>
              <th>击杀次数</th>
              <th>终局</th>
            </tr>
          </thead>
          <tbody>
            {res.scenarios.map((sc) => {
              const isSelected = sc.pos === state.hillPos;
              const htkA = Number.isFinite(sc.htkAB) ? String(sc.htkAB) : '—';
              const htkB = Number.isFinite(sc.htkBA) ? String(sc.htkBA) : '—';
              return (
                <tr key={sc.pos} className={isSelected ? 'is-selected' : undefined}>
                  <td><strong>{ELEV_TITLE[sc.pos]}</strong></td>
                  <td><span className="num nw">×{fmt2(sc.kAB)} / ×{fmt2(sc.kBA)}</span></td>
                  <td>{res.targetCheck.neutral ? <span className="num nw">{fmt2(sc.dmgAB)} / {fmt2(sc.dmgBA)}</span> : '—'}</td>
                  <td>{res.targetCheck.neutral ? <span className="num nw">{htkA} / {htkB}</span> : '—'}</td>
                  <td>{sc.summaryText}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {duelRes.href && (
        <div style={{ marginTop: 10 }}>
          <a href={`#${duelRes.href}`} className="st-fi-duel-link">在单位 PK 复验</a>
        </div>
      )}
    </section>
  );
}
