/** 建筑详情同源动态资料分享卡：复用当前建筑、文明、时代、档位与页面实值，承载唯一链接复制与拒权回退。 */
import type { BuildingProfileMode } from '../../../domain/buildingConditionState';
import type { BuildingPeakPortraitViewModel } from '../../../domain/buildingPeakPortraitView';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { img } from '../../../shared/ui/art';
import ShareImage from '../../../shared/ui/ShareImage';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';

export interface BuildingDetailShareCardProps {
  readonly b: Building;
  readonly civZh: string | null;
  readonly age: number;
  readonly profile: BuildingProfileMode;
  readonly selectedTechCount: number;
  readonly surface: 'overview' | 'sim' | 'garrison';
  readonly portrait: BuildingPeakPortraitViewModel;
}

const PROFILE_LABEL: Readonly<Record<BuildingProfileMode, string>> = {
  base: '基础属性',
  full: '帝王满科技',
  custom: '自选科技',
};

const SURFACE_LABEL: Readonly<Record<'overview' | 'sim' | 'garrison', string>> = {
  overview: '概览',
  sim: '科技模拟器',
  garrison: '驻军预览',
};

export function BuildingDetailShareCard({ b, civZh, age, profile, selectedTechCount, surface, portrait }: BuildingDetailShareCardProps) {
  const byKey = new Map(portrait.cells.map((cell) => [cell.key, cell]));
  const hpText = byKey.get('hp')?.currentText ?? String(b.hp);
  const maText = byKey.get('ma')?.currentText ?? String(b.ma);
  const paText = byKey.get('pa')?.currentText ?? String(b.pa);
  const losText = byKey.get('los')?.currentText ?? String(b.los);

  const stats: [string, string | number][] = [
    ['生命值', hpText],
    ['近甲 / 穿甲', `${maText} / ${paText}`],
    ['视野', losText],
  ];

  const ageLabel = AGE_ZH[age] ?? `第 ${age} 时代`;
  const profileLabel = PROFILE_LABEL[profile];
  const title = civZh ? `${b.zh}（${civZh} · ${profileLabel}）` : `${b.zh}（基础属性）`;
  const conditionNote = !civZh
    ? `未指定文明 · 目录基础 · ${SURFACE_LABEL[surface]}`
    : profile === 'base'
      ? `${civZh} · ${ageLabel} · 无自选科技 · ${SURFACE_LABEL[surface]}`
      : profile === 'full'
        ? `${civZh} · 帝王满科技 · ${selectedTechCount} 项科技 · ${SURFACE_LABEL[surface]}`
        : `${civZh} · ${ageLabel} · 自选 ${selectedTechCount} 项科技 · ${SURFACE_LABEL[surface]}`;

  const footerNote = `数据版本 DE ${DATA_SOURCES.patch.build} · 建筑资料对照 · 模拟结果仅作参考`;

  return (
    <div className="ds-card detail-share-card bd-share-card" id="building-share" role="region" aria-labelledby="building-share-title" data-t="building-share-card">
      <div className="detail-share-head">
        <img className="detail-share-icon" src={img(`buildings/${b.pic}.webp`)} alt="" width={36} height={36} />
        <div className="detail-share-copy">
          <h2 id="building-share-title">分享{b.zh}资料</h2>
          <p id="building-share-desc" className="detail-share-note">复现当前建筑、文明、时代、档位与工作区条件，不保存临时搜索词。</p>
        </div>
      </div>
      <ShareImage
        title={title}
        stats={stats}
        icon={`img/buildings/${b.pic}.webp`}
        note={conditionNote}
        footerNote={footerNote}
        copyLabel="复制页面链接"
        describedBy="building-share-desc"
        embedded
      />
    </div>
  );
}
