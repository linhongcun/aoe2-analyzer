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
  const fmtTime = (ow: OneWay) => (ow.time === null ? '—' : `${r1(ow.time)} 秒`);
  const fmtDps = (ow: OneWay) => (ow.dps === null || !Number.isFinite(ow.dps) ? '—' : (Math.round(ow.dps * 100) / 100).toString());
  const rows: [string, string, string][] = [
    ['每击伤害', r1(ab.dmg), r1(ba.dmg)],
    ['期望每击（含命中率）', r1(ab.expDmg), r1(ba.expDmg)],
    ['击杀所需次数', Number.isFinite(ab.hits) ? `${ab.hits} 击` : '—', Number.isFinite(ba.hits) ? `${ba.hits} 击` : '—'],
    ['击杀用时', fmtTime(ab), fmtTime(ba)],
    ['DPS', fmtDps(ab), fmtDps(ba)],
  ];
  const dpsReason = ab.dpsReason || ba.dpsReason;
  return (
    <>
      <h4>平地单向对照</h4>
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
                  <td rowSpan={rows.length} className="duel-no-atk-cell" data-t="duel-no-attack-a">
                    {NO_NORMAL_ATTACK_REASON}
                  </td>
                ) : null
              ) : (
                <td className="num nw">{aVal}</td>
              )}
              {bNoAttack ? (
                idx === 0 ? (
                  <td rowSpan={rows.length} className="duel-no-atk-cell" data-t="duel-no-attack-b">
                    {NO_NORMAL_ATTACK_REASON}
                  </td>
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
          理论用时与 DPS 不计接近、高地和动态机制。胜负以本局结果为准。
          {elevationActive ? '当前已选高地只影响本局实算；本表、升级对比、伤害拆解与时代对比仍为平地基线。' : ''}
        </p>
      )}
      {dpsReason && (
        <p className="note" data-t="dps-reason">
          {dpsReason}
        </p>
      )}
    </>
  );
}
