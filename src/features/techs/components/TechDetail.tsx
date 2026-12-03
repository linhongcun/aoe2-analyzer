import { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { useCore, useTrees } from '../../../data/hooks';
import { AGE_ZH } from '../../../domain/ratings';
import { payoffEntryHref } from '../../../domain/ecoPayoff';
import { buildTechCostChangeView, buildTechPopulationChangeView, classifyTechDataConsumption } from '../../../domain/techDetailCost';
import { techEffectEntries, techTypeMark } from '../../../domain/techDetailView';
import { TECH_AKA } from '../../../data/aliases';
import { AgeImg, BuildingIcon, CivChip, CivIcon, img, TechIcon, TechLink, TechReleaseBadge } from '../../../shared/ui/art';
import { CopyPageLink, DetailSource } from '../../../shared/ui/DetailBlocks';
import { DetailChapterNav, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { TreeSummaryReturn } from '../../../shared/ui/TreeSummaryReturn';
import { Breadcrumbs } from '../../../shared/ui/layout';
import { techAtmosphereArt } from '../../../shared/utils/atmosphereArt';
import NotFound from '../../../shared/ui/NotFound';
import { Join, Linked, Loading } from '../../../shared/ui/widgets';
import { AgeBuildingRequirements } from './AgeBuildingRequirements';
import { BallisticsBoundaryNote } from './BallisticsBoundaryNote';
import ChargeAttack710 from './ChargeAttack710';
import { ConversionTechLink } from './ConversionTechLink';
import { MarketFeeTechLinks } from './MarketFeeTechLinks';
import TechAffects from './TechAffects';
import { TechCostChanges } from './TechCostChanges';
import { TechPopulationChanges } from './TechPopulationChanges';
import { TechResearchSidebarCard } from './TechResearchSidebarCard';
import '../../../shared/ui/contextLinks.css';
import './tech-detail.css';
import '../../../shared/ui/detailHeaderChips.css';

export default function TechDetail() {
  const { id = '' } = useParams();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const tab = params.get('tab');
  const contextCiv = civByEn(params.get('civ') ?? '');
  const core = useCore();
  const trees = useTrees();
  const tech = core?.techById[+id];

  useEffect(() => {
    if (!tech) return;
    const target = tab === 'affects' ? 'affects' : tab === 'civs' ? 'tech-civs' : null;
    if (!target) {
      window.scrollTo(0, 0);
      return;
    }
    document.getElementById(target)?.scrollIntoView({ block: 'start' });
  }, [tech, tab]);

  if (!core)
    return (
      <section className="pane">
        <Loading />
      </section>
    );
  if (!tech) return <NotFound />;

  const mark = techTypeMark(tech.type);
  const building = core.buildingById[tech.b];
  const ageName = AGE_ZH[tech.age] ?? String(tech.age);
  const aliases = TECH_AKA[tech.id]?.filter((name) => name.toLowerCase() !== tech.en.toLowerCase() && name !== tech.zh);
  const entries = techEffectEntries(tech, core.units, core.buildings);
  const costChanges = buildTechCostChangeView(tech, entries.length > 0, core, trees);
  const popChanges = buildTechPopulationChangeView(tech, entries.length > 0, core, trees);
  const consumption = classifyTechDataConsumption(tech, entries.length > 0, { unitById: core.unitById, buildingById: core.buildingById });
  const previous = tech.pre != null ? core.techById[tech.pre] : undefined;
  const next = core.techs.filter((item) => item.pre === tech.id);
  const unavailable = civs.filter((civ) => !tech.civs.includes(civ.en));
  const affectsParams = new URLSearchParams(params);
  affectsParams.set('tab', 'affects');
  const ageTech = tech.id === 101 || tech.id === 102 || tech.id === 103 ? tech.id : null;
  const payoffHref = payoffEntryHref(tech);
  const jump = (target: string) => document.getElementById(target)?.scrollIntoView({ block: 'start' });
  const chapterItems: DetailChapterItem[] = [
    { kind: 'button', id: 'tech-research', label: '研究', onClick: () => jump('tech-research') },
    ...(costChanges ? [{ kind: 'button' as const, id: 'tech-cost-changes', label: '费用变化', onClick: () => jump('tech-cost-changes') }] : []),
    ...(popChanges ? [{ kind: 'button' as const, id: 'tech-population-changes', label: '人口空间变化', onClick: () => jump('tech-population-changes') }] : []),
    ...(entries.length > 0 ? [{ kind: 'button' as const, id: 'affects', label: '作用对象', onClick: () => jump('affects') }] : []),
    ...(tech.desc.trim() ? [{ kind: 'button' as const, id: 'tech-notes', label: '说明', onClick: () => jump('tech-notes') }] : []),
    { kind: 'button', id: 'tech-civs', label: '文明', onClick: () => jump('tech-civs') },
    ...(previous || next.length > 0 ? [{ kind: 'button' as const, id: 'tech-links', label: '目录关联', onClick: () => jump('tech-links') }] : []),
  ];

  const atmosphere = techAtmosphereArt();

  return (
    <section id="tech" className="pane td">
      <DetailShell
        hero={
          <DetailHero
            artMode="atmosphere"
            atmosphereArt={{ src: img(`atmosphere/${atmosphere.file}`), width: atmosphere.width, height: atmosphere.height }}
            topRow={
              <>
                <Breadcrumbs current={tech.zh} />
                <TreeSummaryReturn civ={contextCiv} kind="t" id={tech.id} />
                {contextCiv && (
                  <nav className="ctx-bar" aria-label="文明相关入口">
                    <Link className="ctx-civ-link ulink" to={`/civ/${contextCiv.en}`}>
                      <CivIcon c={contextCiv} /> {contextCiv.zh}
                    </Link>
                  </nav>
                )}
              </>
            }
            className="td-id"
            dataT="tech-identity"
            media={
              <div className="td-icon">
                <TechIcon t={tech} big />
              </div>
            }
            eyebrow={<p className="dh-kicker">TECHNOLOGY PROFILE</p>}
            title={<h1>{tech.zh}</h1>}
            subtitle={<p className="td-en">{tech.en}</p>}
            summary={aliases?.length ? <p className="td-aka">又名：{aliases.join('、')}</p> : undefined}
            tags={
              <div className="td-tags">
                <span className="td-tag" data-t="catalog-type" data-kind={mark.kind}>
                  {mark.label}
                </span>
                {building ? (
                  <Link className="td-tag" to={`/building/${building.id}`}>
                    <BuildingIcon b={building} />
                    {building.zh}
                  </Link>
                ) : (
                  <span className="td-tag">{tech.bz}</span>
                )}
                <span className="td-tag" data-t="catalog-age">
                  <AgeImg age={tech.age} />
                  {ageName}
                </span>
                <span data-t="tech-release">
                  <TechReleaseBadge t={tech} large />
                </span>
              </div>
            }
            actions={<CopyPageLink />}
          />
        }
        chapterNav={<DetailChapterNav items={chapterItems} className="td-jump" routeKey={String(tech.id)} />}
        mobileOrder="aside-first"
        asideStickyMode="self"
        aside={<TechResearchSidebarCard tech={tech} building={building} payoffHref={payoffHref} />}
        asideLabel="科技研究档案"
        main={
          <>
            {costChanges && (
              <TechCostChanges key={tech.id} view={costChanges} unitById={core.unitById} buildingById={core.buildingById} techById={core.techById} />
            )}
            {popChanges && <TechPopulationChanges key={tech.id} view={popChanges} unitById={core.unitById} buildingById={core.buildingById} />}
            {entries.length > 0 && <TechAffects tech={tech} entries={entries} units={core.units} unitById={core.unitById} fam={core.fam} techs={core.techs} />}
            {tech.desc.trim() && (
              <section className="td-section" id="tech-notes" aria-label={tech.id === 437 ? '游戏内说明（近似）' : '游戏说明'}>
                <h2>{tech.id === 437 ? '游戏内说明（近似）' : '游戏说明'}</h2>
                <p className="desc">
                  <Linked text={tech.desc} nl />
                </p>
                <p className="td-kicker">{tech.descEn.replace(/\n/g, ' ')}</p>
                {tech.id === 437 && (
                  <p className="note">
                    上方百分比为游戏内近似说明；请按具体规则的精确间隔系数阅读。
                    <Link className="community-tool-entry" to={`/tech/${tech.id}?${affectsParams.toString()}`}>
                      查看精确间隔与DE来源
                    </Link>
                  </p>
                )}
                {(tech.id === 45 || tech.id === 46) && <ConversionTechLink />}
                <MarketFeeTechLinks techId={tech.id} />
              </section>
            )}
            {tech.id === 93 && <BallisticsBoundaryNote techs={core.techs} />}
            {ageTech !== null && <AgeBuildingRequirements techId={ageTech} buildings={core.buildings} />}
            {tech.id === 884 && <ChargeAttack710 />}
            <section className="td-section" id="tech-civs" aria-label={mark.kind === 'unique' ? '所属文明' : '可研究文明'}>
              <h2>{mark.kind === 'unique' ? '所属文明' : '可研究文明'}</h2>
              <p className="td-kicker">
                <span className="num nw">
                  {tech.civs.length}/{civs.length}
                </span>
              </p>
              <div className="td-civs">
                {tech.civs.map((en) => {
                  const civ = civByEn(en);
                  return civ ? <CivChip key={en} c={civ} /> : <span key={en}>{en}</span>;
                })}
              </div>
              {mark.kind !== 'unique' && unavailable.length > 0 && (
                <>
                  <h3>无法研究</h3>
                  <div className="td-civs">
                    {unavailable.map((civ) => (
                      <CivChip key={civ.en} c={civ} />
                    ))}
                  </div>
                </>
              )}
            </section>
            {(previous || next.length > 0) && (
              <section className="td-section td-links" id="tech-links" aria-label="目录关联">
                <h2>目录关联</h2>
                <p className="td-kicker">目录里记下的前后项。</p>
                {previous && (
                  <p>
                    前一项 <TechLink t={previous} />
                  </p>
                )}
                {next.length > 0 && (
                  <p>
                    后一项{' '}
                    <Join
                      sep=" "
                      items={next.map((item) => (
                        <TechLink key={item.id} t={item} />
                      ))}
                    />
                  </p>
                )}
              </section>
            )}
          </>
        }
        footer={<DetailSource note={consumption.sourceNote} />}
      />
    </section>
  );
}
