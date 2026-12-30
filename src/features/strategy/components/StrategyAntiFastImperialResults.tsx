/** 竞技场第 4 专题「反直帝」右侧 3 组实时量化账本（issue 2662）。 */
import {
  ANTI_FI_REF_TIMELINES,
  costTotalSum,
  formatAbsGameSec,
  type AntiFiBreachLedger,
  type AntiFiDeltaInfo,
  type AntiFiRaidLedger,
  type AntiFiRouteSnapshot,
  type AntiFiSiegeRow,
  type AntiFiState,
  type AntiFiTrushLedger,
} from '../../../domain/strategyArenaAntiFastImperial';
import { getAntiFiInvalidFlags } from '../../../domain/strategyArenaAntiFastImperialComparison';
import type { Cost } from '../../../domain/types';
import { fmt0, fmt1, fmt2 } from '../strategyFormatHelpers';

export interface StrategyAntiFastImperialResultsProps {
  readonly state: AntiFiState;
  readonly route: AntiFiRouteSnapshot;
  readonly trush: AntiFiTrushLedger | null;
  readonly raid: AntiFiRaidLedger | null;
  readonly breach: AntiFiBreachLedger | null;
  readonly invalidParams: ReadonlySet<string>;
}

function fmtCostParts(cost: Cost): string {
  const parts: string[] = [];
  if (cost.Food) parts.push(`${fmt0(cost.Food)} 食`);
  if (cost.Wood) parts.push(`${fmt0(cost.Wood)} 木`);
  if (cost.Gold) parts.push(`${fmt0(cost.Gold)} 金`);
  if (cost.Stone) parts.push(`${fmt0(cost.Stone)} 石`);
  return parts.length > 0 ? parts.join(' ') : '0';
}

function fmtDeltaDuration(absSec: number): string {
  const tenths = Math.round(absSec * 10);
  const totalWhole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  const mins = Math.floor(totalWhole / 60);
  const rem = totalWhole % 60;
  const secStr = frac === 0 ? `${rem}` : `${rem}.${frac}`;
  return mins > 0 ? `${mins} 分 ${secStr} 秒` : `${secStr} 秒`;
}

/** 展示层按 delta.status 格式化「早 / 同时 / 晚」（不改 Combat 模块，issue 2681）。 */
function formatDisplayDelta(d: AntiFiDeltaInfo): string {
  if (d.status === 'tie') return '与参考同时';
  const abs = Math.abs(d.deltaSec);
  const dur = abs < 0.05 ? '不到 0.1 秒' : fmtDeltaDuration(abs);
  return d.status === 'early' ? `早 ${dur}` : `晚 ${dur}`;
}

function DeltaPills({ deltas }: { readonly deltas: readonly AntiFiDeltaInfo[] }) {
  if (deltas.length === 0) return null;
  return (
    <div className="st-afi-deltas">
      {deltas.map((d) => (
        <div key={d.key} className={`st-afi-delta is-${d.status}`}>
          <span className="st-fi-kv-label">
            {d.label}（<span className="num nw">{formatAbsGameSec(d.refSec)}</span>）
          </span>
          <strong className="st-afi-delta-val">{formatDisplayDelta(d)}</strong>
        </div>
      ))}
    </div>
  );
}

