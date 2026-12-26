/**
 * 墙内安全矿消耗与扩张拐点统一四态卡片。
 * 兼容自定义开局规划（含 +60 分钟有界稳态外推）与经典时间线（无稳态外推）。
 */
import { BUILD_MAP_TIER_LABELS, getSandboxEconomyMapModel } from '../../domain/buildMapEnv';
import {
  formatBfStatsLineZh,
  formatBfTierLabelZh,
  formatMapSampleSourceZh,
  formatRevealBreakdownZh,
  resolveMapCalibrationSummary,
} from '../../domain/mapCalibrationSummary';
import type { BuildMineDepletionReport, MineDepletionStatus, MineResourceEvaluation, NonMineMineralNotes } from '../../domain/buildMineDepletion';
import type { DistanceTier } from '../../domain/mapModelTypes';
import { Icon } from '../../shared/ui/Icon';
import { mmss } from './timelineModel';
import './strategy/sandboxMapStrategy.css';

type MineAreaMode = 'open' | 'walled' | 'forest_choke';
const fmtInt = (val: number) => Math.round(val).toLocaleString('zh-CN');
const fmtDec = (val: number, maxDecimals = 1) =>
  (Math.round(val * 10 ** maxDecimals) / 10 ** maxDecimals).toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals });
const fmtSigned = (v: number) => (v > 0 ? `+${fmtInt(v)}` : fmtInt(v));

const STATUS_CLS: Readonly<Record<MineDepletionStatus, string>> = {
  safe: 'is-good',
  approaching: 'is-warn',
  depleted: 'is-bad',
  insufficient_evidence: 'is-neutral',
};
const SHORT_STATUS: Readonly<Record<MineDepletionStatus, string>> = {
  safe: '未触顶',
  approaching: '接近上限',
  depleted: '已触顶',
  insufficient_evidence: '待核验',
};

const AREA_COPY: Readonly<Record<MineAreaMode, {
  readonly statusLabels: Readonly<Record<MineDepletionStatus, string>>;
  readonly cardTitle: string;
  readonly insuffBody: string;
  readonly approachingHint: string;
  readonly depletedHint: string;
  readonly extrapAction: string;
  readonly extrapScope: string;
  readonly tileSuffix: string;
  readonly scopeLabel: (resName: string, mainLabel: string) => string;
  readonly extrapTarget: (mainLabel: string) => string;
}>> = {
  walled: {
    statusLabels: { safe: '规划内未触顶', approaching: '接近上限提醒', depleted: '已触顶 · 须控外矿', insufficient_evidence: '证据不足 · 暂不判定' },
    cardTitle: '墙内安全矿消耗与扩张拐点',
    insuffBody: '上游地图模型未提供可核验墙内容量上限，此处保持「证据不足」，不输出假占比或假耗尽时刻。',
    approachingHint: '已达到 80% 预警线，再拍堡或补城镇中心前须先控墙外近矿。',
    depletedHint: '规划已超出墙内名义容量（持续记录缺口，不中断模拟），须提前开门控墙外近矿或转中场圣物/市场。',
    extrapAction: '建议在此节点前开门控墙外近矿或争夺中场圣物。',
    extrapScope: '墙内',
    tileSuffix: '',
    scopeLabel: (resName) => `墙内${resName}`,
    extrapTarget: (mainLabel) => `墙内${mainLabel}`,
  },
  open: {
    statusLabels: { safe: '规划内未超主矿', approaching: '接近主矿上限', depleted: '已超主矿 · 须转副/三矿', insufficient_evidence: '容量待核验' },
    cardTitle: '主矿名义容量参照（开放图无围墙）',
    insuffBody: '上游地图模型未提供可核验主矿容量上限，此处保持「证据不足」，不输出假占比或假耗尽时刻。',
    approachingHint: '已达到主矿 80% 预警线，开放图须提前侦察并保护本侧副/三金或副石转场点。',
    depletedHint: '规划已超出主矿名义容量（持续记录缺口，不中断模拟），须转采本侧副/三金（4+4 块）或副石（4 块），或依托中场圣物/市场。',
    extrapAction: '建议在此节点前准备转采本侧副/三金或副石，并做好开放地形防骚扰布防。',
    extrapScope: '主矿',
    tileSuffix: '开放暴露',
    scopeLabel: (_, mainLabel) => mainLabel,
    extrapTarget: (mainLabel) => mainLabel,
  },
  forest_choke: {
    statusLabels: { safe: '试算内未超主空地矿', approaching: '接近主空地矿上限', depleted: '已超主空地矿 · 须控外圈矿', insufficient_evidence: '容量待核验' },
    cardTitle: '主空地名义矿量参照',
    insuffBody: '上游地图模型未提供可核验主空地矿容量上限，此处保持「证据不足」，不输出假占比或假耗尽时刻。',
    approachingHint: '已达到主空地 80% 预警线，推进或续产前须留意林道与外圈矿点控制。',
    depletedHint: '试算已超出主空地名义容量（持续记录缺口，不中断模拟），须依托林道与外圈矿点或市场补给。',
    extrapAction: '建议在此节点前控制林道与外圈矿点或准备市场贸易。',
    extrapScope: '主空地',
    tileSuffix: '脚本估算',
    scopeLabel: (resName) => `主空地${resName}`,
    extrapTarget: (mainLabel) => `主空地${mainLabel}`,
  },
};

