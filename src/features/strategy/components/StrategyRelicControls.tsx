/** 竞技场圣物专题左侧条件栏（去重件数/时长控件、dur/min 无损草稿、fixedPopover，issue 2681）。 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  availableCarriersForCiv,
  availableEscortUnitsForCiv,
  availableRelicTechsForSide,
  basePoolForSize,
  canonicalizeArenaRelicsInboundSp,
  patchArenaRelicsAge,
  patchArenaRelicsCarrier,
  patchArenaRelicsDuration,
  patchArenaRelicsQuery,
  type ArenaRelicsLedger,
  type ArenaRelicsState,
  type RELIC_OWN_QUERY_KEYS,
  type RelicCarrierUnitId,
  type RelicMetricMode,
} from '../../../domain/strategyArenaRelics';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { StrategyDraftContext } from '../strategyDraftContext';
import { useRelicDurationDraft } from '../useRelicDurationDraft';
import { StrategyRelicAdvancedFields } from './StrategyRelicAdvancedFields';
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
const CARRIER_LABEL: Readonly<Record<RelicCarrierUnitId, string>> = { 125: '僧侣', 775: '传教士', 1811: '牧师战士' };
const DUR_PRESETS = ['10', '20', '30', '40'] as const;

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
  const discKey = `${scopeKey}:${resetSeq}`;
  const foldedDiscKey = `${scopeKey}:${resetSeq}:${navSeq}`;
  const [downgradeNotice, setDowngradeNotice] = useState<{ scopeKey: string; text: string } | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<{ scopeKey: string; text: string } | null>(null);

  const pool = basePoolForSize(size, model);
  const metric: RelicMetricMode = size === '1v1' ? state.metric : 'walk';
  const hasAnyInvalid = invalidFields.length > 0;
  const fieldErr = (param: string) => invalidFields.find((f) => f.param === param)?.reason ?? null;
  const durErr = fieldErr('dur') ?? fieldErr('min');
  const ownErr = fieldErr('own');
  const cErr = fieldErr('c');
  const cuErr = fieldErr('cu');

  const isPresetDur = (DUR_PRESETS as readonly string[]).includes(state.durationText);
  const [customOpenState, setCustomOpenState] = useState<{ discKey: string; open: boolean }>(() => ({
    discKey,
    open: !isPresetDur || Boolean(durErr),
  }));

  const hasFoldedErr = invalidFields.some((f) => ['metric', 'dist', 'tier', 't', 'e', 'gtr'].includes(f.param));
  const [disclosure, setDisclosure] = useState(() => ({ discKey: foldedDiscKey, open: hasFoldedErr, seenErr: hasFoldedErr }));
  const scopedDisc = disclosure.discKey === foldedDiscKey ? disclosure : { discKey: foldedDiscKey, open: false, seenErr: false };
  const autoExpandDisc = hasFoldedErr && !scopedDisc.seenErr;
  if (scopedDisc !== disclosure || hasFoldedErr !== scopedDisc.seenErr) {
    setDisclosure({ discKey: foldedDiscKey, open: autoExpandDisc ? true : scopedDisc.open, seenErr: hasFoldedErr });
  }
  const effectiveDetailOpen = autoExpandDisc || scopedDisc.open;

  // 响应结果区或比较表的定位请求（如手机端「更改路程」）：先展开折叠区再由外层移焦。
  useEffect(() => {
    const FOLDED_IDS = new Set([
      'relic-metric-group', 'relic-dist-group', 'relic-tier-group', 'relic-techs-group', 'relic-escort-group', 'relic-gtr-toggle',
    ]);
    const onFocusField = (ev: Event) => {
      const fieldId = (ev as CustomEvent<{ fieldId?: string }>).detail?.fieldId;
      if (fieldId && FOLDED_IDS.has(fieldId)) {
        setDisclosure({ discKey: foldedDiscKey, open: true, seenErr: hasFoldedErr });
      }
    };
    window.addEventListener('st:focus-field', onFocusField);
    return () => window.removeEventListener('st:focus-field', onFocusField);
  }, [foldedDiscKey, hasFoldedErr]);

  // 严禁在含 min= 旧链时自动改写浏览器地址栏（守卫已内建在 canonicalizeArenaRelicsInboundSp）。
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

  const patchKeys = useCallback(
    (nextState: ArenaRelicsState, changedKeys: readonly (typeof RELIC_OWN_QUERY_KEYS)[number][]) => {
      const nextSp = patchArenaRelicsQuery(searchParams, nextState, changedKeys, size, model, civ);
      setSearchParams(nextSp, { replace: true });
    },
    [searchParams, size, model, civ, setSearchParams],
  );

  const commitDuration = useCallback(
    (canonicalText: string) => {
      const nextSp = patchArenaRelicsDuration(searchParams, canonicalText);
      setSearchParams(nextSp, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const removeParam = useCallback(
    (param: string) => {
      const nextSp = new URLSearchParams(searchParams);
      nextSp.delete(param);
      setSearchParams(nextSp, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const {
    inputRef: durInputRef,
    text: durText,
    invalid: durInvalid,
    onChange: onDurChange,
    onBlur: onDurBlur,
    onKeyDown: onDurKeyDown,
    resetDraft: resetDurDraft,
    beginSuppressBlurCommit: onDurBeginSuppress,
    cancelSuppressBlurCommit: onDurCancelSuppress,
  } = useRelicDurationDraft({
    committedText: state.durationText,
    isLegacyMin: state.durationSource === 'legacy-min',
    externalError: durErr,
    onCommit: commitDuration,
  });
  const customOpen = (customOpenState.discKey === discKey ? customOpenState.open : !isPresetDur) || Boolean(durErr) || durInvalid;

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

  const ownOptions = useMemo(() => Array.from({ length: pool + 1 }, (_, i) => i), [pool]);

  return (
    <aside className="st-card st-controls" aria-label="我的条件">
      <h2>我的条件</h2>

      {activeDowngradeText && <p className="st-note-info" role="status">{activeDowngradeText}</p>}
      {activeCleanupText && <p className="st-note-info" role="status">{activeCleanupText}</p>}

      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker
          id="strategy-civ-self"
          label="己方文明"
          value={civ}
          fixedPopover
          onChange={(nextCiv) => onChangeShared({ civ: nextCiv })}
        />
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
            setCleanupNotice(removedLabels.length ? { scopeKey, text: `已移除当前条件下不可用的${removedLabels.join('、')}。` } : null);
            setSearchParams(nextSp, { replace: true });
          }}
        />
      </div>

      <div className="st-field">
        <span className="st-label">搬运圣物</span>
        <div id="relic-carrier-unit-group" tabIndex={-1} className="st-seg-row" role="group" aria-label="搬运圣物载体">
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
                setCleanupNotice(removedLabels.length ? { scopeKey, text: `已移除当前条件下不可用的${removedLabels.join('、')}。` } : null);
                setSearchParams(nextSp, { replace: true });
              }}
            >
              {CARRIER_LABEL[uid]}
            </button>
          ))}
        </div>
        {cuErr && <p className="st-relic-field-err">{cuErr}</p>}
        {ledger && (
          <p className="st-muted-xs">
            空手 / 携带：<span className="num nw">{fmt2(ledger.self.emptySpeed)} / {fmt2(ledger.self.carryingSpeed)} 格/秒</span>
          </p>
        )}
      </div>

      <div className="st-field">
        <span className="st-label">出发人数</span>
        <div id="relic-carriers-group" tabIndex={-1} className="st-seg-row" role="group" aria-label="出发人数">
          {([1, 2] as const).map((n) => (
            <button
              key={n}
              type="button"
              className="st-chip"
              aria-pressed={state.c === n}
              onClick={() => patchKeys({ ...state, c: n }, ['c'])}
            >
              <span className="num nw">{n} 人</span>
            </button>
          ))}
        </div>
        {cErr && <p className="st-relic-field-err">{cErr}</p>}
      </div>

      <div className="st-field">
        <div className="st-label-row">
          <span className="st-label">抢几件圣物</span>
          <span className="st-muted-xs num nw">墙外共 {pool} 件</span>
        </div>
        <div id="relic-own-group" tabIndex={-1} className="st-relic-own-grid" role="radiogroup" aria-label="抢几件圣物">
          {ownOptions.map((val) => (
            <button
              key={val}
              type="button"
              role="radio"
              aria-checked={state.own === val && !ownErr}
              className="st-chip st-relic-own-chip"
              onClick={() => patchKeys({ ...state, own: val }, ['own'])}
            >
              <span className="num nw">{val}</span>
            </button>
          ))}
        </div>
        {ownErr && <p className="st-relic-field-err">{ownErr}</p>}
        {civ === 'Armenians' && (
          <p className="st-note-info">强化教堂赠 1 件，出发即计收益，不占墙外池。</p>
        )}
      </div>

      <div className="st-field">
        <span className="st-label">出发后观察时长（分钟）</span>
        <div className="st-relic-dur-row" role="group" aria-label="出发后观察时长（分钟）">
          {DUR_PRESETS.map((m) => (
            <button
              key={m}
              type="button"
              className="st-chip"
              data-relic-dur-suppress="true"
              aria-pressed={state.durationText === m && !durInvalid && !durErr}
              onPointerDown={onDurBeginSuppress}
              onPointerCancel={onDurCancelSuppress}
              onClick={() => {
                resetDurDraft();
                setCustomOpenState({ discKey, open: false });
                commitDuration(m);
              }}
            >
              <span className="num nw">{m} 分</span>
            </button>
          ))}
          <button
            type="button"
            className="st-chip"
            aria-expanded={customOpen}
            aria-pressed={customOpen || !isPresetDur}
            onClick={() => {
              setCustomOpenState({ discKey, open: true });
              window.requestAnimationFrame(() => durInputRef.current?.focus());
            }}
          >
            自定义
          </button>
        </div>

        {customOpen && (
          <div className="st-relic-custom-dur">
            <label className="st-muted-xs" htmlFor="relic-minutes">输入分钟数</label>
            <input
              ref={durInputRef}
              id="relic-minutes"
              type="text"
              inputMode="decimal"
              className="st-num-input st-relic-dur-input num"
              value={durText}
              placeholder="0 至 1,000,000"
              aria-invalid={durInvalid || Boolean(durErr) ? 'true' : undefined}
              aria-describedby={durInvalid || durErr ? 'relic-minutes-err' : undefined}
              onChange={(e) => onDurChange(e.target.value)}
              onBlur={onDurBlur}
              onKeyDown={onDurKeyDown}
            />
          </div>
        )}
        {(durInvalid || durErr) && (
          <p id="relic-minutes-err" className="st-relic-field-err">
            {durErr ?? '请输入 0 至 1,000,000 分钟，最多保留 12 位小数。'}
          </p>
        )}
      </div>

      <button
        type="button"
        className="st-disclosure-btn"
        aria-expanded={effectiveDetailOpen}
        onClick={() => setDisclosure({ discKey: foldedDiscKey, open: !effectiveDetailOpen, seenErr: hasFoldedErr })}
      >
        <span>路程、科技与护送</span>
        <Icon name={effectiveDetailOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>

      {effectiveDetailOpen && (
        <StrategyRelicAdvancedFields
          core={core}
          size={size}
          civ={civ}
          age={age}
          state={state}
          metric={metric}
          hasGtr={hasGtr}
          selfTechs={selfTechs}
          selfTechSet={selfTechSet}
          selfEscorts={selfEscorts}
          fieldErr={fieldErr}
          onPatchKeys={patchKeys}
          onToggleGtr={toggleGtr}
          onRemoveParam={removeParam}
        />
      )}
    </aside>
  );
}
