/**
 * 开放图（1v1）物理模型来源与口径说明折叠抽屉（Issue 1958）。
 * 含 4 行开放图来源表、开放图距离口径对照表与 3 局 6 出生位原始录像实测明细表；
 * 所有横向滚动容器统一配备 tabIndex={0} 与明确中文 aria-label，守卫 Axe scrollable-region-focusable。
 */
import type { ReactNode } from 'react';
import type { DistanceMeasurementBasis, DistanceMetric, MapPhysicalModel, OpenMapGoldPositionReferenceGroup } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { getDistanceBasisMeta, getProvenanceBadgeMeta } from '../mapWorkbenchFormat';

export interface MapOpenProvenanceDetailsProps {
  readonly model: MapPhysicalModel;
}

interface OpenDistanceRow {
  readonly id: string;
  readonly route: ReactNode;
  readonly basis: DistanceMeasurementBasis | 'unknown';
  readonly range: ReactNode;
  readonly evidence: ReactNode;
}

interface ReplaySlotRow {
  readonly matchId: string;
  readonly slot: string;
  readonly mainGold: number | null;
  readonly secGold: number | null;
  readonly relocGold: number | null;
  readonly mainStone: number | null;
  readonly berries: number | null;
  readonly wood: number | null;
  readonly boar: number | null;
  readonly axial: number | null;
  readonly classification: 'forward' | 'back' | null;
}

function formatTriplet(metric: DistanceMetric | undefined): ReactNode {
  if (!metric || metric.status !== 'known') return '待校准';
  const r = metric.range;
  return (
    <span className="num nw">
      {r.min.toFixed(2)} / {r.typical.toFixed(2)} / {r.max.toFixed(2)} 格
    </span>
  );
}

function lookupSlotTile(metric: DistanceMetric | undefined, matchId: string, slot: string): number | null {
  if (!metric || metric.status !== 'known' || !metric.samples) return null;
  const hit = metric.samples.directions.find((d) => d.matchId === matchId && d.fromSlot === slot);
  return hit ? hit.tiles : null;
}

function buildReplaySlotRows(model: MapPhysicalModel, group: OpenMapGoldPositionReferenceGroup | null): readonly ReplaySlotRow[] {
  if (!group) return [];
  const d = model.distances;
  return group.samples.map((s) => ({
    matchId: s.matchId,
    slot: s.slot,
    mainGold: lookupSlotTile(d.siteGoldFromTcTiles, s.matchId, s.slot),
    secGold: lookupSlotTile(d.secondaryGoldFromTcTiles, s.matchId, s.slot),
    relocGold: lookupSlotTile(d.mainGoldToSecondaryGoldTiles, s.matchId, s.slot),
    mainStone: lookupSlotTile(d.siteStoneFromTcTiles, s.matchId, s.slot),
    berries: lookupSlotTile(d.siteBerriesFromTcTiles, s.matchId, s.slot),
    wood: lookupSlotTile(d.siteWoodFromTcTiles, s.matchId, s.slot),
    boar: lookupSlotTile(d.siteBoarFromTcTiles, s.matchId, s.slot),
    axial: s.axialProjectionTiles,
    classification: s.classification,
  }));
}

