/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」左侧纯单方条件区（issue 2725）。
 * 零对手文明选框；使用共享 CivPicker fixedPopover，按键增量补丁完整保留未修复坏参与 ?opp=。
 */
import { useEffect, useRef } from 'react';
import { civByEn } from '../../../data';
import {
  defaultTargetForAge,
  FLANK_ANTI_RAM_QUICK_CIVS,
  type FlankAntiRamBldCount,
  type FlankAntiRamDistTier,
  type FlankAntiRamState,
  type FlankAntiRamTarget,
} from '../../../domain/strategyArenaFlankAntiRam';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { focusStrategyErrorField } from '../strategyPageHelpers';

export interface StrategyFlankAntiRamControlsProps {
  readonly civ: string;
  readonly age: 3 | 4;
  readonly buildingId: 82 | 87;
  readonly state: FlankAntiRamState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
  readonly onChangeState: (next: FlankAntiRamState) => void;
}

const AGE_OPTS: readonly (readonly [3 | 4, string])[] = [
  [3, '城堡'],
  [4, '帝王'],
];

const BLD_OPTS: readonly (readonly [FlankAntiRamBldCount, string])[] = [
  [1, '1 座'],
  [2, '2 座'],
  [3, '3 座'],
];

const TIER_OPTS: readonly (readonly [FlankAntiRamDistTier, string])[] = [
  ['p10', '近 · P10'],
  ['p50', '典型 · P50'],
  ['p90', '远 · P90'],
];

export function StrategyFlankAntiRamControls({
  civ,
  age,
  buildingId,
  state,
  invalidFields,
  onChangeShared,
  onPatchQuery,
  onChangeState,
}: StrategyFlankAntiRamControlsProps) {
  const didColdFieldFocusRef = useRef(false);

  // 冷开带可定位字段坏参（如 ?bld=9）且焦点仍在 BODY 或 #st-banner-reset 时，一次性直焦首错控件（TRD 2.5）。
  useEffect(() => {
    if (didColdFieldFocusRef.current || invalidFields.length === 0) return;
    didColdFieldFocusRef.current = true;
    const firstField = invalidFields.find((f) => f.fieldId);
    if (!firstField?.fieldId || typeof document === 'undefined') return;
    const active = document.activeElement;
    if (active === document.body || active?.id === 'st-banner-reset') {
      window.requestAnimationFrame(() => {
        focusStrategyErrorField(invalidFields, firstField.fieldId!, 'auto');
      });
    }
  }, [invalidFields]);

  const errOf = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const civErr = errOf('civ');
  const tgtErr = errOf('tgt');
  const bldErr = errOf('bld');
  const dtierErr = errOf('dtier');

  const tgtOpts: readonly (readonly [FlankAntiRamTarget, string])[] = [
    ['ram-castle', '轻冲'],
    ['ram-imp', '重冲'],
    ['elephant', age === 4 ? '攻城象' : '装甲象'],
  ];

  const bldLabel = buildingId === 82 ? '城堡座数' : '靶场座数';

  const commitPatch = (key: 'tgt' | 'bld' | 'dtier', val: string | undefined, nextState: FlankAntiRamState) => {
    if (onPatchQuery) onPatchQuery({ [key]: val });
    else onChangeState(nextState);
  };

  return (
    <section className="st-card st-controls-card st-far-controls" aria-labelledby="far-controls-heading">
      <h2 id="far-controls-heading" className="st-controls-title">我的条件</h2>

      <div className="st-field">
        <label htmlFor="strategy-civ-self" className="st-label">己方文明</label>
        <CivPicker
          id="strategy-civ-self"
          label="己方文明"
          value={civ}
          invalid={Boolean(civErr)}
          onChange={(nextCiv) => {
            if (nextCiv) onChangeShared({ civ: nextCiv });
          }}
          fixedPopover
        />
        {civErr && <p className="st-field-err">{civErr}</p>}
      </div>

      <div className="st-field">
        <span className="st-label" id="far-quick-civs-label">常用对照</span>
        <div className="st-far-quick-grid" role="group" aria-labelledby="far-quick-civs-label">
          {FLANK_ANTI_RAM_QUICK_CIVS.map((en) => {
            const zh = civByEn(en)?.zh ?? en;
            const active = civ === en;
            return (
              <button
                key={en}
                type="button"
                className={`st-far-quick-btn${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onChangeShared({ civ: en })}
              >
                {zh}
              </button>
            );
          })}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label" id="far-age-label">时代</span>
        <div id="strategy-age" className="st-seg-row" role="group" aria-labelledby="far-age-label">
          {AGE_OPTS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={age === val}
              onClick={() => onChangeShared({ age: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label" id="far-tgt-label">攻城目标</span>
        <div
          id="far-tgt"
          className={`st-seg-row${tgtErr ? ' is-invalid' : ''}`}
          role="group"
          aria-labelledby="far-tgt-label"
          aria-invalid={tgtErr ? 'true' : undefined}
          tabIndex={tgtErr ? -1 : undefined}
        >
          {tgtOpts.map(([val, label]) => {
            const active = !tgtErr && state.tgt === val;
            return (
              <button
                key={val}
                type="button"
                className="st-chip"
                aria-pressed={active}
                onClick={() =>
                  commitPatch(
                    'tgt',
                    val === defaultTargetForAge(age) ? undefined : val,
                    { ...state, tgt: val },
                  )
                }
              >
                {label}
              </button>
            );
          })}
        </div>
        {tgtErr && <p className="st-field-err">{tgtErr}</p>}
      </div>

      <div className="st-field">
        <span className="st-label" id="far-bld-label">{bldLabel}</span>
        <div
          id="far-bld"
          className={`st-seg-row${bldErr ? ' is-invalid' : ''}`}
          role="group"
          aria-labelledby="far-bld-label"
          aria-invalid={bldErr ? 'true' : undefined}
          tabIndex={bldErr ? -1 : undefined}
        >
          {BLD_OPTS.map(([val, label]) => {
            const active = !bldErr && state.bld === val;
            return (
              <button
                key={val}
                type="button"
                className="st-chip"
                aria-pressed={active}
                onClick={() =>
                  commitPatch(
                    'bld',
                    val === 1 ? undefined : String(val),
                    { ...state, bld: val },
                  )
                }
              >
                <span className="num nw">{label}</span>
              </button>
            );
          })}
        </div>
        {bldErr && <p className="st-field-err">{bldErr}</p>}
      </div>

      <div className="st-field">
        <span className="st-label" id="far-dtier-label">行军距离</span>
        <div
          id="far-dtier"
          className={`st-seg-row${dtierErr ? ' is-invalid' : ''}`}
          role="group"
          aria-labelledby="far-dtier-label"
          aria-invalid={dtierErr ? 'true' : undefined}
          tabIndex={dtierErr ? -1 : undefined}
        >
          {TIER_OPTS.map(([val, label]) => {
            const active = !dtierErr && state.dtier === val;
            return (
              <button
                key={val}
                type="button"
                className="st-chip"
                aria-pressed={active}
                onClick={() =>
                  commitPatch(
                    'dtier',
                    val === 'p50' ? undefined : val,
                    { ...state, dtier: val },
                  )
                }
              >
                {label}
              </button>
            );
          })}
        </div>
        {dtierErr && <p className="st-field-err">{dtierErr}</p>}
      </div>
    </section>
  );
}
