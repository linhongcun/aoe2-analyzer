/**
 * 原语 4：页尾两层 <details> 共享溯源区（Issue 1867 / Issue 1952 / Issue 1958 / Issue 1995）。
 * 统一承载受控展开（供页头徽章与底部锚点按钮直达）、Layer 1 摘要/来源/口径表与 Layer 2 按图懒加载分页清单；
 * 迁移前阿拉伯 1v1 开放图分支透传受控 Props 并完整保留既有 3 局文案与表（零回归）。
 */
import type { ReactNode, Ref, SyntheticEvent } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceMeasurementBasis, DistanceMetric, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { EvidenceDisclosure, ProvenanceTable } from '../../../shared/ui/EvidenceDisclosure';
import { Icon } from '../../../shared/ui/Icon';
import { buildNomadProvenanceBasisRows, buildNomadProvenanceSummaryCards } from '../mapNomadProvenanceRows';
import { buildProvenanceBasisRows, buildProvenanceSummaryCards } from '../mapProvenanceRows';
import { formatNumber, getDistanceBasisMeta, getProvenanceBadgeMeta } from '../mapWorkbenchFormat';
import { MapProvenanceBasisTable, type ProvenanceSourceRowItem } from './MapProvenanceBasisTable';
import { MapReplayManifestDrawer } from './MapReplayManifestDrawer';

export interface MapProvenanceDetailsProps {
  readonly id?: string;
  readonly detailsRef?: Ref<HTMLDetailsElement>;
  readonly model: MapPhysicalModel;
  readonly role?: MapPlayerRole;
  readonly calibration: MapCalibrationSummary;
  readonly open?: boolean;
  readonly onToggle?: (event: SyntheticEvent<HTMLDetailsElement>) => void;
}

type OpenDistRow = readonly [id: string, route: ReactNode, basis: DistanceMeasurementBasis | 'mixed' | 'unknown', range: ReactNode, evidence: ReactNode];
const Nw = ({ children }: { readonly children: ReactNode }) => <span className="num nw">{children}</span>;
const Pill = ({ tone, label }: { readonly tone: string; readonly label: string }) => <span className={`map-wb-pill map-wb-pill-${tone} nw`}>{label}</span>;
const fmtFixed = (v: number | null) => (v !== null ? v.toFixed(2) : '—');
const fmtTriplet2 = (m: DistanceMetric | undefined): ReactNode =>
  m?.status === 'known' ? <Nw>{`${m.range.min.toFixed(2)} / ${m.range.typical.toFixed(2)} / ${m.range.max.toFixed(2)} 格`}</Nw> : '待校准';
const slotTile = (m: DistanceMetric | undefined, mid: string, slot: string) =>
  m?.status === 'known' ? (m.samples?.directions.find((d) => d.matchId === mid && d.fromSlot === slot)?.tiles ?? null) : null;

function buildOpenLegacyRows(model: MapPhysicalModel): readonly OpenDistRow[] {
  const d = model.distances;
  const open = (id: string, route: ReactNode, metric: DistanceMetric | undefined, ev: ReactNode): OpenDistRow => [
    id,
    route,
    'straight_line_lower_bound',
    fmtTriplet2(metric),
    ev,
  ];
  return [
    open('open-tc-to-tc', '双方城镇中心占地边缘直线下界', d.ownTcToEnemyTcTiles, <>3 局官方排位录像实测（对应中心距 <Nw>71.84 / 72.78 / 77.10 格</Nw>，不含绕行）。</>),
    open('open-main-gold', 'TC 边缘至主金（7 块）', d.siteGoldFromTcTiles, <>3 局 6 出生位实测最近边缘直线下界；Arabia.rms 脚本最小生成距 <Nw>12 格</Nw>。</>),
    open('open-secondary-gold', 'TC 边缘至较近备用金（4 块）', d.secondaryGoldFromTcTiles, <>3 局 6 出生位实测最近边缘直线下界；Arabia.rms 副金脚本最小距 <Nw>22 格</Nw>、三金 <Nw>28 格</Nw>。</>),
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
    open('open-main-stone', 'TC 边缘至主石（5 块）', d.siteStoneFromTcTiles, <>3 局 6 出生位实测直线下界；Arabia.rms 主石脚本最小距 <Nw>16 格</Nw>（副石 <Nw>22 格</Nw>）。</>),
    open('open-berries', 'TC 边缘至主浆果（6 丛）', d.siteBerriesFromTcTiles, <>3 局 6 出生位实测直线下界；Arabia.rms 浆果脚本最小距 <Nw>12 格</Nw>。</>),
    open('open-wood', 'TC 边缘至最近连通林缘（≥ 10 格木）', d.siteWoodFromTcTiles, '树类 15 八邻连通片（排除散树）3 局 6 出生位实测最近林缘下界。'),
    open('open-boar', 'TC 边缘至大型引猎（2 头）', d.siteBoarFromTcTiles, <>3 局 6 出生位野猪/貘开局坐标实测直线下界；脚本最小距 <Nw>18 格</Nw>。</>),
    ['open-gold-axial', '主金前/背轴向暴露分布', 'unknown', '待校准', '3 局 6 出生位仅作方向参照（4 前 2 背），尚不足 30 局以上多种子统计分布，不输出概率。'],
    ['open-relics-hill', '中场 5 圣物实测距离与高地分布', 'unknown', '待校准', <>圣物数量与最小距（<Nw>≥ {model.zones.center.relicMinDistanceFromPlayerTiles} 格</Nw>）遵循 includes/relics.inc 1v1 Tiny 标准；实测距与高地坡度保持未校准。</>],
  ];
}

