/**
 * 板块四：物理模型来源与口径说明（默认折叠，Issue 1867 / 1908 / 1952 / 1958）。
 * 统一承载封闭图（1v1 / 2v2–4v4）与开放图（1v1）4 行来源表、距离口径对照表与 3 局 6 出生位原始录像明细表。
 */
import type { ReactNode } from 'react';
import type { DistanceMeasurementBasis, DistanceMetric, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { getSpatialRoutes } from '../../../domain/mapSpatial';
import { EvidenceDisclosure, ProvenanceTable } from '../../../shared/ui/EvidenceDisclosure';
import { Icon } from '../../../shared/ui/Icon';
import { extractModelReplayMatchId } from '../mapSpatialUi';
import { formatNumber, getDistanceBasisMeta, getProvenanceBadgeMeta } from '../mapWorkbenchFormat';

export interface MapProvenanceDetailsProps {
  readonly model: MapPhysicalModel;
  readonly role?: MapPlayerRole;
}

type BasisKey = DistanceMeasurementBasis | 'mixed' | 'unknown';
type DistRow = readonly [id: string, route: ReactNode, basis: BasisKey, range: ReactNode, evidence: ReactNode];
type SrcRow = readonly [key: string, item: ReactNode, badge: { tone: string; label: string }, desc: ReactNode];

const Nw = ({ children }: { children: ReactNode }) => <span className="num nw">{children}</span>;
const Pill = ({ tone, label }: { tone: string; label: string }) => <span className={`map-wb-pill map-wb-pill-${tone} nw`}>{label}</span>;
const fmtFixed = (v: number | null) => (v !== null ? v.toFixed(2) : '—');
const fmtTriplet = (m: DistanceMetric | undefined, dec = 0): ReactNode => {
  if (!m || m.status !== 'known') return '待校准';
  const f = (n: number) => (dec > 0 ? n.toFixed(dec) : formatNumber(n, 0));
  return <Nw>{`${f(m.range.min)} / ${f(m.range.typical)} / ${f(m.range.max)} 格`}</Nw>;
};
const fmtShift = (m: DistanceMetric, add = 0) =>
  m.status === 'known' ? `${formatNumber(m.range.min + add, 0)} / ${formatNumber(m.range.typical + add, 0)} / ${formatNumber(m.range.max + add, 0)} 格` : '—';
const fmtSamples = (m: DistanceMetric, fb: string) =>
  m.status === 'known' && m.samples?.directions.length ? m.samples.directions.map((d) => d.tiles.toFixed(2)).join(' / ') : fb;
const slotTile = (m: DistanceMetric | undefined, mid: string, slot: string) =>
  m?.status === 'known' ? (m.samples?.directions.find((d) => d.matchId === mid && d.fromSlot === slot)?.tiles ?? null) : null;

function backGoldRow(model: MapPhysicalModel): DistRow {
  const b = model.backGoldReference;
  const ev = b ? (
    <>
      对局 <Nw>{b.sample.matchId}</Nw> {b.sample.playerLabelZh}（<Nw>1 局 1 家</Nw>）：距最近侧墙 <Nw>{b.sample.nearestSideWallTiles.toFixed(2)} 格</Nw>
      、距朝敌前门墙段 <Nw>{b.sample.enemyFacingGateWallTiles.toFixed(2)} 格</Nw>（隔 <Nw>{b.wallThicknessTiles} 格</Nw>墙为{' '}
      <Nw>{`${b.sample.nearestSideWallAcrossTiles.toFixed(2)} / ${b.sample.enemyFacingGateWallAcrossTiles.toFixed(2)} 格`}</Nw>）；多局分布待校准。
    </>
  ) : (
    '背金距墙的多局分布待校准。'
  );
  return ['back-gold-to-wall', '背金：最近金矿格至石墙', 'unknown', '待校准', ev];
}

function frontGoldRow(model: MapPhysicalModel, extraNote = ''): DistRow {
  const w = model.topology.wallThicknessTiles;
  return [
    'front-gold-to-wall',
    '前金：最近金矿格至主金前方石墙内缘',
    'scenario_estimate',
    fmtTriplet(model.distances.mainGoldToWallTiles),
    <>
      仅适用前金（叠 <Nw>{w} 格</Nw>墙后净距 <Nw>{fmtShift(model.distances.mainGoldToWallTiles, w)}</Nw>）{extraNote}
    </>,
  ];
}

function build1v1Rows(model: MapPhysicalModel): readonly DistRow[] {
  const d = model.distances;
  const wallR = formatNumber(model.topology.scriptWallRadiusTiles.value, 0);
  const relicMin = formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0);
  const rmsName = model.rmsAnchor.scriptFile.split('/').pop() ?? 'Arena.rms';
  return [
    [
      'script-wall-radius',
      '出生点至预建石墙',
      'rms_script_radius',
      <Nw>{wallR} 格</Nw>,
      `${rmsName} ${model.rmsAnchor.scriptVersion} 脚本生成半径参数，不等同于实际可走步行距离。`,
    ],
    [
      'script-relic-min',
      '出生点至圣物',
      'rms_script_radius',
      <Nw>≥ {relicMin} 格</Nw>,
      <>
        includes/relics.inc 请求全图 <Nw>{model.zones.center.relicCount} 件</Nw>圣物距玩家出生点 <Nw>≥ {relicMin} 格</Nw>。
      </>,
    ],
    [
      'gate-to-enemy-wall',
      '己方最近城门至最近敌方前墙或城门',
      'straight_line_lower_bound',
      fmtTriplet(d.ownGateToEnemyGateTiles),
      <>
        两局（<Nw>525588965</Nw>、<Nw>525563805</Nw>）4 方向直线下界：<Nw>{fmtSamples(d.ownGateToEnemyGateTiles, '34.00 / 34.00 / 40.05 / 40.79')} 格</Nw>
        （不含绕行）。
      </>,
    ],
    [
      'gate-to-enemy-gate-only',
      '己方最近城门至最近敌方城门',
      'straight_line_lower_bound',
      fmtTriplet(d.ownGateToEnemyGateOnlyTiles),
      <>
        两局 4 方向直线下界：<Nw>{fmtSamples(d.ownGateToEnemyGateOnlyTiles, '34.00 / 34.00 / 44.72 / 44.72')} 格</Nw>（不含绕行）。
      </>,
    ],
    [
      'gate-to-farthest-relic',
      '己方最近城门至全图最远圣物（5 件）',
      'straight_line_lower_bound',
      fmtTriplet(d.ownGateToRelicFarthestTiles),
      <>
        两局 4 方向直线下界：<Nw>{fmtSamples(d.ownGateToRelicFarthestTiles, '38.95 / 41.05 / 53.85 / 61.33')} 格</Nw>（每件取最近己门，不含绕行）。
      </>,
    ],
    [
      'tc-to-own-gate',
      '己方城镇中心至己方城门',
      'scenario_estimate',
      fmtTriplet(d.tcToOwnGateTiles),
      <>
        基于 <Nw>{wallR} 格</Nw>脚本墙半径与常规折算，未含多种子实走采样。
      </>,
    ],
    [
      'tc-to-enemy-wall',
      '己方城镇中心至最近敌方前墙或城门',
      'mixed',
      fmtTriplet(d.ownTcToEnemyWallTiles),
      <>
        严格等于 TC 至己门（<Nw>{fmtShift(d.tcToOwnGateTiles)}</Nw>）+ 己门至敌墙/门（<Nw>{fmtShift(d.ownGateToEnemyGateTiles)}</Nw>）。
      </>,
    ],
    [
      'gate-to-nearest-relic',
      '己方最近城门至近侧圣物',
      'scenario_estimate',
      fmtTriplet(d.ownGateToRelicNearestTiles),
      <>
        由圣物距出生点 <Nw>≥ {relicMin} 格</Nw>扣除 <Nw>{wallR} 格</Nw>墙半径推导近侧单程情景区间。
      </>,
    ],
    [
      'gate-to-median-relic',
      '己方最近城门至中位圣物',
      'scenario_estimate',
      fmtTriplet(d.ownGateToRelicMedianTiles),
      '由中场轴向中位区域几何推导单程情景区间，未含多局种子采样。',
    ],
    frontGoldRow(model, '，按贴主金前方最近石墙外缘判定。'),
    backGoldRow(model),
    [
      'main-stone-to-wall',
      '主石：最近石矿格至石墙内缘',
      'scenario_estimate',
      fmtTriplet(d.mainStoneToWallTiles),
      <>叠 <Nw>{model.topology.wallThicknessTiles} 格</Nw>墙后净距 <Nw>{fmtShift(d.mainStoneToWallTiles, model.topology.wallThicknessTiles)}</Nw>，按贴主石前方最近石墙外缘判定。</>,
    ],
    [
      'tc-to-front-wall',
      '己方城镇中心至前墙内缘',
      'scenario_estimate',
      fmtTriplet(d.tcToFrontWallTiles),
      <>叠 <Nw>{model.topology.wallThicknessTiles} 格</Nw>墙后净距 <Nw>{fmtShift(d.tcToFrontWallTiles, model.topology.wallThicknessTiles)}</Nw>，按常规前墙外缘折算。</>,
    ],
    ['back-forest-depth', '背靠树林切树深度', 'unknown', '待校准', '外围可砍伐林带实际厚度随随机种子挤压变化，尚未完成多局采样。'],
  ];
}

