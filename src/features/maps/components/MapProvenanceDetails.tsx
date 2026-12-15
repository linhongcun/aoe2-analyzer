/**
 * 原语 4：页尾两层 <details> 共享溯源区（Issue 1867 / Issue 1952 / Issue 1958 / Issue 1995 / Issue 1996）。
 * 统一承载受控展开、Layer 1 摘要/来源/口径表与 Layer 2 按图懒加载分页清单；
 * 按 enclosedKind === 'open' 精确分流 4 行固定来源表，彻底移除旧 3 局 MapOpenProvenanceDetails 且开放图零围墙/城门/墙半径文案。
 */
import type { ReactNode, Ref, SyntheticEvent } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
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
  const hasWallEnclosure = Boolean(model.enclosureProfile) || model.startingAssets.initialPresetWall || model.topology.wallThicknessTiles > 0;
  const reveal = model.chokepointProfile?.revealMapBreakdown;
  const nomadTrialPublicEnabled = isNomadTrialPublicEnabled();
  const tierLabels = getQuantileTierLabels(calibration.state);
  const summaryCards = isNomad ? buildNomadProvenanceSummaryCards(model, calibration) : buildProvenanceSummaryCards(model, calibration);
  const basisRows = isNomad ? buildNomadProvenanceBasisRows(model, calibration) : buildProvenanceBasisRows(model, effRole, calibration);
  const [datB, rmsB, measB] = (['dat_fixed', 'rms_script_bound', calibration.isMultiSeedCalibrated ? 'seed_measured' : 'modeled_estimate'] as const).map(
    getProvenanceBadgeMeta,
  );

  const summaryHeading =
    calibration.state === 'calibrated'
      ? `多局实测统计摘要、距离口径与官方录像溯源（${formatMapInt(calibration.sampleMatchCount)} 局 DE ${calibration.dataBuild} · 含 min–max 极值）`
      : calibration.state === 'small_sample'
        ? `小样本实测统计摘要、距离口径与录像溯源（${formatMapInt(calibration.sampleMatchCount)} 局 DE ${calibration.dataBuild} · 未满 30 局门槛）`
        : `物理模型来源与脚本约束口径说明（0 局实测 · 仅 ${calibration.scriptFile}）`;

  const nomadGridDim = model.nomadProfile?.actualGridDimensionTiles ?? Math.floor(model.topology.widthTiles * 1.05);
  const nomadBoundaryDesc: ReactNode[] = [
    `${model.nomadProfile?.civBonusCaveatZh ?? ''} 本页专注客观空间几何与海陆资源密度，不含抢海攻略、落城选址推荐、水战推演或文明控件。`,
    <Nw key="zero-tc">0-TC</Nw>,
    ' 游牧不适用标准 TC 完整沙盘经济仿真。',
    ...(nomadTrialPublicEnabled
      ? ['可转入沙盘，按标准游牧 ', <Nw key="trial-size">1v1</Nw>, ' 试算至首名新训村民。']
      : ['当前仅提供物理资料，暂未开放游牧首民试算。']),
  ];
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
          desc: nomadBoundaryDesc,
        },
      ]
    : isOpen
      ? [
          {
            key: 'dat',
            item: '矿块毛储量、动物单体食物与建筑占地',
            badgeTone: datB!.tone,
            badgeLabel: datB!.label,
            desc: `固定版本 DE ${calibration.dataBuild}（empires2_x2_p1.dat），经站内同源引擎实时推导。`,
          },
          {
            key: 'rms',
            item: (
              <>
                <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>
                尺寸、零预置围墙、主/副/三矿块数、8 羊 / 7 牛与鹿鸡互斥分支、
                <Nw>{model.zones.center.relicCount}</Nw> 圣物 ≥<Nw>{model.zones.center.relicMinDistanceFromPlayerTiles} 格</Nw>
              </>
            ),
            badgeTone: rmsB!.tone,
            badgeLabel: rmsB!.label,
            desc: `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成参数；自然食物毛量未扣腐败。`,
          },
          {
            key: 'measured',
            item: `${model.matchSize} 开放图双口径路径（8 邻接禁斜穿可通行主值 + 直线下界）、基地 9 项采集距、72 扇区开放度、主金/主石方位与相对高程实测`,
            badgeTone: measB!.tone,
            badgeLabel: measB!.label,
            desc: calibration.isMultiSeedCalibrated
              ? `DE ${calibration.dataBuild} ${formatMapInt(calibration.sampleMatchCount)} 局官方排位录像实测分位（主屏与下表呈 P10 / P50 / P90 与 min–max 极值；完整逐局录像清单见下方第二层抽屉）。`
              : `当前规模为 ${formatMapInt(calibration.sampleMatchCount)} 局实测，按实测极值/中位或脚本区间诚实呈现，不虚标全量分位。`,
          },
          {
            key: 'boundary',
            item: '未建模实战变量',
            badgeTone: 'neutral',
            badgeLabel: '边界声明',
            desc: '临时围家建筑、村民堵路微操、兵种移速/高地伤害系数与极端随机种子均未计入纯物理实测口径（策略推演请见 1v1 沙盘）。',
          },
        ]
      : isForestChoke
        ? [
            {
              key: 'dat',
              item: '矿块毛储量、动物单体食物与建筑占地',
              badgeTone: datB!.tone,
              badgeLabel: datB!.label,
              desc: `固定版本 DE ${calibration.dataBuild}（empires2_x2_p1.dat），经站内同源引擎实时推导。`,
            },
            {
              key: 'rms',
              item: (
                <>
                  <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>尺寸、零预建石墙、树海林道分隔与{' '}
                  <Nw>{model.zones.center.relicCount}</Nw> 圣物约束
                </>
              ),
              badgeTone: rmsB!.tone,
              badgeLabel: rmsB!.label,
              desc: `Steam 官方 ${model.rmsAnchor.scriptFile} ${model.rmsAnchor.scriptVersion} 与 includes/*.inc 生成约束；自然食物毛量未扣腐败。`,
            },
            {
              key: 'measured',
              item: '跨林道可通行路径、林间通道数、最窄隘口格宽、基地资源采集距、主金三分档与高程实测',
              badgeTone: measB!.tone,
              badgeLabel: measB!.label,
              desc:
                calibration.state === 'calibrated'
                  ? `取自 ${formatMapInt(calibration.sampleMatchCount)} 局同版 DE ${calibration.dataBuild} 官方黑森林排位录像（${calibration.observedCount !== null ? `共 ${formatMapInt(calibration.observedCount)} 个有效观测位` : model.matchSize}），经 8 邻接加权（禁斜穿）寻路、4 邻接迭代最小节点割与 R-7 分位统计。`
                  : calibration.state === 'small_sample'
                    ? `Black Forest 1v1 自 2026-09-16 起未入 1v1 排位池，当前取自同版 DE ${calibration.dataBuild} 标准 2 人局共 ${formatMapInt(calibration.sampleMatchCount)} 局${reveal ? `（常规视野 ${formatMapInt(reveal.normalMatchCount)} 局 / 探索视野 ${formatMapInt(reveal.exploredMatchCount)} 局）` : ''}，按实测最小 / 中位 / 最大呈现，不标 P10 / P90。`
                    : `当前 ${model.matchSize} 规模 0 局同版实测录像，仅呈现 ${calibration.scriptFile} 脚本静态约束。`,
            },
            {
              key: 'boundary',
              item: '未建模实战变量与纯物理边界',
              badgeTone: 'neutral',
              badgeLabel: '边界声明',
              desc: '本页严格呈现纯物理林道几何与自然资源实测，不含围口教学、兵种移速与到达秒数、文明加成、射程压制判定或后期商路。',
            },
          ]
        : [
            {
              key: 'dat',
              item: '矿块毛储量、动物单体食物与建筑占地',
              badgeTone: datB!.tone,
              badgeLabel: datB!.label,
              desc: `固定版本 DE ${calibration.dataBuild}（empires2_x2_p1.dat），经站内同源引擎实时推导。`,
            },
            {
              key: 'rms',
              item: hasWallEnclosure ? (
                <>
                  <Nw>{`${model.topology.widthTiles} × ${model.topology.heightTiles} 格`}</Nw>尺寸、
                  <Nw>{formatNumber(model.topology.scriptWallRadiusTiles.value, 0)} 格</Nw>墙半径、三分区矿块数与 <Nw>{model.zones.center.relicCount}</Nw> 圣物约束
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
              item: hasWallEnclosure
                ? '跨场可通行路径、基地资源采集距、主金三分档、墙距与高程实测'
                : '跨场可通行路径、基地资源采集距、主金三分档、地形与高程实测',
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
