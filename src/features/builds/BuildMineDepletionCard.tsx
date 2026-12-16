/**
 * 墙内安全矿消耗与扩张拐点统一四态卡片（issue 1868）。
 * 兼容自定义开局规划（含 +60 分钟有界稳态外推）与经典时间线（无稳态外推）。
 */
import { BUILD_MAP_TIER_LABELS, getSandboxEconomyMapModel } from '../../domain/buildMapEnv';
import type { BuildMineDepletionReport, MineDepletionStatus, MineResourceEvaluation, NonMineMineralNotes } from '../../domain/buildMineDepletion';
import type { DistanceTier } from '../../domain/mapModelTypes';
import { Icon } from '../../shared/ui/Icon';
import { mmss } from './timelineModel';
import './buildMapEnv.css';

type MineAreaMode = 'open' | 'walled' | 'forest_choke';

const fmtInt = (val: number) => Math.round(val).toLocaleString('zh-CN');
const fmtDec = (val: number, maxDecimals = 1) =>
  (Math.round(val * 10 ** maxDecimals) / 10 ** maxDecimals).toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals });

const WALLED_STATUS_META: Readonly<Record<MineDepletionStatus, { readonly label: string; readonly cls: string }>> = {
  safe: { label: '规划内未触顶', cls: 'is-good' },
  approaching: { label: '接近上限提醒', cls: 'is-warn' },
  depleted: { label: '已触顶 · 须控外矿', cls: 'is-bad' },
  insufficient_evidence: { label: '证据不足 · 暂不判定', cls: 'is-neutral' },
};

const OPEN_STATUS_META: Readonly<Record<MineDepletionStatus, { readonly label: string; readonly cls: string }>> = {
  safe: { label: '规划内未超主矿', cls: 'is-good' },
  approaching: { label: '接近主矿上限', cls: 'is-warn' },
  depleted: { label: '已超主矿 · 须转副/三矿', cls: 'is-bad' },
  insufficient_evidence: { label: '容量待核验', cls: 'is-neutral' },
};

const FOREST_CHOKE_STATUS_META: Readonly<Record<MineDepletionStatus, { readonly label: string; readonly cls: string }>> = {
  safe: { label: '试算内未超主空地矿', cls: 'is-good' },
  approaching: { label: '接近主空地矿上限', cls: 'is-warn' },
  depleted: { label: '已超主空地矿 · 须控外圈矿', cls: 'is-bad' },
  insufficient_evidence: { label: '容量待核验', cls: 'is-neutral' },
};

function statusMetaFor(mode: MineAreaMode): Readonly<Record<MineDepletionStatus, { readonly label: string; readonly cls: string }>> {
  if (mode === 'open') return OPEN_STATUS_META;
  if (mode === 'forest_choke') return FOREST_CHOKE_STATUS_META;
  return WALLED_STATUS_META;
}

function buildExclusionNote(res: 'gold' | 'stone', evalItem: MineResourceEvaluation, notes: NonMineMineralNotes): string | null {
  const parts: string[] = [];
  if (res === 'gold') {
    if (notes.startingGoldDelta !== 0)
      parts.push(`初始黄金修正 ${notes.startingGoldDelta > 0 ? `+${fmtInt(notes.startingGoldDelta)}` : fmtInt(notes.startingGoldDelta)} 金`);
    if (notes.ageUpGoldTotal > 0) parts.push(`升时代赠金 +${fmtInt(notes.ageUpGoldTotal)} 金`);
    if (notes.polishStoneGoldTotal > 0.5) parts.push(`波兰采石副产约 ${fmtInt(notes.polishStoneGoldTotal)} 金`);
    if (notes.varangianGoldTotal > 0.5) parts.push(`瓦兰吉野食/捕鱼副产约 ${fmtInt(notes.varangianGoldTotal)} 金`);
    if (notes.spanishTechGoldTotal > 0) parts.push(`西班牙科技返金 +${fmtInt(notes.spanishTechGoldTotal)} 金`);
    if (notes.marketGoldNet !== 0) parts.push(`市场黄金净变动 ${notes.marketGoldNet > 0 ? `+${fmtInt(notes.marketGoldNet)}` : fmtInt(notes.marketGoldNet)} 金`);
    if (evalItem.minedNet > evalItem.minedGross + 1) {
      parts.push(`矿工净入库 ${fmtInt(evalItem.minedNet)} 金（含矿源耐久/存金加成，矿耗按毛实采 ${fmtInt(evalItem.minedGross)} 金计）`);
    }
  } else {
    if (notes.startingStoneDelta !== 0)
      parts.push(`初始石料修正 ${notes.startingStoneDelta > 0 ? `+${fmtInt(notes.startingStoneDelta)}` : fmtInt(notes.startingStoneDelta)} 石`);
    if (notes.marketStoneNet !== 0)
      parts.push(`市场石料净变动 ${notes.marketStoneNet > 0 ? `+${fmtInt(notes.marketStoneNet)}` : fmtInt(notes.marketStoneNet)} 石`);
    if (evalItem.minedNet > evalItem.minedGross + 1) {
      parts.push(`矿工净入库 ${fmtInt(evalItem.minedNet)} 石（含矿源耐久加成，矿耗按毛实采 ${fmtInt(evalItem.minedGross)} 石计）`);
    }
  }
  return parts.length > 0 ? `已单独排除/核对：${parts.join(' · ')}。` : null;
}