function SiegeRowsGrid({ rows }: { readonly rows: readonly AntiFiSiegeRow[] }) {
  return (
    <div className="st-afi-siege-grid">
      {rows.map((r) => (
        <div key={r.targetId} className="st-fi-kv">
          <span className="st-fi-kv-label">{r.label}</span>
          <span className="st-fi-kv-val">
            {r.catalogSec !== null ? <span className="num nw">{fmt1(r.catalogSec)} 秒</span> : '—'}
          </span>
          <span className="st-fi-kv-sub">
            <span className="num nw">{fmt0(r.hp)} HP</span>
            {r.catalogVolleys !== null ? <> · <span className="num nw">{r.catalogVolleys} 轮</span></> : null}
          </span>
          {r.variantLabel && r.variant && (
            <span className="st-afi-variant-note">
              {r.variantLabel}：<span className="num nw">{fmt1(r.variant.gameSeconds)} 秒</span>（每击 <span className="num nw">{r.variant.damage}</span> · <span className="num nw">{r.variant.volleys} 轮</span>）
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export function StrategyAntiFastImperialResults({
  state,
  route,
  trush,
  raid,
  breach,
  invalidParams,
}: StrategyAntiFastImperialResultsProps) {
  const refInfo = ANTI_FI_REF_TIMELINES[state.ref];
  const distMissing = route.status === 'unknown';
  const flags = getAntiFiInvalidFlags(invalidParams, breach?.tool);
  const { ftBad, tbBad, svBad, ctBad, rnBad, btBad, bnBad, bgBad, trushStoneBad, trushCovBad, raidUnitBad, raidWallBad, raidSurviveBad, breachSpecBad, breachBlocked, planBad, refBad } = flags;
  const specBad = planBad || (trush !== null && flags.trushBuildBad) || (raid !== null && raidUnitBad) || (breach !== null && breachSpecBad);
  const timeBad = ftBad || ctBad || btBad || specBad || (breach?.tool === 'ram' && bgBad);
  const departBad = planBad || ftBad || ctBad || btBad;
  const marchBad = distMissing || specBad || (breach?.tool === 'ram' && bgBad);

  const primaryLabel = trush
    ? (trush.isDonjon ? '首座城楼完工' : '首塔完工')
    : breach?.tool === 'petard'
      ? '爆破兵抵墙'
      : '首击落地参考';
  const arrivalSec = trush?.arrivalSec ?? raid?.arrivalSec ?? breach?.arrivalSec ?? null;
  const marchSec = trush?.marchSec ?? raid?.marchSec ?? breach?.marchSec ?? null;
  const deltas = trush?.deltas ?? raid?.deltas ?? breach?.deltas ?? [];
  const departSec = trush ? state.ft * 60 : raid ? state.ct * 60 : state.bt * 60;
  const wallBreakSec = !timeBad && !breachBlocked && !distMissing && arrivalSec !== null && breach && breach.tool !== 'petard' && breach.rows[0]?.catalogSec !== null && breach.rows[0]?.catalogSec !== undefined
    ? arrivalSec + breach.rows[0].catalogSec
    : null;

  return (
    <div className="st-results" aria-label="反直帝推演结果">
      {/* 结论先行 Hero */}
      <section className="st-answer-hero" aria-labelledby="afi-window-heading">
        <p id="afi-window-heading" className="st-answer-kicker">
          {trush ? '封建塔爆' : raid ? '破墙劫掠' : '快速破墙'} · {refBad ? '参考待修正' : `${refInfo.label} · ${refInfo.sub}`}
        </p>
        <p className="st-answer-headline">
          {planBad ? (
            <>压制路线 <span className="st-answer-em num nw">—</span></>
          ) : trush ? (
            <>
              {flags.civBad ? '首塔' : trush.towerZh}{' '}
              <span className="st-answer-em num nw">{!timeBad && !distMissing && arrivalSec !== null ? formatAbsGameSec(arrivalSec) : '—'}</span>{' '}
              完工
            </>
          ) : breach && breachSpecBad ? (
            <>快速破墙 <span className="st-answer-em num nw">—</span></>
          ) : breach && breach.tool !== 'petard' ? (
            <>
              石墙{' '}
              <span className="st-answer-em num nw">{wallBreakSec !== null ? formatAbsGameSec(wallBreakSec) : '—'}</span>{' '}
              可破
            </>
          ) : (
            <>
              {primaryLabel}{' '}
              <span className="st-answer-em num nw">{!timeBad && !distMissing && arrivalSec !== null ? formatAbsGameSec(arrivalSec) : '—'}</span>
            </>
          )}
        </p>
        <p className="st-answer-sub">
          {distMissing
            ? '缺少可通行距离，暂不估算到墙时刻。'
            : planBad
              ? '请先修正压制路线，已暂停受影响读数。'
              : raid && raidUnitBad
                ? '请先修正城堡主力或攻防科技，已暂停首击时刻、造价与拆除详情。'
                : breach && breachSpecBad
                  ? '请先修正破墙工具或时代，已暂停破墙时刻、支出与拆除详情。'
                  : breach && bnBad
                    ? '请先修正出动数量，已暂停破墙时刻与支出。'
                    : timeBad
                      ? '请先修正时刻或相关输入。'
                      : trush
                        ? '落塔与升代时刻，只作时间参考，无法保证打断经济。'
                        : breach && breach.tool !== 'petard'
                          ? `含首击抵墙 ${arrivalSec !== null ? formatAbsGameSec(arrivalSec) : '—'} 与破墙耗时；下方差值均按首击时刻比较。`
                          : '首击与升代时刻，只作时间参考，无法保证打断经济。'}
        </p>
        <div className="st-afi-inline-stats">
          <span>出发 <strong className="num nw">{departBad ? '—' : formatAbsGameSec(departSec)}</strong></span>
          <span>跑图 <strong className="num nw">{marchSec !== null && !marchBad ? `${fmt1(marchSec)} 秒` : '—'}</strong></span>
          {trush && <span>施工 <strong className="num nw">{tbBad || flags.civBad || planBad ? '—' : `${fmt2(trush.buildSec)} 秒`}</strong></span>}
          {route.selectedTiles !== null && !distMissing && <span>距离 <strong className="num nw">{fmt2(route.selectedTiles)} 格</strong></span>}
        </div>
        {!timeBad && !distMissing && !refBad && <DeltaPills deltas={deltas} />}
      </section>

      {/* 账本 2：破墙 · 破门 · 拆核心设施时间与费用 */}
      <section className="st-card" aria-labelledby="afi-siege-heading">
        <div className="st-section-head">
          <h2 id="afi-siege-heading">
            {trush ? '封建破墙要多久' : breach && !breachSpecBad && breach.tool === 'petard' ? '爆破兵要带几名' : '从首击到拆除'}
          </h2>
          {raid && !raidWallBad && (
            <span className="st-fi-tag">总造价 {fmtCostParts(raid.totalCost)}（<span className="num nw">{fmt0(costTotalSum(raid.totalCost))}</span>）</span>
          )}
          {breach && !breachSpecBad && !bnBad && (
            <span className="st-fi-tag">当前支出 {fmtCostParts(breach.totalCost)}</span>
          )}
        </div>

        {trush && (
          <>
            <p className="st-muted-xs">通用基准，自首击 <span className="num nw">0 秒</span>起算，目标封建石墙 <span className="num nw">1,080 HP</span>（不含行军与维修）。</p>
            <div className="st-afi-bench-grid">
              {trush.feudalBenchmarks.map((b) => (
                <div key={b.label} className="st-fi-kv">
                  <span className="st-fi-kv-label">{b.label}</span>
                  <strong className="st-fi-kv-val num nw">{fmt1(b.seconds)} 秒</strong>
                </div>
              ))}
            </div>
          </>
        )}

        {raid && (
          raidUnitBad ? (
            <p className="st-sample-alert">城堡主力或攻防科技待修正，已暂停总造价、拆除耗时与倍数对比。</p>
          ) : (
            <>
              <p className="st-muted-xs">
                <strong className="num nw">{raid.unitHp} HP</strong> · 护甲 <span className="num nw">{raid.unitMa}/{raid.unitPa}</span>
                {raid.appliedTechNames.length > 0 ? ` · 生效：${raid.appliedTechNames.join('、')}` : ' · 无额外攻防科技'}
                。主值与攻城复算一致（通用守方基准）。
              </p>
              {rnBad ? (
                <p className="st-sample-alert">主力数量待修正，已暂停总造价、拆除耗时与倍数对比。</p>
              ) : (
                <>
                  {raid.hunsCompare && (
                    <div className="st-afi-huns-box">
                      <p className="st-afi-huns-title">
                        匈奴答刺罕对比同数量骑士：破石墙快 <strong className="num nw">{fmt2(raid.hunsCompare.wallSpeedup)}×</strong>（<span className="num nw">{fmt1(raid.hunsCompare.tarkanWallSec)} 秒</span> vs <span className="num nw">{fmt1(raid.hunsCompare.knightWallSec)} 秒</span>）
                        ，破实闭门快 <strong className="num nw">{fmt2(raid.hunsCompare.gate64Speedup)}×</strong>
                        ，拆攻城厂快 <strong className="num nw">{fmt2(raid.hunsCompare.workshopSpeedup)}×</strong>
                        ，拆变体中心快 <strong className="num nw">{fmt2(raid.hunsCompare.tc141Speedup)}×</strong>
                        。总造价 <span className="num nw">{fmt0(raid.hunsCompare.tarkanCostTotal)}</span> 对 <span className="num nw">{fmt0(raid.hunsCompare.knightCostTotal)}</span>。
                      </p>
                      {raid.hunsCompare.maraudersSec !== null && (
                        <p className="st-muted-xs">
                          掠夺者解锁马厩答刺罕：<span className="num nw">{fmt2(raid.hunsCompare.maraudersSec)} 秒</span>（精锐 <span className="num nw">{raid.hunsCompare.eliteMaraudersSec !== null ? `${fmt2(raid.hunsCompare.eliteMaraudersSec)} 秒` : '—'}</span>）。
                        </p>
                      )}
                    </div>
                  )}
                  <SiegeRowsGrid rows={raid.rows} />
                </>
              )}
            </>
          )
        )}

        {breach && breachSpecBad && (
          <p className="st-sample-alert">破墙工具或时代待修正，已暂停当前支出与拆除耗时（通用城堡石墙 1,800 HP / 实闭门 2,750 HP）。</p>
        )}

        {breach && !breachSpecBad && breach.tool === 'petard' && (
          <>
            <p className="st-muted-xs">
              爆破兵攻击后立即消耗，按固定游戏数据瞬爆伤害计算（不导出攻城工具链接）。
              {breach.hasJurchenEarlySe && (
                <> · 女真城堡提前攻城技师生效（省木至 <span className="num nw">{breach.jurchenSeWoodCost} 木</span>，建筑与城墙伤 ×<span className="num nw">1.40</span>）。</>
              )}
            </p>
            <div className="st-afi-petard-grid">
              {breach.petardRows.map((p) => (
                <div key={p.key} className={`st-fi-kv${!bnBad && !p.enough ? ' is-warn-box' : ''}`}>
                  <span className="st-fi-kv-label">{p.label} · <span className="num nw">{fmt0(p.hp)} HP</span></span>
                  <strong className="st-fi-kv-val">
                    需 <span className="num nw">{p.needed} 名</span>（每名 <span className="num nw">{fmt0(p.dmgPerPetard)} 伤</span>）
                  </strong>
                  <span className="st-fi-kv-sub">
                    所需 <span className="num nw">{fmt0(p.neededFood)} 食 {fmt0(p.neededGold)} 金</span>
                    {!bnBad && !p.enough && <strong className="st-afi-warn-inline"> · 当前数量不足</strong>}
                  </span>
                </div>
              ))}
            </div>
            {bnBad ? (
              <p className="st-sample-alert">出动数量待修正，已暂停当前支出与数量不足判定。</p>
            ) : breach.petardRows[1] && !breach.petardRows[1].enough && (
              <p className="st-sample-alert">当前数量不足以炸开城堡石墙。</p>
            )}
          </>
        )}

        {breach && !breachSpecBad && breach.tool !== 'petard' && (
          <>
            <p className="st-muted-xs">
              主值与攻城复算一致（通用守方基准）。
              {breach.hasJurchenEarlySe && (
                <>女真城堡提前攻城技师生效（省木至 <span className="num nw">{breach.jurchenSeWoodCost} 木</span>）。</>
              )}
              {breach.tool === 'archer' && (
                <>对照：通用 <span className="num nw">6 名</span>封建步弓拆 <span className="num nw">1,080 HP</span> 石墙需 <span className="num nw">358.0 秒</span>。</>
              )}
            </p>
            {bnBad || (breach.tool === 'ram' && bgBad) ? (
              <p className="st-sample-alert">
                {bnBad ? '出动数量待修正，已暂停当前支出与拆除耗时。' : '每辆驻步兵数量待修正，已暂停驻兵拆除耗时。'}
              </p>
            ) : (
              <SiegeRowsGrid rows={breach.rows} />
            )}
          </>
        )}
      </section>

      {/* 账本 3：石矿续航（塔爆） / 10 民 TC 箭雨抗压生存（劫掠/城堡速破） */}
      <section className="st-card" aria-labelledby="afi-sustain-heading">
        <h2 id="afi-sustain-heading">
          {trush ? '前金够得着吗，石头能续几座' : '城镇中心箭雨下能撑多久'}
        </h2>

        {trush && (
          <>
            <div className="st-afi-siege-grid">
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">外墙距前向主金（含 <span className="num nw">1 格</span>墙厚）</span>
                <strong className="st-fi-kv-val">
                  {trush.coverage.shotP50 !== null ? (
                    <>中位 <span className="num nw">{fmt2(trush.coverage.shotP50)} 格</span></>
                  ) : '—'}
                </strong>
                <span className="st-fi-kv-sub">
                  {trush.coverage.shotP10 !== null && trush.coverage.shotP50 !== null && trush.coverage.shotP90 !== null
                    ? <>P10–P90：<span className="num nw">{fmt2(trush.coverage.shotP10)}–{fmt2(trush.coverage.shotP90)} 格</span> · 内缘净距中位 <span className="num nw">{fmt2(Math.max(0, trush.coverage.shotP50 - 1))} 格</span></>
                    : '读取中'}
                </span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">当前射程（<span className="num nw">{trushCovBad || trush.coverage.rangeTiles === null ? '—' : `${trush.coverage.rangeTiles} 格`}</span>）余量</span>
                <strong className="st-fi-kv-val">
                  {!trushCovBad && trush.coverage.marginP50 !== null
                    ? <span className="num nw">{trush.coverage.marginP50 >= 0 ? `+${fmt2(trush.coverage.marginP50)}` : fmt2(trush.coverage.marginP50)} 格</span>
                    : '—'}
                </strong>
                <span className="st-fi-kv-sub">
                  {trush.coverage.within8Count !== null && trush.coverage.within8Total !== null && trush.coverage.within8Pct !== null
                    ? <>无箭羽 <span className="num nw">8 格</span>内实测 <span className="num nw">{trush.coverage.within8Count}/{trush.coverage.within8Total}</span>（<span className="num nw">{fmt1(trush.coverage.within8Pct)}%</span>）</>
                    : '先侦察再落塔。'}
                </span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">起始石与可拍上限</span>
                <strong className="st-fi-kv-val num nw">{flags.civBad ? '—' : `${trush.maxTowers} 座`}</strong>
                <span className="st-fi-kv-sub">
                  起始 <span className="num nw">{flags.civBad ? '—' : `${trush.startStone} 石`}</span> + 主石 <span className="num nw">{flags.civBad ? '—' : `${fmt0(trush.mineStone)} 石`}</span> · <span className="num nw">4 人</span>工期 <span className="num nw">{flags.civBad ? '—' : `${fmt2(trush.build4Sec)} 秒`}</span>
                </span>
              </div>
              <div className="st-fi-kv">
                <span className="st-fi-kv-label">后方采石速率（<span className="num nw">{svBad ? '—' : `${state.sv} 人`}</span>）</span>
                <strong className="st-fi-kv-val num nw">{trushStoneBad ? '—' : `${fmt2(trush.stoneRatePerMinBack)} 石/分`}</strong>
                <span className="st-fi-kv-sub">
                  单农 <span className="num nw">{trushStoneBad ? '—' : `${fmt2(trush.stoneRatePerMin1)} 石/分`}</span>
                  {!trushStoneBad && trush.polishGoldPerMinBack !== null && (
                    <> · 副产金 <span className="num nw">{fmt2(trush.polishGoldPerMinBack)} 金/分</span></>
                  )}
                  {!trushStoneBad && trush.stoneTechNote ? ` · ${trush.stoneTechNote}` : ''}
                </span>
              </div>
            </div>

            <p className="st-muted-xs st-fi-mt">从开始采石算，还要等多久：</p>
            {trushStoneBad ? (
              <p className="st-sample-alert">采石人数或科技待修正，已暂停续塔等待时间。</p>
            ) : (
              <div className="st-afi-bench-grid">
                {trush.sustainRows.map((row) => (
                  <div key={row.nth} className="st-fi-kv">
                    <span className="st-fi-kv-label">第 <span className="num nw">{row.nth} 座</span> · 需采 <span className="num nw">{row.needStone} 石</span></span>
                    <strong className="st-fi-kv-val">
                      {row.insufficientMine
                        ? '墙内主石不足'
                        : row.waitSec !== null
                          ? <span className="num nw">{row.waitSec === 0 ? '0 秒' : `${fmt1(row.waitSec)} 秒`}</span>
                          : '—'}
                    </strong>
                  </div>
                ))}
              </div>
            )}

            {(trush.isIncaCastleNote || trush.isSaxonNote || trush.isTupiPopNote) && (
              <p className="st-note-info st-fi-mt">
                {trush.isIncaCastleNote && '印加村民吃步兵铁匠加成自城堡时代起生效，封建塔爆不计入。'}
                {trush.isSaxonNote && '撒克逊建成营地赠送石料不预加；箭塔双箭自城堡时代起生效，封建仍按基础箭数。'}
                {trush.isTupiPopNote && '图皮瞭望箭塔额外提供人口上限，缓解前期卡人口。'}
              </p>
            )}
          </>
        )}

        {!trush && (raid && raidSurviveBad ? (
          <p className="st-sample-alert">主力兵种、科技或箭攻待修正，已暂停城镇中心箭雨承伤估算。</p>
        ) : breach && breachSpecBad ? (
          <p className="st-sample-alert">破墙工具或时代待修正，已暂停城镇中心箭雨承伤估算。</p>
        ) : (raid?.tcRain.length || breach?.tcRain.length) ? (
          <>
            <p className="st-muted-xs">城堡城镇中心驻 <span className="num nw">10 民</span>三档均满射 <span className="num nw">10 箭</span>，间隔 <span className="num nw">2.0 秒</span>。</p>
            <div className="st-afi-rain-grid">
              {(raid?.tcRain ?? breach?.tcRain ?? []).map((tier) => {
                const active = Boolean(raid && state.tca === tier.tier);
                return (
                  <div key={tier.tier} className={`st-fi-kv${active ? ' is-selected-tier' : ''}`}>
                    <span className="st-fi-kv-label">{tier.label}（箭攻 <span className="num nw">{tier.tcAtk}</span>）</span>
                    <strong className="st-fi-kv-val">
                      <span className="num nw">{fmt1(tier.dps)} DPS</span>
                    </strong>
                    <span className="st-fi-kv-sub">
                      每箭 <span className="num nw">{tier.dmgPerArrow} 伤</span> · 存活 <span className="num nw">{fmt1(tier.surviveSec)} 秒</span>
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="st-muted-xs st-fi-mt">按满血单兵持续承伤估算。未计分散火力、移动或近战，不能据此推算整队幸存人数。</p>
          </>
        ) : (
          <p className="st-muted-xs">当前为封建或一次性爆破工具，不适用城堡城镇中心驻军箭雨承伤估算。</p>
        ))}
      </section>
    </div>
  );
}
