/** 竞技场直帝专题左侧攻守条件控制区（issue 2659，复用 CivPicker 与按键增量 URL 写入的随节点挂载字符串草稿输入）。 */
import { useSearchParams } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import {
  FAST_IMPERIAL_TARGETS,
  type FastImperialAccess,
  type FastImperialConflictFlag,
  type FastImperialDistTier,
  type FastImperialDtcs,
  type FastImperialState,
} from '../../../domain/strategyArenaFastImperial';
import {
  patchFastImperialCiv,
  patchFastImperialQuery,
  type FastImperialEditableKey,
} from '../../../domain/strategyArenaFastImperialCodec';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { useStrategyNumericDraft } from '../strategyNumericDraft';

export interface StrategyFastImperialControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly state: FastImperialState;
  readonly access: FastImperialAccess;
  readonly conflicts: readonly FastImperialConflictFlag[];
  readonly invalidFields: readonly StrategyInvalidField[];
}

const TIER_OPTIONS: readonly (readonly [FastImperialDistTier, string])[] = [
  ['p10', '近 · P10'],
  ['p50', '典型 · P50'],
  ['p90', '远 · P90'],
];

const DTCS_OPTIONS: readonly FastImperialDtcs[] = [2, 3, 4];

/** 独立挂载的数字草稿字段：隐藏卸载即自动清本字段错误与监听，重挂即重新绑定实际 DOM input。 */
function FiNumField({
  draftKey,
  param,
  fieldId,
  label,
  value,
  rawDisplayValue,
  min,
  max,
  integer = false,
  error,
  onCommit,
}: {
  readonly draftKey: string;
  readonly param: string;
  readonly fieldId: string;
  readonly label: string;
  readonly value: number;
  readonly rawDisplayValue: string | null;
  readonly min: number;
  readonly max: number;
  readonly integer?: boolean;
  readonly error: string | null;
  readonly onCommit: (next: number) => void;
}) {
  const draft = useStrategyNumericDraft({
    key: draftKey,
    param,
    fieldId,
    label,
    value,
    displayValue: rawDisplayValue,
    min,
    max,
    integer,
    maxDecimals: 2,
    onCommit,
  });
  const errId = `${fieldId}-err`;
  return (
    <div className="st-field">
      <label className="st-label" htmlFor={fieldId}>{label}</label>
      <input
        id={fieldId}
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        className="st-num-input num"
        value={draft.text}
        aria-invalid={draft.invalid || Boolean(error) ? 'true' : undefined}
        aria-describedby={error ? errId : undefined}
        onChange={(e) => draft.onChange(e.target.value)}
        onBlur={draft.onBlur}
      />
      {error && <p id={errId} className="st-fi-field-err">{error}</p>}
    </div>
  );
}

