import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../data';
import { TOWN_CENTER_ID } from '../../domain/buildTimeFacts';
import {
  calculateConstruction,
  constructionBuildings,
  constructionShapeUnlockChain,
  constructionTechs,
  decodeConstruction,
  encodeConstruction,
  toggleConstructionTech,
  CONSTRUCTION_LIMIT,
  CONSTRUCTION_TASKS,
  DEFAULT_CONSTRUCTION,
  type ConstructionConfig,
  type ConstructionContext,
  type ConstructionTask,
} from '../../domain/construction';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CalcDock } from '../../shared/ui/CalcDock';
import { CivPicker } from '../../shared/ui/CivPicker';
import { useCoreTreesContext } from '../../shared/hooks/useCoreTreesContext';
import { Icon } from '../../shared/ui/Icon';
import { NumberStepper } from '../../shared/ui/NumberStepper';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { hashShareUrl, makeFieldHint, ManualShareLink, ToolGrid, useMediaQuery } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { parseBuilderCount } from './constructionFormat';
import { ConstructionResult } from './ConstructionResult';
import { ConstructionTechsCard } from './ConstructionTechsCard';
import './construction.css';
import './construction-result.css';

const QUICK_BUILDERS = [1, 2, 4, 6, 8] as const;
const TC_NOTE_BUILDINGS = new Set([TOWN_CENTER_ID, 82, 79, 234, 235, 236, 1665]);

function focusElementById(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
}

function readScopeNotice(state: unknown) {
  if (!state || typeof state !== 'object') return null;
  const value = (state as { scopeNotice?: unknown }).scopeNotice;
  return typeof value === 'string' && value ? value : null;
}

export default function Construction() {
  const { context, error: loadError, retry } = useCoreTreesContext();
  const loc = useLocation();
  const nav = useNavigate();
  const decoded = useMemo(() => decodeConstruction(loc.search, context ?? undefined), [loc.search, context]);
  const [draft, setDraft] = useState<{ key: string; search: string; config: ConstructionConfig } | null>(null);
  const activeDraft = draft && draft.key === loc.key && draft.search === loc.search ? draft.config : null;
  const config = activeDraft ?? decoded.config;

  const { copy, status, manualLink, reset: resetShare } = useShareLink({
    stateKey: JSON.stringify([loc.key, loc.search, config]),
    successMessage: '方案链接已复制。',
    failureMessage: '自动复制失败，请手动复制完整链接。',
  });

  if (loadError || !context) {
    return (
      <section className="pane construction-page" data-testid="construction-loading">
        <ToolPageHeader
          flush
          kicker="MULTI-BUILDER"
          title="多人施工"
          description="多派一名村民，能早多久完工？要多占多少工时？"
        />
        {loadError ? (
          <section className="ds-panel construction-card construction-errors" role="alert">
            <h2>数据加载失败</h2>
            <p>已保留链接中的条件。请检查网络后重试。</p>
            <button type="button" className="btn btn-primary" onClick={retry}>
              <Icon name="refresh-cw" />
              重试原方案
            </button>
          </section>
        ) : (
          <section className="ds-panel construction-card con-loading-card">
            <p className="con-loading-text" role="status">
              正在加载方案数据…
            </p>
            <div className="con-skeleton-grid" aria-hidden="true">
              <div className="con-skeleton-bar" />
              <div className="con-skeleton-bar is-short" />
              <div className="con-skeleton-bar" />
            </div>
          </section>
        )}
      </section>
    );
  }

  return (
    <ConstructionBody
      ctx={context}
      scopeNotice={readScopeNotice(loc.state)}
      config={config}
      decodedErrors={decoded.errors}
      shareStatus={status}
      manualLink={manualLink}
      onDraftChange={(next) => setDraft(next ? { key: loc.key, search: loc.search, config: next } : null)}
      onNavigate={(search, noticeText) =>
        nav({ pathname: '/construction', search }, { replace: true, state: noticeText ? { scopeNotice: noticeText } : null })
      }
      onResetShare={resetShare}
      onCopy={() => copy(() => hashShareUrl('/construction', encodeConstruction(config)))}
    />
  );
}