function buildTeamRows(model: MapPhysicalModel, role: MapPlayerRole): readonly DistRow[] {
  const d = model.distances;
  const matchId = extractModelReplayMatchId(model);
  const wallR = formatNumber(model.topology.scriptWallRadiusTiles.value, 0);
  const relicMin = formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0);
  const ring = model.teamLayout.nominalSpawnRingRadiusTiles;
  const c = model.zones.center;
  return [
    [
      'script-wall-radius',
      '出生点至预建石墙 / 名义出生环',
      'rms_script_radius',
      <Nw>{`${wallR} 格${ring !== undefined ? ` / 环 ${formatNumber(ring, 2)} 格` : ''}`}</Nw>,
      <>
        {model.rmsAnchor.scriptFile.split('/').pop() ?? 'Arena.rms'} {model.rmsAnchor.scriptVersion} 请求墙半径 <Nw>{wallR} 格</Nw>
        {ring !== undefined && (
          <>
            、名义出生环半径 <Nw>{formatNumber(ring, 2)} 格</Nw>
          </>
        )}
        ；不等同于实走距离。
      </>,
    ],
    [
      'script-relic-min',
      '出生点至中场圣物（脚本约束）',
      'rms_script_radius',
      <Nw>≥ {relicMin} 格</Nw>,
      <>
        全图 <Nw>{c.relicCount} 件</Nw>圣物距玩家 <Nw>≥ {relicMin} 格</Nw>
        {c.relicTempMinSpacingTiles !== undefined && (
          <>
            ，同批临时间距 <Nw>{formatNumber(c.relicTempMinSpacingTiles, 2)} 格</Nw>
          </>
        )}
        {c.relicMinEdgeDistanceTiles !== undefined && (
          <>
            ，最小距图边 <Nw>{formatNumber(c.relicMinEdgeDistanceTiles, 2)} 格</Nw>
          </>
        )}
        。
      </>,
    ],
    ...getSpatialRoutes(model, { role }).map((route): DistRow => {
      const dirs = route.metric.status === 'known' ? (route.metric.samples?.directions ?? []) : [];
      const detail = dirs
        .map((i) => `${i.fromSlot && i.toSlot ? (i.toSlot === 'relic' ? i.fromSlot : `${i.fromSlot}至${i.toSlot}`) : i.labelZh} ${i.tiles.toFixed(2)}`)
        .join(' / ');
      return [
        `spatial-${route.routeId}`,
        route.labelZh,
        route.metric.status === 'known' ? (route.metric.measurementBasis ?? 'straight_line_lower_bound') : 'unknown',
        fmtTriplet(route.metric, 2),
        <>
          {matchId ? (
            <>
              对局 <Nw>{matchId}</Nw>（<Nw>1 局</Nw>单局样本，未多种子校准）直线下界：
            </>
          ) : (
            '单局样本直线下界：'
          )}
          {detail ? <Nw>{detail} 格</Nw> : route.metric.provenance.summary}（不含绕行）。
        </>,
      ];
    }),
    [
      'tc-to-own-gate',
      '己方城镇中心至己方城门',
      'scenario_estimate',
      fmtTriplet(d.tcToOwnGateTiles),
      <>
        基于 <Nw>{wallR} 格</Nw>脚本墙半径折算，未含多种子实走采样。
      </>,
    ],
    frontGoldRow(model, `。${model.goldPositionSamples?.axisNoteZh ?? ''}`),
    backGoldRow(model),
  ];
}

