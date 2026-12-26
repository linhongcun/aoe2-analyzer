/** 竞技场圣物专题左侧条件控制区（原子换文明、护送单位与数量、科技前置联动，issue 2644）。 */
import { useContext, useMemo, useState } from 'react';
import type { Core } from '../../../data';
import { StrategyDraftContext } from '../strategyDraftContext';
import type { DistanceTier, MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  availableCarriersForCiv,
  availableEscortUnitsForCiv,
  availableRelicTechsForSide,
  basePoolForSize,
  type ArenaRelicsLedger,
  type ArenaRelicsState,
  type RelicAtheismOption,
  type RelicCarrierUnitId,
  type RelicDistSlot,
  type RelicEscortSpec,
  type RelicMetricMode,
} from '../../../domain/strategyArenaRelics';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';

export interface StrategyRelicControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly ledger: ArenaRelicsLedger | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly opp: string;
  readonly age: StrategyAge;
  readonly state: ArenaRelicsState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; opp?: string; age?: StrategyAge }) => void;
  readonly onChangeState: (next: ArenaRelicsState) => void;
}

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近圣物', median: '中位圣物', farthest: '最远圣物' };
const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: 'P10', typical: 'P50', max: 'P90' };
const CARRIER_LABEL: Readonly<Record<RelicCarrierUnitId, string>> = { 125: '僧侣', 775: '传教士', 1811: '牧师战士' };
const ATHEISM_LABELS: readonly [RelicAtheismOption, string][] = [
  ['none', '未生效'],
  ['one', '已生效（敌方匈奴）'],
  ['unknown', '状态未知'],
  ['changing', '期间变化'],
];

function toggleWithPrereqs(core: Core, cur: readonly number[], id: number, allowedIds: ReadonlySet<number>): number[] {
  const next = new Set(cur);
  if (next.has(id)) {
    next.delete(id);
    // 取消前置时联动清除依赖它的科技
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

function EscortSelector({
  idPrefix,
  label,
  value,
  options,
  hasError,
  onChange,
}: {
  readonly idPrefix: string;
  readonly label: string;
  readonly value: RelicEscortSpec | null;
  readonly options: readonly { id: number; zh: string }[];
  readonly hasError: boolean;
  readonly onChange: (next: RelicEscortSpec | null) => void;
}) {
  return (
    <div className="st-field">
      <span className="st-label">{label}</span>
      <div className="st-chip-wrap" role="group" aria-label={label}>
        <button type="button" className="st-chip" aria-pressed={value === null} onClick={() => onChange(null)}>无护送</button>
        {options.map((u) => (
          <button
            key={u.id}
            type="button"
            className="st-chip"
            aria-pressed={value?.unitId === u.id}
            onClick={() => onChange({ unitId: u.id, qty: value?.unitId === u.id ? value.qty : 1 })}
          >
            {u.zh}
          </button>
        ))}
      </div>
      {value && (
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label={`减少${label}数量`} disabled={value.qty <= 1} onClick={() => onChange({ ...value, qty: Math.max(1, value.qty - 1) })}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id={idPrefix}
            type="number"
            className="st-num-input num"
            min={1}
            max={200}
            step={1}
            aria-label={`${label}数量`}
            aria-invalid={hasError ? 'true' : undefined}
            value={value.qty}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 1 && n <= 200) onChange({ ...value, qty: n });
            }}
          />
          <button type="button" className="st-step-btn" aria-label={`增加${label}数量`} disabled={value.qty >= 200} onClick={() => onChange({ ...value, qty: Math.min(200, value.qty + 1) })}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
      )}
    </div>
  );
}

