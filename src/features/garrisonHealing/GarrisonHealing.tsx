import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { coreCache, loadCore, loadTrees, treesCache, type Core } from '../../data';
import { unitTierOf } from '../../domain/family';
import { FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../../domain/gameIds';
import { getGarrisonBuildingAge } from '../../domain/garrisonGeneral';
import {
  DEFAULT_HEALING_CONFIG,
  availableHealingTechs,
  calculateGarrisonHealing,
  freeHealingTechs,
  getHealingBuildings,
  getHealingCandidates,
  readHealingConfig,
  resolveBuildingHealingHandoff,
  writeHealingConfig,
  type HealingConfig,
  type HealingContext,
} from '../../domain/garrisonHealing';
import type { Trees } from '../../domain/types';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { hashShareUrl, ManualShareLink, ToolFooter, ToolGrid, useMediaQuery } from '../../shared/ui/ToolShell';
import type { UnitOptionFallback, UnitOptionItem } from '../../shared/ui/UnitOptionPicker';
import { useShareLink } from '../../shared/ui/useShareLink';
import { candidateEntries, ENTRY_LABEL, HealingConfigPanel } from './HealingConfigPanel';
import { HealingHerbalCompare, HealingResultPanel } from './HealingResultPanel';
import { describeHealingIncomingSource, healingSharePolicy } from './healingDisplay';
import './garrisonHealing.css';

export default function GarrisonHealing() {
  const [data, setData] = useState<{ core: Core | null; trees: Trees | null; error: boolean }>(() => ({
    core: coreCache,
    trees: treesCache,
    error: false,
  }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (data.core && data.trees) return;
    let alive = true;
    Promise.all([loadCore(), loadTrees()])
      .then(([core, trees]) => {
        if (alive) setData({ core, trees, error: false });
      })
      .catch(() => {
        if (alive) setData((prev) => ({ ...prev, error: true }));
      });
    return () => {
      alive = false;
    };
  }, [attempt, data.core, data.trees]);

  if (!data.core || !data.trees) {
    return (
      <section className="pane healing-page" data-testid="garrison-healing-page">
        <ToolPageHeader kicker="GARRISON HEALING" title="驻军回血" description="估算一个驻留对象的恢复时间，对照草药生效前后。" />
        {data.error ? (
          <section className="healing-card ds-panel healing-load-card" data-testid="healing-load-error" role="alert">
            <h2>计算资料加载失败</h2>
            <p className="healing-note">已保留当前条件。重新加载后再计算和分享。</p>
            <button
              type="button"
              className="healing-action-btn"
              onClick={() => {
                setData({ core: coreCache, trees: treesCache, error: false });
                setAttempt((n) => n + 1);
              }}
            >
              <Icon name="refresh-cw" />
              <span>重新加载</span>
            </button>
          </section>
        ) : (
          <section className="healing-card ds-panel healing-load-card" data-testid="healing-loading" aria-busy="true">
            <p className="ds-row">
              <Icon name="clock" />
              <span>正在加载计算资料</span>
            </p>
          </section>
        )}
      </section>
    );
  }

  return <HealingBody ctx={{ core: data.core, trees: data.trees }} />;
}

function HealingBody({ ctx }: { ctx: HealingContext }) {
  const [, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const source = location.search;
  const isCompactLayout = useMediaQuery('(max-width: 1023px)');

  const handoff = useMemo(() => resolveBuildingHealingHandoff(source, { core: ctx.core, trees: ctx.trees }), [source, ctx.core, ctx.trees]);
  const decoded = useMemo(
    () =>
      handoff.kind === 'resolved'
        ? { config: handoff.config, errors: [] as string[] }
        : readHealingConfig(new URLSearchParams(source), { core: ctx.core, trees: ctx.trees }, source),
    [handoff, source, ctx.core, ctx.trees],
  );

  useEffect(() => {
    if (handoff.kind === 'resolved') setParams(handoff.canonicalParams, { replace: true });
  }, [handoff, setParams]);

  const [draft, setDraft] = useState({ source, config: decoded.config });
  const [observedKey, setObservedKey] = useState(location.key);
  const [incomingRawSearch, setIncomingRawSearch] = useState<string | null>(source);
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const [autoChangeNotice, setAutoChangeNotice] = useState('');

  const lastEditedIdRef = useRef<string | null>(null);
  const condToggleBtnRef = useRef<HTMLButtonElement>(null);

  if (draft.source !== source || observedKey !== location.key) {
    setDraft({ source, config: decoded.config });
    setObservedKey(location.key);
    if (navigationType !== 'REPLACE') {
      setIncomingRawSearch(source);
      setAutoChangeNotice('');
    }
  }
  const config = draft.source === source ? draft.config : decoded.config;

  const share = useShareLink({
    stateKey: JSON.stringify([source, config]),
    successMessage: '链接已复制。',
    failureMessage: '自动复制失败，请手动复制下方链接。',
  });

  const result = calculateGarrisonHealing(ctx, config);
  const buildings = getHealingBuildings(ctx);
  const candidates = getHealingCandidates(ctx, config);
  const candidate = candidates.find((u) => u.id === config.unitId);
  const entryOptions = candidateEntries(candidate);
  const availableTechs = availableHealingTechs(ctx, config);
  const freeSet = new Set(freeHealingTechs(ctx, config));
  const selectedSet = new Set([...result.selected, ...freeSet]);
  const locked = decoded.errors.length > 0;
  const errors = [...new Set([...decoded.errors, ...result.errors])];
  const currentHpError = !locked ? result.fieldErrors.currentHp : undefined;
  const targetHpError = !locked ? result.fieldErrors.targetHp : undefined;

  const lookupUnit = (id: number) => ctx.core.unitById[id] ?? (id === FEMALE_VILLAGER_ID ? ctx.core.unitById[VILLAGER_UNIT_ID] : undefined);
  const currentBuilding = ctx.core.buildingById[config.buildingId];
  const currentUnit = lookupUnit(config.unitId);
  const unitName =
    candidate?.zh ??
    (config.unitId === FEMALE_VILLAGER_ID ? '女村民' : (currentUnit?.zh ?? ctx.core.buildingById[config.unitId]?.zh ?? `单位 ${config.unitId}`));

  const unitOptions: UnitOptionItem[] = candidates.map((unit) => {
    const catUnit = lookupUnit(unit.id);
    return {
      value: String(unit.id),
      unitId: catUnit?.id,
      zh: unit.zh,
      en: unit.en,
      pic: catUnit?.pic ?? null,
      tier: unitTierOf(unit.id, ctx.core.fam),
      triggerMeta: unit.category,
      optionMeta: unit.en ? `${unit.en} · ${unit.category}` : unit.category,
      py: catUnit?.py,
      pyi: catUnit?.pyi,
      keywords: [unit.category],
    };
  });
  let unitFallback: UnitOptionFallback | undefined;
  if (!candidate) {
    const knownZh = config.unitId === FEMALE_VILLAGER_ID ? '女村民' : (currentUnit?.zh ?? ctx.core.buildingById[config.unitId]?.zh);
    unitFallback = { zh: knownZh ?? `单位 ${config.unitId}`, pic: currentUnit?.pic ?? null, tier: unitTierOf(config.unitId, ctx.core.fam), unknown: !knownZh };
  }

  const sharePolicy = healingSharePolicy({ locked, result, config, hasCandidates: candidates.length > 0, ready: true });
  const hasHerbalAvailable = availableTechs.some((t) => t.id === 441);
  const isHerbalFree = freeSet.has(441);
  const isHerbalActive = selectedSet.has(441);
  const sourceNote = !locked && incomingRawSearch !== null ? describeHealingIncomingSource(incomingRawSearch) : null;

  const update = (next: HealingConfig, notice = '') => {
    if (locked) return;
    setIncomingRawSearch(null);
    setAutoChangeNotice(notice);
    setDraft({ source, config: next });
    share.reset();
    const nextResult = calculateGarrisonHealing(ctx, next);
    const nextCandidates = getHealingCandidates(ctx, next);
    if (nextCandidates.length > 0 && nextResult.status !== 'invalid' && !(nextResult.status === 'ineligible' && next.entry !== 'deposit')) {
      setParams(writeHealingConfig(next), { replace: true });
    }
  };

  const changeContext = (patch: Partial<HealingConfig>) => {
    let next: HealingConfig = { ...config, ...patch, techs: [] };
    const notes: string[] = [];
    if (config.techs.length > 0) notes.push('已清空自选科技');
    const allowed = buildings.filter((b) => b.civs.includes(next.civ) && getGarrisonBuildingAge(b, next.civ, ctx.trees) <= next.age);
    if (!allowed.some((b) => b.id === next.buildingId) && allowed[0]) {
      next = { ...next, buildingId: allowed[0].id };
      notes.push(`建筑已切换为${allowed[0].zh}`);
    }
    const units = getHealingCandidates(ctx, next);
    const unit = units.find((item) => item.id === next.unitId) ?? units.find((item) => item.id === 83) ?? units[0];
    const unitEntries = candidateEntries(unit);
    if (unit) {
      const nextEntry = unitEntries.includes(next.entry) ? next.entry : (unitEntries[0] ?? 'enter');
      if (unit.id !== next.unitId) notes.push(`对象已切换为${unit.zh}`);
      if (nextEntry !== next.entry) notes.push(`方式已切换为${ENTRY_LABEL[nextEntry]}`);
      next = { ...next, unitId: unit.id, entry: nextEntry };
    }
    update(next, notes.length ? `${notes.join('，')}。` : '');
  };

  const reset = () => {
    const next = { ...DEFAULT_HEALING_CONFIG, techs: [] };
    const params = writeHealingConfig(next);
    setIncomingRawSearch('');
    setAutoChangeNotice('');
    setDraft({ source: '?' + params.toString(), config: next });
    setParams(params, { replace: true });
    share.reset();
  };

  const focusFieldById = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (!el) return false;
    const focusable = el.matches('input, select, button, textarea, [tabindex]')
      ? (el as HTMLElement)
      : el.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), button:not(:disabled)');
    const target = focusable ?? (el as HTMLElement);
    target.scrollIntoView({ block: 'center', behavior: 'auto' });
    target.focus({ preventScroll: true });
    return true;
  }, []);

  const focusConditionTarget = useCallback(() => {
    if (currentHpError && focusFieldById('healing-current-hp')) return;
    if (targetHpError && focusFieldById('healing-target-hp')) return;
    if (candidates.length === 0 && focusFieldById('healing-building')) return;
    if (!candidate && focusFieldById('healing-unit')) return;
    if (result.status === 'ineligible' && config.entry !== 'deposit' && focusFieldById('healing-entry')) return;
    if (lastEditedIdRef.current && focusFieldById(lastEditedIdRef.current)) return;
    focusFieldById('healing-current-hp');
  }, [candidate, candidates.length, config.entry, currentHpError, focusFieldById, result.status, targetHpError]);

  const handleOpenOrReturnConditions = () => {
    if (isCompactLayout && !conditionsOpen) {
      setConditionsOpen(true);
      requestAnimationFrame(() => focusConditionTarget());
    } else {
      focusConditionTarget();
    }
  };

  const handleCollapseConditions = () => {
    setConditionsOpen(false);
    requestAnimationFrame(() => {
      condToggleBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      condToggleBtnRef.current?.focus({ preventScroll: true });
    });
  };

  const handleJumpToResult = useCallback(() => {
    const target = document.getElementById('healing-result-title');
    if (!target) return;
    target.scrollIntoView({ block: 'start', behavior: 'auto' });
    target.focus({ preventScroll: true });
  }, []);

  const hasErrorState = Boolean(currentHpError || targetHpError || candidates.length === 0 || result.status === 'invalid' || (result.status === 'ineligible' && config.entry !== 'deposit'));
  const condBtnLabel = conditionsOpen ? '回到条件' : hasErrorState ? '修正条件' : '调整条件';

  const actionsSlot = (
    <div className="healing-actions-wrap">
      <div className="healing-actions ds-row-wrap">
        {sharePolicy.mode !== 'locked' && (
          <button
            type="button"
            className={sharePolicy.mode === 'disabled' ? 'healing-action-btn' : 'healing-action-btn is-primary'}
            disabled={sharePolicy.mode === 'disabled'}
            data-testid="healing-share-btn"
            onClick={() => {
              if (sharePolicy.mode !== 'disabled') {
                void share.copy(() => hashShareUrl('/garrison-healing', writeHealingConfig(config).toString(), true));
              }
            }}
          >
            <Icon name={share.copied ? 'check' : 'copy'} />
            <span>{share.copied ? '链接已复制' : sharePolicy.buttonLabel}</span>
          </button>
        )}
        {isCompactLayout && !locked && (
          <button
            ref={condToggleBtnRef}
            type="button"
            className="healing-action-btn"
            data-testid="healing-conditions-toggle"
            aria-expanded={conditionsOpen}
            aria-controls="healing-conditions-drawer"
            onClick={handleOpenOrReturnConditions}
          >
            <Icon name="filter" />
            <span>{condBtnLabel}</span>
          </button>
        )}
        {!locked && (
          <button type="button" className="healing-action-btn" onClick={reset}>
            <Icon name="rotate-ccw" />
            <span>重置回血方案</span>
          </button>
        )}
      </div>
      {sharePolicy.hint && (
        <p className="healing-note healing-share-hint" data-testid="healing-share-hint">
          {sharePolicy.hint}
        </p>
      )}
      {share.status && (
        <p className="healing-note healing-share-status" data-testid="healing-share-status" {...share.statusProps}>
          {share.status}
        </p>
      )}
      {share.manualLink && <ManualShareLink label={sharePolicy.manualLabel} value={share.manualLink} className="healing-manual" />}
    </div>
  );

  const configPanel = (
    <HealingConfigPanel
      ctx={ctx}
      config={config}
      result={result}
      buildings={buildings}
      candidates={candidates}
      candidate={candidate}
      entryOptions={entryOptions}
      availableTechs={availableTechs}
      freeTechs={freeSet}
      selectedTechs={selectedSet}
      unitOptions={unitOptions}
      unitFallback={unitFallback}
      locked={locked}
      currentHpError={currentHpError}
      targetHpError={targetHpError}
      autoChangeNotice={autoChangeNotice}
      isCompactLayout={isCompactLayout}
      onUpdate={(next) => update(next)}
      onChangeContext={changeContext}
      onFieldTouch={(id) => {
        lastEditedIdRef.current = id;
      }}
      onJumpToResult={handleJumpToResult}
      onCollapseConditions={handleCollapseConditions}
    />
  );

  const resultPanel = (
    <HealingResultPanel
      config={config}
      result={result}
      building={currentBuilding}
      unit={currentUnit}
      unitName={unitName}
      hasCandidates={candidates.length > 0}
      locked={locked}
      errors={errors}
      hasHerbalAvailable={hasHerbalAvailable}
      isHerbalFree={isHerbalFree}
      isHerbalActive={isHerbalActive}
      sourceNote={sourceNote}
      actionsSlot={actionsSlot}
    />
  );

  const comparePanel = (
    <HealingHerbalCompare result={result} config={config} hasCandidates={candidates.length > 0} locked={locked} isHerbalActive={isHerbalActive} />
  );

  const relatedLinks = [
    ...(currentBuilding ? [{ to: `/building/${currentBuilding.id}?tab=garrison`, label: '查看驻军预览' }] : []),
    ...(currentBuilding ? [{ to: `/building/${currentBuilding.id}`, label: `查看${currentBuilding.zh}详情` }] : []),
    ...(currentUnit ? [{ to: `/unit/${currentUnit.id}`, label: `查看${currentUnit.zh}详情` }] : []),
    { to: '/siege', label: '攻城拆建筑（默认条件）' },
  ];

  return (
    <section className="pane healing-page" data-testid="garrison-healing-page">
      <ToolPageHeader kicker="GARRISON HEALING" title="驻军回血" description="估算一个驻留对象的恢复时间，对照草药生效前后。" />

      {locked && (
        <div role="alert" className="healing-error" data-testid="healing-link-error">
          <h2>链接无效，配置已锁定</h2>
          <p>请显式重置后重新配置。修改其他字段不会清除损坏链接。</p>
          <ul>
            {decoded.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          <button type="button" className="healing-action-btn is-primary" onClick={reset}>
            <Icon name="rotate-ccw" />
            <span>重置回血方案</span>
          </button>
        </div>
      )}

      <ToolGrid className="healing-columns">
        {isCompactLayout ? (
          <>
            {resultPanel}
            {conditionsOpen && !locked && configPanel}
            {comparePanel}
          </>
        ) : (
          <>
            {configPanel}
            <div className="healing-output">
              {resultPanel}
              {comparePanel}
            </div>
          </>
        )}
      </ToolGrid>

      <ToolFooter related={{ label: '相关入口', links: relatedLinks }}>
        <details className="healing-model-details" data-testid="healing-model-details">
          <summary>模型说明</summary>
          <p>
            固定数据版本：DE Update {__DATA_SOURCES__.patch.build}。建筑治疗速率、相关科技与治疗资格由固定 .dat 导出，驻留资格与驻军兼容性模型同源，最大 HP 与单位科技模型同源。
          </p>
          <p>仅估算 1 个已驻留、不再受伤的对象的建筑静态治疗；不计单位自身再生、僧侣主动治疗、范围治疗、往返行军与批次调度。尚未完成该版本客户端实测。</p>
          <p>
            <Link className="ulink" to="/about-data">
              查看本站数据来源
            </Link>
          </p>
        </details>
      </ToolFooter>
    </section>
  );
}