function buildOpenRows(model: MapPhysicalModel): readonly DistRow[] {
  const d = model.distances;
  const open = (id: string, route: ReactNode, metric: DistanceMetric | undefined, ev: ReactNode): DistRow => [
    id,
    route,
    'straight_line_lower_bound',
    fmtTriplet(metric, 2),
    ev,
  ];
  return [
    open(
      'open-tc-to-tc',
      '双方城镇中心占地边缘直线下界',
      d.ownTcToEnemyTcTiles,
      <>
        3 局官方排位录像实测（对应中心距 <Nw>71.84 / 72.78 / 77.10 格</Nw>，不含绕行）。
      </>,
    ),
    open(
      'open-main-gold',
      'TC 边缘至主金（7 块）',
      d.siteGoldFromTcTiles,
      <>
        3 局 6 出生位实测最近边缘直线下界；Arabia.rms 脚本最小生成距 <Nw>12 格</Nw>。
      </>,
    ),
    open(
      'open-secondary-gold',
      'TC 边缘至较近备用金（4 块）',
      d.secondaryGoldFromTcTiles,
      <>
        3 局 6 出生位实测最近边缘直线下界；Arabia.rms 副金脚本最小距 <Nw>22 格</Nw>、三金 <Nw>28 格</Nw>。
      </>,
    ),
    open(
      'open-relocate-gold',
      <span className="map-open-inline-label ds-inline-wrap">
        <span>主金</span>
        <Icon name="arrow-right" className="ic map-wb-inline-ic" />
        <span>备用金直线下界</span>
      </span>,
      d.mainGoldToSecondaryGoldTiles,
      '3 局 6 出生位主金与较近备用金簇最近边缘直线下界。',
    ),
    open(
      'open-main-stone',
      'TC 边缘至主石（5 块）',
      d.siteStoneFromTcTiles,
      <>
        3 局 6 出生位实测直线下界；Arabia.rms 主石脚本最小距 <Nw>16 格</Nw>（副石 <Nw>22 格</Nw>）。
      </>,
    ),
    open(
      'open-berries',
      'TC 边缘至主浆果（6 丛）',
      d.siteBerriesFromTcTiles,
      <>
        3 局 6 出生位实测直线下界；Arabia.rms 浆果脚本最小距 <Nw>12 格</Nw>。
      </>,
    ),
    open('open-wood', 'TC 边缘至最近连通林缘（≥ 10 格木）', d.siteWoodFromTcTiles, '树类 15 八邻连通片（排除散树）3 局 6 出生位实测最近林缘下界。'),
    open(
      'open-boar',
      'TC 边缘至大型引猎（2 头）',
      d.siteBoarFromTcTiles,
      <>
        3 局 6 出生位野猪/貘开局坐标实测直线下界；脚本最小距 <Nw>18 格</Nw>。
      </>,
    ),
    ['open-gold-axial', '主金前/背轴向暴露分布', 'unknown', '待校准', '3 局 6 出生位仅作方向参照（4 前 2 背），尚不足 30 局以上多种子统计分布，不输出概率。'],
    [
      'open-relics-hill',
      '中场 5 圣物实测距离与高地分布',
      'unknown',
      '待校准',
      <>
        圣物数量与最小距（<Nw>≥ {model.zones.center.relicMinDistanceFromPlayerTiles} 格</Nw>）遵循 includes/relics.inc 1v1 Tiny
        标准；实测距与高地坡度保持未校准。
      </>,
    ],
  ];
}

