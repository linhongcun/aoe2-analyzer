import { useMemo, type Ref, type RefObject } from 'react';
import { civByEn } from '../../../data';
import { fighterUsesAssumeHit } from '../../../domain/duel';
import { TEAM_BONUSES } from '../../../domain/effects';
import { formatHp } from '../../../domain/hpFormat';
import { buildMixedReplay } from '../../../domain/battleReplay';
import { FIGHT_CAP, FIGHT_TIME } from '../../../domain/contactFight';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE_LABEL, type MixedFightResult, type MixedArmyResult } from '../../../domain/mixedFight';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { mixedSideCanKite, standingOpeningDelta } from '../logic/duelKiteView';
import { selectedTechsOf } from '../logic/duelSide';
import { mixedSideRelicMatchedUnits, type MixedSideView } from '../logic/mixedDuel';
import { BattleReplay } from './BattleReplay';
import { CONTACT_BOUNDARY, MixedContact, STOP_LABELS } from './ContactSummary';
import { DisengagedNotice } from './KiteSummaryCard';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { MixedMechNotes } from './IgnoreArmorNotes';
import '../mixed-rules.css';

export function MixedRules() {
  return (
    <aside className="mix-info mix-rules" aria-label="混编规则">
      <details>
        <summary className="mix-rules-summary">
          <span className="mix-rules-main">
            <Icon name="info" className="ic mix-rules-ic" />
            <strong className="mix-rules-title">{MIXED_RULE_LABEL}</strong>
            <span className="mix-rules-brief">按行序承伤、共享接触面侧翼补位、远程越排输出与溅射穿透</span>
          </span>
          <span className="mix-rules-toggle">
            <span className="mix-rules-more">查看完整规则</span>
            <span className="mix-rules-less">收起规则</span>
            <Icon name="chevron-down" className="ic mix-rules-chevron" />
          </span>
        </summary>
        <div className="mix-rules-body">
          <p>
            按行序承伤，最前存活行优先受击，清空后由下一行顶上。开阔平地下近战各行共享接触周长、前排优先占位；后排近战在侧翼有空位且完成移位后可协同出手（普通主攻击仍优先命中敌方最前存活行）。后排远程进入射程后可越过己方前排输出。
          </p>
          <ul>
            <li>
              每方 <span className="num nw">1–3 行</span>，最多 <span className="num nw">{FIGHT_CAP} 个单位</span>。
            </li>
            <li>
              前排按移速接近。进入射程后开始首击前摇，之后按攻击间隔出手。缺少目录前摇时按零处理。单兵低于最小射程时无法开火；多人数远程行按纵深排数判定，仅贴脸低于最小射程的前排停火，后排纵深仍可开火。
            </li>
            <li>
              后排近战无需等前排清空：若前排未占满本方平地接触周长且后排完成绕侧移位，即可从侧翼协同出手；若前排已占满接触面，后排仍在后等候补位。先进入射程的一方可能有接敌前的齐射窗口。
            </li>
            <li>同一时刻先快照双方存活攻击者，故该时刻被击杀的单位仍能完成本次攻击；之后不再出手。</li>
            <li>同刻攻击按本方行顺序逐击结算。清空前排后，仅对还在射程内的下一行继续结算，按新目标计算每击伤害。单击超出的伤害丢弃。</li>
            <li>
              沿用本站伤害类别、护甲和常规远程命中率期望（目录准确度为 <span className="num nw">0%</span>{' '}
              的特殊远程攻击按每击命中主目标估算），攻击方「无视护甲」时目标的近战、穿刺护甲不扣，目标「抵抗无视护甲」时照扣；占比只是单位数量占比，不是人口、资源或攻击权重。目标带「额外伤害减免」时，近战、穿刺之外的每类伤害按比例折减后再合计。同型满额多弹丸单位按单发保底{' '}
              <span className="num nw">1</span> 伤害后再乘以每轮发数结算；含独立副弹丸、散射或溅射的多弹丸单位仍按单发主攻击估算。
            </li>
            <li>
              常规近战圆形践踏（固有或科技解锁，不含攻城拆迁、蓄力触发与定向穿透）：主目标仍受正常单体伤害；每次近战命中额外波及半径内相邻副目标并分散扣血（不叠砸排头，不叠加到主目标）。同排优先，前排不足时仅顺延至纵深在半径内的后排；比例践踏按各副目标自身护甲独立结算，固定真伤践踏无视护甲扣血。敌方仅剩{' '}
              <span className="num nw">1 人</span>时副目标数为 <span className="num nw">0</span>。
            </li>
            <li>
              单发主弹的远程溅射（固有或科技解锁，不含多弹丸、蓄力触发和目录准确度为 <span className="num nw">0%</span>{' '}
              的投掷）：主目标仍受正常单体伤害；每发命中额外波及落点半径内的副目标并分散扣血（不叠砸排头，不叠加到主目标）。同排优先，同排不足时仅顺延至纵深在半径内的后排；各副目标按自身护甲独立结算。敌方仅剩{' '}
              <span className="num nw">1 人</span>时副目标数为{' '}
              <span className="nw">
                <span className="num">0</span>。
              </span>
            </li>
            <li>
              单发主弹的直线穿透（固有或科技解锁，不含多弹丸）：投射物穿过主目标后，沿射击方向继续伤及身后敌军；前排未清空时也会穿入紧邻后排。副伤按倍率折算：游戏数据标定了倍率的按标定值（如{' '}
              <span className="nw">
                <span className="num">100%</span>、
              </span>
              <span className="nw">
                <span className="num">30%</span>、
              </span>
              <span className="nw">
                <span className="num">15%</span>），
              </span>
              未标定的按引擎默认{' '}
              <span className="nw">
                <span className="num">50%</span>；
              </span>
              各副目标按自身护甲独立结算，折算后不补足最低 <span className="num nw">1</span> 伤害。倍率与护甲、最低伤害的先后顺序尚未在游戏内实测。敌方仅剩{' '}
              <span className="num nw">1 人</span>时副目标数为{' '}
              <span className="nw">
                <span className="num">0</span>。
              </span>
            </li>
            <li>
              达到 <span className="num nw">{FIGHT_TIME} 游戏秒</span>时限或事件、攻击计算上限时停止。双方仍存活时显示存活数量，暂无胜者。
            </li>
            <li>{CONTACT_BOUNDARY}</li>
          </ul>
        </div>
      </details>
    </aside>
  );
}