export function MapOpenProvenanceDetails({ model }: MapOpenProvenanceDetailsProps) {
  const datBadge = getProvenanceBadgeMeta('dat_fixed');
  const rmsBadge = getProvenanceBadgeMeta('rms_script_bound');
  const estBadge = getProvenanceBadgeMeta('modeled_estimate');
  const d = model.distances;
  const openGold = model.goldPositionSamples && model.goldPositionSamples.matchIds !== undefined ? model.goldPositionSamples : null;
  const matchListText = openGold ? openGold.matchIds.join('、') : '525844883、525842864、525822903';
  const replayRows = buildReplaySlotRows(model, openGold);

  const distanceRows: readonly OpenDistanceRow[] = [
    {
      id: 'open-tc-to-tc',
      route: '双方城镇中心占地边缘直线下界',
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.ownTcToEnemyTcTiles),
      evidence: (
        <>
          3 局官方排位录像实测（对应中心距 <span className="num nw">71.84 / 72.78 / 77.10 格</span>，不含绕行）。
        </>
      ),
    },
    {
      id: 'open-main-gold',
      route: 'TC 边缘至主金（7 块）',
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.siteGoldFromTcTiles),
      evidence: (
        <>
          3 局 6 出生位实测最近边缘直线下界；Arabia.rms 脚本最小生成距 <span className="num nw">12 格</span>。
        </>
      ),
    },
    {
      id: 'open-secondary-gold',
      route: 'TC 边缘至较近备用金（4 块）',
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.secondaryGoldFromTcTiles),
      evidence: (
        <>
          3 局 6 出生位实测最近边缘直线下界；Arabia.rms 副金脚本最小距 <span className="num nw">22 格</span>、三金 <span className="num nw">28 格</span>。
        </>
      ),
    },
    {
      id: 'open-relocate-gold',
      route: (
        <span className="map-open-inline-label ds-inline-wrap">
          <span>主金</span>
          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
          <span>备用金转场直线下界</span>
        </span>
      ),
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.mainGoldToSecondaryGoldTiles),
      evidence: '3 局 6 出生位主金与较近备用金簇最近边缘直线下界，供转矿耗时参照。',
    },
    {
      id: 'open-main-stone',
      route: 'TC 边缘至主石（5 块）',
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.siteStoneFromTcTiles),
      evidence: (
        <>
          3 局 6 出生位实测直线下界；Arabia.rms 主石脚本最小距 <span className="num nw">16 格</span>（副石 <span className="num nw">22 格</span>）。
        </>
      ),
    },
    {
      id: 'open-berries',
      route: 'TC 边缘至主浆果（6 丛）',
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.siteBerriesFromTcTiles),
      evidence: (
        <>
          3 局 6 出生位实测直线下界；Arabia.rms 浆果脚本最小距 <span className="num nw">12 格</span>。
        </>
      ),
    },
    {
      id: 'open-wood',
      route: 'TC 边缘至最近连通林缘（≥ 10 格木）',
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.siteWoodFromTcTiles),
      evidence: '树类 15 八邻连通片（排除散树）3 局 6 出生位实测最近林缘下界。',
    },
    {
      id: 'open-boar',
      route: 'TC 边缘至大型引猎（2 头）',
      basis: 'straight_line_lower_bound',
      range: formatTriplet(d.siteBoarFromTcTiles),
      evidence: (
        <>
          3 局 6 出生位野猪/貘开局坐标实测直线下界；脚本最小距 <span className="num nw">18 格</span>。
        </>
      ),
    },
    {
      id: 'open-gold-axial',
      route: '主金前/背轴向暴露分布',
      basis: 'unknown',
      range: '待校准',
      evidence: '3 局 6 出生位仅作方向参照（4 前 2 背），尚不足 30 局以上多种子统计分布，不输出概率。',
    },
    {
      id: 'open-relics-hill',
      route: '中场 5 圣物实测距离与高地分布',
      basis: 'unknown',
      range: '待校准',
      evidence: (
        <>
          圣物数量与最小距（<span className="num nw">≥ {model.zones.center.relicMinDistanceFromPlayerTiles} 格</span>）遵循 includes/relics.inc 1v1 Tiny
          标准；实测距与高地坡度保持未校准。
        </>
      ),
    },
  ];

  return (
    <details className="map-wb-provenance" data-testid="map-wb-provenance-details">
      <summary>物理模型来源与口径说明（含 3 局官方录像实测表与未校准边界）</summary>

      <div className="map-wb-table-wrap" tabIndex={0} aria-label="开放图物理模型来源与口径说明表">
        <table className="map-wb-prov-table">
          <thead>
            <tr>
              <th>数据项</th>
              <th>口径分类</th>
              <th>固定来源与边界说明</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>单位移速、矿块毛储量、动物单体食物与建筑占地</td>
              <td>
                <span className={`map-wb-pill map-wb-pill-${datBadge.tone} nw`}>{datBadge.label}</span>
              </td>
              <td>固定版本 DE 188329（empires2_x2_p1.dat），经站内同源引擎实时推导。</td>
            </tr>
            <tr>
              <td>
                <span className="num nw">
                  {model.topology.widthTiles} × {model.topology.heightTiles} 格
                </span>
                尺寸、零预置围墙、主/副/三矿块数、8 羊 / 7 牛与鹿鸡互斥分支
              </td>
              <td>
                <span className={`map-wb-pill map-wb-pill-${rmsBadge.tone} nw`}>{rmsBadge.label}</span>
              </td>
              <td>
                Steam 官方 {model.rmsAnchor.scriptFile} {model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成约束；鹿类与野鸡各占 50%
                互斥，自然食物毛量未扣腐败。
              </td>
            </tr>
            <tr>
              <td>双方 TC 边缘距、本侧资源与主金转备用金直线下界、6 出生位主金轴向参照</td>
              <td>
                <span className={`map-wb-pill map-wb-pill-${estBadge.tone} nw`}>{estBadge.label}</span>
              </td>
              <td>
                源自 DE 188329 三场官方 1v1 排位录像（对局 <span className="num nw">{matchListText}</span>，共 <span className="num nw">6 个</span>
                出生位），三档严格为实测最小 / 中位 / 最大直线下界，非 30 局以上全量排位分位；不含绕行与高地坡度。
              </td>
            </tr>
            <tr>
              <td>未建模实战变量</td>
              <td>
                <span className="map-wb-pill map-wb-pill-neutral nw">边界声明</span>
              </td>
              <td>实际寻路绕行、坡地高差伤害加成、围家林线缺口、前金暴露概率与极端子图种子均未计入理论秒数。</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4 className="map-wb-dist-table-head ds-title-sm">开放图距离口径对照（偏近 / 典型 / 偏远）</h4>
      <div className="map-wb-table-wrap" tabIndex={0} aria-label="开放图距离口径对照表">
        <table className="map-wb-prov-table map-wb-dist-table" data-testid="map-distance-basis-table">
          <thead>
            <tr>
              <th>路段（起点至终点）</th>
              <th>口径</th>
              <th>三档</th>
              <th>依据</th>
            </tr>
          </thead>
          <tbody>
            {distanceRows.map((row) => {
              const badge = getDistanceBasisMeta(row.basis);
              return (
                <tr key={row.id} data-dist-row={row.id}>
                  <td>{row.route}</td>
                  <td>
                    <span className={`map-wb-pill map-wb-pill-${badge.tone} nw`}>{badge.label}</span>
                  </td>
                  <td>{row.range}</td>
                  <td>{row.evidence}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {replayRows.length > 0 && (
        <>
          <h4 className="map-wb-dist-table-head ds-title-sm">3 局 6 出生位原始官方录像实测明细（单位：格）</h4>
          <div className="map-wb-table-wrap" tabIndex={0} aria-label="3 局 6 出生位原始官方录像实测明细表">
            <table className="map-wb-prov-table map-open-sticky-table" data-testid="map-open-replay-samples-table">
              <thead>
                <tr>
                  <th>对局 / 槽位</th>
                  <th>主金 / 备金</th>
                  <th>主金至备金</th>
                  <th>主石</th>
                  <th>浆果</th>
                  <th>最近林缘</th>
                  <th>大型引猎</th>
                  <th>主金轴向</th>
                </tr>
              </thead>
              <tbody>
                {replayRows.map((row) => (
                  <tr key={`${row.matchId}:${row.slot}`}>
                    <td className="num nw">
                      {row.matchId} / {row.slot}
                    </td>
                    <td className="num nw">
                      {row.mainGold !== null ? row.mainGold.toFixed(2) : '—'} / {row.secGold !== null ? row.secGold.toFixed(2) : '—'}
                    </td>
                    <td className="num nw">{row.relocGold !== null ? row.relocGold.toFixed(2) : '—'}</td>
                    <td className="num nw">{row.mainStone !== null ? row.mainStone.toFixed(2) : '—'}</td>
                    <td className="num nw">{row.berries !== null ? row.berries.toFixed(2) : '—'}</td>
                    <td className="num nw">{row.wood !== null ? row.wood.toFixed(2) : '—'}</td>
                    <td className="num nw">{row.boar !== null ? row.boar.toFixed(2) : '—'}</td>
                    <td className="num nw">
                      {row.axial !== null
                        ? `${row.axial > 0 ? `+${row.axial.toFixed(2)}` : row.axial.toFixed(2)} (${row.classification === 'forward' ? '前' : '背'})`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="note map-wb-dist-table-note">
        以上实测值取自 <span className="num nw">DE 188329</span> 三场官方 <span className="num nw">1v1</span> 阿拉伯半岛排位录像（对局{' '}
        <span className="num nw">{matchListText}</span>），按 <span className="num nw">4×4</span> TC 至单格矿/浆果占地边缘求最近欧氏直线下界，尚不足{' '}
        <span className="num nw">30 局</span>以上多种子统计分位；可走路径与高地坡度保持未校准。
      </p>
    </details>
  );
}