const toSourceRows = (items: readonly SrcRow[]) =>
  items.map(([key, item, badge, desc]) => ({
    key,
    cells: [{ content: item }, { content: <Pill tone={badge.tone} label={badge.label} /> }, { content: desc }],
  }));

const toDistRows = (rows: readonly DistRow[]) =>
  rows.map(([id, route, basis, range, ev]) => {
    const b = getDistanceBasisMeta(basis);
    return {
      key: id,
      dataAttr: { 'data-dist-row': id },
      cells: [{ content: route }, { content: <Pill tone={b.tone} label={b.label} /> }, { content: range }, { content: ev }],
    };
  });

function MapOpenProvenanceDetails({ model }: { readonly model: MapPhysicalModel }) {
  const [datB, rmsB, estB] = (['dat_fixed', 'rms_script_bound', 'modeled_estimate'] as const).map(getProvenanceBadgeMeta);
  const d = model.distances;
  const openGold = model.goldPositionSamples?.matchIds !== undefined ? model.goldPositionSamples : null;
  const matchListText = openGold ? openGold.matchIds.join('、') : '525844883、525842864、525822903';
  const replayRows = (openGold?.samples ?? []).map((s) => ({
    key: `${s.matchId}:${s.slot}`,
    cells: [
      `${s.matchId} / ${s.slot}`,
      `${fmtFixed(slotTile(d.siteGoldFromTcTiles, s.matchId, s.slot))} / ${fmtFixed(slotTile(d.secondaryGoldFromTcTiles, s.matchId, s.slot))}`,
      fmtFixed(slotTile(d.mainGoldToSecondaryGoldTiles, s.matchId, s.slot)),
      fmtFixed(slotTile(d.siteStoneFromTcTiles, s.matchId, s.slot)),
      fmtFixed(slotTile(d.siteBerriesFromTcTiles, s.matchId, s.slot)),
      fmtFixed(slotTile(d.siteWoodFromTcTiles, s.matchId, s.slot)),
      fmtFixed(slotTile(d.siteBoarFromTcTiles, s.matchId, s.slot)),
      s.axialProjectionTiles !== null
        ? `${s.axialProjectionTiles > 0 ? `+${s.axialProjectionTiles.toFixed(2)}` : s.axialProjectionTiles.toFixed(2)} (${s.classification === 'forward' ? '前' : '背'})`
        : '—',
    ].map((content) => ({ content, className: 'num nw' })),
  }));

  return (
    <EvidenceDisclosure className="map-wb-provenance" testId="map-wb-provenance-details" summary="物理模型来源与口径说明（含 3 局官方录像实测表与未校准边界）">
      <ProvenanceTable
        ariaLabel="开放图物理模型来源与口径说明表"
        headers={['数据项', '口径分类', '固定来源与边界说明']}
        rows={toSourceRows([
          ['dat', '矿块毛储量、动物单体食物、石墙单格厚度与建筑占地', datB!, '固定版本 DE 188329（empires2_x2_p1.dat），经站内同源引擎实时推导。'],
          [
            'rms',
            <>
              <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>尺寸、零预置围墙、主/副/三矿块数、8 羊 / 7 牛与鹿鸡互斥分支
            </>,
            rmsB!,
            `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成约束；鹿类与野鸡各占 50% 互斥，自然食物毛量未扣腐败。`,
          ],
          [
            'est',
            '双方 TC 边缘距、本侧资源与主金至备用金直线下界、6 出生位主金轴向参照',
            estB!,
            <>
              源自 DE 188329 三场官方 1v1 排位录像（对局 <Nw>{matchListText}</Nw>，共 <Nw>6 个</Nw>出生位），三档严格为实测最小 / 中位 / 最大直线下界，非 30
              局以上全量排位分位；不含绕行与高地坡度。
            </>,
          ],
          [
            'boundary',
            '未建模实战变量',
            { tone: 'neutral', label: '边界声明' },
            '实际寻路绕行、坡地高差伤害加成、围家林线缺口、前金暴露概率与极端子图种子均未计入理论秒数。',
          ],
        ])}
      />
      <h4 className="map-wb-dist-table-head ds-title-sm">开放图距离口径对照（偏近 / 典型 / 偏远）</h4>
      <ProvenanceTable
        ariaLabel="开放图距离口径对照表"
        tableClassName="map-wb-prov-table map-wb-dist-table"
        testId="map-distance-basis-table"
        headers={['路段（起点至终点）', '口径', '三档', '依据']}
        rows={toDistRows(buildOpenRows(model))}
      />
      {replayRows.length > 0 && (
        <>
          <h4 className="map-wb-dist-table-head ds-title-sm">3 局 6 出生位原始官方录像实测明细（单位：格）</h4>
          <ProvenanceTable
            ariaLabel="3 局 6 出生位原始官方录像实测明细表"
            tableClassName="map-wb-prov-table map-open-sticky-table"
            testId="map-open-replay-samples-table"
            headers={['对局 / 槽位', '主金 / 备金', '主金至备金', '主石', '浆果', '最近林缘', '大型引猎', '主金轴向']}
            rows={replayRows}
          />
        </>
      )}
      <p className="note map-wb-dist-table-note">
        以上实测值取自 <Nw>DE 188329</Nw> 三场官方 <Nw>1v1</Nw> 阿拉伯半岛排位录像（对局 <Nw>{matchListText}</Nw>），按 <Nw>4×4</Nw> TC
        至单格矿/浆果占地边缘求最近欧氏直线下界，尚不足 <Nw>30 局</Nw>以上多种子统计分位；可走路径与高地坡度保持未校准。
      </p>
    </EvidenceDisclosure>
  );
}

