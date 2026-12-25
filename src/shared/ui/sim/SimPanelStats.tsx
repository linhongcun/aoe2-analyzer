/** 科技模拟器属性行渲染（Issue 1456 从 SimPanel 抽离，零反向导入 SimPanel 以守住 headingScope364 白名单）。 */
import { Fragment } from 'react';
import { clampBonusDamageResistance, formatBdrPercent, formatBdrSigned, hasIgnoreArmor } from '../../../domain/damageCore';
import type { NumStat, StatSet } from '../../../domain/types';
import { StatIcon } from '../art';
import { fmtStat } from '../../utils/simFormat';

export type StatRow = [NumStat, string, string];

export function StatRows({ rows, B, S, C }: { rows: StatRow[]; B: StatSet; S: StatSet; C: StatSet | null }) {
  const showIgnoreArmor = hasIgnoreArmor(B.ca) || hasIgnoreArmor(S.ca) || (C !== null && hasIgnoreArmor(C.ca));
  const ignoreArmorRow = showIgnoreArmor ? (
    <tr key="ignore-armor" data-t="sim-ignore-armor">
      <td>
        <StatIcon k="ignore-armor" t="无视护甲" />
        无视护甲
      </td>
      <td className="nw">{hasIgnoreArmor(B.ca) ? '是' : '否'}</td>
      <td className="nw">
        <b>{hasIgnoreArmor(S.ca) ? '是' : '否'}</b>
      </td>
      {C && <td className="nw">{hasIgnoreArmor(C.ca) ? '是' : '否'}</td>}
    </tr>
  ) : null;
  const bBdr = clampBonusDamageResistance(B.bdr);
  const sBdr = clampBonusDamageResistance(S.bdr);
  const cBdr = C ? clampBonusDamageResistance(C.bdr) : 0;
  const showBdr = bBdr > 0 || sBdr > 0 || (C !== null && cBdr > 0);
  const bdrDelta = sBdr - bBdr;
  const bdrRow = showBdr ? (
    <tr key="bdr" data-t="sim-bdr">
      <td>
        <StatIcon k="bdr" t="额外伤害减免" />
        额外伤害减免
      </td>
      <td className="num nw">
        {formatBdrSigned(bBdr)}
        {Math.abs(bdrDelta) > 1e-9 && (
          <>
            {' '}
            <span className={`${bdrDelta > 0 ? 'up' : 'dn'} num nw`}>
              {bdrDelta > 0 ? `-${formatBdrPercent(bdrDelta)}` : `+${formatBdrPercent(-bdrDelta)}`}
            </span>
          </>
        )}
      </td>
      <td className="num nw">
        <b>{formatBdrSigned(sBdr)}</b>
      </td>
      {C && <td className="num nw">{formatBdrSigned(cBdr)}</td>}
    </tr>
  ) : null;
  const normalizeRegen = (value: number | undefined): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
  const fmtRegenNum = (value: number) => String(Number(value.toFixed(1)));
  const fmtRegen = (value: number) => `${fmtRegenNum(value)} HP/分`;
  const bRegen = normalizeRegen(B.regenPerMin);
  const sRegen = normalizeRegen(S.regenPerMin);
  const cRegen = C ? normalizeRegen(C.regenPerMin) : 0;
  const showRegen = bRegen > 0 || sRegen > 0 || (C !== null && cRegen > 0);
  const regenDelta = sRegen - bRegen;
  const regenRow = showRegen ? (
    <tr key="regen" data-t="sim-regen" title="每游戏分钟生命回复量">
      <td>
        <StatIcon k="regen" t="每游戏分钟生命回复量" />
        生命回复
      </td>
      <td className="num nw">
        {fmtRegen(bRegen)}
        {Math.abs(regenDelta) > 1e-9 && (
          <>
            {' '}
            <span className={`${regenDelta > 0 ? 'up' : 'dn'} num nw`}>
              {regenDelta > 0 ? '+' : '−'}
              {fmtRegenNum(Math.abs(regenDelta))}
            </span>
          </>
        )}
      </td>
      <td className="num nw">
        <b>{fmtRegen(sRegen)}</b>
      </td>
      {C && <td className="num nw">{fmtRegen(cRegen)}</td>}
    </tr>
  ) : null;
  const hasAccRow = rows.some(([k]) => k === 'acc');
  return (
    <>
      {rows.map(([k, n, ic]) => {
        const d = S[k] - B[k],
          good = k === 'rof' || k === 'bt' || k === 'minr' ? d < 0 : d > 0;
        return (
          <Fragment key={k}>
            <tr>
              <td>
                <StatIcon k={ic} t={n} />
                {n}
              </td>
              <td>
                {fmtStat(k, B[k])}{' '}
                {Math.abs(d) > 1e-9 && (
                  <span className={good ? 'up' : 'dn'}>
                    {d > 0 ? '+' : ''}
                    {fmtStat(k, d).replace('s', '')}
                  </span>
                )}
              </td>
              <td>
                <b>{fmtStat(k, S[k])}</b>
              </td>
              {C && <td>{fmtStat(k, C[k])}</td>}
            </tr>
            {k === 'acc' && (
              <>
                {ignoreArmorRow}
                {bdrRow}
                {regenRow}
              </>
            )}
          </Fragment>
        );
      })}
      {!hasAccRow && (
        <>
          {ignoreArmorRow}
          {bdrRow}
          {regenRow}
        </>
      )}
    </>
  );
}
