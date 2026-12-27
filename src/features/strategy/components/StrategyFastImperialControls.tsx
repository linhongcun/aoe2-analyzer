/** 竞技场直帝专题左侧纯自身推演条件控制区（issue 2661，单文明模式）。 */
import { useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { MapMatchSize } from '../../../domain/mapModelTypes';
import {
  FAST_IMPERIAL_TARGETS,
  type FastImperialAccess,
  type FastImperialConflictFlag,
  type FastImperialDistTier,
  type FastImperialState,
} from '../../../domain/strategyArenaFastImperial';
import {
  patchFastImperialQuery,
  type FastImperialEditableKey,
} from '../../../domain/strategyArenaFastImperialCodec';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { useStrategyNumericDraft } from '../strategyNumericDraft';

export interface StrategyFastImperialControlsProps {
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly state: FastImperialState;
  readonly access: FastImperialAccess;
  readonly conflicts: readonly FastImperialConflictFlag[];
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string }) => void;
}

const TIER_OPTIONS: readonly (readonly [FastImperialDistTier, string])[] = [
  ['p10', '近 · P10'],
  ['p50', '典型 · P50'],
  ['p90', '远 · P90'],
];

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
  size,
  civ,
  state,
  access,
  conflicts,
  invalidFields,
  onChangeShared,
}: StrategyFastImperialControlsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const fieldError = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const rawInvalidDisplay = (param: string) =>
    fieldError(param) && searchParams.getAll(param).length === 1 ? searchParams.get(param) : null;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const civErr = fieldError('civ');
  const preErr = fieldError('pre');

  // 单项冲突修复与普通编辑均仅修改目标 URL 键，完整保留其余未修复的原始非法或退役参数。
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

  return (
    <aside className="st-card st-controls" aria-label="推演条件">
      <h2>推演条件</h2>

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

      <div className="st-field">
        <label className="st-label" htmlFor="strategy-civ-self">直帝文明</label>
        <CivPicker
          id="strategy-civ-self"
          label="直帝文明"
          value={civ}
          invalid={Boolean(civErr)}
          onChange={(nextCiv) => onChangeShared({ civ: nextCiv })}
        />
        {civErr && <p className="st-fi-field-err">{civErr}</p>}
        <p className="st-muted-xs">固定帝王时代。计入本方单挑生效的团队加成。</p>
      </div>

      <div className="st-field-pair">
        <FiNumField
          draftKey="fi-aimp" param="aimp" fieldId="fi-aimp" label="抵帝时刻（分）"
          value={state.aimp} rawDisplayValue={rawInvalidDisplay('aimp')} min={18} max={24} error={fieldError('aimp')}
          onCommit={(next) => commitField('aimp', next)}
        />
        <FiNumField
          draftKey="fi-post" param="post" fieldId="fi-post" label="抵帝后观察（分）"
          value={state.post} rawDisplayValue={rawInvalidDisplay('post')} min={0} max={10} error={fieldError('post')}
          onCommit={(next) => commitField('post', next)}
        />
      </div>

      {!access.hasHc && !access.hasBbc ? (
        <p className="st-note-info">{selfZh}是非火药直帝变体，无火枪手和手推炮。</p>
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
          <span className="st-label">团战位置</span>
          <div id="fi-drole" tabIndex={-1} className="st-seg-row" role="group" aria-label="团战位置">
            <button type="button" className="st-chip" aria-pressed={state.drole === 'flank'} onClick={() => commitField('drole', 'flank')}>边家</button>
            <button type="button" className="st-chip" aria-pressed={state.drole === 'pocket'} onClick={() => commitField('drole', 'pocket')}>内家</button>
          </div>
          {fieldError('drole') && <p className="st-fi-field-err">{fieldError('drole')}</p>}
        </div>
      )}

      {access.hasBbc && (
        <>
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
