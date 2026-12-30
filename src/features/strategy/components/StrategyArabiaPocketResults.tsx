/**
 * 阿拉伯中路斥候与骑兵支援专题右侧 3 组实时量化账本（issue 2674 / issue 2682）。
 * 按 invalidFields 精确屏蔽受坏参影响的主句、明细与播报，绝不输出默认 P50 或默认兵种回退读数。
 */
import { civByEn, type Core } from '../../../data';
import type { ProductionResult } from '../../../domain/production';
import type { ArabiaPocketComputation, ArabiaPocketState, PocketRouteEval } from '../../../domain/strategyArabiaPocket';
import type { StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Cost } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmt0, fmt1, fmt2 } from '../strategyFormatHelpers';

export interface StrategyArabiaPocketResultsProps {
  readonly core: Core;
  readonly state: ArabiaPocketState;
  readonly calc: ArabiaPocketComputation;
  readonly hasInvalid: boolean;
  readonly invalidFields?: readonly StrategyInvalidField[];
  readonly onResetTopic?: () => void;
}

const KNOWN_OWN_PARAMS: ReadonlySet<string> = new Set(['pt', 'u', 'mt', 'bldg']);

const RES_ROLE_ZH: Readonly<Record<'Food' | 'Wood' | 'Gold', string>> = {
  Food: '农夫',
  Wood: '伐木',
  Gold: '采金',
};

function fmtCostNum(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)));
}

function formatCostZh(cost: Cost | null | undefined): string {
  if (!cost) return '—';
  const parts: string[] = [];
  if ((cost.Food ?? 0) > 0) parts.push(`${fmtCostNum(cost.Food!)} 食`);
  if ((cost.Wood ?? 0) > 0) parts.push(`${fmtCostNum(cost.Wood!)} 木`);
  if ((cost.Gold ?? 0) > 0) parts.push(`${fmtCostNum(cost.Gold!)} 金`);
  if ((cost.Stone ?? 0) > 0) parts.push(`${fmtCostNum(cost.Stone!)} 石`);
  return parts.length ? parts.join(' ') : '免费';
}

function fmtSpeed(v: number): string {
  const fixed6 = Number(v.toFixed(6));
  const str = String(fixed6);
  const dot = str.indexOf('.');
  if (dot < 0) return v.toFixed(2);
  const dec = str.length - dot - 1;
  return dec < 2 ? v.toFixed(2) : str;
}

function renderResBreakdown(prod: ProductionResult) {
  return (['Food', 'Wood', 'Gold'] as const).map((k) => {
    const row = prod.resources.find((r) => r.key === k);
    const spend = row?.spend ?? 0;
    const villagers = row?.rounded ?? 0;
    const resZh = k === 'Food' ? '食' : k === 'Wood' ? '木' : '金';
    return (
      <span key={k} className="st-muted-xs">
        <span className="num nw">{fmt1(spend)} {resZh}/分</span>
        {' · '}
        <span className="num nw">{villagers} {RES_ROLE_ZH[k]}</span>
      </span>
    );
  });
}

function renderRouteCard(route: PocketRouteEval, wide: boolean) {
  const diff = route.savedSec;
  const cmpText = diff === null
    ? ''
    : Math.abs(diff) < 0.05
      ? '与步速相同'
      : diff > 0
        ? `省 ${fmt1(diff)} 秒`
        : `多用 ${fmt1(Math.abs(diff))} 秒`;
  const cmpCls = diff === null || Math.abs(diff) < 0.05
    ? 'st-fi-tie'
    : diff > 0
      ? 'st-fi-safe'
      : 'st-fi-danger';
  return (
    <div key={route.routeId} className={`st-sub-card${wide ? ' is-wide' : ''}`}>
      <div className="st-sub-card-head">
        <span>{route.roleTitle}</span>
        {route.tiles !== null && <span className="num nw">{fmt2(route.tiles)} 格</span>}
      </div>
      <span className="st-muted-xs">{route.endpoints}</span>
      {route.travelSec !== null && route.walkSec !== null ? (
        <>
          <div className="st-route-head">
            <strong><span className="num nw">{fmt2(route.travelSec)} 秒</span></strong>
            <span className={`${cmpCls} num nw`}>{cmpText}</span>
          </div>
          <span className="st-muted-xs">
            步速 <span className="num nw">0.96 格/秒</span> 需 <span className="num nw">{fmt2(route.walkSec)} 秒</span>
          </span>
        </>
      ) : (
        <>
          <strong>样本不足</strong>
          <span className="st-muted-xs">缺少可通行距离，暂不估算。可切换规模。</span>
        </>
      )}
    </div>
  );
}

