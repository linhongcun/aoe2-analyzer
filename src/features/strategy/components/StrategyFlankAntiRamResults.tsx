/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」右栏结论先行与伤害/三层产能账视图（issue 2725）。
 * 严禁硬编码游戏数字或色值；全部数值与单位用 .num.nw 包裹；零 Unicode 箭头与 emoji。
 */
import type {
  AntiRamCivRoleSpec,
  AntiRamCombatEval,
  AntiRamDefenseMetrics,
  AntiRamTargetSpec,
  AntiRamWarningItem,
} from '../../../domain/strategyArenaFlankAntiRam';
import type {
  FlankAntiRamProductionLedger,
  FlankAntiRamResearchLedger,
  FlankAntiRamStoneLedger,
} from '../../../domain/strategyArenaFlankAntiRamEco';
import { Icon } from '../../../shared/ui/Icon';
import { fmt0, fmt1, fmt2 } from '../strategyFormatHelpers';

export interface StrategyFlankAntiRamResultsProps {
  readonly civ: string;
  readonly civZh: string;
  readonly age: 3 | 4;
  readonly role: AntiRamCivRoleSpec;
  readonly targetSpec: AntiRamTargetSpec;
  readonly combat: AntiRamCombatEval;
  readonly prod: FlankAntiRamProductionLedger;
  readonly stone: FlankAntiRamStoneLedger;
  readonly research: FlankAntiRamResearchLedger;
  readonly defense: AntiRamDefenseMetrics;
  readonly warnings: readonly AntiRamWarningItem[];
  readonly invalidParams: ReadonlySet<string>;
}

const fmtDmg = (n: number) => String(Number(n.toFixed(2)));

function resolveHeadline(
  civ: string,
  age: 3 | 4,
  role: AntiRamCivRoleSpec,
  combat: AntiRamCombatEval,
  targetSpec: AntiRamTargetSpec,
  defense: AntiRamDefenseMetrics,
): string {
  if (defense.size === '1v1') return '单挑守墙，先备好拆车兵力';
  if (civ === 'Bengalis') return '战车要切近战';
  if (civ === 'Mongols') return '蒙古突骑拉扯拆车';
  if (civ === 'Bohemians') return '胡斯派集群或拉扯拆车';
  if (civ === 'Shu' && age === 3) return '城堡按弩手算，须补近战防冲车';
  if (role.column === 'A') return `${combat.unit.zh}可直接硬拆${targetSpec.shortLabel}`;
  if (role.column === 'B') return `${combat.unit.zh}多弹穿透拆车`;
  return '纯弓难以独挡，须补近战或支援';
}

