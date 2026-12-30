/** 竞技场圣物高级条件区（路程、科技、护送与隐藏错误分支单键修复，issue 2681）。 */
import { type Core } from '../../../data';
import type { DistanceTier, MapMatchSize } from '../../../domain/mapModelTypes';
import type {
  ArenaRelicsState,
  RELIC_OWN_QUERY_KEYS,
  RelicDistSlot,
  RelicEscortSpec,
  RelicMetricMode,
} from '../../../domain/strategyArenaRelics';
import type { StrategyAge } from '../../../domain/strategyRoute';
import { Icon } from '../../../shared/ui/Icon';
import { useStrategyNumericDraft } from '../strategyNumericDraft';

const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近', median: '中位', farthest: '最远' };
const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: '偏近 P10', typical: '典型 P50', max: '偏远 P90' };

function toggleWithPrereqs(core: Core, cur: readonly number[], id: number, allowedIds: ReadonlySet<number>): number[] {
  const next = new Set(cur);
  if (next.has(id)) {
    next.delete(id);
    let changed = true;
    while (changed) {
      changed = false;
      for (const tid of [...next]) {
        const pre = core.techById[tid]?.pre;
        if (pre && !next.has(pre) && allowedIds.has(pre)) {
          next.delete(tid);
          changed = true;
        }
      }
    }
  } else {
    next.add(id);
    let pre = core.techById[id]?.pre;
    while (pre && allowedIds.has(pre) && !next.has(pre)) {
      next.add(pre);
      pre = core.techById[pre]?.pre;
    }
  }
  return [...next].sort((a, b) => a - b);
}

function EscortQtyField({
  unitId,
  qty,
  externalErr,
  onCommit,
}: {
  readonly unitId: number;
  readonly qty: number;
  readonly externalErr: string | null;
  readonly onCommit: (nextQty: number) => void;
}) {
  const draft = useStrategyNumericDraft({
    key: 'relic-escort-qty',
    param: 'e',
    fieldId: 'relic-escort-qty',
    label: '护送数量',
    value: qty,
    min: 1,
    max: 200,
    integer: true,
    onCommit,
  });
  const errId = draft.invalid || externalErr ? 'relic-escort-qty-err' : undefined;
  return (
    <div className="st-field">
      <div className="st-stepper-row">
        <button
          type="button"
          className="st-step-btn"
          aria-label="减少护送数量"
          disabled={qty <= 1}
          onClick={() => {
            draft.clear();
            onCommit(Math.max(1, qty - 1));
          }}
        >
          <Icon name="minus" className="ic" />
        </button>
        <input
          id="relic-escort-qty"
          type="text"
          inputMode="numeric"
          className="st-num-input num"
          aria-label={`护送数量（单位 ${unitId}）`}
          aria-invalid={draft.invalid || Boolean(externalErr) ? 'true' : undefined}
          aria-describedby={errId}
          value={draft.text}
          onChange={(e) => draft.onChange(e.target.value)}
          onBlur={draft.onBlur}
        />
        <button
          type="button"
          className="st-step-btn"
          aria-label="增加护送数量"
          disabled={qty >= 200}
          onClick={() => {
            draft.clear();
            onCommit(Math.min(200, qty + 1));
          }}
        >
          <Icon name="plus" className="ic" />
        </button>
      </div>
      {(draft.invalid || externalErr) && (
        <p id="relic-escort-qty-err" className="st-relic-field-err">
          {externalErr ?? '护送数量须为 1–200 的整数。'}
        </p>
      )}
    </div>
  );
}

export interface StrategyRelicAdvancedFieldsProps {
  readonly core: Core;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: ArenaRelicsState;
  readonly metric: RelicMetricMode;
  readonly hasGtr: boolean;
  readonly selfTechs: readonly { id: number; zh: string }[];
  readonly selfTechSet: ReadonlySet<number>;
  readonly selfEscorts: readonly { id: number; zh: string }[];
  readonly fieldErr: (param: string) => string | null;
  readonly onPatchKeys: (nextState: ArenaRelicsState, changedKeys: readonly (typeof RELIC_OWN_QUERY_KEYS)[number][]) => void;
  readonly onToggleGtr: () => void;
  readonly onRemoveParam: (param: string) => void;
}