export function StrategyFastImperialControls({
  core,
  trees,
  size,
  civ,
  opp,
  state,
  access,
  conflicts,
  invalidFields,
}: StrategyFastImperialControlsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const fieldError = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const rawInvalidDisplay = (param: string) =>
    fieldError(param) && searchParams.getAll(param).length === 1 ? searchParams.get(param) : null;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const preErr = fieldError('pre');

  // 单项冲突修复与普通编辑均仅修改目标 URL 键，完整保留其余未修复的原始非法参数与告警。
  const resolveConflict = (param: FastImperialConflictFlag['param']) => {
    setSearchParams((prev) => {
      const nextSp = new URLSearchParams(prev);
      nextSp.delete(param);
      return nextSp;
    }, { replace: true });
  };

  const commitField = <K extends FastImperialEditableKey>(key: K, value: FastImperialState[K]) => {
    const nextState: FastImperialState = { ...state, [key]: value };
    setSearchParams((prev) => patchFastImperialQuery(prev, nextState, [key], size, civ), { replace: true });
  };

  const commitCivOrOpp = (patch: { civ?: string; opp?: string }) => {
    const nextCiv = patch.civ ?? civ;
    const nextOpp = patch.opp ?? opp;
    setSearchParams(
      (prev) => patchFastImperialCiv(prev, nextCiv, nextOpp, core, trees, patch.civ !== undefined),
      { replace: true },
    );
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
          <CivPicker id="strategy-civ-self" label="攻方文明" value={civ} onChange={(nextCiv) => commitCivOrOpp({ civ: nextCiv })} />
        </div>
        <div className="st-field">
          <span className="st-label">守方 · 发展</span>
          <CivPicker id="strategy-civ-opp" label="守方文明" value={opp} onChange={(nextOpp) => commitCivOrOpp({ opp: nextOpp })} />
        </div>
      </div>

      <p className="st-muted-xs">攻方视角固定为帝王时代直帝；守方时代按时间节点判定。</p>

      <div className="st-field-pair">
        <FiNumField
          draftKey="fi-aimp" param="aimp" fieldId="fi-aimp" label="攻方抵帝（分）"
          value={state.aimp} rawDisplayValue={rawInvalidDisplay('aimp')} min={18} max={24} error={fieldError('aimp')}
          onCommit={(next) => commitField('aimp', next)}
        />
        <FiNumField
          draftKey="fi-dimp" param="dimp" fieldId="fi-dimp" label="守方抵帝（分）"
          value={state.dimp} rawDisplayValue={rawInvalidDisplay('dimp')} min={22} max={35} error={fieldError('dimp')}
          onCommit={(next) => commitField('dimp', next)}
        />
      </div>

      <div className="st-field">
        <span className="st-label">守方城镇中心</span>
        <div id="fi-dtcs" tabIndex={-1} className="st-seg-row" role="group" aria-label="守方城镇中心">
          {DTCS_OPTIONS.map((tc) => (
            <button
              key={tc}
              type="button"
              className="st-chip"
              aria-pressed={state.dtcs === tc}
              onClick={() => commitField('dtcs', tc)}
            >
              <span className="num nw">{tc} 座</span>
            </button>
          ))}
        </div>
        {fieldError('dtcs') && <p className="st-fi-field-err">{fieldError('dtcs')}</p>}
      </div>

      <FiNumField
        draftKey="fi-post" param="post" fieldId="fi-post" label="抵帝后观察（分）"
        value={state.post} rawDisplayValue={rawInvalidDisplay('post')} min={0} max={10} error={fieldError('post')}
        onCommit={(next) => commitField('post', next)}
      />

      {!access.hasHc && !access.hasBbc ? (
        <p className="st-note-warn">{selfZh}无法训练火枪手和手推炮。可核对巨型投石机或强弩兵等其他路线。</p>
      ) : (
        <div className="st-field-pair">
          {access.hasHc && (
            <FiNumField
              draftKey="fi-ar" param="ar" fieldId="fi-ar" label="靶场（座）"
              value={state.ar} rawDisplayValue={rawInvalidDisplay('ar')} min={1} max={4} integer error={fieldError('ar')}
              onCommit={(next) => commitField('ar', next)}
            />
          )}
          {access.hasBbc && (
            <FiNumField
              draftKey="fi-sw" param="sw" fieldId="fi-sw" label="攻城厂（座）"
              value={state.sw} rawDisplayValue={rawInvalidDisplay('sw')} min={1} max={2} integer error={fieldError('sw')}
              onCommit={(next) => commitField('sw', next)}
            />
          )}
        </div>
      )}

      {civ === 'Bohemians' && access.hasHc && (
        <div className="st-field">
          <label className="st-fi-check">
            <input
              id="fi-pre"
              type="checkbox"
              checked={preErr ? false : state.pre}
              aria-invalid={preErr ? 'true' : undefined}
              onChange={(e) => commitField('pre', preErr ? true : e.target.checked)}
            />
            <span>升帝途中预攒火枪手</span>
          </label>
          {preErr && <p className="st-fi-field-err">{preErr}</p>}
        </div>
      )}

      {(size === '3v3' || size === '4v4') && (
        <div className="st-field">
          <span className="st-label">攻方位置</span>
          <div id="fi-drole" tabIndex={-1} className="st-seg-row" role="group" aria-label="攻方位置">
            <button type="button" className="st-chip" aria-pressed={state.drole === 'flank'} onClick={() => commitField('drole', 'flank')}>边家</button>
            <button type="button" className="st-chip" aria-pressed={state.drole === 'pocket'} onClick={() => commitField('drole', 'pocket')}>内家</button>
          </div>
          {fieldError('drole') && <p className="st-fi-field-err">{fieldError('drole')}</p>}
        </div>
      )}

      <div className="st-field">
        <span className="st-label">推进距离</span>
        <div id="fi-dtier" tabIndex={-1} className="st-seg-row" role="group" aria-label="推进距离">
          {TIER_OPTIONS.map(([val, label]) => (
            <button key={val} type="button" className="st-chip" aria-pressed={state.dtier === val} onClick={() => commitField('dtier', val)}>
              <span className="nw">{label}</span>
            </button>
          ))}
        </div>
        {fieldError('dtier') && <p className="st-fi-field-err">{fieldError('dtier')}</p>}
      </div>

      {access.hasBbc && (
        <>
          <div className="st-field">
            <span className="st-label">拆除目标</span>
            <div id="fi-gtgt" tabIndex={-1} className="st-chip-wrap" role="group" aria-label="拆除目标">
              {FAST_IMPERIAL_TARGETS.map((t) => (
                <button key={t.id} type="button" className="st-chip" aria-pressed={state.gtgt === t.id} onClick={() => commitField('gtgt', t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
            {fieldError('gtgt') && <p className="st-fi-field-err">{fieldError('gtgt')}</p>}
          </div>

          {access.hasBombard && (
            <div className="st-field">
              <span className="st-label">齐射炮型</span>
              <div id="fi-gsu" tabIndex={-1} className="st-seg-row" role="group" aria-label="齐射炮型">
                <button type="button" className="st-chip" aria-pressed={state.gsu === 36} onClick={() => commitField('gsu', 36)}>手推炮</button>
                <button type="button" className="st-chip" aria-pressed={state.gsu === 1709} onClick={() => commitField('gsu', 1709)}>榴弹炮</button>
              </div>
              {fieldError('gsu') && <p className="st-fi-field-err">{fieldError('gsu')}</p>}
            </div>
          )}

          <FiNumField
            draftKey="fi-gsn" param="gsn" fieldId="fi-gsn" label="齐射炮数（门）"
            value={state.gsn} rawDisplayValue={rawInvalidDisplay('gsn')} min={1} max={4} integer error={fieldError('gsn')}
            onCommit={(next) => commitField('gsn', next)}
          />

          {access.hasSe && (
            <label className="st-fi-check">
              <input id="fi-se" type="checkbox" checked={state.se} onChange={(e) => commitField('se', e.target.checked)} />
              <span>攻城技师</span>
            </label>
          )}

          {access.hasArtillery && (
            <label className="st-fi-check">
              <input id="fi-gart" type="checkbox" checked={state.gart} onChange={(e) => commitField('gart', e.target.checked)} />
              <span>火炮术 · 仅比较射程</span>
            </label>
          )}
        </>
      )}
    </aside>
  );
}