function MapOpenProvenanceDetails({
  id,
  detailsRef,
  model,
  open,
  onToggle,
}: Pick<MapProvenanceDetailsProps, 'id' | 'detailsRef' | 'model' | 'open' | 'onToggle'>) {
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
      s.axialProjectionTiles !== null ? `${s.axialProjectionTiles > 0 ? `+${s.axialProjectionTiles.toFixed(2)}` : s.axialProjectionTiles.toFixed(2)} (${s.classification === 'forward' ? '前' : '背'})` : '—',
    ].map((content) => ({ content, className: 'num nw' })),
  }));

  return (
    <EvidenceDisclosure
      id={id}
      detailsRef={detailsRef}
      className="map-wb-provenance"
      testId="map-wb-provenance-details"
      open={open}
      onToggle={onToggle}
      summary="物理模型来源与口径说明（含 3 局官方录像实测表与未校准边界）"
    >
      <ProvenanceTable
        ariaLabel="开放图物理模型来源与口径说明表"
        headers={['数据项', '口径分类', '固定来源与边界说明']}
        rows={[
          { key: 'dat', cells: [{ content: '矿块毛储量、动物单体食物与建筑占地' }, { content: <Pill tone={datB!.tone} label={datB!.label} /> }, { content: '固定版本 DE 188329（empires2_x2_p1.dat），经站内同源引擎实时推导。' }] },
          {
            key: 'rms',
            cells: [
              { content: <><Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>尺寸、零预置围墙、主/副/三矿块数、8 羊 / 7 牛与鹿鸡互斥分支</> },
              { content: <Pill tone={rmsB!.tone} label={rmsB!.label} /> },
              { content: `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成约束；鹿类与野鸡各占 50% 互斥，自然食物毛量未扣腐败。` },
            ],
          },
          {
            key: 'est',
            cells: [
              { content: '双方 TC 边缘距、本侧资源与主金至备用金直线下界、6 出生位主金轴向参照' },
              { content: <Pill tone={estB!.tone} label={estB!.label} /> },
              { content: <>源自 DE 188329 三场官方 1v1 排位录像（对局 <Nw>{matchListText}</Nw>，共 <Nw>6 个</Nw>出生位），三档严格为实测最小 / 中位 / 最大直线下界，非 30 局以上全量排位分位；不含绕行与高地坡度。</> },
            ],
          },
          {
            key: 'boundary',
            cells: [
              { content: '未建模实战变量' },
              { content: <Pill tone="neutral" label="边界声明" /> },
              { content: '实际寻路绕行、坡地高差伤害加成、围家林线缺口、前金暴露概率与极端子图种子均未计入纯几何直线下界。' },
            ],
          },
        ]}
      />
      <h4 className="map-wb-dist-table-head ds-title-sm">开放图距离口径对照（偏近 / 典型 / 偏远）</h4>
      <ProvenanceTable
        ariaLabel="开放图距离口径对照表"
        tableClassName="map-wb-prov-table map-wb-dist-table"
        testId="map-distance-basis-table"
        headers={['路段（起点至终点）', '口径', '三档', '依据']}
        rows={buildOpenLegacyRows(model).map(([rid, route, basis, range, ev]) => {
          const b = getDistanceBasisMeta(basis);
          return { key: rid, dataAttr: { 'data-dist-row': rid }, cells: [{ content: route }, { content: <Pill tone={b.tone} label={b.label} /> }, { content: range }, { content: ev }] };
        })}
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

export function MapProvenanceDetails({ id, detailsRef, model, role, calibration, open, onToggle }: MapProvenanceDetailsProps) {
  if (model.topology.enclosedKind === 'open' && !calibration.isMultiSeedCalibrated) {
    return <MapOpenProvenanceDetails id={id} detailsRef={detailsRef} model={model} open={open} onToggle={onToggle} />;
  }

  const effRole: MapPlayerRole = role ?? model.teamLayout.defaultRole;
  const isTeam = model.matchSize !== '1v1';
  const isNomad = Boolean(model.nomadProfile);
  const hasWallEnclosure = Boolean(model.enclosureProfile) || model.startingAssets.initialPresetWall || model.topology.wallThicknessTiles > 0;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const summaryCards = isNomad ? buildNomadProvenanceSummaryCards(model, calibration) : buildProvenanceSummaryCards(model, calibration);
  const basisRows = isNomad ? buildNomadProvenanceBasisRows(model, calibration) : buildProvenanceBasisRows(model, effRole, calibration);
  const [datB, rmsB, measB] = (['dat_fixed', 'rms_script_bound', calibration.state === 'calibrated' ? 'seed_measured' : 'modeled_estimate'] as const).map(getProvenanceBadgeMeta);

  const summaryHeading =
    calibration.state === 'calibrated'
      ? `多局实测统计摘要、距离口径与官方录像溯源（${formatMapInt(calibration.sampleMatchCount)} 局 DE ${calibration.dataBuild} · 含 min–max 极值）`
      : calibration.state === 'small_sample'
        ? `小样本实测统计摘要、距离口径与录像溯源（${formatMapInt(calibration.sampleMatchCount)} 局 DE ${calibration.dataBuild} · 未满 30 局门槛）`
        : `物理模型来源与脚本约束口径说明（0 局实测 · 仅 ${calibration.scriptFile}）`;

  const nomadGridDim = model.nomadProfile?.actualGridDimensionTiles ?? Math.floor(model.topology.widthTiles * 1.05);
  const sourceRows: readonly ProvenanceSourceRowItem[] = isNomad
    ? [
        {
          key: 'dat',
          item: '矿块毛储量、渔场单处食物量与 TC / 船坞占地',
          badgeTone: datB!.tone,
          badgeLabel: datB!.label,
          desc: `固定版本 DE ${calibration.dataBuild}（empires2_x2_p1.dat）：金矿 800 金、石矿 350 石、深海鱼 200–350 食（常规鱼 225 / 鲈鱼 200 / 马林与海豚 350）、岸鱼含箱龟 200 食，TC 4×4 格、船坞 3×3 格。`,
        },
        {
          key: 'rms',
          item: (
            <>
              名义 <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>（<Nw>×1.05</Nw> 实测{' '}
              <Nw>{`${nomadGridDim} × ${nomadGridDim} 格`}</Nw>）、0-TC 散民与 <Nw>{model.zones.center.relicCount}</Nw> 圣物脚本约束
            </>
          ),
          badgeTone: rmsB!.tone,
          badgeLabel: rmsB!.label,
          desc: `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc（环海陆岛、无预置石墙与城门、RELIC_TYPE_UNRESTRICTED）；全岛实刷圣物见下方分位。`,
        },
        {
          key: 'measured',
          item: '3 散民跨度、双锚点 TC 落城、敌我步距、外环渔场与 15 格可及资源实测',
          badgeTone: measB!.tone,
          badgeLabel: measB!.label,
          desc: `取自 ${formatMapInt(calibration.sampleMatchCount)} 局同版 DE ${calibration.dataBuild} 官方排位录像（共 ${formatMapInt(model.nomadProfile?.observedCount ?? calibration.sampleMatchCount)} 个有效落城样本），经 8 邻接无穿角寻路、前 ${formatMapInt(model.nomadProfile?.actionWindowSec ?? 360)} 秒动作流与 R-7 分位统计。`,
        },
        {
          key: 'boundary',
          item: '未建模实战变量与 0-TC 纯物理边界',
          badgeTone: 'neutral',
          badgeLabel: '边界声明',
          desc: `${model.nomadProfile?.civBonusCaveatZh ?? ''} 本页专注客观空间几何与海陆资源密度，不含抢海攻略、落城选址推荐、水战推演或文明控件；0-TC 游牧不纳入标准 TC 沙盘。`,
        },
      ]
    : [
        { key: 'dat', item: '矿块毛储量、动物单体食物与建筑占地', badgeTone: datB!.tone, badgeLabel: datB!.label, desc: `固定版本 DE ${calibration.dataBuild}（empires2_x2_p1.dat），经站内同源引擎实时推导。` },
        {
          key: 'rms',
          item: hasWallEnclosure ? (
            <>
              <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>尺寸、<Nw>{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</Nw>墙半径、三分区矿块数与 <Nw>{model.zones.center.relicCount}</Nw> 圣物约束
            </>
          ) : (
            <>
              <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>尺寸、地形生成规则与 <Nw>{model.zones.center.relicCount}</Nw> 圣物约束
            </>
          ),
          badgeTone: rmsB!.tone,
          badgeLabel: rmsB!.label,
          desc: `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成约束；自然食物毛量未扣腐败。`,
        },
        {
          key: 'measured',
          item: '跨场可通行路径、基地资源采集距、主金三分档、地形与高程实测',
          badgeTone: measB!.tone,
          badgeLabel: measB!.label,
          desc:
            calibration.state === 'calibrated'
              ? `取自 ${formatMapInt(calibration.sampleMatchCount)} 局同版 DE ${calibration.dataBuild} 官方排位录像（${calibration.observedCount !== null ? `共 ${formatMapInt(calibration.observedCount)} 个有效观测位` : model.matchSize}），经 8 邻接加权（禁斜穿）寻路与 R-7 分位统计。`
              : `当前规模为 ${formatMapInt(calibration.sampleMatchCount)} 局实测，按实测极值/中位或脚本区间诚实呈现，不虚标全量分位。`,
        },
        {
          key: 'boundary',
          item: '未建模实战变量与纯物理边界',
          badgeTone: 'neutral',
          badgeLabel: '边界声明',
          desc: '本页严格呈现纯物理几何与资源实测，不含文明加成、移速行军秒数、射程压制判定、村民堵路微操与背林切树唯一厚度。',
        },
      ];

  const basisTitle = isNomad
    ? `游牧实测口径对照（${model.matchSize} · ${tierLabels.minShort} / ${tierLabels.typicalShort} / ${tierLabels.maxShort} 与 min–max）`
    : isTeam
      ? `距离口径对照（${model.matchSize} ${effRole === 'pocket' ? '内家' : '边家'} · ${tierLabels.minShort} / ${tierLabels.typicalShort} / ${tierLabels.maxShort} 与 min–max）`
      : `距离口径对照（${tierLabels.minShort} / ${tierLabels.typicalShort} / ${tierLabels.maxShort} 与 min–max）`;
  const tierHeader = `${tierLabels.minShort} / ${tierLabels.typicalShort} / ${tierLabels.maxShort}`;

  return (
    <EvidenceDisclosure
      id={id}
      detailsRef={detailsRef}
      className="map-wb-provenance"
      testId="map-wb-provenance-details"
      open={open}
      onToggle={onToggle}
      summary={summaryHeading}
    >
      <div className="map-prov-body ds-stack-md">
        <div className="map-prov-summary-strip" data-testid="map-prov-summary-strip">
          {summaryCards.map((card) => (
            <div key={card.id} className="map-prov-summary-card ds-subcard">
              <span className="map-prov-summary-label">{card.label}</span>
              <div className="map-prov-summary-atoms">
                {card.atoms.map((atom) => (
                  <span key={atom} className="map-prov-atom num nw">
                    {atom}
                  </span>
                ))}
              </div>
              <span className="map-prov-summary-note">{card.note}</span>
            </div>
          ))}
        </div>

        <MapProvenanceBasisTable sourceRows={sourceRows} basisRows={basisRows} basisTitle={basisTitle} tierHeader={tierHeader} />

        <MapReplayManifestDrawer mapId={model.mapId} matchSize={model.matchSize} calibration={calibration} />
      </div>
    </EvidenceDisclosure>
  );
}
