/** 独立科技模拟器工作台（#/simulator，打开即可算，Issue 1912）。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { parsePath, useLocation, useNavigate } from 'react-router-dom';
import type { Core } from '../../../data';
import { TEAM_BONUSES, unitRelicBonus } from '../../../domain/effects';
import { collapse } from '../../../domain/family';
import { sharePageUrl } from '../../../domain/sharePage';
import { buildSimEffectiveCost } from '../../../domain/simEffectiveCost';
import { summarizeSimResearch } from '../../../domain/simResearchCost';
import { allNumeric, baseStats, civBonusNotes, makeSimContext, simTechs, simulate } from '../../../domain/simulator';
import {
  applyWorkbenchPreset,
  clearLastSimMemory,
  encodeReadyStateQuery,
  readLastSimMemory,
  resolveFormSwitchTarget,
  resolveSimWorkbenchState,
  resolveTierSwitchTarget,
  SIM_RESET_NOTICE,
  toggleWorkbenchTech,
  transitionToAge,
  transitionToCiv,
  transitionToUnit,
  writeLastSimMemory,
  type SimCatalogInput,
  type SimReadyState,
  type StorageLike,
} from '../../../domain/simWorkbench';
import type { Trees } from '../../../domain/types';
import { CalcDock } from '../../../shared/ui/CalcDock';
import { Icon } from '../../../shared/ui/Icon';
import { ToolPageHeader } from '../../../shared/ui/ToolPageHeader';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { Loading } from '../../../shared/ui/widgets';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { SimConfigCard } from './SimConfigCard';
import { SimLiveSummaryBar } from './SimLiveSummaryBar';
import { SimResultColumn } from './SimResultColumn';
import { SimTechColumn } from './SimTechColumn';
import { SimUncalculableCard } from './SimUncalculableCard';
import './simWorkbench.css';

function safeLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export default function SimulatorWorkbench() {
  const { core, trees, retry } = useCoreTrees();
  if (core.data && trees.data) {
    return <SimulatorWorkbenchReady core={core.data} trees={trees.data} />;
  }
  const hasError = core.error || trees.error;
  return (
    <section id="simwork" className="pane" data-testid="simulator-workbench">
      <ToolPageHeader kicker="TECH SIMULATOR" title="科技模拟器" description="勾选科技，马上看属性变化和研究费用。" />
      {hasError ? (
        <section className="simw-error-card is-bad ds-stack-md" role="alert">
          <h2>资料加载失败</h2>
          <p>单位或科技树资料暂时无法载入，请重试。</p>
          <div className="simw-error-actions ds-row-wrap">
            <button type="button" className="simw-primary-btn ds-center" onClick={retry}>
              重试加载
            </button>
          </div>
        </section>
      ) : (
        <Loading />
      )}
    </section>
  );
}

interface NoticeBinding {
  search: string;
  text: string;
}

function SimulatorWorkbenchReady({ core, trees }: { core: Core; trees: Trees }) {
  const location = useLocation();
  const navigate = useNavigate();
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const [memoryRev, setMemoryRev] = useState(0);
  const [noticeState, setNoticeState] = useState<NoticeBinding | null>(null);

  const ctx = useMemo(() => makeSimContext(core.techs, trees), [core.techs, trees]);
  const catalog = useMemo<SimCatalogInput>(
    () => ({ units: core.units, unitById: core.unitById, techById: core.techById, fam: core.fam }),
    [core.units, core.unitById, core.techById, core.fam],
  );
  const unitList = useMemo(() => collapse(core.units, core.fam).filter((entry) => entry.u.civs.length > 0), [core.units, core.fam]);

  const memory = useMemo(() => {
    void memoryRev;
    return readLastSimMemory(safeLocalStorage());
  }, [memoryRev]);

  const state = useMemo(() => resolveSimWorkbenchState(location.search, memory, catalog, ctx), [location.search, memory, catalog, ctx]);

  const canonicalSearch = state.mode === 'ready' ? encodeReadyStateQuery(state) : null;
  const shareStateKey = canonicalSearch ?? location.search;
  const share = useShareLink({ stateKey: shareStateKey });

  useEffect(() => {
    if (state.mode !== 'ready' || !state.explicitUrl || !canonicalSearch || canonicalSearch === location.search) return;
    const rawHash = window.location.hash;
    const parsed = parsePath(rawHash.startsWith('#') ? rawHash.slice(1) : rawHash);
    const livePath = parsed.pathname ? (parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`) : '';
    const liveSearch = parsed.search ?? '';
    if (livePath !== '/simulator' || liveSearch !== location.search) return;
    navigate({ pathname: '/simulator', search: canonicalSearch }, { replace: true });
  }, [state.mode, state.explicitUrl, canonicalSearch, location.search, navigate]);

  const visibleNotice = noticeState && noticeState.search === location.search ? noticeState.text : null;

  const commitReady = (next: SimReadyState, options: { persistMemory?: boolean; noticeMode: 'keep' | 'replace'; nextNotice?: string | null }) => {
    const nextSearch = encodeReadyStateQuery(next);
    if (options.persistMemory) {
      writeLastSimMemory(safeLocalStorage(), next.resolved.unit.id, next.civ);
      setMemoryRev((n) => n + 1);
    }
    if (options.noticeMode === 'replace') {
      setNoticeState(options.nextNotice ? { search: nextSearch, text: options.nextNotice } : null);
    } else {
      setNoticeState((cur) => (cur && cur.search === location.search ? { search: nextSearch, text: cur.text } : null));
    }
    if (nextSearch !== location.search) {
      navigate({ pathname: '/simulator', search: nextSearch }, { replace: true });
    }
  };

  const handleSelectUnit = (unitId: number) => {
    const res = transitionToUnit(state, unitId, catalog, ctx);
    if (!res) return;
    if (res.next.mode === 'ready') {
      commitReady(res.next, { persistMemory: true, noticeMode: 'replace', nextNotice: res.notice });
    } else {
      const nextSearch = `?u=${res.next.resolved.unit.id}`;
      setNoticeState(null);
      navigate({ pathname: '/simulator', search: nextSearch }, { replace: true });
    }
  };

  const handleSwitchTier = (tier: 'base' | 'elite') => {
    if (state.mode !== 'ready' && state.mode !== 'untrainable') return;
    const targetId = resolveTierSwitchTarget(state.resolved, core.fam, tier);
    if (targetId !== null) handleSelectUnit(targetId);
  };

  const handleSwitchForm = (form: 'main' | 'sub') => {
    if (state.mode !== 'ready' && state.mode !== 'untrainable') return;
    const targetId = resolveFormSwitchTarget(state.resolved, form);
    if (targetId !== null) handleSelectUnit(targetId);
  };

  const handleSelectCiv = (nextCiv: string) => {
    if (state.mode !== 'ready' && state.mode !== 'untrainable') return;
    const res = transitionToCiv(state, nextCiv, catalog, ctx);
    if (res && res.next.mode === 'ready') {
      commitReady(res.next, { persistMemory: true, noticeMode: 'replace', nextNotice: res.notice });
    }
  };

  const handleSelectAge = (nextAge: number) => {
    if (state.mode !== 'ready') return;
    const res = transitionToAge(state, nextAge, catalog, ctx);
    if (res.next.mode === 'ready') {
      commitReady(res.next, { noticeMode: 'replace', nextNotice: res.notice });
    }
  };

  const handleToggleTech = (techId: number) => {
    if (state.mode !== 'ready') return;
    commitReady(toggleWorkbenchTech(state, techId, catalog, ctx), { noticeMode: 'keep' });
  };

  const handleApplyPreset = (scope: 'all' | 'clear' | number) => {
    if (state.mode !== 'ready') return;
    commitReady(applyWorkbenchPreset(state, scope, catalog, ctx), { noticeMode: 'keep' });
  };

  const handleSelectCmp = (nextCmp: string) => {
    if (state.mode !== 'ready') return;
    const safeCmp = nextCmp && state.resolved.owner.civs.includes(nextCmp) && nextCmp !== state.civ ? nextCmp : '';
    commitReady({ ...state, cmp: safeCmp, explicitUrl: true }, { noticeMode: 'keep' });
  };

  const handleChangeRelics = (relics: number) => {
    if (state.mode !== 'ready' || !state.relicBonus) return;
    const clamped = Math.max(0, Math.min(state.relicBonus.maxRelics, Math.floor(relics)));
    commitReady({ ...state, relics: clamped, explicitUrl: true }, { noticeMode: 'keep' });
  };

  const handleReset = () => {
    clearLastSimMemory(safeLocalStorage());
    setMemoryRev((n) => n + 1);
    share.reset();
    setNoticeState({ search: '', text: SIM_RESET_NOTICE });
    if (location.search !== '') navigate({ pathname: '/simulator', search: '' }, { replace: true });
  };

  const handleRestoreDefault = () => {
    clearLastSimMemory(safeLocalStorage());
    setMemoryRev((n) => n + 1);
    share.reset();
    setNoticeState(null);
    if (location.search !== '') navigate({ pathname: '/simulator', search: '' }, { replace: true });
  };

  const handleJumpResult = () => {
    const heading = resultHeadingRef.current;
    if (!heading) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    heading.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    heading.focus({ preventScroll: true });
  };

  const readyView = useMemo(() => {
    if (state.mode !== 'ready') return null;
    const unit = state.resolved.unit;
    const base = baseStats(unit);
    const cur = simulate(ctx, unit, state.civ, state.age, state.sel, new Set(), undefined, state.relics);
    const cmpStats = state.cmp ? simulate(ctx, unit, state.cmp, 4, allNumeric(simTechs(ctx, unit, state.cmp)), new Set()) : null;
    const cmpRelic = state.cmp && state.cmp !== state.civ ? unitRelicBonus(state.cmp, unit) : null;
    const effectiveCost = unit.formOrigin ? undefined : buildSimEffectiveCost(unit, 'unit', state.civ, state.age, state.sel, state.costTechs, cur.bt);
    const researchSummary = summarizeSimResearch(state.avail, state.sel, state.civ, state.age);
    const civNotes = civBonusNotes(unit, state.civ);
    const teamBonuses = TEAM_BONUSES.map(([civ, label, fn]) => ({ civ, label, ok: fn(unit) }));
    return { base, cur, cmpStats, cmpRelic, effectiveCost, researchSummary, civNotes, teamBonuses };
  }, [state, ctx]);

  return (
    <section id="simwork" className="pane" data-testid="simulator-workbench">
      <ToolPageHeader
        kicker="TECH SIMULATOR"
        title="科技模拟器"
        description="勾选科技，马上看属性变化和研究费用。"
        dock={
          <CalcDock
            note={share.status}
            actions={[
              {
                label: share.copied ? '已复制' : '复制链接',
                icon: 'copy',
                disabled: state.mode !== 'ready',
                onClick: () => {
                  if (state.mode !== 'ready' || !canonicalSearch) return;
                  void share.copy(() => sharePageUrl('/simulator', canonicalSearch, document.baseURI));
                },
              },
              {
                label: '重置',
                icon: 'rotate-ccw',
                onClick: handleReset,
              },
            ]}
          />
        }
      />

      {share.manualLink && (
        <div className="share-link-manual simw-manual-share" data-t="simw-manual-share">
          <label htmlFor="simw-manual-link">手动复制链接</label>
          <input id="simw-manual-link" type="text" readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}

      <SimConfigCard
        state={state}
        unitList={unitList}
        fam={core.fam}
        onSelectUnit={handleSelectUnit}
        onSwitchTier={handleSwitchTier}
        onSwitchForm={handleSwitchForm}
        onSelectCiv={handleSelectCiv}
        onSelectAge={handleSelectAge}
        onApplyPreset={handleApplyPreset}
        onSelectCmp={handleSelectCmp}
      />

      {visibleNotice && (
        <div className="simw-notice ds-alert" role="status" aria-live="polite" aria-atomic="true" data-t="simw-notice">
          <Icon name="info" className="ic simw-notice-ic" />
          <span className="simw-notice-text">{visibleNotice}</span>
          <button type="button" className="simw-notice-close ds-center" aria-label="关闭提示" onClick={() => setNoticeState(null)}>
            <Icon name="x" />
          </button>
        </div>
      )}

      {state.mode === 'ready' && readyView ? (
        <div className="simw-body">
          <SimTechColumn
            state={state}
            teamBonuses={readyView.teamBonuses}
            onToggleTech={handleToggleTech}
            onChangeRelics={handleChangeRelics}
            summaryBar={
              <SimLiveSummaryBar
                unit={state.resolved.unit}
                civ={state.civ}
                base={readyView.base}
                cur={readyView.cur}
                selectedCount={state.sel.size}
                summary={readyView.researchSummary}
                onJumpResult={handleJumpResult}
              />
            }
          />
          <SimResultColumn
            state={state}
            base={readyView.base}
            cur={readyView.cur}
            cmpStats={readyView.cmpStats}
            cmpRelic={readyView.cmpRelic}
            effectiveCost={readyView.effectiveCost}
            researchSummary={readyView.researchSummary}
            civNotes={readyView.civNotes}
            teamBonuses={readyView.teamBonuses}
            resultHeadingRef={resultHeadingRef}
          />
        </div>
      ) : state.mode !== 'ready' ? (
        <SimUncalculableCard state={state} onSwitchSuggestedCiv={handleSelectCiv} onRestoreDefault={handleRestoreDefault} />
      ) : null}
    </section>
  );
}
