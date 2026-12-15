/**
 * 标准游牧板块三：全岛海陆离散资源账本、0-TC 开局声明与纯物理/沙盘边界说明（Issue 1998）。
 * 严禁使用 maps935 词面禁区与竞技场石墙/无水体串味文案；继承 .map-zone-grid 容器查询 3 列断点。
 */
import type { ReactNode } from 'react';
import { formatMapInt, formatMapPercent, formatMapTiles1 } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { isNomadTrialPublicEnabled } from '../../../domain/sandboxMapCapability';
import { Icon } from '../../../shared/ui/Icon';
import { pickNomadQuantile } from '../mapNomadFormat';

export interface MapNomadZoneLedgerProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
}

const Nw = ({ children }: { readonly children: ReactNode }) => <span className="num nw">{children}</span>;

export function MapNomadZoneLedger({ model, seed }: MapNomadZoneLedgerProps) {
  const np = model.nomadProfile;
  if (!np) return null;

  const nomadTrialPublicEnabled = isNomadTrialPublicEnabled();
  const ir = np.islandResourcesPerPlayer;
  const fp = np.fisheryPerPlayer;
  const players = model.playerCount;

  const goldPerP = pickNomadQuantile(ir.goldTilesPerPlayer, seed);
  const stonePerP = pickNomadQuantile(ir.stoneTilesPerPlayer, seed);
  const relicMeasured = pickNomadQuantile(ir.relicCount, seed);
  const livestockPerP = pickNomadQuantile(ir.livestockPerPlayer, seed);
  const boarPerP = pickNomadQuantile(ir.boarPerPlayer, seed);
  const deerPerP = pickNomadQuantile(ir.deerPerPlayer, seed);
  const berriesPerP = pickNomadQuantile(ir.berriesPerPlayer, seed);
  const chickenPerP = ir.chickenPerPlayer ? pickNomadQuantile(ir.chickenPerPlayer, seed) : 0;
  const deepFishPerP = pickNomadQuantile(fp.deepFishPerPlayer, seed);
  const shoreFishPerP = pickNomadQuantile(fp.shoreFishPerPlayer, seed);

  const trialBoundary: ReactNode[] = [
    '沙盘按 ',
    <Nw key="trial-size">1v1</Nw>,
    ' 从散民汇合、建城算到首名新训村民，不含后续开局流程、船坞和渔船经济、地图策略或单位 PK。',
  ];
  const scopeNoteContent: ReactNode[] = [
    '本页展示标准游牧（环海陆岛，不含陆地游牧或水上游牧）的地形与资源实测。游牧为 ',
    <Nw key="zero-tc">0-TC</Nw>,
    ' 散民开局，不适用标准 TC 完整沙盘经济仿真。',
    ...(nomadTrialPublicEnabled
      ? model.matchSize === '1v1'
        ? ['在「用沙盘继续研究」卡片中选', <Nw key="direct">「算至首名新训村民」</Nw>, '。', ...trialBoundary]
        : [
            <Nw key="size">{model.matchSize}</Nw>,
            ' 仅提供物理资料。在「用沙盘继续研究」卡片中选',
            <Nw key="switch">「改用 1v1 算至首民」</Nw>,
            '。',
            ...trialBoundary,
          ]
      : ['当前仅提供物理资料，暂未开放游牧首民试算。']),
  ];

  const pairText = (perP: number, unit: string) => (
    <>
      <span className="num nw">
        人均 {formatMapTiles1(perP)} {unit}
      </span>
      <span className="map-nomad-total-sub num nw">
        全图约 {formatMapInt(Math.round(perP * players))} {unit}
      </span>
    </>
  );

  return (
    <section id="sec-resources" className="map-wb-section map-wb-anchor-block" aria-labelledby="map-nomad-zone-head" data-testid="map-nomad-zone-ledger">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-nomad-zone-head" className="map-wb-section-title ds-row" tabIndex={-1}>
          <span className="ds-diamond" aria-hidden="true" />
          全岛海陆离散资源账本与 0-TC 开局规则
        </h4>
        <span className="map-wb-pill map-wb-pill-link nw">环海陆岛 · 外环海域可建船坞捕鱼</span>
      </div>

      <div className="map-zone-grid ds-grid" data-testid="map-nomad-zone-grid">
        <article className="map-wb-card ds-card ds-stack-md">
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="database" className="ic map-wb-head-ic" />
            全岛矿产与圣物（离散）
          </h5>
          <dl className="map-zone-dl ds-stack-md">
            <div>
              <dt>
                金矿（单格 <span className="num nw">800 金</span>）
              </dt>
              <dd className="map-nomad-dd-pair">{pairText(goldPerP, '格')}</dd>
            </div>
            <div>
              <dt>
                石矿（单格 <span className="num nw">350 石</span>）
              </dt>
              <dd className="map-nomad-dd-pair">{pairText(stonePerP, '格')}</dd>
            </div>
            <div>
              <dt>全岛圣物（实刷 / 脚本）</dt>
              <dd className="map-nomad-dd-pair">
                <span className="num nw">实刷 {formatMapTiles1(relicMeasured)} 件</span>
                <span className="map-nomad-total-sub num nw">脚本目标 {formatMapInt(model.zones.center.relicCount)} 件</span>
              </dd>
            </div>
            <div className="map-zone-dl-block">
              <dt>分布口径</dt>
              <dd className="map-zone-dl-note">游牧无单家固定主副矿配发，按全岛离散矿簇实测总量除以 {players} 人计算人均密度。</dd>
            </div>
          </dl>
        </article>

        <article className="map-wb-card ds-card ds-stack-md">
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="tree-deciduous" className="ic map-wb-head-ic" />
            全岛陆地自然食物（DE 188329 生态白名单）
          </h5>
          <dl className="map-zone-dl ds-stack-md">
            <div>
              <dt>可放牧牲畜（羊 / 牛族）</dt>
              <dd className="map-nomad-dd-pair">{pairText(livestockPerP, '只')}</dd>
            </div>
            <div>
              <dt>大型引猎（野猪 / 象 / 犀牛）</dt>
              <dd className="map-nomad-dd-pair">{pairText(boarPerP, '头')}</dd>
            </div>
            <div>
              <dt>可推猎物（鹿群）</dt>
              <dd className="map-nomad-dd-pair">{pairText(deerPerP, '只')}</dd>
            </div>
            <div>
              <dt>浆果丛</dt>
              <dd className="map-nomad-dd-pair">{pairText(berriesPerP, '丛')}</dd>
            </div>
            {ir.chickenPerPlayer && ir.chickenPerPlayer.max > 0 && (
              <div>
                <dt>不可推小猎物（野鸡分支）</dt>
                <dd className="map-nomad-dd-pair">{pairText(chickenPerP, '只')}</dd>
              </div>
            )}
          </dl>
        </article>

        <article className="map-wb-card ds-card ds-stack-md">
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="compass" className="ic map-wb-head-ic" />
            外环海域渔场存量
          </h5>
          <dl className="map-zone-dl ds-stack-md">
            <div>
              <dt>
                深海鱼（每处 <span className="num nw">200–350 食</span>）
              </dt>
              <dd className="map-nomad-dd-pair">{pairText(deepFishPerP, '处')}</dd>
            </div>
            <div>
              <dt>
                岸鱼（含箱龟 · <span className="num nw">200 食</span>）
              </dt>
              <dd className="map-nomad-dd-pair">{pairText(shoreFishPerP, '处')}</dd>
            </div>
            <div>
              <dt>可建船坞海岸线</dt>
              <dd className="num nw">{formatMapInt(pickNomadQuantile(np.coastlineTileCount, seed))} 格</dd>
            </div>
            <div>
              <dt>海域占比 / 人均陆地</dt>
              <dd className="map-nomad-dd-pair">
                <span className="num nw">{formatMapPercent(pickNomadQuantile(np.seaAreaRatio, seed))}</span>
                <span className="map-nomad-total-sub num nw">人均 {formatMapInt(pickNomadQuantile(fp.usableLandTilesPerPlayer, seed))} 格</span>
              </dd>
            </div>
          </dl>
        </article>
      </div>

      <div className="map-zone-summary-bar ds-subcard" data-testid="map-nomad-zero-tc-declaration">
        <p>
          标准游牧 <span className="num nw">{model.matchSize}</span> 单家开局实体：<strong className="num nw">0 座城镇中心</strong> ·{' '}
          <strong className="num nw">3 名随机分散村民</strong> · <strong className="num nw">0 名初始斥候</strong> · 无预建石墙与城门 ·
          外环海域可建船坞捕鱼（不含单文明开局特例）。
        </p>
      </div>

      <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-nomad-scope-note">
        <Icon name="info" className="ic map-wb-inline-ic" />
        <span>{scopeNoteContent}</span>
      </div>
    </section>
  );
}
