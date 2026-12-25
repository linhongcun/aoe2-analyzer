/** 单位详情浅色实色身份卡与右侧 4 格动态概要计数。 */
import type { ReactNode } from 'react';
import { civByEn, civs } from '../../../data';
import { civNote } from '../../../domain/dupNames';
import { AGE_ZH } from '../../../domain/ratings';
import type { Civ, Unit, UnitForm } from '../../../domain/types';
import { unitTypeLabel } from '../../../domain/unitDetailView';
import { AgeImg, DlcBadgeL, UnitIcon } from '../../../shared/ui/art';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { Breadcrumbs } from '../../../shared/ui/layout';
import { TreeSummaryReturn } from '../../../shared/ui/TreeSummaryReturn';

export interface UnitHeroSummaryProps {
  readonly u: Unit;
  readonly owner: Unit;
  readonly alternate: UnitForm | undefined;
  readonly isE: boolean;
  readonly hasFormOrDupNote: boolean;
  readonly displayAge: number;
  readonly context: Civ | undefined;
  readonly trainingBuilding: ReactNode;
  readonly upgradeTierCount: number | null;
  readonly relatedTechCount: number | null;
  readonly timelineEntryCount: number | null;
}

export function UnitHeroSummary({
  u,
  owner,
  alternate,
  isE,
  hasFormOrDupNote,
  displayAge,
  context,
  trainingBuilding,
  upgradeTierCount,
  relatedTechCount,
  timelineEntryCount,
}: UnitHeroSummaryProps) {
  const typeLabel = unitTypeLabel(u.type);
  const totalCivs = civs.length;
  const cz = (en: string) => civByEn(en)?.zh;

  const summaryItems: readonly { key: string; label: string; value: string; unit?: string; accent?: boolean }[] = [
    { key: 'civs', label: '训练文明', value: `${owner.civs.length}/${totalCivs}`, accent: true },
    { key: 'tiers', label: '升级阶数', value: upgradeTierCount === null ? '—' : String(upgradeTierCount), unit: upgradeTierCount === null ? undefined : '阶' },
    { key: 'techs', label: '相关科技', value: relatedTechCount === null ? '—' : String(relatedTechCount), unit: relatedTechCount === null ? undefined : '项' },
    { key: 'history', label: '更新记录', value: timelineEntryCount === null ? '—' : String(timelineEntryCount), unit: timelineEntryCount === null ? undefined : '条' },
  ];

  return (
    <DetailHero
      artMode="content"
      topRow={
        <>
          <Breadcrumbs current={u.zh} />
          <TreeSummaryReturn civ={context} kind="u" id={u.id} />
        </>
      }
      className="ud-id"
      dataT="unit-identity"
      media={
        <div className="ud-icon">
          <UnitIcon u={u} big />
        </div>
      }
      mediaKey={u.id}
      title={
        <h1>
          {u.zh}
          {hasFormOrDupNote && <span className="civnote">{civNote(u, cz)}</span>}
        </h1>
      }
      subtitle={<p className="ud-en" lang="en">{u.en}</p>}
      tags={
        <div className="ud-tags">
          {typeLabel && (
            <span className="ud-tag" data-t="unit-type">
              {typeLabel}
              {alternate && (alternate.kind === 'dismount' ? ' · 下马替身' : ' · 切换形态')}
            </span>
          )}
          <span className="ud-tag" data-t="display-age">
            <AgeImg age={displayAge} />
            {alternate?.kind === 'dismount' ? (
              `${isE ? '精锐档' : '普通档'}（随骑乘档位）`
            ) : (
              <>
                {AGE_ZH[displayAge] ?? displayAge}
                {alternate && (alternate.kind === 'barrage' ? '（无精锐档）' : isE ? '（精锐档）' : '（普通档）')}
              </>
            )}
          </span>
          {alternate ? <span className="ud-tag">非独立训练单位</span> : trainingBuilding}
          <DlcBadgeL i={u.dlc} />
        </div>
      }
      summary={
        u.id === 93 ? (
          <p className="ud-kicker" data-t="spear-age">
            通常在封建时代可用；亚美尼亚可在黑暗时代训练长矛兵。
          </p>
        ) : undefined
      }
      actionsClassName="ud-hero-stats"
      actions={
        <dl className="ud-hero-stat-grid" data-t="unit-hero-stats" aria-label="单位概要计数">
          {summaryItems.map((item) => (
            <div key={item.key} className={`ud-hero-stat${item.accent ? ' is-accent' : ''}`} data-hero-stat={item.key}>
              <dt>{item.label}</dt>
              <dd>
                <span className="num nw">
                  {item.value}
                  {item.unit ? ` ${item.unit}` : ''}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      }
    />
  );
}
