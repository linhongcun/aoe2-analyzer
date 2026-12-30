/** 阿拉伯半岛专题二「开放快攻转金」纯单方推演条件控制面板（issue 2666 / issue 2682）。 */
import { useMemo } from 'react';
import { type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  availableArabiaRaiders,
  defaultArabiaRaiderForCiv,
  type ArabiaFeudalState,
  type FeudalActionKind,
} from '../../../domain/strategyArabiaFeudal';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import '../strategy-topics.css';

export { StrategyArabiaFeudalResults } from './StrategyArabiaFeudalResults';

export interface StrategyArabiaFeudalProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly state: ArabiaFeudalState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string }) => void;
  readonly onChangeState: (next: ArabiaFeudalState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onResetTopic: () => void;
}

const ACTION_OPTIONS: readonly [FeudalActionKind, string][] = [
  ['relocate', '转赴次金'],
  ['hide', '躲入城镇中心'],
];

export function StrategyArabiaFeudalControls({
  core,
  trees,
  civ,
  state,
  invalidFields,
  onChangeShared,
  onChangeState,
  onPatchQuery,
}: Omit<StrategyArabiaFeudalProps, 'model' | 'size' | 'onResetTopic'>) {
  const raiders = useMemo(() => availableArabiaRaiders(core, trees, civ), [core, trees, civ]);
  const defaultRaider = useMemo(() => defaultArabiaRaiderForCiv(core, trees, civ), [core, trees, civ]);
  const hasErr = (p: string) => invalidFields.some((f) => f.param === p);
  const freeGoldMining = civ === 'Bohemians';

  const patchParam = (key: string, val: string | undefined, next: ArabiaFeudalState) => {
    if (onPatchQuery) onPatchQuery({ [key]: val });
    else onChangeState(next);
  };

  const minersDraft = useStrategyNumericDraft({
    key: 'feudal-miners', param: 'miners', fieldId: 'st-feudal-miners', label: '受扰矿工',
    value: state.miners, min: 1, max: 200, integer: true,
    onCommit: (miners) => patchParam('miners', miners !== 4 ? String(miners) : undefined, { ...state, miners }),
  });
  const hideDraft = useStrategyNumericDraft({
    key: 'feudal-hide', param: 'hide', fieldId: 'st-feudal-hide', label: '躲避秒数',
    value: state.hideSeconds, min: 0, max: 3600, integer: true,
    onCommit: (hideSeconds) => patchParam('hide', hideSeconds !== 30 ? String(hideSeconds) : undefined, { ...state, hideSeconds }),
  });

  return (
    <section className="st-card st-controls" aria-label="开放快攻推演条件">
      <h2>我的条件</h2>
      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger fixedPopover />
      </div>

      <div className="st-field">
        <span className="st-label">快攻兵种</span>
        <div id="st-feudal-raider" className="st-chip-wrap" role="group" aria-label="快攻兵种">
          {raiders.map((u) => (
            <button
              key={u.id}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('raider') && state.raiderId === u.id}
              onClick={() => patchParam('raider', u.id !== defaultRaider ? String(u.id) : undefined, { ...state, raiderId: u.id })}
            >
              {u.zh}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-feudal-miners">受扰矿工人数（<span className="num nw">1–200</span>）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少受扰矿工" disabled={state.miners <= 1} onClick={() => { minersDraft.clear(); const next = Math.max(1, state.miners - 1); patchParam('miners', next !== 4 ? String(next) : undefined, { ...state, miners: next }); }}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="st-feudal-miners"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={minersDraft.text}
            aria-invalid={hasErr('miners') || minersDraft.invalid || undefined}
            onChange={(e) => minersDraft.onChange(e.target.value)}
            onBlur={minersDraft.onBlur}
          />
          <button type="button" className="st-step-btn" aria-label="增加受扰矿工" disabled={state.miners >= 200} onClick={() => { minersDraft.clear(); const next = Math.min(200, state.miners + 1); patchParam('miners', next !== 4 ? String(next) : undefined, { ...state, miners: next }); }}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">高亮应对方案</span>
        <div id="st-feudal-act" className="st-seg-row" role="group" aria-label="应对方式">
          {ACTION_OPTIONS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={!hasErr('act') && state.action === val}
              onClick={() => patchParam('act', val !== 'relocate' ? val : undefined, { ...state, action: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="st-feudal-hide">躲避停采秒数（<span className="num nw">0–3600</span>）</label>
        <div className="st-stepper-row">
          <input
            id="st-feudal-hide"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={hideDraft.text}
            aria-invalid={hasErr('hide') || hideDraft.invalid || undefined}
            onChange={(e) => hideDraft.onChange(e.target.value)}
            onBlur={hideDraft.onBlur}
          />
          <span className="st-muted-xs">秒（与转矿方案并列对照，绝不相加）</span>
        </div>
      </div>

      <div className="st-field">
        <label className="st-fi-check" htmlFor="st-feudal-gm">
          <input
            id="st-feudal-gm"
            type="checkbox"
            checked={freeGoldMining || state.goldMining}
            disabled={freeGoldMining}
            aria-checked={freeGoldMining || state.goldMining}
            onChange={(e) => patchParam('gm', e.target.checked ? '1' : undefined, { ...state, goldMining: e.target.checked })}
          />
          <span>{freeGoldMining ? '采金术已免费生效。' : '已研采金术'}</span>
        </label>
        {civ === 'Vikings' && <p className="st-muted-xs">独轮推车已免费生效。</p>}
        {civ === 'Celts' && <p className="st-muted-xs">封建时代步兵移速 + 10%。</p>}
      </div>
    </section>
  );
}