export function MixedResult({
  result,
  input,
  a,
  b,
  formatUnitLabel,
  resultElRef,
  headingRef,
  onEdit,
  onShare,
}: {
  result: Exclude<MixedFightResult, { status: 'error' }>;
  input: MixedDuelInput;
  a: MixedSideView;
  b: MixedSideView;
  formatUnitLabel: (unit: Unit) => string;
  resultElRef?: Ref<HTMLElement>;
  headingRef: RefObject<HTMLHeadingElement>;
  onEdit: () => void;
  onShare: () => void;
}) {
  const title =
    result.status === 'win' ? `${result.winner.toUpperCase()} 方在此规则下获胜` : result.status === 'draw' ? '双方同刻全部阵亡' : STOP_LABELS[result.status];
  const lines = (view: MixedSideView, side: 'a' | 'b') =>
    view.army!.map((row, i) => ({
      ...row,
      trample: view.rows[i]?.resolved?.trample,
      rangedSplash: view.rows[i]?.resolved?.rangedSplash,
      passThrough: view.rows[i]?.resolved?.passThrough,
      ...result.contact[side][i]!,
    }));
  const unmodeledEntries = (
    [
      ['a', a],
      ['b', b],
    ] as const
  ).flatMap(([side, view]) =>
    view.rows.flatMap((row, i) =>
      row.resolved
        ? [
            {
              side,
              badge: `${side.toUpperCase()}${i + 1}`,
              unit: row.resolved.u,
              civ: row.resolved.civ,
              age: row.resolved.age,
              selectedTechs: selectedTechsOf(row.resolved),
              assumeHit: fighterUsesAssumeHit(row.resolved.F),
            },
          ]
        : [],
    ),
  );
  const vgSides = (
    [
      ['a', a],
      ['b', b],
    ] as const
  ).flatMap(([side, view]) =>
    view.rows.flatMap((row, i) =>
      row.resolved
        ? [
            {
              rowKey: `${side}-${i}-${row.resolved.u.id}`,
              k: side,
              rowLabel: `${side.toUpperCase()}${i + 1} · ${row.resolved.u.zh}`,
              unitId: row.resolved.u.id,
              civ: row.resolved.civ,
              age: row.resolved.age,
              rof: row.resolved.S.rof,
              seconds: result.contact[side][i]!.meleeUnitSeconds,
            },
          ]
        : [],
    ),
  );
  const unitById: Record<number, Unit> = {};
  for (const row of [...a.rows, ...b.rows]) {
    if (row.unit) unitById[row.unit.id] = row.unit;
  }
  const replayModel = buildMixedReplay(
    result,
    { civZh: civByEn(input.a.civ)?.zh ?? input.a.civ, rows: a.army! },
    { civZh: civByEn(input.b.civ)?.zh ?? input.b.civ, rows: b.army! },
  );
  const standingDeltaVolleys = useMemo(() => standingOpeningDelta(a.army!, b.army!, result.contact), [a.army, b.army, result.contact]);
  const sideKey = (s: MixedDuelInput['a']) =>
    `${s.civ}@${s.age}[${s.techs.join(',')}][k=${s.kite ? 1 : 0}][r=${parseRelicCount(s.relics)}]:${s.rows.map((r) => `${r.uid}x${r.qty}`).join(',')}`;
  const replayKey = `${sideKey(input.a)}|${sideKey(input.b)}|${result.duration}`;
  const isDisengaged = result.status === 'disengaged';
  const rangedInfo = (army: NonNullable<MixedSideView['army']>, side: 'a' | 'b') => {
    const aliveRows = army.filter((_, i) => (result[side].rows[i]?.alive ?? 0) > 0);
    const r = aliveRows.find((row) => row.fighter.ranged) ?? aliveRows[0] ?? army.find((row) => row.fighter.ranged) ?? army[0]!;
    return { name: r.fighter.name, rng: r.fighter.rng };
  };
  const aInfo = rangedInfo(a.army!, 'a');
  const bInfo = rangedInfo(b.army!, 'b');
  return (
    <section className="mix-result" ref={resultElRef} data-testid="mixed-result" aria-labelledby="mix-result-title">
      <div className="mix-result-head">
        <div>
          <p className="mix-eyebrow">混编结果 · {MIXED_RULE_LABEL}</p>
          <h2 id="mix-result-title" ref={headingRef} tabIndex={-1}>
            {isDisengaged && <Icon name="info" />} {title}
            {isDisengaged && (
              <small className="note">
                {' '}
                · A 剩余{' '}
                <span className="num nw">
                  {result.a.total.alive} / {result.a.total.initial}
                </span>{' '}
                · B 剩余{' '}
                <span className="num nw">
                  {result.b.total.alive} / {result.b.total.initial}
                </span>
              </small>
            )}
          </h2>
        </div>
        <span className="tag num nw">用时 {formatHp(result.duration)} 游戏秒</span>
      </div>
      {isDisengaged && result.contact.kite ? (
        <DisengagedNotice
          aName={aInfo.name}
          aRng={aInfo.rng}
          bName={bInfo.name}
          bRng={bInfo.rng}
          disengagedAt={result.contact.kite.disengagedAt ?? result.duration}
        />
      ) : (
        <p role="status">
          {result.status === 'timeout' || result.status === 'limit'
            ? '下方显示停止时的存活数量。'
            : result.status === 'draw'
              ? '本次事件内双方攻击均完成，结果为同时全灭。'
              : '结果对应本次配置。'}
        </p>
      )}
      <MixedMechNotes a={a} b={b} aTotal={result.a.total.initial} bTotal={result.b.total.initial} />
      <DuelUnmodeledNotes mixed group entries={unmodeledEntries} vgSides={vgSides} />
      <MixedContact value={result.contact} status={result.status} a={lines(a, 'a')} b={lines(b, 'b')} standingDeltaVolleys={standingDeltaVolleys} />
      <BattleReplay key={replayKey} model={replayModel} unitById={unitById} />
      <ArmyResult side="a" value={result.a} view={a} input={input} formatUnitLabel={formatUnitLabel} />
      <ArmyResult side="b" value={result.b} view={b} input={input} formatUnitLabel={formatUnitLabel} />
      <div className="bar mix-result-actions">
        <button type="button" onClick={onEdit}>
          <Icon name="arrow-left" />
          修改配置
        </button>
        <button type="button" className="pri" onClick={onShare}>
          <Icon name="copy" />
          复制混编链接
        </button>
      </div>
      <details className="mix-input-snapshot">
        <summary>本次输入与版本</summary>
        {(['a', 'b'] as const).map((key) => {
          const s = input[key],
            view = key === 'a' ? a : b;
          const showMode = mixedSideCanKite(view);
          const showRelics = mixedSideRelicMatchedUnits(s.civ, view.rows).length > 0;
          const ownTeamLabels = TEAM_BONUSES.filter(([teamCiv, , applies]) => teamCiv === s.civ && view.rows.some((r) => r.unit && applies(r.unit))).map(
            ([, label]) => `${label}（已自动计入）`,
          );
          return (
            <p key={key}>
              {key.toUpperCase()}：{civByEn(s.civ)?.zh ?? s.civ} / {AGE_ZH[+s.age]} / 科技：
              {s.techs.map((id) => view.techs.find((o) => String(o.t.id) === id)?.t.zh ?? id).join('、') || '无科技'}
              {ownTeamLabels.length > 0 && (
                <>
                  {' '}
                  / 本方常驻团队加成：
                  <NumWrappedText text={ownTeamLabels.join('、')} />
                </>
              )}
              {showMode && <> / 作战模式：{s.kite === true ? '边走边射（拉扯）' : '站桩输出'}</>}
              {showRelics && (
                <>
                  {' '}
                  / 驻守圣物：<span className="num nw">{parseRelicCount(s.relics)} 件</span>
                </>
              )}
              <br />
              单位与数量：
              {s.rows.map((r, i) => {
                const unit = view.rows[i]?.unit;
                return (
                  <span key={r.uid}>
                    {i > 0 && '；'}
                    {unit ? formatUnitLabel(unit) : ''} <span className="num nw">× {r.qty}</span>
                  </span>
                );
              })}
            </p>
          );
        })}
        <p>人数与顺序见上表；生命合计按每个存活个体实际生命相加。展示值四舍五入不影响逐击计算。</p>
        <p>
          规则：{MIXED_RULE_LABEL}（{input.rule}）。链接只保存配置，不回放历史战果；当前数据版本打开将自动计算。
        </p>
        <p className="mix-pin">固定数据标识：{input.data}</p>
      </details>
    </section>
  );
}

