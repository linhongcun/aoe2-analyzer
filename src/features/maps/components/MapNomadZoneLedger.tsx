/** 标准游牧板块三：全岛海陆离散资源账本与纯物理边界说明。 */
import type { ReactNode } from 'react';
import { formatMapInt, formatMapPercent, formatMapTiles1 } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { pickNomadQuantile } from '../mapNomadFormat';
import { MapZoneDl, type ZoneDlRow } from './MapWorkbenchPrimitives';

export interface MapNomadZoneLedgerProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
}

const Nw = ({ children }: { readonly children: ReactNode }) => <span className="num nw">{children}</span>;

export function MapNomadZoneLedger({ model, seed }: MapNomadZoneLedgerProps) {
  const np = model.nomadProfile;
  if (!np) return null;

  const { islandResourcesPerPlayer: ir, fisheryPerPlayer: fp } = np;
  const players = model.playerCount;
  const q = (v: Parameters<typeof pickNomadQuantile>[0]) => pickNomadQuantile(v, seed);
  const pair = (perP: number, unit: string) => (
    <span className="map-nomad-dd-pair">
      <Nw>人均 {formatMapTiles1(perP)} {unit}</Nw>
      <span className="map-nomad-total-sub num nw">全图约 {formatMapInt(Math.round(perP * players))} {unit}</span>
    </span>
  );

  const scopeNote = '仅统计标准游牧环海陆岛的地形与资源，不含陆地游牧或水上游牧，不作策略推演。';

  const cards: readonly { readonly key: string; readonly icon: IconName; readonly title: string; readonly rows: readonly (ZoneDlRow | false | null | undefined)[] }[] = [
    {
      key: 'mines', icon: 'database', title: '全岛矿产与圣物（离散）',
      rows: [
        { key: 'g', label: <>金矿（单格 <Nw>800 金</Nw>）</>, value: pair(q(ir.goldTilesPerPlayer), '格') },
        { key: 's', label: <>石矿（单格 <Nw>350 石</Nw>）</>, value: pair(q(ir.stoneTilesPerPlayer), '格') },
        { key: 'r', label: '全岛圣物（实刷 / 脚本）', value: <span className="map-nomad-dd-pair"><Nw>实刷 {formatMapTiles1(q(ir.relicCount))} 件</Nw><span className="map-nomad-total-sub num nw">脚本目标 {formatMapInt(model.zones.center.relicCount)} 件</span></span> },
        { key: 'd', block: true, label: '分布口径', value: `游牧无单家固定主副矿配发，按全岛离散矿簇实测总量除以 ${players} 人计算人均密度。` },
      ],
    },
    {
      key: 'food', icon: 'tree-deciduous', title: '全岛陆地自然食物（DE 188329 生态白名单）',
      rows: [
        { key: 'lv', label: '可放牧牲畜（羊 / 牛族）', value: pair(q(ir.livestockPerPlayer), '只') },
        { key: 'bo', label: '大型引猎（野猪 / 象 / 犀牛）', value: pair(q(ir.boarPerPlayer), '头') },
        { key: 'dr', label: '可推猎物（鹿群）', value: pair(q(ir.deerPerPlayer), '只') },
        { key: 'br', label: '浆果丛', value: pair(q(ir.berriesPerPlayer), '丛') },
        Boolean(ir.chickenPerPlayer && ir.chickenPerPlayer.max > 0) && { key: 'ch', label: '不可推小猎物（野鸡分支）', value: pair(q(ir.chickenPerPlayer!), '只') },
      ],
    },
    {
      key: 'sea', icon: 'compass', title: '外环海域渔场存量',
      rows: [
        { key: 'df', label: <>深海鱼（每处 <Nw>200–350 食</Nw>）</>, value: pair(q(fp.deepFishPerPlayer), '处') },
        { key: 'sf', label: <>岸鱼（含箱龟 · <Nw>200 食</Nw>）</>, value: pair(q(fp.shoreFishPerPlayer), '处') },
        { key: 'cl', label: '可建船坞海岸线', value: <Nw>{formatMapInt(q(np.coastlineTileCount))} 格</Nw> },
        { key: 'sr', label: '海域占比 / 人均陆地', value: <span className="map-nomad-dd-pair"><Nw>{formatMapPercent(q(np.seaAreaRatio))}</Nw><span className="map-nomad-total-sub num nw">人均 {formatMapInt(q(fp.usableLandTilesPerPlayer))} 格</span></span> },
      ],
    },
  ];

  return (
    <section id="sec-resources" className="map-wb-section map-wb-anchor-block" aria-labelledby="map-wb-zones-head" data-testid="map-nomad-zone-ledger">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-wb-zones-head" className="map-wb-section-title ds-row" tabIndex={-1}><span className="ds-diamond" aria-hidden="true" />全岛海陆离散资源账本</h4>
        <span className="map-wb-pill map-wb-pill-link nw">环海陆岛 · 外环海域可建船坞捕鱼</span>
      </div>
      <div className="map-zone-grid ds-grid" data-testid="map-nomad-zone-grid">
        {cards.map((c) => (
          <article key={c.key} className="map-wb-card ds-card ds-stack-md">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name={c.icon} className="ic map-wb-head-ic" />{c.title}</h5>
            <MapZoneDl rows={c.rows} />
          </article>
        ))}
      </div>
      <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-nomad-scope-note">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>{scopeNote}</span>
      </div>
    </section>
  );
}
