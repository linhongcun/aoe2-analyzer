/** 页尾两层 <details> 共享溯源区：表驱动来源行、摘要卡片与按图懒加载录像清单。 */
import type { ReactNode, Ref, SyntheticEvent } from 'react';
import { formatMapProvenanceSummaryHeading, formatMapSampleSourceZh, formatRevealBreakdownZh, type MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { isNomadTrialPublicEnabled } from '../../../domain/sandboxMapCapability';
import { EvidenceDisclosure } from '../../../shared/ui/EvidenceDisclosure';
import { buildNomadProvenanceBasisRows, buildNomadProvenanceSummaryCards } from '../mapNomadProvenanceRows';
import { buildProvenanceBasisRows, buildProvenanceSummaryCards } from '../mapProvenanceRows';
import { formatNumber, getProvenanceBadgeMeta } from '../mapWorkbenchFormat';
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

const Nw = ({ children }: { readonly children: ReactNode }) => <span className="num nw">{children}</span>;

export function MapProvenanceDetails({ id, detailsRef, model, role, calibration, open, onToggle }: MapProvenanceDetailsProps) {
  const isOpen = model.topology.enclosedKind === 'open';
  const effRole: MapPlayerRole = role ?? model.teamLayout.defaultRole;
  const isTeam = model.matchSize !== '1v1';
  const isForestChoke = model.topology.enclosedKind === 'forest_choke';
  const isNomad = Boolean(model.nomadProfile);
  const hasWall = Boolean(model.enclosureProfile) || model.startingAssets.initialPresetWall || model.topology.wallThicknessTiles > 0;
  const reveal = model.chokepointProfile?.revealMapBreakdown;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const summaryCards = isNomad ? buildNomadProvenanceSummaryCards(model, calibration) : buildProvenanceSummaryCards(model, calibration);
  const basisRows = isNomad ? buildNomadProvenanceBasisRows(model, calibration) : buildProvenanceBasisRows(model, effRole, calibration);
  const [datB, rmsB, rawMeasB] = (['dat_fixed', 'rms_script_bound', calibration.isMultiSeedCalibrated ? 'seed_measured' : 'modeled_estimate'] as const).map(getProvenanceBadgeMeta);
  const isUnrankedBf = isForestChoke && calibration.evidenceIntegrity === 'unranked_standard_2p';
  const measB = isUnrankedBf ? { label: '非排位实测', tone: calibration.canUseMultiSeedTiers ? ('good' as const) : ('warn' as const), icon: 'database' as const } : rawMeasB!;
  const build = calibration.dataBuild;
  const nMatches = formatMapInt(calibration.sampleMatchCount);
  const dim = `${model.topology.widthTiles} × ${model.topology.heightTiles} 格`;
  const rmsBase = `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc`;

  const summaryHeading = formatMapProvenanceSummaryHeading(calibration, nMatches);

  const nomadGridDim = model.nomadProfile?.actualGridDimensionTiles ?? Math.floor(model.topology.widthTiles * 1.05);
  const modeKey = isNomad ? 'nomad' : isOpen ? 'open' : isForestChoke ? 'forest' : 'closed';

  const datRow: ProvenanceSourceRowItem = {
    key: 'dat', badgeTone: datB!.tone, badgeLabel: datB!.label,
    item: isNomad ? '矿块毛储量、渔场单处食物量与 TC / 船坞占地' : '矿块毛储量、动物单体食物与建筑占地',
    desc: isNomad
      ? `固定版本 DE ${build}（empires2_x2_p1.dat）：金矿 800 金、石矿 350 石、深海鱼 200–350 食（常规鱼 225 / 鲈鱼 200 / 马林与海豚 350）、岸鱼含箱龟 200 食，TC 4×4 格、船坞 3×3 格。`
      : `固定版本 DE ${build}（empires2_x2_p1.dat），经站内同源引擎实时推导。`,
  };

  const rmsRow: ProvenanceSourceRowItem = {
    key: 'rms', badgeTone: rmsB!.tone, badgeLabel: rmsB!.label,
    item: modeKey === 'nomad' ? (
      <>名义 <Nw>{dim}</Nw>（<Nw>×1.05</Nw> 实测 <Nw>{`${nomadGridDim} × ${nomadGridDim} 格`}</Nw>）、0-TC 散民与 <Nw>{model.zones.center.relicCount}</Nw> 圣物脚本约束</>
    ) : modeKey === 'open' ? (
      <><Nw>{dim}</Nw>尺寸、零预置围墙、主/副/三矿块数、8 羊 / 7 牛与鹿鸡互斥分支、<Nw>{model.zones.center.relicCount}</Nw> 圣物 ≥<Nw>{model.zones.center.relicMinDistanceFromPlayerTiles} 格</Nw></>
    ) : modeKey === 'forest' ? (
      <><Nw>{dim}</Nw>尺寸、零预建石墙、树海林道分隔与 <Nw>{model.zones.center.relicCount}</Nw> 圣物约束</>
    ) : hasWall ? (
      <><Nw>{dim}</Nw>尺寸、<Nw>{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</Nw>墙半径、三分区矿块数与 <Nw>{model.zones.center.relicCount}</Nw> 圣物约束</>
    ) : (
      <><Nw>{dim}</Nw>尺寸、地形生成规则与 <Nw>{model.zones.center.relicCount}</Nw> 圣物约束</>
    ),
    desc: modeKey === 'nomad'
      ? `${rmsBase}（环海陆岛、无预置石墙与城门、RELIC_TYPE_UNRESTRICTED）；全岛实刷圣物见下方分位。`
      : `${rmsBase} 生成${modeKey === 'open' ? '参数' : '约束'}；自然食物毛量未扣腐败。`,
  };

  const measuredDescByMode: Record<typeof modeKey, string> = {
    nomad: `取自 ${nMatches} 局同版 DE ${build} 官方排位录像（共 ${formatMapInt(model.nomadProfile?.observedCount ?? calibration.sampleMatchCount)} 个有效落城样本），经 8 邻接无穿角寻路、前 ${formatMapInt(model.nomadProfile?.actionWindowSec ?? 360)} 秒动作流与 R-7 分位统计。`,
    open: calibration.isMultiSeedCalibrated
      ? `DE ${build} ${nMatches} 局官方排位录像实测分位（主屏与下表呈 P10 / P50 / P90 与 min–max 极值；完整逐局录像清单见下方第二层抽屉）。`
      : `当前规模为 ${nMatches} 局实测，按实测极值/中位或脚本区间诚实呈现，不虚标全量分位。`,
    forest: isUnrankedBf
      ? calibration.canUseMultiSeedTiers
        ? `${formatMapSampleSourceZh(calibration)}。${formatRevealBreakdownZh(calibration)}。按独立对局计数。步距采用 8 邻接加权寻路，禁止斜穿。隘口宽度采用 4 邻接最小割，分位按 R-7 统计。`
        : `${formatMapSampleSourceZh(calibration)}。${formatRevealBreakdownZh(calibration)}。按独立对局计数。步距采用 8 邻接加权寻路，禁止斜穿。隘口宽度采用 4 邻接最小割，按实测最小、中位和最大值展示。`
      : calibration.evidenceIntegrity === 'unverified' && calibration.sampleMatchCount > 0
        ? `样本来源或视野构成待核实。已知 ${nMatches} 局 DE ${build} 录像记录，请核对下方溯源明细。`
        : calibration.state === 'calibrated'
          ? `取自 ${nMatches} 局同版 DE ${build} 官方黑森林排位录像（${calibration.observedCount !== null ? `共 ${formatMapInt(calibration.observedCount)} 个有效观测位` : model.matchSize}），经 8 邻接加权（禁斜穿）寻路、4 邻接迭代最小节点割与 R-7 分位统计。`
          : calibration.state === 'small_sample'
            ? `Black Forest 1v1 自 2026-09-16 起未入 1v1 排位池，当前取自同版 DE ${build} 标准 2 人局共 ${nMatches} 局${reveal ? `（常规视野 ${formatMapInt(reveal.normalMatchCount)} 局 / 探索视野 ${formatMapInt(reveal.exploredMatchCount)} 局）` : ''}，按实测最小 / 中位 / 最大呈现，不标 P10 / P90。`
            : `当前 ${model.matchSize} 规模 0 局同版实测录像，仅呈现 ${calibration.scriptFile} 脚本静态约束。`,
    closed: calibration.state === 'calibrated'
      ? `取自 ${nMatches} 局同版 DE ${build} 官方排位录像（${calibration.observedCount !== null ? `共 ${formatMapInt(calibration.observedCount)} 个有效观测位` : model.matchSize}），经 8 邻接加权（禁斜穿）寻路与 R-7 分位统计。`
      : `当前规模为 ${nMatches} 局实测，按实测极值/中位或脚本区间诚实呈现，不虚标全量分位。`,
  };

  const measuredItemByMode: Record<typeof modeKey, string> = {
    nomad: '3 散民跨度、双锚点 TC 落城、敌我步距、外环渔场与 15 格可及资源实测',
    open: `${model.matchSize} 开放图双口径路径（8 邻接禁斜穿可通行主值 + 直线下界）、基地 9 项采集距、72 扇区开放度、主金/主石方位与相对高程实测`,
    forest: '跨林道可通行路径、林间通道数、最窄隘口格宽、基地资源采集距、主金三分档与高程实测',
    closed: hasWall ? '跨场可通行路径、基地资源采集距、主金三分档、墙距与高程实测' : '跨场可通行路径、基地资源采集距、主金三分档、地形与高程实测',
  };

  const boundaryRow: ProvenanceSourceRowItem = {
    key: 'boundary', badgeTone: 'neutral', badgeLabel: '边界声明',
    item: modeKey === 'nomad' ? '未建模实战变量与 0-TC 纯物理边界' : modeKey === 'open' ? '未建模实战变量' : '未建模实战变量与纯物理边界',
    desc: modeKey === 'nomad' ? (
      <>
        {model.nomadProfile?.civBonusCaveatZh ?? ''} 本页专注客观空间几何与海陆资源密度，不含抢海攻略、落城选址推荐、水战推演或文明控件。
        <Nw>0-TC</Nw> 游牧不适用标准 TC 完整沙盘经济仿真。
        {isNomadTrialPublicEnabled() ? <>可转入沙盘，按标准游牧 <Nw>1v1</Nw> 试算至首名新训村民。</> : '当前仅提供物理资料，暂未开放游牧首民试算。'}
      </>
    ) : modeKey === 'open'
      ? '临时围家建筑、村民堵路微操、兵种移速/高地伤害系数与极端随机种子均未计入纯物理实测口径（策略推演请见 1v1 沙盘）。'
      : modeKey === 'forest'
        ? '本页严格呈现纯物理林道几何与自然资源实测，不含围口教学、兵种移速与到达秒数、文明加成、射程压制判定或后期商路。'
        : '本页严格呈现纯物理几何与资源实测，不含文明加成、移速行军秒数、射程压制判定、村民堵路微操与背林切树唯一厚度。',
  };

  const sourceRows: readonly ProvenanceSourceRowItem[] = [
    datRow, rmsRow, { key: 'measured', badgeTone: measB!.tone, badgeLabel: measB!.label, item: measuredItemByMode[modeKey], desc: measuredDescByMode[modeKey] }, boundaryRow,
  ];
  const tierHeader = `${tierLabels.minShort} / ${tierLabels.typicalShort} / ${tierLabels.maxShort}`;
  const basisTitle = isNomad
    ? `游牧实测口径对照（${model.matchSize} · ${tierHeader} 与 min–max）`
    : isTeam
      ? `距离口径对照（${model.matchSize} ${effRole === 'pocket' ? '内家' : '边家'} · ${tierHeader} 与 min–max）`
      : `距离口径对照（${tierHeader} 与 min–max）`;

  return (
    <EvidenceDisclosure id={id} detailsRef={detailsRef} className="map-wb-provenance" testId="map-wb-provenance-details" open={open} onToggle={onToggle} summary={summaryHeading}>
      <div className="map-prov-body ds-stack-md">
        <div className="map-prov-summary-strip" data-testid="map-prov-summary-strip">
          {summaryCards.map((card) => (
            <div key={card.id} className="map-prov-summary-card ds-subcard">
              <span className="map-prov-summary-label">{card.label}</span>
              <div className="map-prov-summary-atoms">{card.atoms.map((a) => <span key={a} className="map-prov-atom num nw">{a}</span>)}</div>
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
