import { useMemo, useState } from 'react';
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
import { useCoreTreesContext } from '../../shared/hooks/useCoreTreesContext';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { BuildingThumb } from '../../shared/ui/art';
import { CalculatorPageShell } from '../../shared/ui/CalculatorPageShell';
import { CivPicker } from '../../shared/ui/CivPicker';
import { EntityOptionPicker, type EntityOptionItem } from '../../shared/ui/EntityOptionPicker';
import { Icon } from '../../shared/ui/Icon';
import { NumberStepper } from '../../shared/ui/NumberStepper';
import { focusCalculatorControl, hashShareUrl, makeFieldHint, useMediaQuery } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { parseBuilderCount } from './constructionFormat';
import { ConstructionResult } from './ConstructionResult';
import { ConstructionTechsCard } from './ConstructionTechsCard';
import './construction.css';

const QUICK_BUILDERS = [1, 2, 4, 6, 8] as const;
const OPENAGE_BUILD_SPEED_URL = 'https://github.com/SFTtech/openage/blob/master/doc/reverse_engineering/game_mechanics/build_speed.md';
const TC_NOTE_BUILDINGS = new Set([TOWN_CENTER_ID, 82, 79, 234, 235, 236, 1665]);
const CON_HEADER = {
  flush: true,
  title: '多人施工',
  description: '多派一名村民，能早多久完工？要多占多少工时？',
};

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
      <CalculatorPageShell
        className="construction-page ds-page"
        loadingTestId="construction-loading"
        header={CON_HEADER}
        loadState={loadError ? { status: 'error', onRetry: retry } : { status: 'loading' }}
      />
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

  const result = calculateConstruction(ctx, config);
  const errors = [...decodedErrors, ...result.errors];
  const locked = decodedErrors.length > 0;
  const available = constructionTechs(ctx, config);
  const buildings = constructionBuildings(ctx, config);
  const currentBuilding = ctx.core.buildingById[config.buildingId];
  const buildingOutOfScope = Boolean(currentBuilding && !buildings.some((b) => b.id === currentBuilding.id));
  const buildingOptions = useMemo<EntityOptionItem[]>(() => {
    const list: EntityOptionItem[] = [];
    if (buildingOutOfScope && currentBuilding) {
      list.push({
        value: String(currentBuilding.id),
        label: currentBuilding.zh,
        en: currentBuilding.en,
        py: currentBuilding.py,
        pyi: currentBuilding.pyi,
        disabled: true,
        disabledNote: '当前不可用',
        badges: [{ text: '当前不可用', tone: 'muted' }],
        icon: <BuildingThumb pic={currentBuilding.pic} dimmed />,
        dataAttrs: { 'data-building': String(currentBuilding.id) },
      });
    }
    for (const b of buildings) {
      list.push({
        value: String(b.id),
        label: b.zh,
        en: b.en,
        py: b.py,
        pyi: b.pyi,
        ...(b.id === 199 ? { badges: [{ text: '非村民施工', tone: 'warn' as const }] } : {}),
        icon: <BuildingThumb pic={b.pic} />,
        dataAttrs: { 'data-building': String(b.id) },
      });
    }
    return list;
  }, [buildingOutOfScope, buildings, currentBuilding]);
  const validBuilders = parseBuilderCount(config.builders);

  const shapeChain = constructionShapeUnlockChain(ctx, config.buildingId);
  const missingShapeTechIds = shapeChain.filter((id) => !result.selected.has(id));
  const hasMissingShapeTech = !locked && missingShapeTechIds.length > 0;
  const techsOpen = hasMissingShapeTech ? true : (techsOpenOverride ?? !isNarrow);
  const isTcAgeConflict = !locked && config.buildingId === TOWN_CENTER_ID && result.errors.some((e) => e.includes('城镇中心'));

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
    requestAnimationFrame(() => focusCalculatorControl('construction-builders'));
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

  const showTcNote = config.civ === 'Sicilians' || TC_NOTE_BUILDINGS.has(config.buildingId);
  const showDistanceFields = config.task !== '' || Boolean(result.fieldErrors.walk || result.fieldErrors.farm);

  const handleFocusShapeTech = () => {
    setTechsOpenOverride(true);
    const firstMissing = missingShapeTechIds[0];
    requestAnimationFrame(() =>
      focusCalculatorControl(firstMissing !== undefined ? `construction-tech-${firstMissing}` : 'construction-techs-summary'),
    );
  };

  return (
    <CalculatorPageShell
      className="construction-page ds-page"
      pageTestId="construction-page"
      header={{
        ...CON_HEADER,
        dock: {
          note: shareStatus,
          resultId: 'construction-result-title',
          actions: [
            { label: '复制方案链接', icon: 'copy', primary: true, disabled: errors.length > 0, onClick: () => void onCopy() },
            { label: '重置', icon: 'rotate-ccw', onClick: reset },
          ],
        },
      }}
      manualShare={manualLink ? { label: '方案链接', value: manualLink, textarea: true, ariaLabel: '方案链接' } : undefined}
      banners={
        locked || scopeNotice ? (
          <>
            {locked && (
              <p className="con-locked-banner ds-row" data-testid="construction-locked-banner">
                <Icon name="triangle-alert" />
                <span>链接有误，编辑和复制已锁定。请重置方案。</span>
              </p>
            )}
            {scopeNotice && (
              <p className="con-scope-notice" role="status" data-testid="construction-scope-notice">
                {scopeNotice}
              </p>
            )}
          </>
        ) : undefined
      }
      gridClassName="construction-grid"
      form={
        <div className="con-left-col">
          <fieldset className="con-settings-stack" disabled={locked}>
            <section className="ds-card-lg construction-card" aria-labelledby="construction-cond-title">
              <div className="con-step-head">
                <span className="ds-step-badge" aria-hidden="true">1</span>
                <h2 id="construction-cond-title">施工条件</h2>
              </div>
              <div className="construction-settings ds-grid-2 ds-collapse-mobile">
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
                <div className="construction-field construction-wide">
                  <label htmlFor="construction-building">建筑</label>
                  <EntityOptionPicker
                    id="construction-building"
                    label="施工建筑"
                    dialogTitle="选择施工建筑"
                    searchable
                    searchPlaceholder="搜索建筑、英文或拼音"
                    searchAriaLabel="搜索建筑"
                    emptySearchText="没有匹配的建筑"
                    emptyOptionsText="当前没有可选建筑"
                    popoverPreset="building"
                    value={String(config.buildingId)}
                    options={buildingOptions}
                    disabled={locked || buildings.length === 0}
                    fallback={
                      buildingOutOfScope && currentBuilding
                        ? {
                            label: currentBuilding.zh,
                            icon: <BuildingThumb pic={currentBuilding.pic} dimmed />,
                            badges: [{ text: '当前不可用', tone: 'muted' }],
                            statusText: '当前不可用',
                          }
                        : undefined
                    }
                    onChange={(v) => update({ ...config, buildingId: Number(v) })}
                  />
                  {buildings.length === 0 && <span className="con-field-note">当前没有可选建筑，请改选文明或时代。</span>}
                </div>
              </div>
              <label className="construction-check con-tc-check ds-row ds-touch-y">
                <input
                  id="construction-has-tc"
                  type="checkbox"
                  checked={config.hasTownCenter}
                  onChange={(e) => update({ ...config, hasTownCenter: e.target.checked })}
                />
                <span>已完成过首座城镇中心</span>
              </label>
              {showTcNote && (
                <p className="note con-tc-hint">取消勾选表示首座尚未建成。该条件也影响西西里城堡与防御工事的加成。</p>
              )}
            </section>

            <section className="ds-card-lg construction-card" aria-labelledby="construction-villagers-title">
              <div className="con-step-head">
                <span className="ds-step-badge" aria-hidden="true">2</span>
                <h2 id="construction-villagers-title">分配村民</h2>
              </div>
              <div className="con-steppers-grid ds-grid-2">
                {([
                  ['construction-builders', '施工人数', config.builders, buildersError, (v: string) => update({ ...config, builders: v })],
                  ['construction-baseline', '基准人数', config.baseline, baselineError, (v: string) => update({ ...config, baseline: v })],
                ] as const).map(([id, label, value, err, onChange]) => (
                  <div className="con-stepper-field" key={id}>
                    <label htmlFor={id}>{label}</label>
                    <NumberStepper
                      id={id}
                      value={value}
                      min={1}
                      max={CONSTRUCTION_LIMIT}
                      parse={parseBuilderCount}
                      classPrefix="con-stepper"
                      inputLabel={label}
                      fieldLabel={label}
                      invalid={Boolean(err.props['aria-invalid'])}
                      describedBy={err.props['aria-describedby']}
                      disabled={locked}
                      onChange={onChange}
                    />
                    {err.hint}
                  </div>
                ))}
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
                  <p className="con-quick-replaced ds-muted-xs" data-testid="construction-slider-replaced">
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
                      className={`construction-chip ds-surface ds-center ds-touch-y${validBuilders === count ? ' is-active' : ''}`}
                      aria-pressed={validBuilders === count}
                      onClick={() => update({ ...config, builders: String(count) })}
                    >
                      <span className="num nw">{count} 人</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="con-task-section">
                <div className="construction-settings ds-grid-2 ds-collapse-mobile">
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
                        <option key={key} value={key}>{label}</option>
                      ))}
                    </select>
                  </label>
                  {showDistanceFields && (
                    ([
                      ['construction-walk', '木金石单程（格）', '施工停采木金石单程距离', config.walk, walkError, (walk: string) => update({ ...config, walk })],
                      ['construction-farm', '农田单程（格）', '施工停采农田单程距离', config.farm, farmError, (farm: string) => update({ ...config, farm })],
                    ] as const).map(([id, label, ariaLabel, value, err, onChange]) => (
                      <label key={id}>
                        {label}
                        <input id={id} {...err.props} aria-label={ariaLabel} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
                        {err.hint}
                      </label>
                    ))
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

          <details className="con-method-details ds-card-lg" data-testid="construction-method-details">
            <summary>
              <span>计算方式</span>
              <Icon name="chevron-down" />
            </summary>
            <div className="con-method-body">
              <p>实际单人工期 S = 修正后施工形态时间 ÷ 建造速率；多人工期 T(n) = 3S ÷ (n + 2)；总村民工时 W(n) = n × T(n)；停采量 = W(n) × 有效采集速率。</p>
              <p>
                数据固定为 DE Update {__DATA_SOURCES__.patch.build}。当前目录{' '}
                <span className="num nw">38 类</span>建筑中，<span className="num nw">37 类</span>
                可由村民建造；养鱼场由渔船建造，无法计算村民工时。特殊建造者与盟友施工加成暂不计算。
              </p>
              {result.warnings.length > 0 && (
                <ul className="construction-warnings">
                  {result.warnings.map((w, i) => <li key={`${w}-${i}`}>{w}</li>)}
                </ul>
              )}
            </div>
          </details>
        </div>
      }
      result={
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
          onFocusBuilding={() => focusCalculatorControl('construction-building')}
          onFocusAge={() => focusCalculatorControl('construction-age')}
          onFocusShapeTech={handleFocusShapeTech}
          onFocusField={(id) => focusCalculatorControl(id)}
          onReturnToBuilders={() => focusCalculatorControl('construction-builders')}
        />
      }
      footer={{
        layout: 'split-single',
        related: currentBuilding
          ? {
              label: '相关工具',
              links: [{ to: `/building/${currentBuilding.id}`, label: `查看${currentBuilding.zh}详情` }],
            }
          : undefined,
        notes: (
          <div className="tool-foot-source-block">
            <span className="tool-foot-source-label" aria-hidden="true">算法依据（外链）</span>
            <a
              className="tool-foot-ext-link"
              href={OPENAGE_BUILD_SPEED_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="公开多人施工规则（算法依据，外链）"
            >
              <span>公开多人施工规则</span>
              <Icon name="external-link" />
            </a>
          </div>
        ),
      }}
    />
  );
}