export function MapProvenanceDetails({ model, role }: MapProvenanceDetailsProps) {
  if (model.topology.enclosedKind === 'open') return <MapOpenProvenanceDetails model={model} />;
  const [datB, rmsB, estB] = (['dat_fixed', 'rms_script_bound', 'modeled_estimate'] as const).map(getProvenanceBadgeMeta);
  const isTeam = model.matchSize !== '1v1';
  const effRole: MapPlayerRole = role ?? model.teamLayout.defaultRole;
  const matchId = extractModelReplayMatchId(model);
  const rows = isTeam ? buildTeamRows(model, effRole) : build1v1Rows(model);

  return (
    <EvidenceDisclosure className="map-wb-provenance" testId="map-wb-provenance-details" summary="物理模型来源与口径说明（含待客户端校准项与未建模变量）">
      <ProvenanceTable
        ariaLabel="物理模型来源与口径说明表"
        headers={['数据项', '口径分类', '固定来源与边界说明']}
        rows={toSourceRows([
          ['dat', '矿块毛储量、动物单体食物、石墙单格厚度与建筑占地', datB!, '固定版本 DE 188329（empires2_x2_p1.dat），经站内同源引擎实时推导。'],
          [
            'rms',
            <>
              <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>尺寸、<Nw>{model.topology.scriptWallRadiusTiles.value} 格</Nw>
              墙半径、三分区矿块数、<Nw>{model.zones.center.relicCount}</Nw> 圣物 ≥<Nw>{model.zones.center.relicMinDistanceFromPlayerTiles} 格</Nw>
            </>,
            rmsB!,
            `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成参数；自然食物毛量未扣腐败。`,
          ],
          [
            'est',
            isTeam
              ? `${model.matchSize} 同角色空间路段直线下界、敌墙外至内主金/主石情景距离、背金样本`
              : '城门到敌墙与圣物的空间几何距离、敌墙外至内主金/主石距离、背靠树林切树深度',
            estB!,
            isTeam
              ? `全部 ${model.matchSize} 空间距离取自 DE 188329 单局排位录像（对局 ${matchId ?? '—'}，sampleMatchCount = 1，未经多种子校准），三档对应本局同角色最小/中位/最大直线下界，不含绕行；背林切树深度、矿点外溢与城内总木量维持未校准占位。`
              : '三档按直线下界或情景估算给出（逐项见下表），都不是实走距离；未采样变量（如背林切树深度、矿点外溢比例、城门朝向、背金距墙）保留未知占位，待客户端多种子实测后更新校准。',
          ],
          [
            'boundary',
            '未建模实战变量',
            { tone: 'neutral', label: '边界声明' },
            '林线缺口、坡地高差伤害加成、村民堵路微操、建筑寻路遮挡与极端随机种子均未计入纯几何直线下界。',
          ],
        ])}
      />
      <h4 className="map-wb-dist-table-head ds-title-sm">
        {isTeam ? `距离口径对照（${model.matchSize} ${effRole === 'pocket' ? '内家' : '边家'} · 偏近 / 典型 / 偏远）` : '距离口径对照（偏近 / 典型 / 偏远）'}
      </h4>
      <ProvenanceTable
        ariaLabel="距离口径对照表"
        tableClassName="map-wb-prov-table map-wb-dist-table"
        testId="map-distance-basis-table"
        headers={['路段（起点至终点）', '口径', '三档', '依据']}
        rows={toDistRows(rows)}
      />
      <p className="note map-wb-dist-table-note">
        {isTeam ? (
          <>
            直线下界取 <Nw>DE 188329</Nw> 单场 <Nw>{model.matchSize}</Nw> 竞技场排位录像（对局 <Nw>{matchId ?? '—'}</Nw>，<Nw>1 局</Nw>
            样本、未经多种子校准）开局对象的占地边缘间距，只是几何下界，不含绕行，也不是跨种子分位数。待采满 <Nw>30 局</Nw>
            以上同版随机种子后，再按分位数重定三档并给出可走距离。
          </>
        ) : (
          <>
            直线下界取 <Nw>DE 188329</Nw> 两场 <Nw>1v1</Nw> 竞技场录像（对局 <Nw>525588965</Nw>、<Nw>525563805</Nw>
            ）开局对象的占地边缘间距，只是几何下界，不含绕行，也不是多局分布。待采满 <Nw>30 局</Nw>以上同版随机种子后，再按分位数重定三档并给出可走距离。
          </>
        )}
      </p>
    </EvidenceDisclosure>
  );
}