function MineResourceCard({
  item,
  notes,
  allowExtrapolation,
  mineAreaMode,
  tileCount,
}: {
  readonly item: MineResourceEvaluation;
  readonly notes: NonMineMineralNotes;
  readonly allowExtrapolation: boolean;
  readonly mineAreaMode: MineAreaMode;
  readonly tileCount: number | null;
}) {
  const isGold = item.resource === 'gold';
  const resName = isGold ? '黄金' : '石料';
  const unit = isGold ? '金' : '石';
  const minerLabel = isGold ? '采金民' : '采石民';
  const mainMineLabel = isGold ? '主金' : '主石';
  const meta = statusMetaFor(mineAreaMode)[item.status];
  const note = buildExclusionNote(item.resource, item, notes);

  if (item.status === 'insufficient_evidence' || item.cap === null || item.ratio === null) {
    return (
      <div className="bo-mine-item is-insufficient" data-mine-resource={item.resource} data-mine-status="insufficient_evidence">
        <div className="bo-mine-item-head">
          <h4>
            {mineAreaMode === 'open'
              ? `${mainMineLabel}（容量待核验）`
              : mineAreaMode === 'forest_choke'
                ? `主空地${resName}（容量待核验）`
                : `墙内${resName}（容量待核验）`}
          </h4>
          <span className={`bo-map-pill nw ${meta.cls}`}>{meta.label}</span>
        </div>
        <p className="bo-mine-body">
          {mineAreaMode === 'open'
            ? '上游地图模型未提供可核验主矿容量上限，此处保持「证据不足」，不输出假占比或假耗尽时刻。'
            : mineAreaMode === 'forest_choke'
              ? '上游地图模型未提供可核验主空地矿容量上限，此处保持「证据不足」，不输出假占比或假耗尽时刻。'
              : '上游地图模型未提供可核验墙内容量上限，此处保持「证据不足」，不输出假占比或假耗尽时刻。'}
        </p>
        {item.minedGross > 0 && (
          <p className="bo-mine-sub">
            已追踪毛实采{' '}
            <span className="num nw">
              {fmtInt(item.minedGross)} {unit}
            </span>
          </p>
        )}
      </div>
    );
  }

  const pct = Math.round(item.ratio * 100);
  const fillPct = Math.min(100, Math.max(0, item.ratio * 100));

  return (
    <div className={`bo-mine-item is-${item.status}`} data-mine-resource={item.resource} data-mine-status={item.status}>
      <div className="bo-mine-item-head">
        <h4>
          {mineAreaMode === 'open' ? (
            <>
              {mainMineLabel}（{tileCount !== null ? <span className="num nw">{tileCount} 块</span> : null}
              {tileCount !== null ? ' · ' : ''}开放暴露）
            </>
          ) : mineAreaMode === 'forest_choke' ? (
            <>
              主空地{resName}（{tileCount !== null ? <span className="num nw">{tileCount} 块</span> : null}
              {tileCount !== null ? ' · ' : ''}单局参照）
            </>
          ) : (
            `墙内${resName}`
          )}
        </h4>
        <span className={`bo-map-pill nw ${meta.cls}`}>{meta.label}</span>
      </div>

      <div className="bo-mine-metrics">
        <span>
          已实采{' '}
          <strong className="num nw">
            {fmtInt(item.minedGross)} / {fmtInt(item.cap)} {unit}（{pct}%）
          </strong>
        </span>
        {item.status === 'safe' && item.remaining !== null && (
          <span className="bo-mine-remain">
            剩余约{' '}
            <span className="num nw">
              {fmtInt(item.remaining)} {unit}
            </span>
          </span>
        )}
        {item.status === 'approaching' && item.remaining !== null && (
          <span className="bo-mine-remain is-warn">
            仅余约{' '}
            <span className="num nw">
              {fmtInt(item.remaining)} {unit}
            </span>
          </span>
        )}
        {item.status === 'depleted' && (
          <span className="bo-mine-remain is-bad">
            首次触顶 <span className="num nw">{item.depletedAt !== null ? `约 ${mmss(item.depletedAt)}` : '已触顶'}</span>
            {' · 缺口 '}
            <span className="num nw">
              {fmtInt(item.deficit)} {unit}
            </span>
            {item.depletedStep !== null && (
              <>
                {' · '}
                <span className="num nw">第 {item.depletedStep + 1} 步</span>
              </>
            )}
            {item.depletedInSteadyWindow && '（落地观察窗内）'}
          </span>
        )}
      </div>

      <div className="bo-mine-bar" aria-hidden="true">
        <div className={`bo-mine-bar-fill is-${item.status}`} style={{ width: `${fillPct}%` }} />
        <span className="bo-mine-bar-tick" title="80% 接近上限提醒线" />
      </div>

      {item.status === 'approaching' && (
        <p className="bo-mine-hint is-warn">
          {mineAreaMode === 'open'
            ? '已达到主矿 80% 预警线，开放图须提前侦察并保护本侧副/三金或副石转场点。'
            : mineAreaMode === 'forest_choke'
              ? '已达到主空地 80% 预警线，推进或续产前须留意林道与外圈矿点控制。'
              : '已达到 80% 预警线，再拍堡或补城镇中心前须先控墙外近矿。'}
        </p>
      )}
      {item.status === 'depleted' && (
        <p className="bo-mine-hint is-bad">
          {mineAreaMode === 'open'
            ? '规划已超出主矿名义容量（持续记录缺口，不中断模拟），须转采本侧副/三金（4+4 块）或副石（4 块），或依托中场圣物/市场。'
            : mineAreaMode === 'forest_choke'
              ? '试算已超出主空地名义容量（持续记录缺口，不中断模拟），须依托林道与外圈矿点或市场补给。'
              : '规划已超出墙内名义容量（持续记录缺口，不中断模拟），须提前开门控墙外近矿或转中场圣物/市场。'}
        </p>
      )}

      {note && <p className="bo-mine-note">{note}</p>}

      {allowExtrapolation && item.extrapolation && (
        <div className="bo-mine-extrap" data-mine-extrap={item.extrapolation.kind}>
          <div className="bo-mine-extrap-title">
            观察窗后稳态外推（至多 <span className="num nw">+60 分钟</span>）
          </div>
          {item.extrapolation.kind === 'no_miners' && (
            <p>
              落地无持续{isGold ? '采金' : '采石'}安排（<span className="num nw">0 名</span>矿工），不作观察窗后外推。
            </p>
          )}
          {item.extrapolation.kind === 'depletes_within_60m' && (
            <>
              <p>
                按落地 <span className="num nw">{item.extrapolation.landingMiners} 名</span>
                {minerLabel}稳态（约{' '}
                <span className="num nw">
                  {fmtDec(item.extrapolation.drainPerMin, 1)} {unit}/分
                </span>
                ），观察窗后可持续约 <span className="num nw">{fmtDec(item.extrapolation.sustainableMinutes, 1)} 分钟</span>，预计{' '}
                <strong className="num nw">约 {mmss(item.extrapolation.estimatedDepletedAt)}</strong> 耗尽
                {mineAreaMode === 'open' ? mainMineLabel : mineAreaMode === 'forest_choke' ? `主空地${mainMineLabel}` : `墙内${mainMineLabel}`}。
              </p>
              <p className="bo-mine-extrap-action">
                {mineAreaMode === 'open'
                  ? '建议在此节点前准备转采本侧副/三金或副石，并做好开放地形防骚扰布防。'
                  : mineAreaMode === 'forest_choke'
                    ? '建议在此节点前控制林道与外圈矿点或准备市场贸易。'
                    : '建议在此节点前开门控墙外近矿或争夺中场圣物。'}
              </p>
            </>
          )}
          {item.extrapolation.kind === 'safe_beyond_60m' && (
            <p>
              观察窗后 <span className="num nw">60 分钟</span>内预计不会耗尽（<span className="num nw">+60 分钟</span>时
              {mineAreaMode === 'open' ? '主矿' : mineAreaMode === 'forest_choke' ? '主空地' : '墙内'}仍余约{' '}
              <span className="num nw">
                {fmtInt(item.extrapolation.remainingAfter60m)} {unit}
              </span>
              ）。
            </p>
          )}
          <p className="bo-mine-extrap-foot">外推假设观察窗后矿民数、矿科与市场策略维持落地稳态，未计后续补矿民或转兵。</p>
        </div>
      )}
    </div>
  );
}

