import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../data';
import { civAgeRelatedItems } from '../../domain/civAgeHandoff';
import {
  calculateEcoPayoff,
  decodeEcoPayoff,
  DEFAULT_PAYOFF,
  encodeEcoPayoff,
  isPayoffCivTechId,
  PAYOFF_RESOURCES,
  PAYOFF_TARGET_GROUPS,
  PAYOFF_TARGETS,
  payoffAvailable,
  payoffCivTargets,
  type EcoPayoffConfig,
} from '../../domain/ecoPayoff';
import type { ProductionContext } from '../../domain/production';
import { RES_ZH } from '../../domain/ratings';
import { useCoreTreesContext } from '../../shared/hooks/useCoreTreesContext';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CalculatorPageShell } from '../../shared/ui/CalculatorPageShell';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { NumberStepper } from '../../shared/ui/NumberStepper';
import { focusCalculatorControl, hashShareUrl, makeFieldHint, renderNumText, useMediaQuery } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { EcoDistanceField } from './EcoDistanceField';
import {
  analyzePayoffWindow,
  buildEcoDockSummary,
  findMissingPrereqTechs,
  parseDistanceInput,
  parseWorkerCount,
  partitionPayoffResources,
} from './ecoPayoffFormat';
import { EcoPayoffResult } from './EcoPayoffResult';
import { EcoPayoffTechsCard } from './EcoPayoffTechsCard';
import './eco-payoff.css';
import './eco-payoff-result.css';

interface FocusOrigin {
  id: string;
  inTechs?: boolean;
}

const ECO_HEADER = {
  title: '经济科技收益',
  description: '现在研究，观察期内能收回多少投入？',
};
const WALK_PRESETS = [0, 1, 2, 3, 4, 5, 7, 10] as const;
const FARM_PRESETS = [0, 0.5, 1, 2, 3, 5, 10] as const;

export default function EcoPayoff() {
  const { context, error: loadError, retry } = useCoreTreesContext();
  const location = useLocation();
  const navigate = useNavigate();
  const decoded = useMemo(() => decodeEcoPayoff(location.search), [location.search]);
  const [editId, setEditId] = useState(0);

  const { copy: copyLink, status, manualLink, reset: resetShare } = useShareLink({
    stateKey: JSON.stringify([location.key, location.search, decoded.config]),
    successMessage: '方案链接已复制。',
    failureMessage: '自动复制失败，请手动复制完整链接。',
  });

  if (loadError || !context) {
    return (
      <CalculatorPageShell
        className="eco-payoff ds-page"
        loadingTestId="eco-payoff-loading"
        header={ECO_HEADER}
        loadState={loadError ? { status: 'error', onRetry: retry } : { status: 'loading' }}
      />
    );
  }

  const write = (config: EcoPayoffConfig, isInternalEdit = false) => {
    const nextEditId = editId + 1;
    setEditId(nextEditId);
    resetShare();
    navigate(
      { pathname: '/eco-payoff', search: '?' + encodeEcoPayoff(config) },
      { replace: true, state: isInternalEdit ? { ecoEditId: nextEditId } : null },
    );
  };
  const isInternalEditNav =
    editId > 0 &&
    Boolean(location.state && typeof location.state === 'object' && (location.state as { ecoEditId?: unknown }).ecoEditId === editId);

  return (
    <EcoPayoffBody
      ctx={context}
      config={decoded.config}
      parseErrors={decoded.errors}
      navToken={`${location.key}|${location.search}`}
      isInternalEditNav={isInternalEditNav}
      update={(next) => {
        if (decoded.errors.length) return;
        const search = '?' + encodeEcoPayoff(next);
        if (decodeEcoPayoff(search).errors.length === 0) write(next, true);
      }}
      reset={() => {
        write({ ...DEFAULT_PAYOFF, workers: { ...DEFAULT_PAYOFF.workers } }, false);
        requestAnimationFrame(() => focusCalculatorControl('eco-civ'));
      }}
      copy={() => copyLink(() => hashShareUrl('/eco-payoff', encodeEcoPayoff(decoded.config)))}
      shared={status || manualLink ? { text: status, link: manualLink } : null}
    />
  );
}

