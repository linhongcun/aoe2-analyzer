/** 建筑详情浅色实色身份卡：唯一目录造价/面板工期展示与右侧 4 格直达计数按钮。 */
import { civs } from '../../../data';
import { buildingIdentityMark } from '../../../domain/buildingDetailView';
import { BUILDING_TYPE_ZH } from '../../../domain/buildings';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { AgeImg, BuildingIcon, DlcBadgeL, RK, StatIcon } from '../../../shared/ui/art';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { Breadcrumbs } from '../../../shared/ui/layout';
import type { EntityTimelineState } from '../../../shared/ui/useEntityTimeline';

export type BuildingHeroJumpTarget = 'building-prod' | 'building-tech' | 'building-civs' | 'building-history';

export interface BuildingHeroSummaryProps {
  readonly b: Building;
  readonly civ: string | null;
  readonly prodAvailable: number | null;
  readonly prodTotal: number;
  readonly techAvailable: number | null;
  readonly techTotal: number;
  readonly timeline: EntityTimelineState;
  readonly onJump: (target: BuildingHeroJumpTarget) => void;
}

export function BuildingHeroSummary({ b, civ, prodAvailable, prodTotal, techAvailable, techTotal, timeline, onJump }: BuildingHeroSummaryProps) {
  const mark = buildingIdentityMark(b.id);
  const uniqueCivCount = new Set(b.civs).size;
  const totalCivs = civs.length;

  const heroCostEntries = (['Food', 'Wood', 'Gold', 'Stone'] as const)
    .map((key) => [key, b.cost[key]] as const)
    .filter((entry): entry is readonly [(typeof entry)[0], number] => typeof entry[1] === 'number' && entry[1] > 0);

  const timelineValue = timeline.status === 'loading' ? '读取中…' : timeline.status === 'error' ? '加载失败' : String(timeline.record?.groups.length ?? 0);
  const timelineUnit = timeline.status === 'ready' ? '条' : undefined;

  const statButtons: readonly {
    key: string;
    target: BuildingHeroJumpTarget;
    label: string;
    value: string;
    unit?: string;
    accent?: boolean;
  }[] = [
    {
      key: 'prod',
      target: 'building-prod',
      label: '可生产',
      value: civ && prodAvailable !== null ? `${prodAvailable}/${prodTotal}` : String(prodTotal),
      unit: civ ? undefined : '项',
      accent: true,
    },
    {
      key: 'tech',
      target: 'building-tech',
      label: '可研究',
      value: civ && techAvailable !== null ? `${techAvailable}/${techTotal}` : String(techTotal),
      unit: civ ? undefined : '项',
    },
    {
      key: 'civs',
      target: 'building-civs',
      label: '可建文明',
      value: `${uniqueCivCount}/${totalCivs}`,
    },
    {
      key: 'history',
      target: 'building-history',
      label: '更新记录',
      value: timelineValue,
      unit: timelineUnit,
    },
  ];

  return (
    <DetailHero
      artMode="content"
      topRow={<Breadcrumbs current={b.zh} />}
      className="bd-id"
      dataT="building-identity"
      media={
        <div className="bd-icon">
          <BuildingIcon b={b} big />
        </div>
      }
      mediaKey={b.id}
      title={<h1>{b.zh}</h1>}
      subtitle={<p className="bd-en" lang="en">{b.en}</p>}
      tags={
        <div className="bd-tags">
          <span className="bd-tag" data-t="building-type">
            {BUILDING_TYPE_ZH[b.type]}
          </span>
          <span className="bd-tag" data-t="catalog-age">
            <AgeImg age={b.age} />
            {AGE_ZH[b.age] ?? String(b.age)}
          </span>
          {mark && (
            <span className="bd-tag" data-t="building-mark">
              {mark}
            </span>
          )}
          <span data-t="building-dlc">
            <DlcBadgeL i={b.dlc} />
          </span>
        </div>
      }
      meta={
        <div className="dh-pill-bar bd-hero-pills ds-row-wrap" data-t="hero-cost-pills">
          {heroCostEntries.length > 0 && (
            <>
              <span className="dh-pill-group ds-surface ds-row-sm">
                <span className="dh-pill-label ds-field-label">目录造价</span>
                {heroCostEntries.map(([key, value]) => (
                  <span key={key} className="dh-pill-item num nw">
                    {RK[key] ? <StatIcon k={RK[key]} t="" /> : null}
                    {value} {RES_ZH[key] ?? key}
                  </span>
                ))}
              </span>
              <span className="dh-pill-sep" aria-hidden="true" />
            </>
          )}
          <span className="dh-pill-group ds-surface ds-row-sm" data-t="panel-time">
            <span className="dh-pill-label ds-field-label">面板工期</span>
            <span className="dh-pill-item num nw">{b.bt}秒</span>
          </span>
        </div>
      }
      actionsClassName="bd-id-actions"
      actions={
        <div className="bd-hero-stats" data-t="building-hero-stats" role="group" aria-label="建筑概要计数直达">
          {statButtons.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`bd-hero-stat${item.accent ? ' is-accent' : ''}`}
              data-hero-stat={item.key}
              onClick={() => onJump(item.target)}
            >
              <span className="bd-hero-stat-lab">{item.label}</span>
              <span className="bd-hero-stat-val num nw">
                {item.value}
                {item.unit ? ` ${item.unit}` : ''}
              </span>
            </button>
          ))}
        </div>
      }
    />
  );
}
