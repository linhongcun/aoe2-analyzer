import { useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { civByEn, civs, type Core } from '../../../data';
import { TECH_AKA } from '../../../data/aliases';
import { classifyTechDataConsumption } from '../../../domain/techDetailCost';
import { techTypeMark } from '../../../domain/techDetailView';
import type { Tech } from '../../../domain/types';
import { TechReleaseBadge } from '../../../shared/ui/art';
import { CivAvailability } from '../../../shared/ui/CivAvailability';
import { DetailSource } from '../../../shared/ui/DetailBlocks';
import { DetailChapterNav, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { Icon } from '../../../shared/ui/Icon';
import { Linked, Loading } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { extractOriginTreeCiv } from '../logic/techDetailQuery';
import { uniqueValidCivs } from '../logic/techDetailSummary';
import { AgeBuildingRequirements } from './AgeBuildingRequirements';
import { BallisticsBoundaryNote } from './BallisticsBoundaryNote';
import ChargeAttack710 from './ChargeAttack710';
import { ConversionTechLink } from './ConversionTechLink';
import { MarketFeeTechLinks } from './MarketFeeTechLinks';
import { TechAffects } from './TechAffects';
import { TechCostChanges } from './TechCostChanges';
import { TechDetailShareCard } from './TechDetailShareCard';
import { TechEffectsSection } from './TechEffectsSection';
import { TechHeroCard } from './TechHeroCard';
import { TechPopulationChanges } from './TechPopulationChanges';
import { TechRelationsSection } from './TechRelationsSection';
import { TechResearchSidebarCard } from './TechResearchSidebarCard';
import { useTechDetailController } from './useTechDetailController';
import '../../../shared/ui/detailHeaderChips.css';
import './tech-detail.css';

interface TechNotesContentProps {
  readonly tech: Tech;
  readonly core: Core;
  readonly ageTech: 101 | 102 | 103 | null;
  readonly affectsHref: string;
}

function TechNotesContent({ tech, core, ageTech, affectsHref }: TechNotesContentProps) {
  if (tech.id === 408) {
    return (
      <>
        <p className="desc" data-t="spies-dynamic-note">
          目录列出的是单价。间谍按敌方村民人数计费，叛徒按模式单独计费，无法给出固定总价。
        </p>
        <details className="td-source td-truncated-source" data-t="spies-truncated-source">
          <summary>
            <Icon name="chevron-right" />
            <span>查看残缺原文</span>
          </summary>
          <p className="td-kicker td-truncated-warning">当前版本的中英文原文均有截断。</p>
          <p className="desc">
            <Linked text={tech.desc} nl wrapNums />
          </p>
          <p className="td-kicker" lang="en">
            {tech.descEn.replace(/\n/g, ' ')}
          </p>
        </details>
      </>
    );
  }

  return (
    <>
      {tech.desc.trim() && (
        <>
          <p className="desc">
            <Linked text={tech.desc} nl wrapNums />
          </p>
          <p className="td-kicker" lang="en">
            {tech.descEn.replace(/\n/g, ' ')}
          </p>
        </>
      )}
      {tech.id === 437 && (
        <p className="note">
          上方百分比为游戏内近似说明；请按具体规则的精确间隔系数阅读。
          <Link className="community-tool-entry" to={`/tech/${tech.id}${affectsHref}`}>
            查看精确间隔与DE来源
          </Link>
        </p>
      )}
      {(tech.id === 45 || tech.id === 46) && <ConversionTechLink />}
      <MarketFeeTechLinks techId={tech.id} />
      {tech.id === 93 && <BallisticsBoundaryNote techs={core.techs} />}
      {ageTech !== null && <AgeBuildingRequirements techId={ageTech} buildings={core.buildings} />}
      {tech.id === 884 && <ChargeAttack710 />}
    </>
  );
}

export default function TechDetail() {
  const { id = '' } = useParams();
  const errorListRef = useRef<HTMLDivElement>(null);
  const ctrl = useTechDetailController(id);

  if (ctrl.coreRes.pending && !ctrl.core) {
    return (
      <section id="tech" className="pane td">
        <div className="td-full-state ds-panel" role="status">
          <Loading />
          <p>正在读取科技资料…</p>
        </div>
      </section>
    );
  }

  if (ctrl.coreRes.error && !ctrl.core) {
    return (
      <section id="tech" className="pane td">
        <div className="td-full-state ds-panel" role="alert">
          <h1>科技资料加载失败</h1>
          <button type="button" className="ds-cta-primary" onClick={ctrl.coreRes.retry}>
            重试
          </button>
        </div>
      </section>
    );
  }

  const { core, tech } = ctrl;
  if (!core || !tech) {
    return (
      <section id="tech" className="pane td">
        <div className="td-full-state ds-panel" data-t="tech-not-found">
          <h1>未找到这项科技</h1>
          <p className="td-kicker">这个编号在当前资料库中不存在，请返回科技目录查找。</p>
          <Link className="ds-cta-primary" to="/techs">
            返回科技目录
          </Link>
        </div>
      </section>
    );
  }

  const mark = techTypeMark(tech.type);
  const civsTitle = mark.kind === 'unique' ? '所属文明' : '可研究文明';
  const building = core.buildingById[tech.b];
  const validCivs = uniqueValidCivs(tech.civs);
  const aliases = TECH_AKA[tech.id]?.filter((name) => name.toLowerCase() !== tech.en.toLowerCase() && name !== tech.zh) ?? [];
  const consumption = classifyTechDataConsumption(tech, ctrl.rawEntries.length > 0, {
    unitById: core.unitById,
    buildingById: core.buildingById,
  });
  const originTreeCivEn = extractOriginTreeCiv(ctrl.location.state);
  const originTreeCiv = originTreeCivEn ? civByEn(originTreeCivEn) : undefined;

  const chapterItems: DetailChapterItem[] = [
    { kind: 'button', id: 'tech-research', label: '效果', onClick: () => ctrl.jumpToChapter('research') },
    ...(ctrl.costChanges ? [{ kind: 'button' as const, id: 'tech-cost-changes', label: '费用变化', onClick: () => ctrl.jumpToChapter('cost') }] : []),
    ...(ctrl.popChanges
      ? [{ kind: 'button' as const, id: 'tech-population-changes', label: '人口空间', onClick: () => ctrl.jumpToChapter('population') }]
      : []),
    ...(ctrl.rawEntries.length > 0 ? [{ kind: 'button' as const, id: 'affects', label: '作用对象', onClick: () => ctrl.jumpToChapter('affects') }] : []),
    ...(ctrl.rawEntries.length > 0 && ctrl.hasNotes
      ? [{ kind: 'button' as const, id: 'tech-notes', label: '说明', onClick: () => ctrl.jumpToChapter('notes') }]
      : []),
    { kind: 'button', id: 'tech-links', label: '研究关系', onClick: () => ctrl.jumpToChapter('links') },
    { kind: 'button', id: 'tech-civs', label: '文明', onClick: () => ctrl.jumpToChapter('civs') },
    { kind: 'button', id: 'tech-history', label: '更新资料', onClick: () => ctrl.jumpToChapter('history') },
  ];

  const conflictCivObjs = ctrl.conflictCivs.map((en) => civByEn(en)).filter((c): c is NonNullable<typeof c> => Boolean(c));
  const notesContent = <TechNotesContent tech={tech} core={core} ageTech={ctrl.ageTech} affectsHref={ctrl.affectsHref} />;
  const mergedNotesContent = (
    <div className="td-notes-inline" id="tech-notes">
      {notesContent}
    </div>
  );

  return (
    <section id="tech" className="pane td">
      <DetailShell
        hero={
          <TechHeroCard
            tech={tech}
            building={building}
            aliases={aliases}
            entries={ctrl.rawEntries}
            validCivCount={validCivs.length}
            totalCivCount={civs.length}
            originTreeCiv={originTreeCiv}
            selectedCiv={ctrl.selectedCiv}
            cleanShareSearch={ctrl.cleanShareSearch}
            hasQueryError={ctrl.parsed.hasAnyError}
          />
        }
        chapterNav={<DetailChapterNav items={chapterItems} className="td-jump" routeKey={String(tech.id)} />}
        contextBar={
          ctrl.parsed.errors.length > 0 ? (
            <div ref={errorListRef} className="td-query-errors ds-panel" role="alert" data-t="tech-query-errors">
              <div className="td-query-errors-head">
                <Icon name="triangle-alert" />
                <strong>链接中的条件有误</strong>
              </div>
              <ul className="td-query-error-list">
                {ctrl.parsed.errors.map((err, idx) => (
                  <li key={err.id} className="td-query-error-item">
                    <span>{err.display}</span>
                    <button
                      type="button"
                      className="td-err-remove-btn"
                      data-t="remove-param-btn"
                      onClick={() => ctrl.handleRemoveErrorParam(err.key, idx, errorListRef.current)}
                    >
                      {err.removeLabel}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : undefined
        }
        mobileOrder="main-first"
        asideStickyMode="self"
        aside={
          <TechResearchSidebarCard
            tech={tech}
            core={core}
            building={building}
            trees={ctrl.trees}
            treesPending={ctrl.treesRes.pending && !ctrl.trees}
            treesError={ctrl.treesRes.error && !ctrl.trees}
            researchPending={ctrl.researchRes.pending && !ctrl.researchMod}
            researchError={ctrl.researchRes.error && !ctrl.researchMod}
            selectedCiv={ctrl.selectedCiv}
            selectedAge={ctrl.selectedAge}
            hasConditionError={ctrl.parsed.hasConditionError}
            qualification={ctrl.qualification}
            priceSchedule={ctrl.priceSchedule}
            hasEntries={ctrl.rawEntries.length > 0}
            hasSelectedTarget={Boolean(ctrl.selectedTarget)}
            onCivChange={ctrl.handleCivChange}
            onAgeChange={ctrl.handleAgeChange}
            onRetryResearch={ctrl.handleRetryResearch}
            onToolCta={ctrl.handleToolCta}
          />
        }
        asideLabel="研究条件"
        main={
          <TechEffectsSection
            tech={tech}
            entries={ctrl.rawEntries}
            units={core.units}
            unitById={core.unitById}
            fam={core.fam}
            techs={core.techs}
            allGroupCount={ctrl.allGroupCount}
            scopeGroupCount={ctrl.scopeGroupCount}
            civZh={ctrl.selectedCiv ? (civByEn(ctrl.selectedCiv)?.zh ?? ctrl.selectedCiv) : null}
            hasPartialPreview={Boolean(ctrl.costChanges || ctrl.popChanges)}
            hasNotes={ctrl.hasNotes}
            onJumpNotes={() => ctrl.jumpToChapter('notes')}
            notesContent={ctrl.rawEntries.length === 0 ? mergedNotesContent : undefined}
          />
        }
        mainRest={
          <>
            {ctrl.costChanges && (
              <TechCostChanges key={tech.id} view={ctrl.costChanges} unitById={core.unitById} buildingById={core.buildingById} techById={core.techById} />
            )}

            {ctrl.popChanges && <TechPopulationChanges key={tech.id} view={ctrl.popChanges} unitById={core.unitById} buildingById={core.buildingById} />}

            {ctrl.rawEntries.length > 0 && (
              <TechAffects
                tech={tech}
                core={core}
                entries={ctrl.selectedCiv ? ctrl.civFilteredEntries : ctrl.rawEntries}
                selectedCiv={ctrl.selectedCiv}
                qualification={ctrl.qualification}
                hasConditionError={ctrl.parsed.hasConditionError}
                trees={ctrl.trees}
                treesPending={ctrl.treesRes.pending && !ctrl.trees}
                treesError={ctrl.treesRes.error && !ctrl.trees}
                researchPending={ctrl.researchRes.pending && !ctrl.researchMod}
                researchError={ctrl.researchRes.error && !ctrl.researchMod}
                group={ctrl.parsed.group}
                query={ctrl.parsed.q}
                selectedTarget={ctrl.selectedTarget}
                activeRuleId={ctrl.activeRuleId}
                simPending={ctrl.shouldLoadSim && ctrl.simRes.pending && !ctrl.simMod}
                simError={ctrl.shouldLoadSim && ctrl.simRes.error && !ctrl.simMod}
                simResult={ctrl.simResult}
                excludedNotice={ctrl.excludedNotice}
                forceExpandedAll={ctrl.returnExpandState.key === ctrl.location.key && ctrl.returnExpandState.all}
                forceExpandedLineKey={ctrl.returnExpandState.key === ctrl.location.key ? ctrl.returnExpandState.lineKey : null}
                onGroupChange={ctrl.handleGroupChange}
                onQuerySubmit={ctrl.handleQuerySubmit}
                onClearFilters={ctrl.handleClearFilters}
                onSelectTarget={ctrl.handleSelectTarget}
                onClearCiv={() => ctrl.handleCivChange('')}
                onJumpConditions={() => ctrl.scrollToElement('tech-conditions', '#affciv')}
                onOpenCivPicker={() => {
                  const el = document.getElementById('affciv');
                  el?.scrollIntoView({ block: 'center' });
                  el?.focus({ preventScroll: true });
                  el?.click();
                }}
                onSwitchAge={ctrl.handleAgeChange}
                onRetrySim={ctrl.simRes.retry}
                onCaptureLeave={ctrl.handleCaptureLeave}
              />
            )}

            {ctrl.rawEntries.length > 0 && ctrl.hasNotes && (
              <section className="td-section ds-panel" id="tech-notes" aria-label={tech.id === 437 ? '游戏内说明（近似）' : '游戏说明'}>
                <h2 tabIndex={-1}>{tech.id === 437 ? '游戏内说明（近似）' : '游戏说明'}</h2>
                {notesContent}
              </section>
            )}

            <TechRelationsSection
              tech={tech}
              selectedCiv={ctrl.selectedCiv}
              selectedAge={ctrl.selectedAge}
              relations={ctrl.relations}
              pending={ctrl.researchRes.pending && !ctrl.researchMod}
              error={ctrl.researchRes.error && !ctrl.researchMod}
              onRetry={ctrl.handleRetryResearch}
            />

            <section className="td-section ds-panel" id="tech-civs" aria-label={civsTitle}>
              <CivAvailability
                entityKey={`tech-${tech.id}`}
                entityKind="tech"
                title={civsTitle}
                headingLevel={2}
                civs={validCivs}
                contextCiv={ctrl.selectedCiv || undefined}
              />
              {conflictCivObjs.length > 0 && (
                <div className="td-civ-conflicts ds-subcard" data-t="civ-conflicts">
                  <p className="td-kicker">
                    <Icon name="triangle-alert" />
                    <span>
                      {'目录包含 '}
                      <span className="num nw">{`${conflictCivObjs.length} 个`}</span>
                      {`资格待核的文明：${conflictCivObjs.map((c) => c.zh).join('、')}。`}
                    </span>
                  </p>
                  <div className="td-conflict-chips ds-wrap">
                    {conflictCivObjs.map((c) => (
                      <Link key={c.en} className="td-conflict-chip" to={`/civ/${c.en}`}>
                        <span>{c.zh}</span>
                        <span className="td-badge is-warn">待核</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="td-section ds-panel" id="tech-history" aria-label="更新资料" data-t="tech-history">
              <div className="td-section-head">
                <h2 tabIndex={-1}>更新资料</h2>
                <TechReleaseBadge t={tech} large />
              </div>
              <p className="td-kicker">暂未收录该科技的改动记录</p>
              <p className="td-kicker td-history-meta">
                <span className="num nw">{`数据版本 DE ${DATA_SOURCES.patch?.build ?? ''}`}</span>
                <span> · </span>
                <Link className="ulink" to="/about-data">
                  数据说明
                </Link>
              </p>
            </section>
          </>
        }
        footer={
          <>
            <TechDetailShareCard
              tech={tech}
              entries={ctrl.rawEntries}
              validCivCount={validCivs.length}
              totalCivCount={civs.length}
              hasQueryError={ctrl.parsed.hasAnyError}
              cleanShareSearch={ctrl.cleanShareSearch}
              simResult={ctrl.simResult}
            />
            <DetailSource note={consumption.sourceNote} />
          </>
        }
      />
    </section>
  );
}