interface EcoPayoffBodyProps {
  ctx: ProductionContext;
  config: EcoPayoffConfig;
  parseErrors: string[];
  navToken: string;
  isInternalEditNav: boolean;
  update: (c: EcoPayoffConfig) => void;
  reset: () => void;
  copy: () => Promise<unknown>;
  shared: { text: string; link: string } | null;
}

function EcoPayoffBody({ ctx, config, parseErrors, navToken, isInternalEditNav, update, reset, copy, shared }: EcoPayoffBodyProps) {
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const [techsOpenOverride, setTechsOpenOverride] = useState<boolean | null>(null);
  const [idleRatesOpen, setIdleRatesOpen] = useState(false);
  const [observedNav, setObservedNav] = useState(navToken);
  const [lastEdited, setLastEdited] = useState<FocusOrigin | null>(null);
  const [draft, setDraft] = useState<EcoPayoffConfig>(config);
  const [farmDraft, setFarmDraft] = useState(String(config.farmTiles));

  // R2 P2-2：仅在外部导航/重置时同步草稿，防止逐键输入「1.」被 replace 导航回写，同时支持全部字段原位非法草稿校验。
  if (observedNav !== navToken) {
    setObservedNav(navToken);
    if (!isInternalEditNav) {
      setIdleRatesOpen(false);
      setDraft(config);
      setFarmDraft(String(config.farmTiles));
    }
  }

  const locked = parseErrors.length > 0;
  const activeConfig = locked ? config : draft;
  const distanceDraft = activeConfig.distance;
  const parsedDistance = parseDistanceInput(distanceDraft);
  const parsedFarm = parseDistanceInput(farmDraft);
  const effectiveConfig: EcoPayoffConfig = locked
    ? config
    : {
        ...activeConfig,
        farmTiles: parsedFarm ?? Number.NaN,
      };

  const result = calculateEcoPayoff(ctx, effectiveConfig);
  const available = payoffAvailable(ctx, activeConfig);
  const civTargets = payoffCivTargets(ctx, activeConfig);
  const errors = [...parseErrors, ...result.errors];
  const isGenericTarget = PAYOFF_TARGETS.some((id) => id === activeConfig.target);
  const isAvailableCivTarget = civTargets.some((t) => t.id === activeConfig.target);
  const unavailableCivTech =
    !isGenericTarget && !isAvailableCivTarget && isPayoffCivTechId(activeConfig.target) ? ctx.core.techById[activeConfig.target] : undefined;
  const isUnknownTarget = !isGenericTarget && !isAvailableCivTarget && !unavailableCivTech;
  const hasAnySelectableTarget =
    PAYOFF_TARGETS.some((id) => available.some((t) => t.id === id)) || civTargets.length > 0;

  const missingPrereqs = locked ? [] : findMissingPrereqTechs(ctx, activeConfig, available, result.known);
  const missingPrereqIds = new Set(missingPrereqs.map((t) => t.id));
  const hasInvalidKnown = activeConfig.known.some((id) => !available.some((t) => t.id === id));
  const techsOpen = (!locked && (missingPrereqs.length > 0 || hasInvalidKnown)) ? true : (techsOpenOverride ?? !isNarrow);

  const fieldError = (key: string, prefix: string, customMsg?: string) =>
    makeFieldHint(
      `eco-error-${key}`,
      locked ? undefined : (customMsg ?? result.errors.find((m) => m.startsWith(prefix))),
      { className: 'eco-field-error ds-row-sm', withIcon: true },
    );
  const minutesError = fieldError('minutes', '观察时长须');
  const distanceError = fieldError('distance', '木金石单程距离须', parsedDistance === null ? '请输入 0–10 格的距离。' : undefined);
  const farmError = fieldError('farm', '农田单程距离须', parsedFarm === null ? '请输入 0–10 格的距离。' : undefined);
  const workerErrors = {
    Food: fieldError('Food', '食物村民数须'),
    Wood: fieldError('Wood', '木材村民数须'),
    Gold: fieldError('Gold', '黄金村民数须'),
    Stone: fieldError('Stone', '石料村民数须'),
  };
  const firstFieldErrorId = minutesError.hint
    ? 'eco-minutes'
    : distanceError.hint
      ? 'eco-distance'
      : farmError.hint
        ? 'eco-farm'
        : (() => {
            const hit = PAYOFF_RESOURCES.find((r) => workerErrors[r].hint);
            return hit ? `eco-worker-${hit}` : null;
          })();

  const analysis = analyzePayoffWindow(result, activeConfig.minutes);
  const dockSummary = locked || errors.length > 0 ? null : buildEcoDockSummary(result);
  const idleResourceCount = partitionPayoffResources(result.resources).idle.length;
  if (idleRatesOpen && errors.length === 0 && idleResourceCount === 0) setIdleRatesOpen(false);

  const handoffValid = !locked && parsedDistance !== null && parsedFarm !== null;
  const ecoHandoff = civAgeRelatedItems('/production', '持续生产工具', activeConfig.civ, activeConfig.age, handoffValid, {
    walk: distanceDraft,
    farm: farmDraft,
  });
  const ecoHandoffLink = ecoHandoff[0];
  const ecoHandoffNote = ecoHandoff[1];
  const isFallbackHandoff = ecoHandoffLink?.fallback === true;
  const relatedLinks = ecoHandoffLink?.to
    ? [
        {
          to: ecoHandoffLink.to,
          label: '持续生产工具',
          ...(isFallbackHandoff ? { suffix: '（默认条件）' } : {}),
          ...(ecoHandoffNote ? { note: renderNumText(ecoHandoffNote.label) } : {}),
        },
      ]
    : [];

  const syncUrlIfValid = (nextConfig: EcoPayoffConfig, nextFarmRaw = farmDraft) => {
    if (locked) return;
    const nextFarm = parseDistanceInput(nextFarmRaw);
    if (nextFarm === null) return;
    update({ ...nextConfig, farmTiles: nextFarm });
  };
  const applyEdit = (next: EcoPayoffConfig, origin: FocusOrigin) => {
    setLastEdited(origin);
    setDraft(next);
    syncUrlIfValid(next);
  };
  const handleDistanceChange = (nextRaw: string) => {
    setLastEdited({ id: 'eco-distance' });
    const next = { ...activeConfig, distance: nextRaw };
    setDraft(next);
    syncUrlIfValid({ ...next, distance: nextRaw.trim() });
  };
  const handleFarmChange = (nextRaw: string) => {
    setLastEdited({ id: 'eco-farm' });
    setFarmDraft(nextRaw);
    const parsed = parseDistanceInput(nextRaw);
    if (parsed !== null) {
      const next = { ...activeConfig, farmTiles: parsed };
      setDraft(next);
      syncUrlIfValid(next, nextRaw);
    }
  };
  const handleReset = () => {
    setLastEdited(null);
    setIdleRatesOpen(false);
    setDraft({ ...DEFAULT_PAYOFF, workers: { ...DEFAULT_PAYOFF.workers } });
    setFarmDraft(String(DEFAULT_PAYOFF.farmTiles));
    reset();
  };
  const focusControl = (target: FocusOrigin) => {
    if (target.inTechs) {
      setTechsOpenOverride(true);
      requestAnimationFrame(() => focusCalculatorControl(target.id));
    } else {
      focusCalculatorControl(target.id);
    }
  };
  const handleClearInvalidKnown = () => {
    applyEdit({ ...activeConfig, known: activeConfig.known.filter((id) => available.some((t) => t.id === id)) }, { id: 'eco-techs-summary' });
  };
  const handleApplyMissingPrereqs = (techIds: number[]) => {
    const nextKnown = [...new Set([...activeConfig.known, ...techIds])];
    const nextDraft = { ...activeConfig, known: nextKnown };
    const nextCheck = calculateEcoPayoff(ctx, { ...effectiveConfig, known: nextKnown });
    const nextHasInvalidKnown = nextKnown.some((id) => !available.some((t) => t.id === id));
    applyEdit(nextDraft, { id: 'eco-techs-summary' });
    requestAnimationFrame(() => {
      if (nextCheck.errors.length === 0) focusCalculatorControl('eco-result-title');
      else if (firstFieldErrorId) focusCalculatorControl(firstFieldErrorId);
      else if (nextHasInvalidKnown) focusCalculatorControl('eco-clear-invalid-known-error');
      else focusCalculatorControl('eco-result-title');
    });
  };

  const targetErrorMsg = locked ? undefined : result.errors.find((e) => e.includes('当前文明或时代不可用') && !e.startsWith('已有科技'));
  const targetError = makeFieldHint('eco-error-target', targetErrorMsg, { className: 'eco-field-error ds-row-sm', withIcon: true });
  const showCivGroup = civTargets.length > 0 || Boolean(unavailableCivTech);

  return (
    <CalculatorPageShell
      className="eco-payoff ds-page"
      pageTestId="eco-payoff-page"
      header={{
        ...ECO_HEADER,
        dock: {
          summary: dockSummary,
          note: shared?.text,
          resultId: 'eco-result-title',
          alignId: 'eco-result',
          criticalSelector: '.eco-kpi-primary, .eco-state-headline, .eco-error-list > li:first-child',
          actions: [
            { label: '复制方案链接', actionId: 'copy-link', icon: 'copy', primary: true, disabled: errors.length > 0, onClick: () => void copy() },
            { label: '重置', actionId: 'reset', icon: 'rotate-ccw', onClick: handleReset },
          ],
        },
      }}
      manualShare={shared?.link ? { label: '方案链接', value: shared.link, textarea: true, ariaLabel: '方案链接' } : undefined}
      banners={
        locked ? (
          <p className="eco-locked-banner ds-row" data-testid="eco-locked-banner">
            <Icon name="triangle-alert" />
            <span>链接有误，编辑和复制已锁定。请重置方案。</span>
          </p>
        ) : undefined
      }
      gridClassName="eco-columns"
      form={
        <div className="eco-left-col">
          <fieldset className="eco-settings" disabled={locked}>
            <section className="eco-card ds-card-lg">
              <div className="eco-step-head">
                <span className="ds-step-badge" aria-hidden="true">1</span>
                <h2>研究方案</h2>
              </div>
              <div className="eco-form-grid ds-grid-2 ds-collapse-mobile">
                <div className="eco-field">
                  <label htmlFor="eco-civ">文明</label>
                  <CivPicker
                    id="eco-civ" label="收益文明" value={activeConfig.civ} disabled={locked}
                    emptyText={!civByEn(activeConfig.civ) ? `无效文明：${activeConfig.civ}` : undefined} invalid={!locked && !civByEn(activeConfig.civ)}
                    onChange={(civ) => applyEdit({ ...activeConfig, civ }, { id: 'eco-civ' })}
                  />
                </div>
                <div className="eco-field">
                  <label htmlFor="eco-age">时代</label>
                  <AgePicker
                    variant="popover" id="eco-age" label="收益时代" value={String(activeConfig.age)} options={buildAgeOptions()}
                    disabled={locked} invalid={!locked && ![1, 2, 3, 4].includes(activeConfig.age)} invalidText="无效时代"
                    onChange={(v) => applyEdit({ ...activeConfig, age: Number(v) }, { id: 'eco-age' })}
                  />
                </div>
                <label className="eco-full">
                  当前待研究目标（现在研究）
                  <select id="eco-target" aria-label="待研究科技" {...targetError.props} value={activeConfig.target} onChange={(e) => applyEdit({ ...activeConfig, target: +e.target.value }, { id: 'eco-target' })}>
                    {isUnknownTarget && <option value={activeConfig.target}>无效科技：{activeConfig.target}</option>}
                    {PAYOFF_TARGET_GROUPS.map((group) => (
                      <optgroup key={group.key} label={group.label}>
                        {group.ids.map((id) => {
                          const has = available.some((t) => t.id === id);
                          const isFree = result.free.has(id);
                          const isKnown = has && !isFree && result.known.has(id);
                          const suffix = !has ? '（当前不可用）' : isFree ? '（自动免费）' : isKnown ? '（已研究）' : '';
                          return (
                            <option key={id} value={id} disabled={!has}>
                              {ctx.core.techById[id]?.zh}{suffix}
                            </option>
                          );
                        })}
                      </optgroup>
                    ))}
                    {showCivGroup && (
                      <optgroup label="文明独特">
                        {civTargets.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.zh}（{t.bz.replace(/\n/g, '')}独特科技{result.free.has(t.id) ? '，自动免费' : result.known.has(t.id) ? '，已研究' : ''}）
                          </option>
                        ))}
                        {unavailableCivTech && <option value={activeConfig.target} disabled>{unavailableCivTech.zh}（当前不可用）</option>}
                      </optgroup>
                    )}
                  </select>
                  {targetError.hint}
                  {!hasAnySelectableTarget && <span className="eco-field-note">当前没有可选科技，请改选文明或时代。</span>}
                </label>
                <div className="eco-field">
                  <EcoDistanceField
                    id="eco-distance"
                    label="木金石单程距离（格）"
                    ariaLabel="收益单程距离"
                    value={distanceDraft}
                    presets={WALK_PRESETS}
                    disabled={locked}
                    invalid={Boolean(distanceError.props['aria-invalid'])}
                    describedBy={distanceError.props['aria-describedby']}
                    onChange={handleDistanceChange}
                  />
                  {distanceError.hint}
                </div>
                <div className="eco-field">
                  <EcoDistanceField
                    id="eco-farm"
                    label="农田单程距离（格）"
                    ariaLabel="农田单程距离"
                    value={farmDraft}
                    presets={FARM_PRESETS}
                    disabled={locked}
                    invalid={Boolean(farmError.props['aria-invalid'])}
                    describedBy={farmError.props['aria-describedby']}
                    onChange={handleFarmChange}
                  />
                  {farmError.hint}
                </div>
                <label className="eco-full">
                  观察时长（分钟）
                  <input id="eco-minutes" aria-label="观察时长" {...minutesError.props} inputMode="decimal" value={activeConfig.minutes} onChange={(e) => applyEdit({ ...activeConfig, minutes: e.target.value }, { id: 'eco-minutes' })} />
                  {minutesError.hint}
                </label>
              </div>
            </section>

            <section className="eco-card ds-card-lg">
              <div className="eco-step-head">
                <span className="ds-step-badge" aria-hidden="true">2</span>
                <h2>采集人数</h2>
              </div>
              <div className="eco-workers-grid ds-grid-2">
                {PAYOFF_RESOURCES.map((r) => {
                  const err = workerErrors[r];
                  const label = RES_ZH[r];
                  return (
                    <div className="eco-worker-field" key={r}>
                      <label htmlFor={`eco-worker-${r}`}>{label}</label>
                      <NumberStepper
                        id={`eco-worker-${r}`}
                        value={activeConfig.workers[r]}
                        min={0}
                        max={200}
                        parse={parseWorkerCount}
                        classPrefix="eco-stepper"
                        inputLabel={`${label}村民数`}
                        fieldLabel={`${label}村民数`}
                        invalid={Boolean(err.props['aria-invalid'])}
                        describedBy={err.props['aria-describedby']}
                        disabled={locked}
                        onChange={(nextVal) => applyEdit({ ...activeConfig, workers: { ...activeConfig.workers, [r]: nextVal } }, { id: `eco-worker-${r}` })}
                      />
                      {err.hint}
                    </div>
                  );
                })}
              </div>
              <p className="note eco-workers-note">
                人数保持不变。木金石按 <span className="num nw">{distanceDraft} 格</span>、农田按 <span className="num nw">{farmDraft} 格</span>单程往返折算。
              </p>
            </section>

            <EcoPayoffTechsCard
              config={activeConfig}
              result={result}
              available={available}
              buildingById={ctx.core.buildingById}
              missingPrereqIds={missingPrereqIds}
              hasInvalidKnown={hasInvalidKnown}
              open={techsOpen}
              onToggleOpen={() => setTechsOpenOverride(!techsOpen)}
              onClearManual={() => applyEdit({ ...activeConfig, known: [] }, { id: 'eco-techs-summary' })}
              onClearInvalid={handleClearInvalidKnown}
              onToggleTech={(techId) => {
                const nextKnown = activeConfig.known.includes(techId)
                  ? activeConfig.known.filter((id) => id !== techId)
                  : [...activeConfig.known, techId];
                applyEdit({ ...activeConfig, known: nextKnown }, { id: `eco-known-${techId}`, inTechs: true });
              }}
            />
          </fieldset>

          <details className="eco-method-details ds-card-lg" data-testid="eco-method-details">
            <summary>
              <span>计算方式</span>
              <Icon name="chevron-down" />
            </summary>
            <div className="eco-method-body">
              {!errors.length && analysis.exactBalanceNote && (
                <p className="eco-exact-balance" data-testid="eco-exact-balance">{analysis.exactBalanceNote}</p>
              )}
              <p>投入劳动量 = 各资源研究费用分别除以该资源研究前单人每秒速率，再汇总。每秒额外劳动量 = 各资源每秒增量分别除以其研究前单人每秒速率，再汇总。</p>
              <p>研究期间照常采集，期内累计增量仅计完成后的有效秒数，最少为 0。净折合 = 期内额外劳动量 − 研究投入；平衡时刻 = 研究用时 + 研究投入 ÷ 每秒额外劳动量。</p>
              <p>
                当前采用木金石单程 <span className="num nw">{distanceDraft} 格</span>、农田单程 <span className="num nw">{farmDraft} 格</span>。
                推车按固定人数估算并另列城镇中心占用；农田科技按新田稳态连续近似拆列即时增益与补种省木，并披露单块旧田寿命。所有时长均为游戏时间。
              </p>
            </div>
          </details>
        </div>
      }
      result={
        <EcoPayoffResult
          config={effectiveConfig}
          result={result}
          parseErrors={parseErrors}
          errors={errors}
          missingPrereqs={missingPrereqs}
          hasInvalidKnown={hasInvalidKnown}
          hasNoTargets={!hasAnySelectableTarget}
          firstFieldErrorId={firstFieldErrorId}
          idleRatesOpen={idleRatesOpen}
          onToggleIdleRates={() => setIdleRatesOpen((open) => !open)}
          returnLabel={lastEdited ? '返回刚改的条件' : '返回采集人数'}
          onReturnToInput={() => (lastEdited ? focusControl(lastEdited) : focusCalculatorControl('eco-worker-Wood'))}
          onReset={handleReset}
          onApplyMissingPrereqs={handleApplyMissingPrereqs}
          onViewInvalidKnown={() => focusControl({ id: 'eco-clear-invalid-known', inTechs: true })}
          onClearInvalidKnown={handleClearInvalidKnown}
          onFocusAge={() => focusCalculatorControl('eco-age')}
          onFocusField={(id) => focusCalculatorControl(id)}
        />
      }
      footer={{
        related: { label: '相关工具', layout: 'inline-single', links: relatedLinks },
        notes: (
          <p>
            比较营地采集、城镇中心推车、磨坊农田及适用的文明独特科技的一次升级；推车与农田系列含固定人口或稳态近似说明，不模拟动态时间轴与军事风险。所有时长均为游戏时间。
          </p>
        ),
      }}
    />
  );
}