function buildExclusionNote(res: 'gold' | 'stone', evalItem: MineResourceEvaluation, notes: NonMineMineralNotes): string | null {
  const parts: string[] = [];
  if (res === 'gold') {
    if (notes.startingGoldDelta !== 0) parts.push(`初始黄金修正 ${fmtSigned(notes.startingGoldDelta)} 金`);
    if (notes.ageUpGoldTotal > 0) parts.push(`升时代赠金 +${fmtInt(notes.ageUpGoldTotal)} 金`);
    if (notes.polishStoneGoldTotal > 0.5) parts.push(`波兰采石副产约 ${fmtInt(notes.polishStoneGoldTotal)} 金`);
    if (notes.varangianGoldTotal > 0.5) parts.push(`瓦兰吉野食/捕鱼副产约 ${fmtInt(notes.varangianGoldTotal)} 金`);
    if (notes.spanishTechGoldTotal > 0) parts.push(`西班牙科技返金 +${fmtInt(notes.spanishTechGoldTotal)} 金`);
    if (notes.marketGoldNet !== 0) parts.push(`市场黄金净变动 ${fmtSigned(notes.marketGoldNet)} 金`);
    if (evalItem.minedNet > evalItem.minedGross + 1)
      parts.push(`矿工净入库 ${fmtInt(evalItem.minedNet)} 金（含矿源耐久/存金加成，矿耗按毛实采 ${fmtInt(evalItem.minedGross)} 金计）`);
  } else {
    if (notes.startingStoneDelta !== 0) parts.push(`初始石料修正 ${fmtSigned(notes.startingStoneDelta)} 石`);
    if (notes.marketStoneNet !== 0) parts.push(`市场石料净变动 ${fmtSigned(notes.marketStoneNet)} 石`);
    if (evalItem.minedNet > evalItem.minedGross + 1)
      parts.push(`矿工净入库 ${fmtInt(evalItem.minedNet)} 石（含矿源耐久加成，矿耗按毛实采 ${fmtInt(evalItem.minedGross)} 石计）`);
  }
  return parts.length > 0 ? `已单独排除/核对：${parts.join(' · ')}。` : null;
}