export function StrategyFlankAntiRamResults({
  civ,
  civZh,
  age,
  role,
  targetSpec,
  combat,
  prod,
  stone,
  research,
  defense,
  warnings,
  invalidParams,
}: StrategyFlankAntiRamResultsProps) {
  const tgtBad = invalidParams.has('tgt') || invalidParams.has('age');
  const bldBad = invalidParams.has('bld') || invalidParams.has('age');
  const distBad = invalidParams.has('dtier') || invalidParams.has('size');
  const headline = resolveHeadline(civ, age, role, combat, targetSpec, defense);

  const unitDisplay = civ === 'Bengalis' ? `${combat.unit.zh}` : combat.unit.zh;
  const fullStr = fmtDmg(combat.perVolleyFull);
  const expStr = fmtDmg(combat.perVolleyExpected);
  const hasAccGap = Math.abs(combat.perVolleyFull - combat.perVolleyExpected) > 1e-6;
  const ttkStr = combat.oneWayRes.time !== null ? `${fmt2(combat.oneWayRes.time)} 秒` : '—';

  const primaryRows = combat.breakdown.canAttack ? combat.breakdown.rows : [];
  const secVolley = combat.fighter.secondaryVolley;
  const primaryFloor = combat.breakdown.canAttack ? combat.breakdown.perProjectile : 0;

  const breachRangeText = age === 4
    ? `${fmt1(defense.impStoneWallSec)} 秒`
    : `${fmt0(defense.breachFullSec)}–${fmt0(defense.breachEmptySec)} 秒`;
  const breachTitle = age === 4 ? '3 重冲破石墙' : '3 轻冲破石墙';

  const reinforceText = !distBad && defense.reinforceFastSec !== null && defense.reinforceSlowSec !== null
    ? `${fmt2(defense.reinforceFastSec)}–${fmt2(defense.reinforceSlowSec)} 秒`
    : '—';

  return (
    <div className="st-far-results">
      {/* ① 核心结论卡（结论先行 + 双时间窗 + 就近预警） */}
      <section className="st-card st-verdict-card st-far-verdict" aria-labelledby="far-verdict-heading">
        <div className="st-far-verdict-head">
          <h2 id="far-verdict-heading" className="st-far-headline">{headline}</h2>
          <p className="st-far-subhead">
            <span>{civZh}</span>
            <span aria-hidden="true"> · </span>
            <span>{age === 4 ? '帝王时代' : '城堡时代'}</span>
            <span aria-hidden="true"> · </span>
            <span>{defense.size === '1v1' ? '单挑' : defense.size}</span>
          </p>
        </div>

        {/* 双时间窗对比：左侧暖色 3 车破石墙，右侧中性中路驰援或 1v1 推进参考 */}
        <div className="st-far-window-grid">
          <div className="st-far-win-card is-breach">
            <span className="st-far-win-label">{breachTitle}</span>
            <strong className="st-far-win-value num nw">{breachRangeText}</strong>
            <span className="st-far-win-note">
              {age === 4 ? (
                <>
                  满驻攻城技师 · 垛墙 <span className="num nw">{fmt1(defense.impFortWallSec)} 秒</span> · 城堡 <span className="num nw">{fmt1(defense.impCastleSec)} 秒</span>
                </>
              ) : (
                <>
                  满驻 <span className="num nw">{fmt1(defense.breachFullSec)} 秒</span> · 空车 <span className="num nw">{fmt1(defense.breachEmptySec)} 秒</span>
                </>
              )}
            </span>
            {targetSpec.isElephant && (
              <span className="st-far-win-extra">破墙按冲车对照，下面单算冲象。</span>
            )}
          </div>

          {defense.size === '1v1' ? (
            <div className="st-far-win-card is-reinforce">
              <span className="st-far-win-label">单挑无队友驰援</span>
              <strong className="st-far-win-value">单挑推进参考</strong>
              <span className="st-far-win-note">
                {!distBad && defense.soloEmptyRamSec !== null && defense.soloFullRamSec !== null && defense.soloXbowSec !== null ? (
                  <>
                    空轻冲 <span className="num nw">{fmt2(defense.soloEmptyRamSec)} 秒</span> · 满驻 <span className="num nw">{fmt2(defense.soloFullRamSec)} 秒</span> · 弩手 <span className="num nw">{fmt2(defense.soloXbowSec)} 秒</span>
                  </>
                ) : (
                  '地图样本未就绪或条件待修正。'
                )}
              </span>
            </div>
          ) : (
            <div className="st-far-win-card is-reinforce">
              <span className="st-far-win-label">中路骑兵驰援</span>
              <strong className="st-far-win-value num nw">{reinforceText}</strong>
              <span className="st-far-win-note">
                {distBad
                  ? '行军距离条件待修正。'
                  : defense.windowVerdict}
              </span>
              {!distBad && defense.size === '4v4' && defense.reinforceGateFastSec !== null && defense.reinforceGateSlowSec !== null && (
                <span className="st-far-win-extra">
                  赶到同侧边门备查：<span className="num nw">{fmt2(defense.reinforceGateFastSec)}–{fmt2(defense.reinforceGateSlowSec)} 秒</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* 核心单兵拆车与产兵 KPI 摘要 */}
        <div className="st-far-kpi-strip">
          <div className="st-far-kpi-box">
            <span className="st-far-kpi-title">{unitDisplay} 对 {targetSpec.shortLabel}</span>
            {tgtBad ? (
              <strong className="st-far-kpi-val">—（目标待修正）</strong>
            ) : (
              <strong className="st-far-kpi-val">
                每轮 <span className="num nw">{fullStr} 伤</span>
                {hasAccGap && <>（期望 <span className="num nw">{expStr} 伤</span>）</>}
                <span aria-hidden="true"> · </span>
                <span className="nw">1v1</span> <span className="num nw">{ttkStr}</span>
              </strong>
            )}
            <span className="st-far-kpi-sub">
              {tgtBad ? '请先修正攻城目标。' : (
                <>
                  静态首发零时刻 · 周期 <span className="num nw">{fmt2(combat.cycleRof)} 秒</span> · 共需 <span className="num nw">{combat.oneWayRes.hits} 轮</span>
                  {combat.isTheoreticalOnly ? ' · 理论满输出参考' : ''}
                </>
              )}
            </span>
          </div>

          <div className="st-far-kpi-box">
            <span className="st-far-kpi-title">持续出兵</span>
            {bldBad ? (
              <strong className="st-far-kpi-val">—（座数待修正）</strong>
            ) : !prod.available ? (
              <strong className="st-far-kpi-val">—（产线暂不可用）</strong>
            ) : (
              <strong className="st-far-kpi-val">
                <span className="num nw">{prod.count} 座</span>{prod.buildingZh}每分 <span className="num nw">{fmt2(prod.perMinTotal)} 名</span>
                <span aria-hidden="true"> · </span>
                <span>{prod.noFoodCost ? '训练不耗粮' : `每名耗粮 ${Math.round(prod.foodCost)}`}</span>
              </strong>
            )}
            <span className="st-far-kpi-sub">
              {bldBad ? '请先修正出兵建筑座数。' : !prod.available ? (prod.unavailableReason ?? '当前条件下产线暂不可用。') : (
                <>
                  单座训练 <span className="num nw">{fmt1(prod.trainSecSingle)} 秒</span> · 满载约需 <span className="num nw">{prod.totalVillagers} 名村民</span>
                </>
              )}
            </span>
          </div>
        </div>

        {/* 就近短板预警（不藏页尾） */}
        {warnings.length > 0 && (
          <div className="st-far-warnings">
            {warnings.map((w) => (
              <p key={w.id} className={`st-far-warn is-${w.tone}`}>
                <Icon name="triangle-alert" className="ic" />
                <span>{w.text}</span>
              </p>
            ))}
          </div>
        )}
      </section>

      {/* ② 伤害拆解与三层出兵成本账 */}
      <section className="st-card st-far-ledger" aria-labelledby="far-ledger-heading">
        <h2 id="far-ledger-heading" className="st-section-title">伤害与出兵成本</h2>

        <div className="st-far-subblock">
          <h3 className="st-far-subblock-title">穿透拆解</h3>
          {tgtBad ? (
            <p className="st-muted">攻城目标待修正，暂不展示伤害拆解。</p>
          ) : (
            <div className="st-far-dmg-grid">
              <div className="st-far-dmg-item">
                <span className="st-far-dmg-lbl">主攻击（{combat.unit.zh}）</span>
                <span className="st-far-dmg-val">
                  每发 <span className="num nw">{fmtDmg(primaryFloor)} 伤</span>
                  {primaryRows.length > 0 && (
                    <span className="st-far-dmg-detail">
                      （{primaryRows.map((r) => `${r.category} ${r.attack}−${r.armor}=${r.damage}`).join('，')}）
                    </span>
                  )}
                </span>
              </div>
              {secVolley && secVolley.count > 0 && (
                <div className="st-far-dmg-item">
                  <span className="st-far-dmg-lbl">独立副弹丸</span>
                  <span className="st-far-dmg-val">
                    每轮 <span className="num nw">{secVolley.count} 支</span> · 副弹命中率 <span className="num nw">{fmt0(secVolley.acc * 100)}%</span>
                    {secVolley.isBurstSequential && (
                      <> · 含连射周期 <span className="num nw">{fmt2(secVolley.effectiveCycleRof)} 秒</span></>
                    )}
                  </span>
                </div>
              )}
              <div className="st-far-dmg-item">
                <span className="st-far-dmg-lbl">单轮合计对 {targetSpec.shortLabel}（{Math.round(combat.targetFighter.hp)} HP）</span>
                <span className="st-far-dmg-val">
                  全中 <span className="num nw">{fullStr} 伤</span>
                  {hasAccGap && <> · 期望 <span className="num nw">{expStr} 伤</span></>}
                  {' · '}对照常规纯弓每箭 <span className="num nw">1 伤</span>
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="st-far-ledger-cols">
          {/* 第一层：持续产兵 */}
          <div className="st-far-cost-card">
            <h3 className="st-far-subblock-title">持续产兵</h3>
            {bldBad ? (
              <p className="st-muted">出兵建筑座数待修正。</p>
            ) : !prod.available ? (
              <p className="st-muted">{prod.unavailableReason ?? '当前条件下该单位产线暂不可用。'}</p>
            ) : (
              <>
                <p className="st-muted-xs">
                  <span className="num nw">{prod.count} 座</span>{prod.buildingZh}满载 · 单价{' '}
                  {prod.foodCost > 0 && <><span className="num nw">{fmtDmg(prod.foodCost)} 食</span> </>}
                  {prod.woodCost > 0 && <><span className="num nw">{fmtDmg(prod.woodCost)} 木</span> </>}
                  {prod.goldCost > 0 && <span className="num nw">{fmtDmg(prod.goldCost)} 金</span>}
                </p>
                <dl className="st-far-dl">
                  <div>
                    <dt>食物 / 分</dt>
                    <dd className="num nw">{prod.noFoodCost ? '0（不耗粮）' : fmt1(prod.foodPerMin)}</dd>
                  </div>
                  <div>
                    <dt>木材 / 分</dt>
                    <dd className="num nw">{fmt1(prod.woodPerMin)}</dd>
                  </div>
                  <div>
                    <dt>黄金 / 分</dt>
                    <dd className="num nw">{fmt1(prod.goldPerMin)}</dd>
                  </div>
                  <div>
                    <dt>维持村民</dt>
                    <dd className="num nw">{prod.totalVillagers} 名</dd>
                  </div>
                </dl>
              </>
            )}
          </div>

          {/* 第二层：首堡启动 */}
          <div className="st-far-cost-card">
            <h3 className="st-far-subblock-title">首堡启动</h3>
            {!stone.needsCastle ? (
              <p className="st-far-plain-note">靶场出兵，无需先建城堡</p>
            ) : (
              <>
                <p className="st-muted-xs">
                  6 农补采 <span className="num nw">{stone.needStone} 石</span>（开局 <span className="num nw">{stone.startStone} 石</span>，建堡需 <span className="num nw">{stone.castleStoneCost} 石</span>）
                </p>
                <dl className="st-far-dl">
                  {stone.tiers.map((t) => (
                    <div key={t.label}>
                      <dt>{t.label}</dt>
                      <dd className="num nw">{fmt2(t.seconds)} 秒</dd>
                    </div>
                  ))}
                </dl>
                {stone.freeEcoTechIds.includes(278) && stone.freeEcoTechIds.includes(279) && (
                  <p className="st-muted-xs st-civ-cond">两级采石术均免费，前两档用时相同。</p>
                )}
              </>
            )}
          </div>

          {/* 第三层：帝王战斗研究 */}
          <div className="st-far-cost-card">
            <h3 className="st-far-subblock-title">帝王战斗研究</h3>
            <p className="st-muted-xs">一次投入，不计入训练价</p>
            <p className="st-far-research-total">
              <strong className="num nw">
                {research.bengalisDualTotal !== undefined
                  ? `${research.bengalisRangedTotal!.toLocaleString('zh-CN')} / ${research.bengalisDualTotal.toLocaleString('zh-CN')} 资`
                  : `${research.total.toLocaleString('zh-CN')} 资`}
              </strong>
            </p>
            {research.note && <p className="st-far-research-note">{research.note}</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
