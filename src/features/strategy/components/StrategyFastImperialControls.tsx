/** 竞技场直帝专题左侧攻守条件控制区（issue 2659，复用 CivPicker 与字符串草稿 Hook）。 */
import { civByEn } from '../../../data';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import {
  FAST_IMPERIAL_TARGETS,
  type FastImperialAccess,
  type FastImperialConflictFlag,
  type FastImperialDistTier,
  type FastImperialDtcs,
  type FastImperialState,
} from '../../../domain/strategyArenaFastImperial';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { useStrategyNumericDraft } from '../strategyNumericDraft';

export interface StrategyFastImperialControlsProps {
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly state: FastImperialState;
  readonly access: FastImperialAccess;
  readonly conflicts: readonly FastImperialConflictFlag[];
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; opp?: string }) => void;
  readonly onChangeState: (next: FastImperialState) => void;
}

const TIER_OPTIONS: readonly (readonly [FastImperialDistTier, string])[] = [
  ['p10', '近 · P10'],
  ['p50', '典型 · P50'],
  ['p90', '远 · P90'],
];

const DTCS_OPTIONS: readonly FastImperialDtcs[] = [2, 3, 4];

export function StrategyFastImperialControls({
  size,
  civ,
  opp,
  state,
  access,
  conflicts,
  invalidFields,
  onChangeShared,
  onChangeState,
}: StrategyFastImperialControlsProps) {
  const aimpDraft = useStrategyNumericDraft({
    key: 'fi-aimp', param: 'aimp', fieldId: 'fi-aimp', label: '攻方抵帝',
    value: state.aimp, min: 18, max: 24, maxDecimals: 2,
    onCommit: (next) => onChangeState({ ...state, aimp: next }),
  });
  const dimpDraft = useStrategyNumericDraft({
    key: 'fi-dimp', param: 'dimp', fieldId: 'fi-dimp', label: '守方抵帝',
    value: state.dimp, min: 22, max: 35, maxDecimals: 2,
    onCommit: (next) => onChangeState({ ...state, dimp: next }),
  });
  const postDraft = useStrategyNumericDraft({
    key: 'fi-post', param: 'post', fieldId: 'fi-post', label: '抵帝后观察',
    value: state.post, min: 0, max: 10, maxDecimals: 2,
    onCommit: (next) => onChangeState({ ...state, post: next }),
  });
  const arDraft = useStrategyNumericDraft({
    key: 'fi-ar', param: 'ar', fieldId: 'fi-ar', label: '靶场座数',
    value: state.ar, min: 1, max: 4, integer: true,
    onCommit: (next) => onChangeState({ ...state, ar: next }),
  });
  const swDraft = useStrategyNumericDraft({
    key: 'fi-sw', param: 'sw', fieldId: 'fi-sw', label: '攻城厂座数',
    value: state.sw, min: 1, max: 2, integer: true,
    onCommit: (next) => onChangeState({ ...state, sw: next }),
  });
  const gsnDraft = useStrategyNumericDraft({
    key: 'fi-gsn', param: 'gsn', fieldId: 'fi-gsn', label: '齐射炮数',
    value: state.gsn, min: 1, max: 4, integer: true,
    onCommit: (next) => onChangeState({ ...state, gsn: next }),
  });

  const fieldError = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const selfZh = civByEn(civ)?.zh ?? civ;

  const resolveConflict = (param: FastImperialConflictFlag['param']) => {
    if (param === 'pre') onChangeState({ ...state, pre: false, preExplicit: false });
    else if (param === 'gsu') onChangeState({ ...state, gsu: 36 });
    else if (param === 'se') onChangeState({ ...state, se: false });
    else if (param === 'gart') onChangeState({ ...state, gart: false });
  };

  return (
    <aside className="st-card st-controls" aria-label="攻守条件">
      <h2>攻守条件</h2>

      {conflicts.length > 0 && (
        <div className="st-fi-conflict-list" aria-label="冲突条件处理">
          {conflicts.map((c) => (
            <div key={c.param} className="st-fi-conflict-item">
              <span>{c.reason}</span>
              <button
                id={`fi-conflict-${c.param}`}
                type="button"
                className="st-btn st-btn-secondary"
                onClick={() => resolveConflict(c.param)}
              >
                {c.actionLabel}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="st-field-pair">
        <div className="st-field">
          <span className="st-label">攻方 · 直帝</span>
          <CivPicker id="strategy-civ-self" label="攻方文明" value={civ} onChange={(nextCiv) => onChangeShared({ civ: nextCiv })} />
        </div>
        <div className="st-field">
          <span className="st-label">守方 · 发展</span>
          <CivPicker id="strategy-civ-opp" label="守方文明" value={opp} onChange={(nextOpp) => onChangeShared({ opp: nextOpp })} />
        </div>
      </div>

      <p className="st-muted-xs">攻方视角固定为帝王时代直帝；守方时代按时间节点判定。</p>

      <div className="st-field-pair">
        <div className="st-field">
          <label className="st-label" htmlFor="fi-aimp">攻方抵帝（分）</label>
          <input
            id="fi-aimp"
            type="text"
            inputMode="decimal"
            className="st-num-input num"
            value={aimpDraft.text}
            aria-invalid={aimpDraft.invalid || Boolean(fieldError('aimp')) ? 'true' : undefined}
            aria-describedby={fieldError('aimp') ? 'fi-aimp-err' : undefined}
            onChange={(e) => aimpDraft.onChange(e.target.value)}
            onBlur={aimpDraft.onBlur}
          />
          {fieldError('aimp') && <p id="fi-aimp-err" className="st-fi-field-err">{fieldError('aimp')}</p>}
        </div>
        <div className="st-field">
          <label className="st-label" htmlFor="fi-dimp">守方抵帝（分）</label>
          <input
            id="fi-dimp"
            type="text"
            inputMode="decimal"
            className="st-num-input num"
            value={dimpDraft.text}
            aria-invalid={dimpDraft.invalid || Boolean(fieldError('dimp')) ? 'true' : undefined}
            aria-describedby={fieldError('dimp') ? 'fi-dimp-err' : undefined}
            onChange={(e) => dimpDraft.onChange(e.target.value)}
            onBlur={dimpDraft.onBlur}
          />
          {fieldError('dimp') && <p id="fi-dimp-err" className="st-fi-field-err">{fieldError('dimp')}</p>}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">守方城镇中心</span>
        <div className="st-seg-row" role="group" aria-label="守方城镇中心">
          {DTCS_OPTIONS.map((tc) => (
            <button
              key={tc}
              type="button"
              className="st-chip"
              aria-pressed={state.dtcs === tc}
              onClick={() => onChangeState({ ...state, dtcs: tc })}
            >
              <span className="num nw">{tc} 座</span>
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="fi-post">抵帝后观察（分）</label>
        <input
          id="fi-post"
          type="text"
          inputMode="decimal"
          className="st-num-input num"
          value={postDraft.text}
          aria-invalid={postDraft.invalid || Boolean(fieldError('post')) ? 'true' : undefined}
          aria-describedby={fieldError('post') ? 'fi-post-err' : undefined}
          onChange={(e) => postDraft.onChange(e.target.value)}
          onBlur={postDraft.onBlur}
        />
        {fieldError('post') && <p id="fi-post-err" className="st-fi-field-err">{fieldError('post')}</p>}
      </div>

      {!access.hasHc && !access.hasBbc ? (
        <p className="st-note-warn">{selfZh}无法训练火枪手和手推炮。可核对巨型投石机或强弩兵等其他路线。</p>
      ) : (
        <div className="st-field-pair">
          {access.hasHc && (
            <div className="st-field">
              <label className="st-label" htmlFor="fi-ar">靶场（座）</label>
              <input
                id="fi-ar"
                type="text"
                inputMode="numeric"
                className="st-num-input num"
                value={arDraft.text}
                aria-invalid={arDraft.invalid || Boolean(fieldError('ar')) ? 'true' : undefined}
                aria-describedby={fieldError('ar') ? 'fi-ar-err' : undefined}
                onChange={(e) => arDraft.onChange(e.target.value)}
                onBlur={arDraft.onBlur}
              />
              {fieldError('ar') && <p id="fi-ar-err" className="st-fi-field-err">{fieldError('ar')}</p>}
            </div>
          )}
          {access.hasBbc && (
            <div className="st-field">
              <label className="st-label" htmlFor="fi-sw">攻城厂（座）</label>
              <input
                id="fi-sw"
                type="text"
                inputMode="numeric"
                className="st-num-input num"
                value={swDraft.text}
                aria-invalid={swDraft.invalid || Boolean(fieldError('sw')) ? 'true' : undefined}
                aria-describedby={fieldError('sw') ? 'fi-sw-err' : undefined}
                onChange={(e) => swDraft.onChange(e.target.value)}
                onBlur={swDraft.onBlur}
              />
              {fieldError('sw') && <p id="fi-sw-err" className="st-fi-field-err">{fieldError('sw')}</p>}
            </div>
          )}
        </div>
      )}

      {civ === 'Bohemians' && access.hasHc && (
        <label className="st-fi-check">
          <input
            id="fi-pre"
            type="checkbox"
            checked={state.pre}
            onChange={(e) => onChangeState({ ...state, pre: e.target.checked, preExplicit: true })}
          />
          <span>升帝途中预攒火枪手</span>
        </label>
      )}

      {(size === '3v3' || size === '4v4') && (
        <div className="st-field">
          <span className="st-label">攻方位置</span>
          <div className="st-seg-row" role="group" aria-label="攻方位置">
            <button type="button" className="st-chip" aria-pressed={state.drole === 'flank'} onClick={() => onChangeState({ ...state, drole: 'flank' })}>边家</button>
            <button type="button" className="st-chip" aria-pressed={state.drole === 'pocket'} onClick={() => onChangeState({ ...state, drole: 'pocket' })}>内家</button>
          </div>
        </div>
      )}

      <div className="st-field">
        <span className="st-label">推进距离</span>
        <div className="st-seg-row" role="group" aria-label="推进距离">
          {TIER_OPTIONS.map(([val, label]) => (
            <button key={val} type="button" className="st-chip" aria-pressed={state.dtier === val} onClick={() => onChangeState({ ...state, dtier: val })}>
              <span className="nw">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {access.hasBbc && (
        <>
          <div className="st-field">
            <span className="st-label">拆除目标</span>
            <div className="st-chip-wrap" role="group" aria-label="拆除目标">
              {FAST_IMPERIAL_TARGETS.map((t) => (
                <button key={t.id} type="button" className="st-chip" aria-pressed={state.gtgt === t.id} onClick={() => onChangeState({ ...state, gtgt: t.id })}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {access.hasBombard && (
            <div className="st-field">
              <span className="st-label">齐射炮型</span>
              <div className="st-seg-row" role="group" aria-label="齐射炮型">
                <button type="button" className="st-chip" aria-pressed={state.gsu === 36} onClick={() => onChangeState({ ...state, gsu: 36 })}>手推炮</button>
                <button type="button" className="st-chip" aria-pressed={state.gsu === 1709} onClick={() => onChangeState({ ...state, gsu: 1709 })}>榴弹炮</button>
              </div>
            </div>
          )}

          <div className="st-field">
            <label className="st-label" htmlFor="fi-gsn">齐射炮数（门）</label>
            <input
              id="fi-gsn"
              type="text"
              inputMode="numeric"
              className="st-num-input num"
              value={gsnDraft.text}
              aria-invalid={gsnDraft.invalid || Boolean(fieldError('gsn')) ? 'true' : undefined}
              aria-describedby={fieldError('gsn') ? 'fi-gsn-err' : undefined}
              onChange={(e) => gsnDraft.onChange(e.target.value)}
              onBlur={gsnDraft.onBlur}
            />
            {fieldError('gsn') && <p id="fi-gsn-err" className="st-fi-field-err">{fieldError('gsn')}</p>}
          </div>

          {access.hasSe && (
            <label className="st-fi-check">
              <input id="fi-se" type="checkbox" checked={state.se} onChange={(e) => onChangeState({ ...state, se: e.target.checked })} />
              <span>攻城技师</span>
            </label>
          )}

          {access.hasArtillery && (
            <label className="st-fi-check">
              <input id="fi-gart" type="checkbox" checked={state.gart} onChange={(e) => onChangeState({ ...state, gart: e.target.checked })} />
              <span>火炮术 · 仅比较射程</span>
            </label>
          )}
        </>
      )}
    </aside>
  );
}
