/** 科技模拟器战斗基础展示原语：克制加成表与护甲类别（Issue 1912 从 SimPanel 抽离，零反向导入 SimPanel 以守住 headingScope364 白名单）。 */
import { ARMC_CLASS_NOTE, MOUNTED_REDUCTION_CLASS } from '../../../domain/affects';
import { Icon } from '../Icon';
import { NumWrappedText } from '../widgets';
import { BONUS_EPS, fmtBonusDelta, fmtBonusNum, hasBonusDelta } from '../../utils/simFormat';

const BONUS_NOTE = '对这些目标类别造成的额外伤害（进攻向，与自身属性不同）';

/** 克制加成表：目标类别 -> 基础(+增量) / 当前 / 对比 */
export function BonusTable({
  B,
  S,
  C,
  cmpLabel,
  headingLevel,
  title,
  signedBase = false,
  scrollLabel,
  compact = false,
  headingId,
  headingTabIndex,
}: {
  B: Record<string, number>;
  S?: Record<string, number>;
  C?: Record<string, number> | null;
  cmpLabel?: string;
  headingLevel?: 3 | 4;
  title?: string;
  signedBase?: boolean;
  scrollLabel?: string;
  /** Issue 1816：仅单位详情说明区隐藏通用长副标题；默认调用保持原样。 */
  compact?: boolean;
  headingId?: string;
  headingTabIndex?: number;
}) {
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const cur = S ?? B;
  const ks = [...new Set([...Object.keys(B), ...Object.keys(cur), ...Object.keys(C ?? {})])].filter((k) => B[k] || cur[k] || C?.[k]);
  const hasNegative = [B, S, C].some((column) => column && Object.values(column).some((value) => value < -BONUS_EPS));
  return (
    <div className={compact ? 'bonusbox is-compact' : 'bonusbox'}>
      <Heading id={headingId} tabIndex={headingTabIndex} className={headingLevel === undefined ? undefined : 'sim-bonus-title'}>
        <Icon name="crosshair" /> {title ?? (compact ? '攻击加成' : '克制加成 / Bonus damage')}
      </Heading>
      {!compact && <p className="note">{BONUS_NOTE}</p>}
      {hasNegative && (
        <p className="note" data-t="negative-bonus-note">
          负攻击加成可能扣减伤害，不能直接忽略。每类贡献 = max(min(0, 攻击), 攻击 − 护甲)，与基础攻击的对应类别贡献合计后，伤害最低为 1。本站 PK
          只计算目标已入库且具有的护甲类别；缺失或无匹配类别的这一项不计入，不能据此判断实战伤害。
        </p>
      )}
      {ks.length ? (
        <div className="sim-table-scroll" tabIndex={0} role="region" aria-label={scrollLabel ?? title ?? (compact ? '攻击加成表' : '克制加成表')}>
          <table className="stat bonustab">
            <tbody>
              <tr>
                <th>目标类别</th>
                <th>基础</th>
                {S && <th>当前</th>}
                {C && <th>{cmpLabel}</th>}
              </tr>
              {ks.map((k) => {
                const b = B[k] ?? 0,
                  s = cur[k] ?? 0;
                const baseText = signedBase && b > BONUS_EPS ? `+${fmtBonusNum(b)}` : fmtBonusNum(b);
                const deltaText = S && hasBonusDelta(s, b) ? fmtBonusDelta(s, b) : '';
                return (
                  <tr key={k}>
                    <td>对 {k}</td>
                    <td>
                      <span className="num nw">{baseText}</span>
                      {deltaText && (
                        <>
                          {' '}
                          <span className={`${s > b ? 'up' : 'dn'} num nw`}>{deltaText}</span>
                        </>
                      )}
                    </td>
                    {S && (
                      <td>
                        <b className="num nw">{fmtBonusNum(s)}</b>
                      </td>
                    )}
                    {C && <td className="num nw">{fmtBonusNum(C[k] ?? 0)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="note">无</p>
      )}
    </div>
  );
}

/** 类别旧称（#18：类别 29 改名冲击步兵） */
export const CLASS_AKA: Record<string, string> = { 冲击步兵: '旧称：鹰战士类' };

/** 护甲类别（防御向）：决定该对象会受到哪些克制加成 */
export function ArmorClasses({ list, headingLevel, compact = false }: { list: [string, number][]; headingLevel?: 3 | 4; compact?: boolean }) {
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const l = list.filter(([n]) => !/^类别\d+$/.test(n));
  return (
    <div className={compact ? 'bonusbox is-compact' : 'bonusbox'}>
      <Heading className={headingLevel === undefined ? undefined : 'sim-armor-title'}>
        <Icon name="shield" /> {compact ? '护甲类别' : '护甲类别（防御）'}
      </Heading>
      {!compact && <p className="note">敌方对这些类别有克制加成时会对其造成额外伤害；数值为该类别护甲</p>}
      {l.some(([n]) => n === MOUNTED_REDUCTION_CLASS) && (
        <p className="note" data-t="royal-heirs-armc">
          <NumWrappedText text={ARMC_CLASS_NOTE} />
        </p>
      )}
      <div>
        {l.length
          ? l.map(([n, v]) => {
              const valText = fmtBonusNum(v);
              return (
                <span key={n} className="tag nw" title={CLASS_AKA[n]} aria-label={CLASS_AKA[n] ? `${n} ${valText}（${CLASS_AKA[n]}）` : undefined}>
                  {n} <span className="num nw">{valText}</span>
                </span>
              );
            })
          : '—'}
      </div>
    </div>
  );
}
