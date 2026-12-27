/** 竞技场圣物专题纯单方左侧条件控制区（接入 useStrategyNumericDraft 与 P1-1 规范化，issue 2665）。 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { DistanceTier, MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  availableCarriersForCiv,
  availableEscortUnitsForCiv,
  availableRelicTechsForSide,
  basePoolForSize,
  canonicalizeArenaRelicsInboundSp,
  formatPlainDecimal,
  patchArenaRelicsAge,
  patchArenaRelicsCarrier,
  patchArenaRelicsQuery,
  type ArenaRelicsLedger,
  type ArenaRelicsState,
  type RELIC_OWN_QUERY_KEYS,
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
import { StrategyDraftContext } from '../strategyDraftContext';
import { useStrategyNumericDraft } from '../strategyNumericDraft';
import '../strategy-arena-single.css';

export interface StrategyRelicControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly model: MapPhysicalModel | null;
  readonly ledger: ArenaRelicsLedger | null;
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: ArenaRelicsState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: { civ?: string; age?: StrategyAge }) => void;
}

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近圣物', median: '中位圣物', farthest: '最远圣物' };
const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: 'P10', typical: 'P50', max: 'P90' };
const CARRIER_LABEL: Readonly<Record<RelicCarrierUnitId, string>> = { 125: '僧侣', 775: '传教士', 1811: '牧师战士' };

function toggleWithPrereqs(core: Core, cur: readonly number[], id: number, allowedIds: ReadonlySet<number>): number[] {
  const next = new Set(cur);
  if (next.has(id)) {
    next.delete(id);
    let changed = true;
    while (changed) {
      changed = false;
      for (const tid of [...next]) {
        const pre = core.techById[tid]?.pre;
        if (pre && !next.has(pre) && allowedIds.has(pre)) { next.delete(tid); changed = true; }
      }
    }
  } else {
    next.add(id);
    let pre = core.techById[id]?.pre;
    while (pre && allowedIds.has(pre) && !next.has(pre)) { next.add(pre); pre = core.techById[pre]?.pre; }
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
          onClick={() => { draft.clear(); onCommit(Math.max(1, qty - 1)); }}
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
          onClick={() => { draft.clear(); onCommit(Math.min(200, qty + 1)); }}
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

export function StrategyRelicControls({
  core, trees, model, ledger, size, civ, age, state, invalidFields, onChangeShared,
}: StrategyRelicControlsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { scopeKey, resetSeq } = useContext(StrategyDraftContext);
  const [navSeq, setNavSeq] = useState(0);
  useEffect(() => {
    const onHash = () => setNavSeq((n) => n + 1);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const discKey = `${scopeKey}:${resetSeq}:${navSeq}`;
  const [downgradeNotice, setDowngradeNotice] = useState<{ scopeKey: string; text: string } | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<{ scopeKey: string; text: string } | null>(null);

  const pool = basePoolForSize(size, model);
  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';
  const hasAnyInvalid = invalidFields.length > 0;
  const fieldErr = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const hasFoldedErr = invalidFields.some((f) => ['metric', 'dist', 'tier', 't', 'e', 'gtr'].includes(f.param));
  const [disclosure, setDisclosure] = useState(() => ({ discKey, open: hasFoldedErr, seenErr: hasFoldedErr }));
  const scopedDisc = disclosure.discKey === discKey ? disclosure : { discKey, open: false, seenErr: false };
  const autoExpandDisc = hasFoldedErr && !scopedDisc.seenErr;
  if (scopedDisc !== disclosure || hasFoldedErr !== scopedDisc.seenErr) {
    setDisclosure({ discKey, open: autoExpandDisc ? true : scopedDisc.open, seenErr: hasFoldedErr });
  }
  const effectiveDetailOpen = autoExpandDisc || scopedDisc.open;

  // P1-1：仅在数据就绪且合并错误数为 0 时幂等规范化有效非规范入站（t=506 / t=506&gtr=1 / 团战 metric=straight）。
  const canon = useMemo(
    () => (ledger ? canonicalizeArenaRelicsInboundSp(searchParams, size, civ, age, hasAnyInvalid) : null),
    [ledger, searchParams, size, civ, age, hasAnyInvalid],
  );
  if (canon?.droppedMetricNotice && (!downgradeNotice || downgradeNotice.scopeKey !== scopeKey)) {
    setDowngradeNotice({ scopeKey, text: canon.droppedMetricNotice });
  }
  useEffect(() => {
    if (!canon) return;
    setSearchParams(canon.nextSp, { replace: true });
  }, [canon, setSearchParams]);

  const activeDowngradeText = downgradeNotice && downgradeNotice.scopeKey === scopeKey ? downgradeNotice.text : null;
  const activeCleanupText = cleanupNotice && cleanupNotice.scopeKey === scopeKey ? cleanupNotice.text : null;

  const patchKeys = useCallback((nextState: ArenaRelicsState, changedKeys: readonly (typeof RELIC_OWN_QUERY_KEYS)[number][]) => {
    const nextSp = patchArenaRelicsQuery(searchParams, nextState, changedKeys, size, model, civ);
    setSearchParams(nextSp, { replace: true });
  }, [searchParams, size, model, civ, setSearchParams]);

  const rawInvalidFor = (param: string): string | undefined => {
    if (!fieldErr(param)) return undefined;
    const vals = searchParams.getAll(param);
    return vals.length === 1 && vals[0] && vals[0].trim() !== '' ? vals[0] : undefined;
  };

  const ownDraft = useStrategyNumericDraft({
    key: 'relic-own',
    param: 'own',
    fieldId: 'relic-own',
    label: '墙外分配',
    value: state.own,
    displayValue: rawInvalidFor('own'),
    min: 0,
    max: pool,
    integer: true,
    onCommit: (own) => patchKeys({ ...state, own }, ['own']),
  });

  const minDraft = useStrategyNumericDraft({
    key: 'relic-minutes',
    param: 'min',
    fieldId: 'relic-minutes',
    label: '持有时间',
    value: state.minutes,
    displayValue: rawInvalidFor('min') ?? formatPlainDecimal(state.minutes),
    min: 0,
    max: 1_000_000,
    maxDecimals: 12,
    onCommit: (minutes) => patchKeys({ ...state, minutes }, ['min']),
  });

  const hasGtr = civ === 'Hindustanis' && age >= 3 && (state.gtr || state.t.includes(506));
  const toggleGtr = () => {
    const nextGtr = !hasGtr;
    const nextT = state.t.filter((id) => id !== 506);
    patchKeys({ ...state, gtr: nextGtr, t: nextT }, ['gtr', 't']);
  };

  const selfTechs = useMemo(() => availableRelicTechsForSide(core, trees, civ, age, state.cu), [core, trees, civ, age, state.cu]);
  const selfTechSet = useMemo(() => new Set(selfTechs.map((t) => t.id)), [selfTechs]);
  const selfEscorts = useMemo(
    () => availableEscortUnitsForCiv(core, trees, civ, age, state.e?.unitId),
    [core, trees, civ, age, state.e?.unitId],
  );

  const ownErr = fieldErr('own');
  const minErr = fieldErr('min');
  const escortErr = fieldErr('e');

  const ownPresets: readonly number[] = size === '1v1' ? [2, 3, 4, 5] : [];

  return (
    <aside className="st-card st-controls" aria-label="争夺条件">
      <h2>争夺条件</h2>

      {activeDowngradeText && (
        <p className="st-note-info" role="status">{activeDowngradeText}</p>
      )}
      {activeCleanupText && (
        <p className="st-note-info" role="status">{activeCleanupText}</p>
      )}

      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(nextCiv) => onChangeShared({ civ: nextCiv })} />
      </div>

      <div className="st-field">
        <span className="st-label">时代</span>
        <AgePicker
          id="strategy-age"
          label="时代"
          variant="inline"
          value={String(age)}
          options={buildAgeOptions([3, 4])}
          onChange={(v) => {
            const nextAge = Number(v) as StrategyAge;
            const { nextSp, removedLabels } = patchArenaRelicsAge(searchParams, nextAge, civ, core, trees, age);
            setCleanupNotice(removedLabels.length ? { scopeKey, text: `已同步清理不适用条件：${removedLabels.join('、')}。` } : null);
            setSearchParams(nextSp, { replace: true });
          }}
        />
      </div>

      <div className="st-field">
        <span className="st-label">己方载体</span>
        <div className="st-seg-row" role="group" aria-label="己方载体">
          {availableCarriersForCiv(civ).map((uid) => (
            <button
              key={uid}
              type="button"
              className="st-chip"
              aria-pressed={state.cu === uid}
              onClick={() => {
                const { nextSp, removedLabels, changed } = patchArenaRelicsCarrier(
                  searchParams, uid, size, model, civ, age, core, trees,
                );
                if (!changed) return;
                setCleanupNotice(removedLabels.length ? { scopeKey, text: `已同步清理不适用条件：${removedLabels.join('、')}。` } : null);
                setSearchParams(nextSp, { replace: true });
              }}
            >
              {CARRIER_LABEL[uid]}
            </button>
          ))}
        </div>
        {ledger && (
          <p className="st-muted-xs">
            空手 / 携带：<span className="num nw">{fmt2(ledger.self.emptySpeed)} / {fmt2(ledger.self.carryingSpeed)} 格/秒</span>
            {state.cu === 775 && ' · 携带比普通僧侣快 28.6%。'}
            {state.cu === 1811 && ' · 携带时不能攻击或治疗。'}
          </p>
        )}
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="relic-own">己方墙外圣物（件，0–<span className="num nw">{pool}</span>）</label>
        <div className="st-stepper-row">
          <button
            type="button"
            className="st-step-btn"
            aria-label="减少己方墙外圣物"
            disabled={state.own <= 0}
            onClick={() => { ownDraft.clear(); patchKeys({ ...state, own: Math.max(0, state.own - 1) }, ['own']); }}
          >
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="relic-own"
            type="text"
            inputMode="numeric"
            className="st-num-input num"
            value={ownDraft.text}
            aria-invalid={ownDraft.invalid || Boolean(ownErr) ? 'true' : undefined}
            aria-describedby={ownDraft.invalid || ownErr ? 'relic-own-err' : undefined}
            onChange={(e) => ownDraft.onChange(e.target.value)}
            onBlur={ownDraft.onBlur}
          />
          <button
            type="button"
            className="st-step-btn"
            aria-label="增加己方墙外圣物"
            disabled={state.own >= pool}
            onClick={() => { ownDraft.clear(); patchKeys({ ...state, own: Math.min(pool, state.own + 1) }, ['own']); }}
          >
            <Icon name="plus" className="ic" />
          </button>
          {size === '1v1' && (
            <span className="st-muted-xs num nw">余池 {Math.max(0, pool - state.own)} 件</span>
          )}
        </div>
        {(ownDraft.invalid || ownErr) && (
          <p id="relic-own-err" className="st-relic-field-err">{ownErr ?? `请输入 0–${pool} 件的整数。`}</p>
        )}
        {ownPresets.length > 0 && (
          <div className="st-relic-presets" role="group" aria-label="墙外分配快捷档">
            {ownPresets.map((val) => (
              <button
                key={val}
                type="button"
                className="st-chip"
                aria-pressed={state.own === val && !ownDraft.invalid}
                onClick={() => { ownDraft.clear(); patchKeys({ ...state, own: val }, ['own']); }}
              >
                <span className="num nw">{val} 件</span>
              </button>
            ))}
          </div>
        )}
        {civ === 'Armenians' && (
          <p className="st-note-info">亚美尼亚首座强化教堂免费赠送 1 件，自动计入总持有且不占墙外池。</p>
        )}
      </div>

      <div className="st-field">
        <label className="st-label" htmlFor="relic-minutes">全部交存后持有时间（分钟）</label>
        <div className="st-stepper-row">
          <button
            type="button"
            className="st-step-btn"
            aria-label="减少持有时间"
            disabled={state.minutes <= 0}
            onClick={() => { minDraft.clear(); patchKeys({ ...state, minutes: Math.max(0, state.minutes - 1) }, ['min']); }}
          >
            <Icon name="minus" className="ic" />
          </button>
          <input
            id="relic-minutes"
            type="text"
            inputMode="decimal"
            className="st-num-input num"
            value={minDraft.text}
            aria-invalid={minDraft.invalid || Boolean(minErr) ? 'true' : undefined}
            aria-describedby={minDraft.invalid || minErr ? 'relic-minutes-err' : undefined}
            onChange={(e) => minDraft.onChange(e.target.value)}
            onBlur={minDraft.onBlur}
          />
          <button
            type="button"
            className="st-step-btn"
            aria-label="增加持有时间"
            onClick={() => { minDraft.clear(); patchKeys({ ...state, minutes: Math.min(1_000_000, state.minutes + 1) }, ['min']); }}
          >
            <Icon name="plus" className="ic" />
          </button>
        </div>
        {(minDraft.invalid || minErr) && (
          <p id="relic-minutes-err" className="st-relic-field-err">{minErr ?? '请输入 0–1,000,000 分钟。'}</p>
        )}
        <div className="st-relic-presets" role="group" aria-label="持有时间快捷档">
          {[10, 20, 30, 40].map((m) => (
            <button
              key={m}
              type="button"
              className="st-chip"
              aria-pressed={state.minutes === m && !minDraft.invalid}
              onClick={() => { minDraft.clear(); patchKeys({ ...state, minutes: m }, ['min']); }}
            >
              <span className="num nw">{m} 分</span>
            </button>
          ))}
        </div>
      </div>

      <div className="st-field">
        <span className="st-label">己方出发人数</span>
        <div className="st-seg-row" role="group" aria-label="己方出发人数">
          {([1, 2] as const).map((n) => (
            <button
              key={n}
              type="button"
              className="st-chip"
              aria-pressed={state.c === n}
              onClick={() => patchKeys({ ...state, c: n }, ['c'])}
            >
              <span className="num nw">{n} 名载体</span>
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="st-disclosure-btn"
        aria-expanded={effectiveDetailOpen}
        onClick={() => setDisclosure({ discKey, open: !effectiveDetailOpen, seenErr: hasFoldedErr })}
      >
        <span>路程、科技与护送</span>
        <Icon name={effectiveDetailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>

      {effectiveDetailOpen && (
        <div className="st-disclosure-body">
          {size === '1v1' && (
            <div className="st-field">
              <span className="st-label">距离口径</span>
              <div className="st-seg-row">
                {([['straight', '直线下界'], ['walk', '可通行']] as const).map(([v, lbl]) => (
                  <button
                    key={v}
                    type="button"
                    className="st-chip"
                    aria-pressed={metric === v}
                    onClick={() => patchKeys({ ...state, metric: v }, ['metric'])}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="st-field">
            <span className="st-label">目标圣物档位</span>
            <div className="st-seg-row">
              {(['nearest', 'median', 'farthest'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  className="st-chip"
                  aria-pressed={state.dist === d}
                  onClick={() => patchKeys({ ...state, dist: d }, ['dist'])}
                >
                  {DIST_LABEL[d]}
                </button>
              ))}
            </div>
            <div className="st-seg-row">
              {(['min', 'typical', 'max'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className="st-chip"
                  aria-pressed={state.tier === t}
                  onClick={() => patchKeys({ ...state, tier: t }, ['tier'])}
                >
                  {TIER_LABEL[t]}
                </button>
              ))}
            </div>
          </div>

          <div className="st-field">
            <span className="st-label">己方科技</span>
            <div className="st-chip-wrap">
              {selfTechs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="st-chip"
                  aria-pressed={state.t.includes(t.id)}
                  onClick={() => patchKeys({ ...state, t: toggleWithPrereqs(core, state.t, t.id, selfTechSet) }, ['t'])}
                >
                  {t.zh}
                </button>
              ))}
            </div>
          </div>

          <div id="relic-escort-group" tabIndex={-1} className="st-field st-relic-escort-group">
            <span className="st-label">己方护送</span>
            <div className="st-chip-wrap" role="group" aria-label="己方护送">
              <button
                type="button"
                className="st-chip"
                aria-pressed={state.e === null}
                onClick={() => patchKeys({ ...state, e: null }, ['e'])}
              >
                无护送
              </button>
              {selfEscorts.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="st-chip"
                  aria-pressed={state.e?.unitId === u.id}
                  onClick={() => {
                    const nextEsc: RelicEscortSpec = { unitId: u.id, qty: state.e?.unitId === u.id ? state.e.qty : 1 };
                    patchKeys({ ...state, e: nextEsc }, ['e']);
                  }}
                >
                  {u.zh}
                </button>
              ))}
            </div>
            {escortErr && !state.e && (
              <p className="st-relic-field-err">{escortErr}</p>
            )}
            {state.e && (
              <EscortQtyField
                key={state.e.unitId}
                unitId={state.e.unitId}
                qty={state.e.qty}
                externalErr={escortErr}
                onCommit={(qty) => patchKeys({ ...state, e: { unitId: state.e!.unitId, qty } }, ['e'])}
              />
            )}
          </div>

          {civ === 'Hindustanis' && age >= 3 && (
            <button type="button" className="st-chip" aria-pressed={hasGtr} onClick={toggleGtr}>
              大干道（圣物金 +10%，<span className="num nw">250 食 / 200 木</span>）
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