const ROUTE_DIFF_SENTENCE_RE = /这条(?:直攻|驰援)路线比普通斥候慢\s*\d+(?:\.\d+)?\s*秒（[+-]?\d+(?:\.\d+)?%）。/u;
const SAME_ROAD_TAIL_RE = /同路需\s*\d+(?:\.\d+)?\s*秒，比普通斥候慢\s*\d+(?:\.\d+)?\s*秒。/u;

export function sanitizePocketAlertForBlockedRoute(text: string): string {
  return text
    .replace(ROUTE_DIFF_SENTENCE_RE, '行军分位待修正，暂不比较路线用时。')
    .replace(SAME_ROAD_TAIL_RE, '行军分位待修正，暂不估算同路用时。');
}

export function derivePocketInvalidMask(
  invalidFields: readonly StrategyInvalidField[],
  hasInvalidFallback = false,
) {
  const badParams = new Set(invalidFields.map((f) => f.param));
  const badPt = badParams.has('pt');
  const badUnit = badParams.has('u');
  const badTech = badParams.has('mt');
  const badBldg = badParams.has('bldg');
  const badOther = invalidFields.some((f) => !KNOWN_OWN_PARAMS.has(f.param))
    || (hasInvalidFallback && invalidFields.length === 0);
  const blockAll = badOther;
  const blockRoutes = blockAll || badPt || badUnit || badTech;
  const blockUnit = blockAll || badUnit || badTech;
  const blockSupply = blockAll || badBldg || badUnit || badTech;
  const routeReason = badUnit
    ? '主力兵种待修正，暂不估算支援用时。'
    : badTech
      ? '军事科技待修正，暂不估算支援用时。'
      : '行军分位待修正，暂不估算支援用时。';
  const unitReason = badUnit
    ? '主力兵种待修正，暂不展示单位面板与警示。'
    : '军事科技待修正，暂不展示单位面板与警示。';
  const supplyReason = badUnit
    ? '主力兵种待修正，暂不估算持续生产人数与费用。'
    : badTech
      ? '军事科技待修正，暂不估算持续生产人数与费用。'
      : '建筑数量待修正，暂不估算持续生产人数与费用。';
  return {
    badPt,
    badUnit,
    badTech,
    badBldg,
    blockAll,
    blockRoutes,
    blockUnit,
    blockSupply,
    routeReason,
    unitReason,
    supplyReason,
  };
}

