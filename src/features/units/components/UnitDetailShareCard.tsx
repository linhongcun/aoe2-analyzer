/** 单位详情同源动态分享区：同步当前形态、文明、实时读数、口径与时代，不编码 PK 对手。 */
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { Unit } from '../../../domain/types';
import type { UnitCoreMode } from '../../../domain/unitCorePreview';
import type { PeerPortraitViewModel } from '../../../domain/unitPeerRadarView';
import { img } from '../../../shared/ui/art';
import ShareImage from '../../../shared/ui/ShareImage';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';

const MODE_NAMES: Readonly<Record<UnitCoreMode, string>> = {
  base: '基础属性',
  'civ-bonus': '文明加成',
  'full-tech': '帝王满科技',
  custom: '自选科技',
};

export interface UnitDetailShareCardProps {
  readonly u: Unit;
  readonly civZh: string | null;
  readonly mode: UnitCoreMode;
  readonly activeAge: number;
  readonly selectedTechCount: number;
  readonly archetypeZh: string | null;
  readonly portraitView: PeerPortraitViewModel | null;
}

export function UnitDetailShareCard({
  u,
  civZh,
  mode,
  activeAge,
  selectedTechCount,
  archetypeZh,
  portraitView,
}: UnitDetailShareCardProps) {
  const cellMap = new Map((portraitView?.cells ?? []).map((cell) => [cell.key, cell]));
  const dpsCell = cellMap.get('dps');
  const hpCell = cellMap.get('hp');
  const atkCell = cellMap.get('atk');
  const maCell = cellMap.get('ma');
  const paCell = cellMap.get('pa');

  const firstStat: [string, string | number] =
    dpsCell && dpsCell.currentValue !== null
      ? ['裸 DPS', `${dpsCell.currentNumberText} ${dpsCell.unitLabel}`]
      : atkCell && atkCell.currentValue !== null
        ? ['攻击力', `${atkCell.currentNumberText} ${atkCell.unitLabel}`]
        : ['移速', `${cellMap.get('spd')?.currentNumberText ?? u.spd} 格/秒`];

  const stats: [string, string | number][] = [
    firstStat,
    ['生命值', hpCell ? `${hpCell.currentNumberText} 点` : `${u.hp} 点`],
    ['近甲 / 穿甲', `${maCell?.currentNumberText ?? u.ma} / ${paCell?.currentNumberText ?? u.pa}`],
  ];

  const modeName = MODE_NAMES[mode];
  const ageLabel = AGE_SHORT_ZH[activeAge as 1 | 2 | 3 | 4] ?? String(activeAge);
  const title = civZh ? `${u.zh}（${civZh} · ${modeName}）` : `${u.zh}（${modeName}）`;
  const configSummary =
    mode === 'base'
      ? '目录基础属性，未计文明加成与科技'
      : `${civZh ?? ''} · ${ageLabel}时代 · ${modeName} · ${selectedTechCount} 项科技`;
  const note = archetypeZh ? `${configSummary} · 参照：${archetypeZh}` : configSummary;
  const footerNote = `数据版本 DE ${DATA_SOURCES.patch.build} · 单位资料对照 · 不代表胜负`;

  return (
    <div className="ds-card detail-share-card ud-share-card" id="unit-share" role="region" aria-labelledby="unit-share-title" data-t="unit-share-card">
      <div className="detail-share-head">
        <img className="detail-share-icon" src={img(`units/${u.pic}.webp`)} alt="" width={36} height={36} />
        <div className="detail-share-copy">
          <h2 id="unit-share-title">分享{u.zh}资料</h2>
          <p id="unit-share-desc" className="detail-share-note">详情链接不保存 PK 对手。分享对局请前往单位 PK。</p>
        </div>
      </div>
      <ShareImage
        title={title}
        stats={stats}
        icon={`img/units/${u.pic}.webp`}
        note={note}
        footerNote={footerNote}
        copyLabel="复制页面链接"
        describedBy="unit-share-desc"
        embedded
      />
    </div>
  );
}
