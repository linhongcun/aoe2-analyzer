/** 阿拉伯半岛专题一「高地控坡」纯单方推演条件控制面板（issue 2666 / issue 2682）。 */
import { useMemo } from 'react';
import { type Core } from '../../../data';
import {
  ARABIA_HILL_DEFAULT_UNIT_ID,
  type ArabiaHillState,
  type HillPosition,
  type HillTechTier,
} from '../../../domain/strategyArabiaHill';
import { unitUsableInAge } from '../../../domain/strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import '../strategy-topics.css';

export { StrategyArabiaHillResults } from './StrategyArabiaHillResults';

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

export function StrategyArabiaHillControls({
  core,
  trees,
  civ,
  age,
  state,
  invalidFields,
  onChangeShared,
  onChangeState,
  onPatchQuery,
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
      <p className="st-muted-xs">同兵种、同档科技。站位决定带入单位 PK 的坡向（通用标靶以中国代入，100% 双零加成）。</p>
    </section>
  );
}