export function StrategyArabiaPocketResults({
  core,
  state,
  calc,
  hasInvalid,
  invalidFields = [],
  onResetTopic,
}: StrategyArabiaPocketResultsProps) {
  const civZh = civByEn(calc.civ)?.zh ?? calc.civ;
  const mask = derivePocketInvalidMask(invalidFields, hasInvalid);

  if (mask.blockAll) {
    return (
      <div className="st-af-results" aria-live="polite">
        <section className="st-card" aria-label="中路支援结果">
          <h2>中路支援结果</h2>
          <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认条件。</p>
          {onResetTopic && (
            <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>
              恢复默认条件
            </button>
          )}
        </section>
      </div>
    );
  }

  const { panel, mapMetrics, ledger } = calc;
  const unitObj = core.unitById[panel.unitId];
  const isSolo = calc.size === '1v1';
  const ptText = mask.badPt ? '分位待修正' : state.pt.toUpperCase();
  const unitKicker = mask.blockUnit ? '主力待修正' : panel.zh;
  const ecoNames = ledger.ecoTechs.map((id) => {
    const zh = core.techById[id]?.zh ?? '';
    return ledger.freeEcoTechs.includes(id) ? `${zh}（免费）` : zh;
  }).filter(Boolean);
  const { reseed } = ledger;
  const patchWord = reseed.isPasture ? '每座' : '每块';

  const pSec = mapMetrics.primaryRoute.travelSec;
  const sSec = mapMetrics.secondaryRoute?.travelSec ?? null;
  const headline = mask.blockRoutes
    ? mask.routeReason.replace(/。$/u, '')
    : isSolo
      ? (pSec !== null ? `己方至敌方约 ${fmt2(pSec)} 秒` : '直攻样本不足，暂无法估算用时')
      : calc.size === '2v2'
        ? (pSec !== null && sSec !== null
            ? `协防队友 ${fmt2(pSec)} 秒，直攻敌边 ${fmt2(sSec)} 秒`
            : '部分路线样本不足，暂无法估算双线用时')
        : (pSec !== null && sSec !== null
            ? `驰援己边 ${fmt2(pSec)} 秒，合击敌边 ${fmt2(sSec)} 秒`
            : '部分路线样本不足，暂无法估算双线用时');

  return (
    <div className="st-af-results" aria-live="polite">
      <section className="st-answer-hero" aria-labelledby="pk-travel-heading">
        <p className="st-answer-kicker">
          {civZh} · <span className="num nw">{calc.size}</span> · <span className={mask.badPt ? undefined : 'num nw'}>{ptText}</span> · {unitKicker}
        </p>
        <h2 id="pk-travel-heading" className="st-answer-headline">{headline}</h2>
        {mask.blockRoutes ? (
          <p className="st-note-warn" role="status">{mask.routeReason} 请修正后恢复对应路线与用时。</p>
        ) : (
          <>
            <p className="st-answer-sub">省时按步速 <span className="num nw">0.96 格/秒</span>折算。从城镇中心边缘出发计时，不含训练、集结和研究。</p>
            <div className={isSolo ? 'st-route-list' : 'st-split-cards'}>
              {renderRouteCard(mapMetrics.primaryRoute, isSolo)}
              {mapMetrics.secondaryRoute && renderRouteCard(mapMetrics.secondaryRoute, false)}
            </div>
            {mapMetrics.enemyPocketTiles !== null && (
              <p className="st-muted-xs">
                对位敌内 <span className="num nw">{fmt2(mapMetrics.enemyPocketTiles)} 格</span>（{ptText} 分位参考）。
              </p>
            )}
          </>
        )}

        {mask.blockUnit ? (
          <p className="st-note-warn" role="status">{mask.unitReason}</p>
        ) : (
          <>
            <div className="st-pk-unit-row">
              {unitObj && <UnitIcon u={unitObj} />}
              <div className="st-pk-unit-meta">
                <strong>{panel.zh}</strong>
                <span className="st-muted-xs">
                  有效单价：<span className="num nw">{formatCostZh(panel.cost)}</span>
                  {' · '}
                  单座{panel.buildingZh}训练 <span className="num nw">{fmt2(panel.trainTimeSec)} 秒</span>
                </span>
              </div>
            </div>

            <div className="st-pk-stats-grid">
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">生命</span>
                <span className="st-fi-kv-val num nw">{fmt0(panel.hp)}</span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">近攻</span>
                <span className="st-fi-kv-val num nw">{fmt0(panel.atk)}</span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">近甲 / 远甲</span>
                <span className="st-fi-kv-val num nw">{fmt0(panel.ma)} / {fmt0(panel.pa)}</span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">攻击间隔</span>
                <span className="st-fi-kv-val num nw">{panel.rof.toFixed(4)} 秒</span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">移速</span>
                <span className="st-fi-kv-val num nw">{fmtSpeed(panel.spd)} 格/秒</span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">已生效科技</span>
                <span className="st-fi-kv-sub">
                  {calc.effectiveTechs.length > 0
                    ? calc.effectiveTechs.map((id) => core.techById[id]?.zh ?? '').filter(Boolean).join('、')
                    : '无'}
                </span>
              </div>
            </div>

            {panel.alerts.map((al, i) => {
              const alertText = mask.blockRoutes ? sanitizePocketAlertForBlockedRoute(al.text) : al.text;
              return (
                <div key={i} className={`st-af-alert st-fi-mt${al.tone === 'danger' ? ' is-danger' : ''}`} role="note">
                  <Icon name={al.tone === 'info' ? 'info' : 'triangle-alert'} className="ic" />
                  <span>{alertText}</span>
                </div>
              );
            })}
          </>
        )}

        {hasInvalid && (
          <p className="st-muted-xs st-fi-mt">受无效条件影响的读数已暂停，修正或重置后恢复。</p>
        )}
      </section>

      <section className="st-card" aria-labelledby="pk-supply-heading">
        <div className="st-afi-duel-head">
          <h2 id="pk-supply-heading">持续生产要多少人</h2>
          <span className="st-source-badge is-sample">
            {civZh} · {mask.blockSupply ? '条件待修正' : <><span className="num nw">{state.buildings} 座</span>{panel.buildingZh}</>}
          </span>
        </div>
        {mask.blockSupply ? (
          <p className="st-note-warn" role="status">{mask.supplyReason}</p>
        ) : (
          <>
            <p className="st-muted-xs">采集步行 <span className="num nw">3 格</span>、农田距离 <span className="num nw">1 格</span>；四层口径同时列出，互不混折。</p>

            <div className="st-route-list">
              <div className="st-pk-res-layer">
                <div className="st-sub-card-head">
                  <span>仅军事产线</span>
                  <strong className="num nw">{ledger.prodMilitaryOnly.total} 人</strong>
                </div>
                <div className="st-route-costs">{renderResBreakdown(ledger.prodMilitaryOnly)}</div>
              </div>

              <div className="st-pk-res-layer is-total">
                <div className="st-sub-card-head">
                  <span>合计 · 加 <span className="num nw">1 座</span>城镇中心持续造村民</span>
                  <strong className="num nw">{ledger.prodWithTc.total} 人</strong>
                </div>
                <div className="st-route-costs">{renderResBreakdown(ledger.prodWithTc)}</div>
                <span className="st-muted-xs">已计经济科技 · {ecoNames.length ? ecoNames.join('、') : '无'}</span>
              </div>

              <div className="st-pk-res-layer">
                <div className="st-sub-card-head">
                  <span>{reseed.isPasture ? '理论牧场补种木耗' : '理论农田补种木耗'}</span>
                </div>
                {reseed.status === 'pending' ? (
                  <span className="st-muted-xs">资源持续更久，耗尽前实收待核。暂不估算补种木耗和伐木人数。</span>
                ) : reseed.status === 'unknown' || reseed.woodPerMin === null || reseed.lumberjacks === null ? (
                  <span className="st-muted-xs">{reseed.pendingReason ?? '缺少补种数据。'}</span>
                ) : (
                  <>
                    <span className="st-muted-xs">
                      {patchWord} <span className="num nw">{fmt0(reseed.woodCost ?? 0)} 木</span>，产{' '}
                      <span className="num nw">{Number.isInteger(reseed.foodPerPatch) ? reseed.foodPerPatch : fmt2(reseed.foodPerPatch ?? 0)} 食</span>。
                      按总食耗连续摊算，每食需 <span className="num nw">{(reseed.woodPerFood ?? 0).toFixed(4)} 木</span>。
                    </span>
                    <strong>
                      <span className="num nw">{fmt1(reseed.woodPerMin)} 木/分</span>，约合{' '}
                      <span className="num nw">{fmt1(reseed.lumberjacks)} 名</span>伐木工。
                    </strong>
                    <span className="st-muted-xs">
                      单独备木，持续生产页不计补种。{reseed.isPasture ? '契丹牧场产食率暂按通用农田代理。' : ''}
                    </span>
                  </>
                )}
              </div>

              <div className="st-pk-res-layer">
                <div className="st-sub-card-head">
                  <span>一次性研究与升级费</span>
                  <span className="num nw">{ledger.oneTimeItems.length > 0 ? formatCostZh(ledger.oneTimeTotal) : '0'}</span>
                </div>
                {ledger.oneTimeItems.length === 0 ? (
                  <span className="st-muted-xs">未选付费军事科技。</span>
                ) : (
                  <ul className="st-af-one-time-list">
                    {ledger.oneTimeItems.map((it) => (
                      <li key={it.key}>
                        <span>
                          {it.zh}
                          {it.note ? `（${it.note}）` : ''}
                        </span>
                        <span className="num nw">
                          {formatCostZh(it.cost)}
                          {it.timeSec !== null ? ` · ${it.timeSec} 秒` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {ledger.polesNote && <span className="st-muted-xs">{ledger.polesNote}</span>}
                <span className="st-muted-xs">经济科技按已研究计算。研究与升级费另备，不计入兵价和每分钟供给。</span>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="st-card" aria-labelledby="pk-div-heading">
        <div className="st-afi-duel-head">
          <h2 id="pk-div-heading">封建分工 · 固定对照</h2>
          <span className="st-source-badge is-sample">中国 · 封建</span>
        </div>
        <p className="st-muted-xs">步行 <span className="num nw">3 格</span>、双刃斧、<span className="num nw">1 座</span>城镇中心不断造村民。</p>
        <div className="table-wrap">
          <table className="st-pk-div-table">
            <thead>
              <tr>
                <th>分工</th>
                <th>人数</th>
                <th>食物/分</th>
                <th>木材/分</th>
                <th>黄金/分</th>
              </tr>
            </thead>
            <tbody>
              {ledger.fixedDivisionRows.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td className="num nw">{row.totalVillagers} 人</td>
                  <td className="num nw">{fmt1(row.foodSpend)}</td>
                  <td className="num nw">{fmt1(row.woodSpend)}</td>
                  <td className="num nw">{fmt1(row.goldSpend)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="st-muted-xs st-fi-mt">
          通用农田 <span className="num nw">175 食</span>口径参考（中国团队增容另算）：<span className="num nw">1 厩</span>斥候补种约 <span className="num nw">{fmt1(ledger.fixedDivisionRows[0]?.reseedBase175 ?? 0)} 木/分</span>
          （马轭 <span className="num nw">250 食</span>为 <span className="num nw">{fmt1(ledger.fixedDivisionRows[0]?.reseedYoke250 ?? 0)} 木/分</span>）。
        </p>
        <p className="st-muted-xs">
          步弓不耗食，斥候不耗木金。铺田仍要备木。后两组各用 <span className="num nw">1 座</span>兵营和 <span className="num nw">1 座</span>靶场。击杀织布村民，长矛需 <span className="num nw">39 秒</span>，掷矛需 <span className="num nw">117.5 秒</span>。
        </p>
      </section>
    </div>
  );
}