function MineResourceCard({ item, notes, allowExtrapolation, mineAreaMode, tileCount }: {
  readonly item: MineResourceEvaluation; readonly notes: NonMineMineralNotes;
  readonly allowExtrapolation: boolean; readonly mineAreaMode: MineAreaMode; readonly tileCount: number | null;
}) {
  const isGold = item.resource === 'gold';
  const [resName, unit, minerLabel, mainMineLabel] = isGold ? ['黄金', '金', '采金民', '主金'] : ['石料', '石', '采石民', '主石'];
  const copy = AREA_COPY[mineAreaMode];
  const label = copy.statusLabels[item.status];
  const cls = STATUS_CLS[item.status];
  const scopeTitle = copy.scopeLabel(resName, mainMineLabel);
  const note = buildExclusionNote(item.resource, item, notes);

  if (item.status === 'insufficient_evidence' || item.cap === null || item.ratio === null) {
    return (
      <div className="bo-mine-item is-insufficient" data-mine-resource={item.resource} data-mine-status="insufficient_evidence">
        <div className="bo-mine-item-head">
          <h4>{scopeTitle}（容量待核验）</h4>
          <span className={`bo-map-pill nw ${cls}`}>{label}</span>
        </div>
        <p className="bo-mine-body">{copy.insuffBody}</p>
        {item.minedGross > 0 && <p className="bo-mine-sub">已追踪毛实采 <span className="num nw">{fmtInt(item.minedGross)} {unit}</span></p>}
      </div>
    );
  }

  const pct = Math.round(item.ratio * 100);
  const fillPct = Math.min(100, Math.max(0, item.ratio * 100));

  return (
    <div className={`bo-mine-item is-${item.status}`} data-mine-resource={item.resource} data-mine-status={item.status}>
      <div className="bo-mine-item-head">
        <h4>
          {copy.tileSuffix ? (
            <>{scopeTitle}（{tileCount !== null && <><span className="num nw">{tileCount} 块</span> · </>}{copy.tileSuffix}）</>
          ) : scopeTitle}
        </h4>
        <span className={`bo-map-pill nw ${cls}`}>{label}</span>
      </div>

      <div className="bo-mine-metrics">
        <span>已实采 <strong className="num nw">{fmtInt(item.minedGross)} / {fmtInt(item.cap)} {unit}（{pct}%）</strong></span>
        {item.status === 'safe' && item.remaining !== null && <span className="bo-mine-remain">剩余约 <span className="num nw">{fmtInt(item.remaining)} {unit}</span></span>}
        {item.status === 'approaching' && item.remaining !== null && <span className="bo-mine-remain is-warn">仅余约 <span className="num nw">{fmtInt(item.remaining)} {unit}</span></span>}
        {item.status === 'depleted' && (
          <span className="bo-mine-remain is-bad">
            首次触顶 <span className="num nw">{item.depletedAt !== null ? `约 ${mmss(item.depletedAt)}` : '已触顶'}</span>
            {' · 缺口 '}<span className="num nw">{fmtInt(item.deficit)} {unit}</span>
            {item.depletedStep !== null && <>{' · '}<span className="num nw">第 {item.depletedStep + 1} 步</span></>}
            {item.depletedInSteadyWindow && '（落地观察窗内）'}
          </span>
        )}
      </div>

      <div className="bo-mine-bar" aria-hidden="true">
        <div className={`bo-mine-bar-fill is-${item.status}`} style={{ width: `${fillPct}%` }} />
        <span className="bo-mine-bar-tick" title="80% 接近上限提醒线" />
      </div>

      {item.status === 'approaching' && <p className="bo-mine-hint is-warn">{copy.approachingHint}</p>}
      {item.status === 'depleted' && <p className="bo-mine-hint is-bad">{copy.depletedHint}</p>}
      {note && <p className="bo-mine-note">{note}</p>}

      {allowExtrapolation && item.extrapolation && (
        <div className="bo-mine-extrap" data-mine-extrap={item.extrapolation.kind}>
          <div className="bo-mine-extrap-title">观察窗后稳态外推（至多 <span className="num nw">+60 分钟</span>）</div>
          {item.extrapolation.kind === 'no_miners' && (
            <p>落地无持续{isGold ? '采金' : '采石'}安排（<span className="num nw">0 名</span>矿工），不作观察窗后外推。</p>
          )}
          {item.extrapolation.kind === 'depletes_within_60m' && (
            <>
              <p>
                按落地 <span className="num nw">{item.extrapolation.landingMiners} 名</span>{minerLabel}稳态（约{' '}
                <span className="num nw">{fmtDec(item.extrapolation.drainPerMin, 1)} {unit}/分</span>），观察窗后可持续约{' '}
                <span className="num nw">{fmtDec(item.extrapolation.sustainableMinutes, 1)} 分钟</span>，预计{' '}
                <strong className="num nw">约 {mmss(item.extrapolation.estimatedDepletedAt)}</strong> 耗尽{copy.extrapTarget(mainMineLabel)}。
              </p>
              <p className="bo-mine-extrap-action">{copy.extrapAction}</p>
            </>
          )}
          {item.extrapolation.kind === 'safe_beyond_60m' && (
            <p>
              观察窗后 <span className="num nw">60 分钟</span>内预计不会耗尽（<span className="num nw">+60 分钟</span>时
              {copy.extrapScope}仍余约 <span className="num nw">{fmtInt(item.extrapolation.remainingAfter60m)} {unit}</span>）。
            </p>
          )}
          <p className="bo-mine-extrap-foot">外推假设观察窗后矿民数、矿科与市场策略维持落地稳态，未计后续补矿民或转兵。</p>
        </div>
      )}
    </div>
  );
}