export function StrategyRelicControls({
  core, trees, model, ledger, size, civ, opp, age, state, invalidFields, onChangeShared, onChangeState,
}: StrategyRelicControlsProps) {
  const [oppOpen, setOppOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const { resetSeq, reportDraftError } = useContext(StrategyDraftContext);
  // 编辑草稿态（issue 2644 R2 P2-2 / R3 P2）：保留空白/中间态，上报工作台暂停结果与分享，重置同步清除
  const [ownDraft, setOwnDraft] = useState<{ seq: number; base: number; text: string } | null>(null);
  const [minDraft, setMinDraft] = useState<{ seq: number; base: number; text: string } | null>(null);

  const pool = basePoolForSize(size, model);
  const activeOwnDraft = ownDraft && ownDraft.seq === resetSeq && ownDraft.base === state.own ? ownDraft : null;
  const activeMinDraft = minDraft && minDraft.seq === resetSeq && minDraft.base === state.minutes ? minDraft : null;
  const ownText = activeOwnDraft ? activeOwnDraft.text : String(state.own);
  const minText = activeMinDraft ? activeMinDraft.text : String(state.minutes);
  const ownDraftInvalid = activeOwnDraft !== null && (!/^\d+$/.test(activeOwnDraft.text.trim()) || Number(activeOwnDraft.text) < 0 || Number(activeOwnDraft.text) > pool);
  const minDraftInvalid = activeMinDraft !== null && (!/^\d+(?:\.\d+)?$/.test(activeMinDraft.text.trim()) || !Number.isFinite(Number(activeMinDraft.text)) || Number(activeMinDraft.text) < 0 || Number(activeMinDraft.text) > 1_000_000);
  const selfArm = civ === 'Armenians', oppArm = opp === 'Armenians';
  const isArmMirror = selfArm && oppArm;
  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';

  const hasGtra = civ === 'Hindustanis' && (state.gtra || state.ta.includes(506));
  const hasGtrb = opp === 'Hindustanis' && (state.gtrb || state.tb.includes(506));
  const toggleGtr = (side: 'self' | 'opp') => {
    if (side === 'self') {
      const next = !hasGtra;
      const ta = next ? [...new Set([...state.ta, 506])].sort((a, b) => a - b) : state.ta.filter((id) => id !== 506);
      onChangeState({ ...state, gtra: next, ta });
    } else {
      const next = !hasGtrb;
      const tb = next ? [...new Set([...state.tb, 506])].sort((a, b) => a - b) : state.tb.filter((id) => id !== 506);
      onChangeState({ ...state, gtrb: next, tb });
    }
  };

  const selfTechs = useMemo(() => availableRelicTechsForSide(core, trees, civ, age, state.cua), [core, trees, civ, age, state.cua]);
  const oppTechs = useMemo(() => availableRelicTechsForSide(core, trees, opp, age, state.cub), [core, trees, opp, age, state.cub]);
  const selfTechSet = useMemo(() => new Set(selfTechs.map((t) => t.id)), [selfTechs]);
  const oppTechSet = useMemo(() => new Set(oppTechs.map((t) => t.id)), [oppTechs]);
  const selfEscorts = useMemo(() => availableEscortUnitsForCiv(core, trees, civ, age), [core, trees, civ, age]);
  const oppEscorts = useMemo(() => availableEscortUnitsForCiv(core, trees, opp, age), [core, trees, opp, age]);

  const hasFieldErr = (param: string) => invalidFields.some((f) => f.param === param);

  return (
    <aside className="st-card st-controls" aria-label="争夺条件">
      <h2>争夺条件</h2>

      <div className="st-field-pair">
        <div className="st-field">
          <span className="st-label">己方文明</span>
          <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(nextCiv) => onChangeShared({ civ: nextCiv })} />
        </div>
        <div className="st-field">
          <span className="st-label">对手文明</span>
          <CivPicker id="strategy-civ-opp" label="对手文明" value={opp} onChange={(nextOpp) => onChangeShared({ opp: nextOpp })} />
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">时代</span>
        <AgePicker id="strategy-age" label="时代" variant="inline" value={String(age)} options={buildAgeOptions([3, 4])} onChange={(v) => onChangeShared({ age: Number(v) as StrategyAge })} />
      </div>

      <div className="st-field">
        <span className="st-label">己方载体</span>
        <div className="st-seg-row" role="group" aria-label="己方载体">
          {availableCarriersForCiv(civ).map((uid) => (
            <button key={uid} type="button" className="st-chip" aria-pressed={state.cua === uid} onClick={() => onChangeState({ ...state, cua: uid, ta: [] })}>
              {CARRIER_LABEL[uid]}
            </button>
          ))}
        </div>
        {ledger && (
          <p className="st-muted-xs">
            空手 / 携带：<span className="num nw">{fmt2(ledger.self.emptySpeed)} / {fmt2(ledger.self.carryingSpeed)} 格/秒</span>
            {state.cua === 775 && ' · 携带比普通僧侣快 28.6%。'}
            {state.cua === 1811 && ' · 携带时不能攻击或治疗。'}
          </p>
        )}
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="relic-own">墙外分配（己方 : 对手）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少己方墙外圣物" disabled={state.own <= 0} onClick={() => { setOwnDraft(null); reportDraftError('own-draft', null); onChangeState({ ...state, own: Math.max(0, state.own - 1) }); }}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="relic-own"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={ownText}
            aria-invalid={hasFieldErr('own') || ownDraftInvalid ? 'true' : undefined}
            onChange={(e) => {
              const raw = e.target.value;
              if (/^\d+$/.test(raw.trim())) {
                const n = Number(raw.trim());
                if (Number.isInteger(n) && n >= 0 && n <= pool) {
                  setOwnDraft(null);
                  reportDraftError('own-draft', null);
                  onChangeState({ ...state, own: n });
                  return;
                }
              }
              setOwnDraft({ seq: resetSeq, base: state.own, text: raw });
              reportDraftError('own-draft', { param: 'own', fieldId: 'relic-own', label: '墙外分配', reason: `请输入 0–${pool} 件的整数。` });
            }}
          />
          <button type="button" className="st-step-btn" aria-label="增加己方墙外圣物" disabled={state.own >= pool} onClick={() => { setOwnDraft(null); reportDraftError('own-draft', null); onChangeState({ ...state, own: Math.min(pool, state.own + 1) }); }}>
            <Icon name="plus" className="ic" />
          </button>
          <span className="st-muted-xs num nw">对手 {Math.max(0, pool - state.own)} 件</span>
        </div>
        {ownDraftInvalid && (
          <p className="st-note-warn" role="alert">请输入 0–{pool} 件的整数，未提交当前草稿。</p>
        )}
        {size === '1v1' && (
          <div className="st-seg-row" role="group" aria-label="墙外分配快捷档">
            {([[3, '3:2'], [4, '4:1'], [5, '5:0']] as const).map(([val, lbl]) => (
              <button key={lbl} type="button" className="st-chip" aria-pressed={state.own === val && !ownDraftInvalid} onClick={() => { setOwnDraft(null); reportDraftError('own-draft', null); onChangeState({ ...state, own: val }); }}>
                <span className="num nw">{lbl}</span>
              </button>
            ))}
          </div>
        )}
        {(selfArm || oppArm) && !isArmMirror && (
          <p className="st-note-info">亚美尼亚首座强化教堂赠送 1 件，计入{selfArm ? '己方' : '对手'}，无需外出争夺。</p>
        )}
        {isArmMirror && (
          <div className="st-mirror-box" role="group" aria-label="亚美尼亚镜像赠送圣物归属">
            <p className="st-note-warn">双方都有首座教堂。本模型只计 1 件额外圣物，请选择归属。</p>
            <div className="st-seg-row">
              <button type="button" className="st-chip" aria-pressed={state.gift === 'self'} onClick={() => onChangeState({ ...state, gift: 'self' })}>计入己方</button>
              <button type="button" className="st-chip" aria-pressed={state.gift === 'opp'} onClick={() => onChangeState({ ...state, gift: 'opp' })}>计入对手</button>
            </div>
          </div>
        )}
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="relic-minutes">全部交存后持有时间（分钟）</label>
        <div className="st-stepper-row">
          <button type="button" className="st-step-btn" aria-label="减少持有时间" disabled={state.minutes <= 0} onClick={() => { setMinDraft(null); reportDraftError('min-draft', null); onChangeState({ ...state, minutes: Math.max(0, state.minutes - 1) }); }}>
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="relic-minutes"
            type="text"
            inputMode="decimal"
            className="st-num-input num"
            value={minText}
            aria-invalid={hasFieldErr('min') || minDraftInvalid ? 'true' : undefined}
            onChange={(e) => {
              const raw = e.target.value;
              const trimmed = raw.trim();
              if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
                const n = Number(trimmed);
                if (Number.isFinite(n) && n >= 0 && n <= 1_000_000) {
                  setMinDraft(null);
                  reportDraftError('min-draft', null);
                  onChangeState({ ...state, minutes: n });
                  return;
                }
              }
              setMinDraft({ seq: resetSeq, base: state.minutes, text: raw });
              reportDraftError('min-draft', { param: 'min', fieldId: 'relic-minutes', label: '持有时间', reason: '请输入 0–1,000,000 分钟，未将空白提交为 0。' });
            }}
          />
          <button type="button" className="st-step-btn" aria-label="增加持有时间" onClick={() => { setMinDraft(null); reportDraftError('min-draft', null); onChangeState({ ...state, minutes: Math.min(1_000_000, state.minutes + 1) }); }}>
            <Icon name="plus" className="ic" />
          </button>
        </div>
        {minDraftInvalid && (
          <p className="st-note-warn" role="alert">请输入 0–1,000,000 分钟，未将空白提交为 0。</p>
        )}
        <div className="st-seg-row" role="group" aria-label="持有时间快捷档">
          {[10, 20, 30, 40].map((m) => (
            <button key={m} type="button" className="st-chip" aria-pressed={state.minutes === m && !minDraftInvalid} onClick={() => { setMinDraft(null); reportDraftError('min-draft', null); onChangeState({ ...state, minutes: m }); }}>
              <span className="num nw">{m} 分</span>
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">己方出发人数</span>
        <div className="st-seg-row" role="group" aria-label="己方出发人数">
          {([1, 2] as const).map((n) => (
            <button key={n} type="button" className="st-chip" aria-pressed={state.ca === n} onClick={() => onChangeState({ ...state, ca: n })}>
              <span className="num nw">{n} 名载体</span>
            </button>
          ))}
        </div>
      </div>

      <button type="button" className="st-disclosure-btn" aria-expanded={detailOpen} onClick={() => setDetailOpen((v) => !v)}>
        <span>路程、科技与护送</span>
        <Icon name={detailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>
      {detailOpen && (
        <div className="st-disclosure-body">
          {size === '1v1' && (
            <div className="st-field">
              <span className="st-label">距离口径</span>
              <div className="st-seg-row">
                {([['straight', '直线下界'], ['walk', '可通行']] as const).map(([v, lbl]) => (
                  <button key={v} type="button" className="st-chip" aria-pressed={metric === v} onClick={() => onChangeState({ ...state, metric: v })}>{lbl}</button>
                ))}
              </div>
            </div>
          )}
          <div className="st-field">
            <span className="st-label">目标圣物档位</span>
            <div className="st-seg-row">
              {(['nearest', 'median', 'farthest'] as const).map((d) => (
                <button key={d} type="button" className="st-chip" aria-pressed={state.dist === d} onClick={() => onChangeState({ ...state, dist: d })}>{DIST_LABEL[d]}</button>
              ))}
            </div>
            <div className="st-seg-row">
              {(['min', 'typical', 'max'] as const).map((t) => (
                <button key={t} type="button" className="st-chip" aria-pressed={state.tier === t} onClick={() => onChangeState({ ...state, tier: t })}>{TIER_LABEL[t]}</button>
              ))}
            </div>
          </div>
          <div className="st-field">
            <span className="st-label">己方科技</span>
            <div className="st-chip-wrap">
              {selfTechs.map((t) => (
                <button key={t.id} type="button" className="st-chip" aria-pressed={state.ta.includes(t.id)} onClick={() => onChangeState({ ...state, ta: toggleWithPrereqs(core, state.ta, t.id, selfTechSet) })}>{t.zh}</button>
              ))}
            </div>
          </div>
          <EscortSelector
            idPrefix="relic-escort-self"
            label="己方护送"
            value={state.ea}
            options={selfEscorts}
            hasError={hasFieldErr('ea')}
            onChange={(ea) => onChangeState({ ...state, ea })}
          />
          {civ === 'Hindustanis' && (
            <button type="button" className="st-chip" aria-pressed={hasGtra} onClick={() => toggleGtr('self')}>
              大干道（己方圣物金 +10%，250 食 / 200 木）
            </button>
          )}
          {opp === 'Huns' && age >= 4 && (
            <div className="st-field">
              <span className="st-label">对手匈奴无神论状态（作用于己方）</span>
              <div className="st-chip-wrap">
                {ATHEISM_LABELS.map(([val, lbl]) => (
                  <button key={val} type="button" className="st-chip" aria-pressed={state.atha === val} onClick={() => onChangeState({ ...state, atha: val })}>{lbl}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <button type="button" className="st-disclosure-btn" aria-expanded={oppOpen} onClick={() => setOppOpen((v) => !v)}>
        <span>调整对手条件</span>
        <Icon name={oppOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>
      {!oppOpen ? (
        <p className="st-muted-xs">对手使用{CARRIER_LABEL[state.cub]}，按 <span className="num nw">{state.cb} 人</span>、{state.tb.length ? `${state.tb.length} 项科技` : '无额外科技'}起算。</p>
      ) : (
        <div className="st-disclosure-body">
          <div className="st-seg-row">
            {availableCarriersForCiv(opp).map((uid) => (
              <button key={uid} type="button" className="st-chip" aria-pressed={state.cub === uid} onClick={() => onChangeState({ ...state, cub: uid, tb: [] })}>
                {CARRIER_LABEL[uid]}
              </button>
            ))}
          </div>
          <div className="st-seg-row">
            {([1, 2] as const).map((n) => (
              <button key={n} type="button" className="st-chip" aria-pressed={state.cb === n} onClick={() => onChangeState({ ...state, cb: n })}>
                对手 <span className="num nw">{n} 人</span>
              </button>
            ))}
          </div>
          <div className="st-chip-wrap">
            {oppTechs.map((t) => (
              <button key={t.id} type="button" className="st-chip" aria-pressed={state.tb.includes(t.id)} onClick={() => onChangeState({ ...state, tb: toggleWithPrereqs(core, state.tb, t.id, oppTechSet) })}>{t.zh}</button>
            ))}
          </div>
          <EscortSelector
            idPrefix="relic-escort-opp"
            label="对手护送"
            value={state.eb}
            options={oppEscorts}
            hasError={hasFieldErr('eb')}
            onChange={(eb) => onChangeState({ ...state, eb })}
          />
          {opp === 'Hindustanis' && (
            <button type="button" className="st-chip" aria-pressed={hasGtrb} onClick={() => toggleGtr('opp')}>
              大干道（对手圣物金 +10%，250 食 / 200 木）
            </button>
          )}
          {civ === 'Huns' && age >= 4 && (
            <div className="st-field">
              <span className="st-label">己方匈奴无神论状态（作用于对手）</span>
              <div className="st-chip-wrap">
                {ATHEISM_LABELS.map(([val, lbl]) => (
                  <button key={val} type="button" className="st-chip" aria-pressed={state.athb === val} onClick={() => onChangeState({ ...state, athb: val })}>{lbl}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