export function StrategyRelicAdvancedFields({
  core,
  size,
  civ,
  age,
  state,
  metric,
  hasGtr,
  selfTechs,
  selfTechSet,
  selfEscorts,
  fieldErr,
  onPatchKeys,
  onToggleGtr,
  onRemoveParam,
}: StrategyRelicAdvancedFieldsProps) {
  const metricErr = fieldErr('metric');
  const distErr = fieldErr('dist');
  const tierErr = fieldErr('tier');
  const techErr = fieldErr('t');
  const escortErr = fieldErr('e');
  const gtrErr = fieldErr('gtr');
  const canUseGtr = civ === 'Hindustanis' && age >= 3;

  return (
    <div className="st-disclosure-body">
      {/* 距离口径：团战下收到非法 metric 参数时仍保留同 ID 单键修复按钮 */}
      {size === '1v1' ? (
        <div id="relic-metric-group" tabIndex={-1} className="st-field">
          <span className="st-label">距离口径</span>
          <div className="st-seg-row" role="group" aria-label="距离口径">
            {([['straight', '直线下界'], ['walk', '可通行']] as const).map(([v, lbl]) => (
              <button
                key={v}
                type="button"
                className="st-chip"
                aria-pressed={metric === v}
                onClick={() => onPatchKeys({ ...state, metric: v }, ['metric'])}
              >
                {lbl}
              </button>
            ))}
          </div>
          {metricErr && <p className="st-relic-field-err">{metricErr}</p>}
        </div>
      ) : metricErr ? (
        <div className="st-field st-relic-err-repair">
          <p className="st-relic-field-err">{metricErr}</p>
          <button
            id="relic-metric-group"
            type="button"
            className="st-btn st-btn-secondary"
            aria-invalid="true"
            onClick={() => {
              onRemoveParam('metric');
              window.requestAnimationFrame(() => document.getElementById('relic-dist-group')?.focus({ preventScroll: true }));
            }}
          >
            移除无效参数
          </button>
        </div>
      ) : null}

      <div className="st-field">
        <span className="st-label">目标距离</span>
        <div id="relic-dist-group" tabIndex={-1} className="st-seg-row" role="group" aria-label="目标距离">
          {(['nearest', 'median', 'farthest'] as const).map((d) => (
            <button
              key={d}
              type="button"
              className="st-chip"
              aria-pressed={state.dist === d}
              onClick={() => onPatchKeys({ ...state, dist: d }, ['dist'])}
            >
              {DIST_LABEL[d]}
            </button>
          ))}
        </div>
        {distErr && <p className="st-relic-field-err">{distErr}</p>}
      </div>

      <div className="st-field">
        <span className="st-label">样本档位</span>
        <div id="relic-tier-group" tabIndex={-1} className="st-seg-row" role="group" aria-label="样本档位">
          {(['min', 'typical', 'max'] as const).map((t) => (
            <button
              key={t}
              type="button"
              className="st-chip"
              aria-pressed={state.tier === t}
              onClick={() => onPatchKeys({ ...state, tier: t }, ['tier'])}
            >
              {TIER_LABEL[t]}
            </button>
          ))}
        </div>
        {tierErr && <p className="st-relic-field-err">{tierErr}</p>}
      </div>

      <div className="st-field">
        <span className="st-label">科技</span>
        <div id="relic-techs-group" tabIndex={-1} className="st-chip-wrap" role="group" aria-label="科技">
          {selfTechs.map((t) => (
            <button
              key={t.id}
              type="button"
              className="st-chip"
              aria-pressed={state.t.includes(t.id)}
              onClick={() => onPatchKeys({ ...state, t: toggleWithPrereqs(core, state.t, t.id, selfTechSet) }, ['t'])}
            >
              {t.zh}
            </button>
          ))}
        </div>
        {techErr && <p className="st-relic-field-err">{techErr}</p>}
      </div>

      <div id="relic-escort-group" tabIndex={-1} className="st-field st-relic-escort-group">
        <span className="st-label">护送单位</span>
        <div className="st-chip-wrap" role="group" aria-label="护送单位">
          <button
            type="button"
            className="st-chip"
            aria-pressed={state.e === null}
            onClick={() => onPatchKeys({ ...state, e: null }, ['e'])}
          >
            不护送
          </button>
          {selfEscorts.map((u) => (
            <button
              key={u.id}
              type="button"
              className="st-chip"
              aria-pressed={state.e?.unitId === u.id}
              onClick={() => {
                const nextEsc: RelicEscortSpec = { unitId: u.id, qty: state.e?.unitId === u.id ? state.e.qty : 1 };
                onPatchKeys({ ...state, e: nextEsc }, ['e']);
              }}
            >
              {u.zh}
            </button>
          ))}
        </div>
        {escortErr && !state.e && <p className="st-relic-field-err">{escortErr}</p>}
        {state.e && (
          <EscortQtyField
            key={state.e.unitId}
            unitId={state.e.unitId}
            qty={state.e.qty}
            externalErr={escortErr}
            onCommit={(qty) => onPatchKeys({ ...state, e: { unitId: state.e!.unitId, qty } }, ['e'])}
          />
        )}
      </div>

      {/* 大干道：非印度斯坦收到非法 gtr 参数时保留同 ID 单键修复按钮 */}
      {canUseGtr ? (
        <div className="st-field">
          <button
            id="relic-gtr-toggle"
            type="button"
            className="st-chip"
            aria-pressed={hasGtr}
            aria-invalid={gtrErr ? 'true' : undefined}
            onClick={onToggleGtr}
          >
            大干道（圣物金 +10%，<span className="num nw">250 食 / 200 木</span>）
          </button>
          {gtrErr && <p className="st-relic-field-err">{gtrErr}</p>}
        </div>
      ) : gtrErr ? (
        <div className="st-field st-relic-err-repair">
          <p className="st-relic-field-err">{gtrErr}</p>
          <button
            id="relic-gtr-toggle"
            type="button"
            className="st-btn st-btn-secondary"
            aria-invalid="true"
            onClick={() => {
              onRemoveParam('gtr');
              window.requestAnimationFrame(() => document.getElementById('relic-dist-group')?.focus({ preventScroll: true }));
            }}
          >
            移除无效参数
          </button>
        </div>
      ) : null}
    </div>
  );
}