export function BuildMineDepletionCard({ report, tier, allowExtrapolation }: {
  readonly report: BuildMineDepletionReport; readonly tier: DistanceTier; readonly allowExtrapolation: boolean;
}) {
  const mapModel = getSandboxEconomyMapModel(report.mapId);
  const enclosedKind = mapModel?.topology.enclosedKind;
  const mineAreaMode: MineAreaMode = enclosedKind === 'open' ? 'open' : enclosedKind === 'forest_choke' ? 'forest_choke' : 'walled';
  const bfCal = mineAreaMode === 'forest_choke' && mapModel ? resolveMapCalibrationSummary(mapModel) : null;
  const bfTierZh = bfCal ? formatBfTierLabelZh(tier, bfCal.canUseMultiSeedTiers) : BUILD_MAP_TIER_LABELS[tier];
  const copy = AREA_COPY[mineAreaMode];
  const scriptBase = mapModel?.rmsAnchor.scriptFile.split('/').pop() ?? `${report.mapName} RMS`;
  const goldTiles = mapModel ? mapModel.zones.inside.gold.clusters.reduce((s, c) => s + c.tiles, 0) : null;
  const stoneTiles = mapModel ? mapModel.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles, 0) : null;

  return (
    <details className="bo-mine-card" data-testid="build-mine-depletion-card">
      <summary className="bo-mine-head bo-mine-summary" data-testid="bo-mine-summary">
        <div className="bo-mine-title-row">
          <Icon name="database" />
          <h3 id="bo-mine-card-title">{copy.cardTitle}</h3>
        </div>
        <div className="bo-mine-badges bo-mine-summary-statuses">
          <span className={`bo-map-pill nw ${STATUS_CLS[report.gold.status]}`} data-testid="bo-mine-summary-gold">金 · {SHORT_STATUS[report.gold.status]}</span>
          <span className={`bo-map-pill nw ${STATUS_CLS[report.stone.status]}`} data-testid="bo-mine-summary-stone">石 · {SHORT_STATUS[report.stone.status]}</span>
          <span className="bo-map-pill is-link nw">
            {report.mapName} <span className="num nw">1v1</span> · {mineAreaMode === 'forest_choke' ? bfTierZh : `${BUILD_MAP_TIER_LABELS[tier]}档位`}
          </span>
        </div>
        <Icon name="chevron-down" className="ic bo-mine-summary-chevron" />
      </summary>

      <div className="bo-mine-detail-body">
        <div className="bo-mine-badges bo-mine-script-badge">
          <span className="bo-map-pill nw">
            {mineAreaMode === 'open' ? `按 ${scriptBase} 主矿毛量估算` : mineAreaMode === 'forest_choke' ? `按 ${scriptBase} 主空地毛量估算` : '按 RMS 名义毛量估算'}
          </span>
        </div>
        <p className="bo-mine-boundary">
          独立追踪村民矿源毛实采（不含初始库存、市场买卖、采石副产金、科技返金、赠资与圣物产金）；容量取自 {scriptBase}{' '}
          {mineAreaMode === 'open' ? (
            <>
              主矿名义毛量估算（主金 <span className="num nw">{goldTiles ?? 7} 块</span> <span className="num nw">{fmtInt(report.gold.cap ?? 5600)} 金</span> / 主石{' '}
              <span className="num nw">{stoneTiles ?? 5} 块</span> <span className="num nw">{fmtInt(report.stone.cap ?? 1750)} 石</span>），开放图资源暴露须主动防骚扰，超主矿后须转本侧副/三金或副石。
              {!allowExtrapolation ? '经典模板已按模拟时间线实采核算，无落地后稳态外推。' : ''}
            </>
          ) : mineAreaMode === 'forest_choke' ? (
            <>
              采矿往返按 {bfTierZh} 的可走距离估算。主空地名义毛量（主金+副金 <span className="num nw">{goldTiles ?? 11} 块</span> <span className="num nw">{fmtInt(report.gold.cap ?? 8800)} 金</span> / 主石{' '}
              <span className="num nw">{stoneTiles ?? 5} 块</span> <span className="num nw">{fmtInt(report.stone.cap ?? 1750)} 石</span>）。
              {bfCal && <> {formatMapSampleSourceZh(bfCal)} · {formatRevealBreakdownZh(bfCal)} · {formatBfStatsLineZh(mapModel?.chokepointProfile, tier)}。</>}
              矿量按脚本估算，实际矿点和通路因地图而异。
            </>
          ) : (
            <>
              名义毛量估算，未计极端种子矿点刷到墙外或被树阻挡。{!allowExtrapolation ? '经典模板按已模拟时间线实采核算，无落地持续稳态外推。' : ''}
            </>
          )}
        </p>
        <div className="bo-mine-grid">
          <MineResourceCard item={report.gold} notes={report.nonMineNotes} allowExtrapolation={allowExtrapolation} mineAreaMode={mineAreaMode} tileCount={goldTiles} />
          <MineResourceCard item={report.stone} notes={report.nonMineNotes} allowExtrapolation={allowExtrapolation} mineAreaMode={mineAreaMode} tileCount={stoneTiles} />
        </div>
      </div>
    </details>
  );
}
