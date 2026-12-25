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
  payoffAvailable,
  payoffCivTargets,
  PAYOFF_RESOURCES,
  PAYOFF_TARGETS,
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
import { focusCalculatorControl, hashShareUrl, makeFieldHint, useMediaQuery } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { analyzePayoffWindow, findMissingPrereqTechs, parseWorkerCount, partitionPayoffResources } from './ecoPayoffFormat';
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
  description: '现在研究，观察期内多采多少？多久能抵掉投入？',
};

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
      update={(config) => {
        if (!decoded.errors.length) write(config, true);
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

  if (observedNav !== navToken) {
    setObservedNav(navToken);
    if (!isInternalEditNav) setIdleRatesOpen(false);
  }

  const result = calculateEcoPayoff(ctx, config);
  const available = payoffAvailable(ctx, config);
  const civTargets = payoffCivTargets(ctx, config);
  const errors = [...parseErrors, ...result.errors];
  const locked = parseErrors.length > 0;
  const groups = [...new Set(available.map((t) => t.bz.replace(/\n/g, '')))];
  const isGenericTarget = PAYOFF_TARGETS.some((id) => id === config.target);
  const isAvailableCivTarget = civTargets.some((t) => t.id === config.target);
  const unavailableCivTech =
    !isGenericTarget && !isAvailableCivTarget && isPayoffCivTechId(config.target) ? ctx.core.techById[config.target] : undefined;
  const isUnknownTarget = !isGenericTarget && !isAvailableCivTarget && !unavailableCivTech;
  const hasAnySelectableTarget =
    PAYOFF_TARGETS.some((id) => available.some((t) => t.id === id)) || civTargets.length > 0;

  const missingPrereqs = locked ? [] : findMissingPrereqTechs(ctx, config, available, result.known);
  const missingPrereqIds = new Set(missingPrereqs.map((t) => t.id));
  const hasInvalidKnown = config.known.some((id) => !available.some((t) => t.id === id));
  const techsOpen = (!locked && (missingPrereqs.length > 0 || hasInvalidKnown)) ? true : (techsOpenOverride ?? !isNarrow);

  const fieldError = (key: string, prefix: string) =>
    makeFieldHint(`eco-error-${key}`, locked ? undefined : result.errors.find((m) => m.startsWith(prefix)), {
      className: 'eco-field-error ds-row-sm',
      withIcon: true,
    });
  const minutesError = fieldError('minutes', '观察时长须');
  const distanceError = fieldError('distance', '单程距离须');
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
      : (() => {
          const hit = PAYOFF_RESOURCES.find((r) => workerErrors[r].hint);
          return hit ? `eco-worker-${hit}` : null;
        })();

  const analysis = analyzePayoffWindow(result, config.minutes);
  const idleResourceCount = partitionPayoffResources(result.resources).idle.length;
  if (idleRatesOpen && errors.length === 0 && idleResourceCount === 0) setIdleRatesOpen(false);
  const ecoHandoff = civAgeRelatedItems('/production', '持续生产工具', config.civ, config.age, !locked);
  const ecoHandoffLink = ecoHandoff[0];
  const ecoHandoffNote = ecoHandoff[1];
  const relatedLinks = ecoHandoffLink?.to
    ? [
        ecoHandoffNote
          ? { to: ecoHandoffLink.to, label: '持续生产工具', note: ecoHandoffNote.label }
          : { to: ecoHandoffLink.to, label: '持续生产工具', suffix: '（默认条件）' },
      ]
    : [];

  const applyEdit = (next: EcoPayoffConfig, origin: FocusOrigin) => {
    setLastEdited(origin);
    update(next);
  };
  const handleReset = () => {
    setLastEdited(null);
    setIdleRatesOpen(false);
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
    applyEdit({ ...config, known: config.known.filter((id) => available.some((t) => t.id === id)) }, { id: 'eco-techs-summary' });
  };

  const targetErrorMsg = locked ? undefined : result.errors.find((e) => e.includes('当前文明或时代不可用') && !e.startsWith('已有科技'));
  const targetError = makeFieldHint('eco-error-target', targetErrorMsg, { className: 'eco-field-error ds-row-sm', withIcon: true });

  return (
    <CalculatorPageShell
      className="eco-payoff ds-page"
      pageTestId="eco-payoff-page"
      header={{
        ...ECO_HEADER,
        dock: {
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
                    id="eco-civ" label="收益文明" value={config.civ} disabled={locked}
                    emptyText={!civByEn(config.civ) ? `无效文明：${config.civ}` : undefined} invalid={!locked && !civByEn(config.civ)}
                    onChange={(civ) => applyEdit({ ...config, civ }, { id: 'eco-civ' })}
                  />
                </div>
                <div className="eco-field">
                  <label htmlFor="eco-age">时代</label>
                  <AgePicker
                    variant="popover" id="eco-age" label="收益时代" value={String(config.age)} options={buildAgeOptions()}
                    disabled={locked} invalid={!locked && ![1, 2, 3, 4].includes(config.age)} invalidText="无效时代"
                    onChange={(v) => applyEdit({ ...config, age: Number(v) }, { id: 'eco-age' })}
                  />
                </div>
                <label className="eco-full">
                  待研究科技
                  <select id="eco-target" aria-label="待研究科技" {...targetError.props} value={config.target} onChange={(e) => applyEdit({ ...config, target: +e.target.value }, { id: 'eco-target' })}>
                    {isUnknownTarget && <option value={config.target}>无效科技：{config.target}</option>}
                    {PAYOFF_TARGETS.map((id) => {
                      const has = available.some((t) => t.id === id);
                      return (
                        <option key={id} value={id} disabled={!has}>
                          {ctx.core.techById[id]?.zh}{!has ? '（当前不可用）' : result.free.has(id) ? '（自动免费）' : ''}
                        </option>
                      );
                    })}
                    {civTargets.map((t) => (
                      <option key={t.id} value={t.id}>{t.zh}（{t.bz.replace(/\n/g, '')}独特科技{result.free.has(t.id) ? '，自动免费' : ''}）</option>
                    ))}
                    {unavailableCivTech && <option value={config.target} disabled>{unavailableCivTech.zh}（当前不可用）</option>}
                  </select>
                  {targetError.hint}
                  {!hasAnySelectableTarget && <span className="eco-field-note">当前没有可选科技，请改选文明或时代。</span>}
                </label>
                {([
                  ['eco-minutes', '观察时长（分钟）', '观察时长', config.minutes, minutesError, (minutes: string) => applyEdit({ ...config, minutes }, { id: 'eco-minutes' })],
                  ['eco-distance', '木金石单程距离（格）', '收益单程距离', config.distance, distanceError, (distance: string) => applyEdit({ ...config, distance }, { id: 'eco-distance' })],
                ] as const).map(([id, label, ariaLabel, value, err, onChange]) => (
                  <label key={id}>
                    {label}
                    <input id={id} aria-label={ariaLabel} {...err.props} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
                    {err.hint}
                  </label>
                ))}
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
                        value={config.workers[r]}
                        min={0}
                        max={200}
                        parse={parseWorkerCount}
                        classPrefix="eco-stepper"
                        inputLabel={`${label}村民数`}
                        fieldLabel={`${label}村民数`}
                        invalid={Boolean(err.props['aria-invalid'])}
                        describedBy={err.props['aria-describedby']}
                        disabled={locked}
                        onChange={(nextVal) => applyEdit({ ...config, workers: { ...config.workers, [r]: nextVal } }, { id: `eco-worker-${r}` })}
                      />
                      {err.hint}
                    </div>
                  );
                })}
              </div>
              <p className="note eco-workers-note">人数保持不变。食物按紧邻磨坊的农田折算。</p>
            </section>

            <EcoPayoffTechsCard
              config={config}
              result={result}
              available={available}
              groups={groups}
              missingPrereqIds={missingPrereqIds}
              hasInvalidKnown={hasInvalidKnown}
              open={techsOpen}
              onToggleOpen={() => setTechsOpenOverride(!techsOpen)}
              onClearManual={() => applyEdit({ ...config, known: [] }, { id: 'eco-techs-summary' })}
              onClearInvalid={handleClearInvalidKnown}
              onToggleTech={(techId) => {
                const nextKnown = config.known.includes(techId)
                  ? config.known.filter((id) => id !== techId)
                  : [...config.known, techId];
                applyEdit({ ...config, known: nextKnown }, { id: `eco-known-${techId}`, inTechs: true });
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
              <p>食物按紧邻磨坊的农田基准折算，不计农田补种、资源耗尽、人口增长、城镇中心停产或战斗干扰。所有时长均为游戏时间。</p>
            </div>
          </details>
        </div>
      }
      result={
        <EcoPayoffResult
          config={config}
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
          onFocusPrereq={(techId) => focusControl({ id: `eco-known-${techId}`, inTechs: true })}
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
            评估伐木、采金、采石通用科技及适用的文明采集独特科技的一次升级；不计算人口增长、资源耗尽、农田补种、城镇中心停产或军事风险。所有时长均为游戏时间。
          </p>
        ),
      }}
    />
  );
}
