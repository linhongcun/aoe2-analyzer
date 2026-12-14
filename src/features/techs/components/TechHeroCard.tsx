import { Link } from 'react-router-dom';
import type { TechEffectEntry } from '../../../domain/techDetailView';
import { techTypeMark } from '../../../domain/techDetailView';
import type { Building, Civ, Tech } from '../../../domain/types';
import { AgeImg, BuildingIcon, CostView, TechIcon, TechReleaseBadge } from '../../../shared/ui/art';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { Icon } from '../../../shared/ui/Icon';
import { Breadcrumbs } from '../../../shared/ui/layout';
import { TreeSummaryReturn } from '../../../shared/ui/TreeSummaryReturn';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { buildTechHeroHighlight, buildTechHeroShortEffect, SPIES_TECH_ID, techAgeTagLabel } from '../logic/techDetailSummary';

export interface TechHeroCardProps {
  readonly tech: Tech;
  readonly building: Building | undefined;
  readonly aliases: readonly string[];
  readonly entries: readonly TechEffectEntry[];
  readonly validCivCount: number;
  readonly totalCivCount: number;
  readonly originTreeCiv: Civ | undefined;
  readonly selectedCiv: string;
  readonly cleanShareSearch: string;
  readonly hasQueryError: boolean;
}

function hasAnyPositiveCost(cost: Tech['cost']): boolean {
  return (['Food', 'Wood', 'Gold', 'Stone'] as const).some((k) => (cost[k] ?? 0) > 0);
}

export function TechHeroCard({
  tech,
  building,
  aliases,
  entries,
  validCivCount,
  totalCivCount,
  originTreeCiv,
  selectedCiv,
  cleanShareSearch,
  hasQueryError,
}: TechHeroCardProps) {
  const mark = techTypeMark(tech.type);
  const ageLabel = techAgeTagLabel(tech);
  const shortEffect = buildTechHeroShortEffect(tech, entries);
  const highlight = buildTechHeroHighlight(tech, entries, validCivCount, totalCivCount);
  const buildingOwned = Boolean(building && selectedCiv && building.civs.includes(selectedCiv));
  const buildingHref = building ? (buildingOwned ? `/building/${building.id}?civ=${encodeURIComponent(selectedCiv)}` : `/building/${building.id}`) : null;
  const hasCost = hasAnyPositiveCost(tech.cost);

  return (
    <DetailHero
      artMode="content"
      topRow={
        <>
          <Breadcrumbs current={tech.zh} />
          <TreeSummaryReturn civ={originTreeCiv} kind="t" id={tech.id} />
        </>
      }
      className="td-id"
      dataT="tech-identity"
      media={
        <div className="td-icon">
          <TechIcon t={tech} big />
        </div>
      }
      mediaKey={tech.id}
      title={<h1>{tech.zh}</h1>}
      subtitle={
        <p className="td-en" lang="en">
          {tech.en}
        </p>
      }
      summary={
        <>
          {aliases.length > 0 && <p className="td-aka">又名：{aliases.join('、')}</p>}
          {shortEffect && (
            <p className="td-hero-lead">
              <NumWrappedText text={shortEffect} />
            </p>
          )}
        </>
      }
      tags={
        <div className="td-tags">
          <span className="td-tag" data-t="catalog-type" data-kind={mark.kind}>
            {mark.label}
          </span>
          {building && buildingHref ? (
            <Link className="td-tag td-tag-link" to={buildingHref} data-t="catalog-building">
              <BuildingIcon b={building} />
              <span>{building.zh}</span>
            </Link>
          ) : (
            <span className="td-tag" data-t="catalog-building">
              {tech.bz}
            </span>
          )}
          <span className="td-tag nw" data-t="catalog-age">
            <AgeImg age={tech.age} />
            <span>{ageLabel}</span>
          </span>
          <span data-t="tech-release">
            <TechReleaseBadge t={tech} large />
          </span>
        </div>
      }
      actionsClassName="td-hero-right"
      actions={
        <div className="td-hero-panel">
          <div className="td-hero-stats" aria-label="目录费用与基础时长">
            <div className="td-hero-stat" data-t="catalog-cost">
              <span className="td-hero-stat-lab">{tech.id === SPIES_TECH_ID ? '目录单价' : '目录费用'}</span>
              <div className="td-hero-stat-val">{hasCost ? <CostView c={tech.cost} /> : <span className="num nw">0 资源</span>}</div>
            </div>
            <div className="td-hero-stat" data-t="catalog-time">
              <span className="td-hero-stat-lab">基础时长</span>
              <span className="td-hero-stat-val td-hero-time">
                <Icon name="clock" />
                <span className="num nw">{`${tech.rt}秒`}</span>
              </span>
            </div>
            <div className="td-hero-stat td-hero-stat-key" data-t="catalog-highlight">
              <span className="td-hero-stat-lab">{highlight.label}</span>
              <span className="td-hero-stat-val">
                <NumWrappedText text={highlight.value} />
              </span>
            </div>
          </div>
          <div className="td-hero-panel-foot">
            <span className="td-kicker">目录费用与基础时长</span>
            <CopyPageLink
              syncLabelWithVisibleText
              label="复制链接"
              copiedLabel="已复制链接"
              fallbackMessage="无法自动复制，请选中链接手动复制。"
              fallbackInputLabel="详情链接"
              searchOverride={cleanShareSearch}
              resetKey={`tech:${tech.id}:${cleanShareSearch}`}
            />
          </div>
          {hasQueryError && (
            <p className="td-kicker td-share-clean-note" role="status">
              链接已排除无效条件。
            </p>
          )}
        </div>
      }
    />
  );
}
