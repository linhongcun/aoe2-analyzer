/**
 * 单向静态伤害对照表（从 DuelResults 抽离，保持主结果组件 <= 500 行）。
 */
import { NO_NORMAL_ATTACK_REASON, type OneWay } from '../../../domain/duel';
import { r1, type Resolved } from '../logic/duelSide';

export function StaticOneWayTable({
  A,
  B,
  ab,
  ba,
  showNote,
  elevationActive = false,
}: {
  A: Resolved;
  B: Resolved;
  ab: OneWay;
  ba: OneWay;
  showNote: boolean;
  elevationActive?: boolean;
}) {
  const aNoAttack = !ab.canAttack;
  const bNoAttack = !ba.canAttack;
  const fmtTime = (ow: OneWay) => (ow.time === null ? '—' : r1(ow.time) + 's');
  const fmtDps = (ow: OneWay) => (ow.dps === null || !Number.isFinite(ow.dps) ? '—' : (Math.round(ow.dps * 100) / 100).toString());
  const rows: [string, string, string][] = [
    ['每击伤害', r1(ab.dmg), r1(ba.dmg)],
    ['期望每击（含命中率）', r1(ab.expDmg), r1(ba.expDmg)],
    ['击杀所需次数', Number.isFinite(ab.hits) ? String(ab.hits) : '—', Number.isFinite(ba.hits) ? String(ba.hits) : '—'],
    ['击杀用时', fmtTime(ab), fmtTime(ba)],
    ['DPS', fmtDps(ab), fmtDps(ba)],
  ];
  const dpsReason = ab.dpsReason || ba.dpsReason;
  return (
    <>
      <table className="stat duel-tab">
        <thead>
          <tr>
            <td></td>
            <td>A {A.u.zh} 打 B</td>
            <td>B {B.u.zh} 打 A</td>
          </tr>
        </thead>
        <tbody>
          {rows.map(([n, aVal, bVal], idx) => (
            <tr key={n}>
              <td>{n}</td>
              {aNoAttack ? (
                idx === 0 ? (
                  <td rowSpan={rows.length} className="duel-no-atk-cell" data-t="duel-no-attack-a">{NO_NORMAL_ATTACK_REASON}</td>
                ) : null
              ) : (
                <td className="num nw">{aVal}</td>
              )}
              {bNoAttack ? (
                idx === 0 ? (
                  <td rowSpan={rows.length} className="duel-no-atk-cell" data-t="duel-no-attack-b">{NO_NORMAL_ATTACK_REASON}</td>
                ) : null
              ) : (
                <td className="num nw">{bVal}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {showNote && (
        <p className="note" data-t="duel-tab-note">
          上表「击杀用时」与 DPS 为无接近、无最小射程停火的单向静态理论值（不含命中特效、动态状态与充能爆发等 2D 特色机制
          {elevationActive ? '，亦不含高地坡度倍率；下方升级对比、伤害拆解与时代对比为平地基线）；本场实际交战用时与胜负见上方结果卡与回放。' : '）；本场实际交战用时与胜负见上方结果卡与回放。'}
        </p>
      )}
      {dpsReason && <p className="note" data-t="dps-reason">{dpsReason}</p>}
    </>
  );
}