function ArmyResult({
  side,
  value,
  view,
  input,
  formatUnitLabel,
}: {
  side: 'a' | 'b';
  value: MixedArmyResult;
  view: MixedSideView;
  input: MixedDuelInput;
  formatUnitLabel: (unit: Unit) => string;
}) {
  return (
    <section className="mix-army-result" aria-labelledby={`mix-${side}-result-title`}>
      <div className="mix-side-head">
        <h3 id={`mix-${side}-result-title`}>
          {side.toUpperCase()} 方 · {civByEn(input[side].civ)?.zh}
        </h3>
        <span className="num nw">
          剩余 {value.total.alive} / {value.total.initial}
        </span>
      </div>
      <table className="mix-results-table">
        <caption className="sr-only">{side.toUpperCase()} 方逐兵种损失及合计</caption>
        <thead>
          <tr>
            {['单位', '初始（个）', '阵亡（个）', '剩余（个）', '剩余总生命'].map((s) => (
              <th key={s} scope="col">
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {value.rows.map((r, i) => {
            const unit = view.rows[i]?.unit;
            return (
              <tr key={r.uid}>
                <th scope="row">
                  <span className="mix-result-unit">
                    {unit && <UnitIcon u={unit} />}
                    <span>
                      {unit ? formatUnitLabel(unit) : ''}
                      {unit?.en && <small className="note">{unit.en}</small>}
                    </span>
                  </span>
                </th>
                <td data-label="初始（个）" className="num nw">
                  {r.initial}
                </td>
                <td data-label="阵亡（个）" className="num nw">
                  {r.lost}
                </td>
                <td data-label="剩余（个）" className="num nw">
                  {r.alive}
                </td>
                <td data-label="剩余总生命" className="num nw">
                  {formatHp(r.hp)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">本方合计</th>
            <td data-label="初始（个）" className="num nw">
              {value.total.initial}
            </td>
            <td data-label="阵亡（个）" className="num nw">
              {value.total.lost}
            </td>
            <td data-label="剩余（个）" className="num nw">
              {value.total.alive}
            </td>
            <td data-label="剩余总生命" className="num nw">
              {formatHp(value.total.hp)}
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