export function BuildMineDepletionCard({
  report,
  tier,
  allowExtrapolation,
}: {
  readonly report: BuildMineDepletionReport;
  readonly tier: DistanceTier;
  readonly allowExtrapolation: boolean;
}) {
  const mapModel = getSandboxEconomyMapModel(report.mapId);
  const enclosedKind = mapModel?.topology.enclosedKind;
  const mineAreaMode: MineAreaMode =
    enclosedKind === 'open' ? 'open' : enclosedKind === 'forest_choke' ? 'forest_choke' : 'walled';
  const scriptBase = mapModel?.rmsAnchor.scriptFile.split('/').pop() ?? `${report.mapName} RMS`;
  const goldTiles = mapModel ? mapModel.zones.inside.gold.clusters.reduce((s, c) => s + c.tiles, 0) : null;
  const stoneTiles = mapModel ? mapModel.zones.inside.stone.clusters.reduce((s, c) => s + c.tiles, 0) : null;

  const shortStatus = (status: MineDepletionStatus) =>
    status === 'safe' ? '未触顶' : status === 'approaching' ? '接近上限' : status === 'depleted' ? '已触顶' : '待核验';
  const statusCls = (status: MineDepletionStatus) =>
    status === 'safe' ? 'is-good' : status === 'approaching' ? 'is-warn' : status === 'depleted' ? 'is-bad' : 'is-neutral';

  return (
    <details className="bo-mine-card" data-testid="build-mine-depletion-card">
      <summary className="bo-mine-head bo-mine-summary" data-testid="bo-mine-summary">
        <div className="bo-mine-title-row">
          <Icon name="database" />
          <h3 id="bo-mine-card-title">
            {mineAreaMode === 'open'
              ? '主矿名义容量参照（开放图无围墙）'
              : mineAreaMode === 'forest_choke'
                ? '主空地名义矿量参照（单局样本）'
                : '墙内安全矿消耗与扩张拐点'}
          </h3>
        </div>
        <div className="bo-mine-badges bo-mine-summary-statuses">
          <span className={`bo-map-pill nw ${statusCls(report.gold.status)}`} data-testid="bo-mine-summary-gold">
            金 · {shortStatus(report.gold.status)}
          </span>
          <span className={`bo-map-pill nw ${statusCls(report.stone.status)}`} data-testid="bo-mine-summary-stone">
            石 · {shortStatus(report.stone.status)}
          </span>
          <span className="bo-map-pill is-link nw">
            {report.mapName} <span className="num nw">1v1</span> ·{' '}
            {mineAreaMode === 'forest_choke' ? '单局中位' : `${BUILD_MAP_TIER_LABELS[tier]}档位`}
          </span>
        </div>
        <Icon name="chevron-down" className="ic bo-mine-summary-chevron" />
      </summary>

      <div className="bo-mine-detail-body">
        <div className="bo-mine-badges bo-mine-script-badge">
          <span className="bo-map-pill nw">
            {mineAreaMode === 'open'
              ? `按 ${scriptBase} 主矿毛量估算`
              : mineAreaMode === 'forest_choke'
                ? `按 ${scriptBase} 主空地毛量估算`
                : '按 RMS 名义毛量估算'}
          </span>
        </div>

        <p className="bo-mine-boundary">
          {mineAreaMode === 'open' ? (
            <>
              独立追踪村民矿源毛实采（不含初始库存、市场买卖、采石副产金、科技返金、赠资与圣物产金）；容量取自 {scriptBase} 主矿名义毛量估算（主金{' '}
              <span className="num nw">{goldTiles ?? 7} 块</span> <span className="num nw">{fmtInt(report.gold.cap ?? 5600)} 金</span> / 主石{' '}
              <span className="num nw">{stoneTiles ?? 5} 块</span> <span className="num nw">{fmtInt(report.stone.cap ?? 1750)} 石</span>
              ），开放图资源暴露须主动防骚扰，超主矿后须转本侧副/三金或副石。
              {!allowExtrapolation ? '经典模板已按模拟时间线实采核算，无落地后稳态外推。' : ''}
            </>
          ) : mineAreaMode === 'forest_choke' ? (
            <>
              独立追踪村民矿源毛实采（不含初始库存、市场买卖、采石副产金、科技返金、赠资与圣物产金）；容量取自 {scriptBase} 主空地名义毛量估算（主金+副金{' '}
              <span className="num nw">{goldTiles ?? 11} 块</span> <span className="num nw">{fmtInt(report.gold.cap ?? 8800)} 金</span> / 主石{' '}
              <span className="num nw">{stoneTiles ?? 5} 块</span> <span className="num nw">{fmtInt(report.stone.cap ?? 1750)} 石</span>
              ），单局样本不代表所有林道封闭或外圈刷矿变体。
            </>
          ) : (
            <>
              独立追踪村民矿源毛实采（不含初始库存、市场买卖、采石副产金、科技返金、赠资与圣物产金）；容量取自 {scriptBase}{' '}
              名义毛量估算，未计极端种子矿点刷到墙外或被树阻挡。
              {!allowExtrapolation ? '经典模板按已模拟时间线实采核算，无落地持续稳态外推。' : ''}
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