function ConstructionBody({
  ctx,
  scopeNotice,
  config,
  decodedErrors,
  shareStatus,
  manualLink,
  onDraftChange,
  onNavigate,
  onResetShare,
  onCopy,
}: {
  ctx: ConstructionContext;
  scopeNotice: string | null;
  config: ConstructionConfig;
  decodedErrors: string[];
  shareStatus: string;
  manualLink: string;
  onDraftChange: (next: ConstructionConfig | null) => void;
  onNavigate: (search: string, noticeText?: string) => void;
  onResetShare: () => void;
  onCopy: () => Promise<unknown>;
}) {
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const [techsOpenOverride, setTechsOpenOverride] = useState<boolean | null>(null);
  const manualRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!manualLink) return;
    const field = manualRef.current?.querySelector<HTMLTextAreaElement>('textarea');
    if (field) {
      field.focus();
      field.select();
    }
  }, [manualLink]);

  const result = calculateConstruction(ctx, config);
  const errors = [...decodedErrors, ...result.errors];
  const locked = decodedErrors.length > 0;
  const available = constructionTechs(ctx, config);
  const buildings = constructionBuildings(ctx, config);
  const currentBuilding = ctx.core.buildingById[config.buildingId];
  const validBuilders = parseBuilderCount(config.builders);

  const shapeChain = constructionShapeUnlockChain(ctx, config.buildingId);
  const missingShapeTechIds = shapeChain.filter((id) => !result.selected.has(id));
  const hasMissingShapeTech = !locked && missingShapeTechIds.length > 0;
  const techsOpen = hasMissingShapeTech ? true : (techsOpenOverride ?? !isNarrow);

  const isTcAgeConflict =
    !locked &&
    config.buildingId === TOWN_CENTER_ID &&
    result.errors.some((e) => e.includes('城镇中心'));

  const fieldHint = (key: string, message: string | undefined) =>
    makeFieldHint(`construction-error-${key}`, locked ? undefined : message, {
      className: 'construction-field-error ds-row-sm',
      withIcon: true,
    });
  const buildersError = fieldHint('builders', result.fieldErrors.builders);
  const baselineError = fieldHint('baseline', result.fieldErrors.baseline);
  const walkError = fieldHint('walk', result.fieldErrors.walk);
  const farmError = fieldHint('farm', result.fieldErrors.farm);

  const firstFieldErrorId = result.fieldErrors.builders
    ? 'construction-builders'
    : result.fieldErrors.baseline
      ? 'construction-baseline'
      : result.fieldErrors.walk
        ? 'construction-walk'
        : result.fieldErrors.farm
          ? 'construction-farm'
          : null;

  const update = (next: ConstructionConfig, noticeText?: string) => {
    if (locked) return;
    const search = '?' + encodeConstruction(next);
    if (decodeConstruction(search, ctx).errors.length) {
      onDraftChange(next);
    } else {
      onDraftChange(null);
      onNavigate(search, noticeText);
    }
    onResetShare();
  };

  const reset = () => {
    onDraftChange(null);
    onNavigate('?' + encodeConstruction({ ...DEFAULT_CONSTRUCTION, techs: [] }));
    onResetShare();
    requestAnimationFrame(() => focusElementById('construction-builders'));
  };

  const changeScope = (civ: string, age: number) => {
    const next: ConstructionConfig = { ...config, civ, age, techs: [] };
    const list = constructionBuildings(ctx, next);
    const messages: string[] = [];
    if (config.techs.length > 0) messages.push('已重置手选科技。');
    if (list.length > 0 && !list.some((b) => b.id === next.buildingId)) {
      const fallback = list[0]!;
      next.buildingId = fallback.id;
      messages.push(`原建筑不可用，已改为${fallback.zh}。`);
    }
    update(next, messages.length > 0 ? messages.join('') : undefined);
  };

  const visibleScopeNotice = scopeNotice;
  const showTcNote = config.civ === 'Sicilians' || TC_NOTE_BUILDINGS.has(config.buildingId);
  const showDistanceFields = config.task !== '' || Boolean(result.fieldErrors.walk || result.fieldErrors.farm);

  const handleFocusShapeTech = () => {
    setTechsOpenOverride(true);
    const firstMissing = missingShapeTechIds[0];
    requestAnimationFrame(() =>
      focusElementById(firstMissing !== undefined ? `construction-tech-${firstMissing}` : 'construction-techs-summary'),
    );
  };

  return (
    <section className="pane construction-page" data-testid="construction-page">
      <ToolPageHeader
        flush
        kicker="MULTI-BUILDER"
        title="多人施工"
        description="多派一名村民，能早多久完工？要多占多少工时？"
        dock={
          <CalcDock
            note={shareStatus}
            resultId="construction-result-title"
            actions={[
              {
                label: '复制方案链接',
                icon: 'copy',
                primary: true,
                disabled: errors.length > 0,
                onClick: () => void onCopy(),
              },
              { label: '重置', icon: 'rotate-ccw', onClick: reset },
            ]}
          />
        }
      />
      <div ref={manualRef}>
        <ManualShareLink
          label="方案链接"
          value={manualLink}
          className="construction-manual"
          textarea
          ariaLabel="方案链接"
        />
      </div>
      {locked && (
        <p className="con-locked-banner" data-testid="construction-locked-banner">
          <Icon name="triangle-alert" />
          <span>链接有误，编辑和复制已锁定。请重置方案。</span>
        </p>
      )}
      {visibleScopeNotice && (
        <p className="con-scope-notice" role="status" data-testid="construction-scope-notice">
          {visibleScopeNotice}
        </p>
      )}

      <ToolGrid className="construction-grid">
        <div className="con-left-col">
          <fieldset className="con-settings-stack" disabled={locked}>
            <section className="ds-panel construction-card" aria-labelledby="construction-cond-title">
              <div className="con-step-head">
                <span className="con-step-num num" aria-hidden="true">
                  1
                </span>
                <h2 id="construction-cond-title">施工条件</h2>
              </div>
              <div className="construction-settings ds-grid-2">
                <div className="construction-field">
                  <label htmlFor="construction-civ">文明</label>
                  <CivPicker
                    id="construction-civ"
                    label="施工文明"
                    value={config.civ}
                    disabled={locked}
                    emptyText={config.civ && !civByEn(config.civ) ? `无效文明：${config.civ}` : undefined}
                    invalid={!locked && Boolean(config.civ) && !civByEn(config.civ)}
                    onChange={(civ) => changeScope(civ, config.age)}
                  />
                </div>
                <div className="construction-field">
                  <label htmlFor="construction-age">时代</label>
                  <AgePicker
                    variant="popover"
                    id="construction-age"
                    label="施工时代"
                    value={String(config.age)}
                    options={buildAgeOptions()}
                    disabled={locked}
                    onChange={(v) => changeScope(config.civ, Number(v))}
                  />
                </div>
                <label className="construction-wide">
                  建筑
                  <select
                    id="construction-building"
                    aria-label="施工建筑"
                    value={config.buildingId}
                    disabled={locked || buildings.length === 0}
                    onChange={(e) => update({ ...config, buildingId: Number(e.target.value) })}
                  >
                    {currentBuilding && !buildings.some((b) => b.id === currentBuilding.id) && (
                      <option key={currentBuilding.id} value={String(currentBuilding.id)} disabled>
                        {currentBuilding.zh}（当前不可用）
                      </option>
                    )}
                    {buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.zh}
                        {b.id === 199 ? '（非村民施工）' : ''}
                      </option>
                    ))}
                  </select>
                  {buildings.length === 0 && (
                    <span className="con-field-note">当前没有可选建筑，请改选文明或时代。</span>
                  )}
                </label>
              </div>
              <label className="construction-check con-tc-check ds-row">
                <input
                  id="construction-has-tc"
                  type="checkbox"
                  checked={config.hasTownCenter}
                  onChange={(e) => update({ ...config, hasTownCenter: e.target.checked })}
                />
                <span>已完成过首座城镇中心</span>
              </label>
              {showTcNote && (
                <p className="note con-tc-hint">
                  取消勾选表示首座尚未建成。该条件也影响西西里城堡与防御工事的加成。
                </p>
              )}
            </section>

            <section className="ds-panel construction-card" aria-labelledby="construction-villagers-title">
              <div className="con-step-head">
                <span className="con-step-num num" aria-hidden="true">
                  2
                </span>
                <h2 id="construction-villagers-title">分配村民</h2>
              </div>
              <div className="con-steppers-grid">
                <div className="con-stepper-field">
                  <label htmlFor="construction-builders">施工人数</label>
                  <NumberStepper
                    id="construction-builders"
                    value={config.builders}
                    min={1} max={CONSTRUCTION_LIMIT} parse={parseBuilderCount} classPrefix="con-stepper"
                    inputLabel="施工人数"
                    fieldLabel="施工人数"
                    invalid={Boolean(buildersError.props['aria-invalid'])}
                    describedBy={buildersError.props['aria-describedby']}
                    disabled={locked}
                    onChange={(nextVal) => update({ ...config, builders: nextVal })}
                  />
                  {buildersError.hint}
                </div>
                <div className="con-stepper-field">
                  <label htmlFor="construction-baseline">基准人数</label>
                  <NumberStepper
                    id="construction-baseline"
                    value={config.baseline}
                    min={1} max={CONSTRUCTION_LIMIT} parse={parseBuilderCount} classPrefix="con-stepper"
                    inputLabel="基准人数"
                    fieldLabel="基准人数"
                    invalid={Boolean(baselineError.props['aria-invalid'])}
                    describedBy={baselineError.props['aria-describedby']}
                    disabled={locked}
                    onChange={(nextVal) => update({ ...config, baseline: nextVal })}
                  />
                  {baselineError.hint}
                </div>
              </div>

              <div className="construction-quick-builders ds-subcard ds-grid-sm">
                <div className="construction-quick-head ds-row-wrap-between ds-text2-sm">
                  <span>快捷调配 · 1–12 人</span>
                  <span className="construction-quick-value num nw" data-testid="construction-quick-value">
                    {validBuilders === null
                      ? '待修正输入'
                      : validBuilders <= 12
                        ? `当前 ${validBuilders} 人`
                        : `当前 ${validBuilders} 人，超出快捷范围`}
                  </span>
                </div>
                {validBuilders !== null && validBuilders <= 12 ? (
                  <input
                    type="range"
                    className="construction-quick-slider"
                    min={1}
                    max={12}
                    step={1}
                    value={validBuilders}
                    aria-label="快捷调配施工村民滑块"
                    onChange={(e) => update({ ...config, builders: e.target.value })}
                  />
                ) : (
                  <p className="con-quick-replaced" data-testid="construction-slider-replaced">
                    {validBuilders === null
                      ? '请先修正上方施工人数，或点击下方快捷人数。'
                      : '已按上方精确人数计算；点击下方快捷人数可切回 1–12 人。'}
                  </p>
                )}
                <div className="construction-quick-chips ds-wrap" role="group" aria-label="快捷施工人数">
                  {QUICK_BUILDERS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={
                        validBuilders === count
                          ? 'construction-chip is-active ds-surface ds-center'
                          : 'construction-chip ds-surface ds-center'
                      }
                      aria-pressed={validBuilders === count}
                      onClick={() => update({ ...config, builders: String(count) })}
                    >
                      <span className="num nw">{count} 人</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="con-task-section">
                <div className="construction-settings ds-grid-2">
                  <label className="construction-wide">
                    原采集任务
                    <select
                      id="construction-task"
                      aria-label="原采集任务"
                      value={config.task}
                      onChange={(e) => update({ ...config, task: e.target.value as ConstructionTask })}
                    >
                      <option value="">不估算资源，只看村民工时</option>
                      {Object.entries(CONSTRUCTION_TASKS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {showDistanceFields && (
                    <>
                      <label>
                        木金石单程（格）
                        <input
                          id="construction-walk"
                          {...walkError.props}
                          aria-label="施工停采木金石单程距离"
                          inputMode="decimal"
                          value={config.walk}
                          onChange={(e) => update({ ...config, walk: e.target.value })}
                        />
                        {walkError.hint}
                      </label>
                      <label>
                        农田单程（格）
                        <input
                          id="construction-farm"
                          {...farmError.props}
                          aria-label="施工停采农田单程距离"
                          inputMode="decimal"
                          value={config.farm}
                          onChange={(e) => update({ ...config, farm: e.target.value })}
                        />
                        {farmError.hint}
                      </label>
                    </>
                  )}
                </div>
              </div>
            </section>

            <ConstructionTechsCard
              available={available}
              result={result}
              open={techsOpen}
              onToggleOpen={() => setTechsOpenOverride(!techsOpen)}
              onToggleTech={(techId) => update({ ...config, techs: toggleConstructionTech(ctx, config, techId) })}
            />
          </fieldset>

          <details className="con-method-details ds-panel" data-testid="construction-method-details">
            <summary>
              <span>计算方式</span>
              <Icon name="chevron-down" />
            </summary>
            <div className="con-method-body">
              <p>
                实际单人工期 S = 修正后施工形态时间 ÷ 建造速率；多人工期 T(n) = 3S ÷ (n + 2)；总村民工时 W(n) = n × T(n)；停采量 = W(n) × 有效采集速率。
              </p>
              <p>
                数据固定为 DE Update {__DATA_SOURCES__.patch.build}。当前目录{' '}
                <span className="num nw">38 类</span>建筑中，<span className="num nw">37 类</span>
                可由村民建造；养鱼场由渔船建造，无法计算村民工时。特殊建造者与盟友施工加成暂不计算。
              </p>
              {result.warnings.length > 0 && (
                <ul className="construction-warnings">
                  {result.warnings.map((w, i) => (
                    <li key={`${w}-${i}`}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </div>

        <ConstructionResult
          config={config}
          building={currentBuilding}
          result={result}
          locked={locked}
          decodedErrors={decodedErrors}
          errors={errors}
          isTcAgeConflict={isTcAgeConflict}
          hasMissingShapeTech={hasMissingShapeTech}
          firstFieldErrorId={firstFieldErrorId}
          onReset={reset}
          onFocusBuilding={() => focusElementById('construction-building')}
          onFocusAge={() => focusElementById('construction-age')}
          onFocusShapeTech={handleFocusShapeTech}
          onFocusField={(id) => focusElementById(id)}
          onReturnToBuilders={() => focusElementById('construction-builders')}
        />
      </ToolGrid>
    </section>
  );
}
