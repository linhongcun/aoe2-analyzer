/** #88 等采集时间：每侧把（折后）价格换算成村民采集时间。只展示，数值来自 domain/realCost */
import { useEffect, useId, useRef, useState } from 'react';
import type { CostDiscount } from '../../domain/costDiscount';
import { countForTime, fmtClock, realCostOf, type GatherRes } from '../../domain/realCost';
import { AGE_ZH, RES_ZH } from '../../domain/ratings';
import { Icon } from './Icon';
import { minus } from '../utils/minus';
import '../styles/real-cost-layout.css';

const ORDER: GatherRes[] = ['Food', 'Wood', 'Gold', 'Stone'];

/** 未计入行括号里的原因，按 civs.json 文明描述归纳；只解释原因，不改变计入规则。 */
const UNCOUNTED_REASON: Record<string, string> = {
  Bohemians: '需研究科技，未建模',
  Danes: '存放食物，未建模',
  Khitans: '按农田算，未建模',
  Mayans: '资源多持续 15%，不是采集变快，暂不计入',
  Malians: '存放黄金加成，未建模',
  Poles: '石矿工兼产黄金，未建模',
  Portuguese: '采果兼产木材，未建模',
  Shu: '伐木兼产食物，未建模',
  Sicilians: '农田升级，未建模',
  Khmer: '免磨坊存放食物，未建模',
  Aztecs: '携带量加成，未建模',
};

/** 同一文明不同加成原因不同时，按加成行（label）单独写；优先于 UNCOUNTED_REASON。 */
const UNCOUNTED_REASON_BY_LABEL: Record<string, string> = {
  波兰庄园农田加成: '大庄园替代磨坊，未建模',
};

export function uncountedText(civ: string, civZh: string, label: string): string {
  const reason = UNCOUNTED_REASON_BY_LABEL[label] ?? UNCOUNTED_REASON[civ] ?? '数据读不准，按通用速度算';
  return `未计入：${civZh} ${label}（${reason}）`;
}

const NoSeed = () => (
  <small className="rc-ns" data-t="rc-noseed">
    不含播种
  </small>
);

export { realCostOf };

export function RealCostBlock({
  k,
  civ,
  civZh,
  age,
  d,
  vils,
  min,
  headingLevel,
  trainCount = 1,
  hideCount = false,
  originNote,
}: {
  k: 'a' | 'b';
  civ: string;
  civZh: string;
  age: number;
  d: CostDiscount;
  vils: number;
  min: number;
  /** 默认保持共享说明的 h4；单位 PK 显式使用 h3。 */
  headingLevel?: 3 | 4;
  trainCount?: number;
  /** issue 1483：等采集时间数值输入非法时保留单单位用时与口径浮层，仅隐藏过期的派出数量行。 */
  hideCount?: boolean;
  /** Issue 1456：子形态等采集时间原单位造价口径说明。 */
  originNote?: string;
}) {
  const { g, rc } = realCostOf(d, age, civ);
  const tc = Number.isInteger(trainCount) && trainCount > 1 ? trainCount : 1;
  const isPair = tc > 1;
  const batches = hideCount ? 0 : countForTime(rc.total, vils, min);
  const count = batches * tc;
  const res = ORDER.filter((r) => d.base[r]);
  return (
    <div className="pk-cost rc" data-t={`rc-${k}`}>
      <table className="stat pk-cost-tab">
        <tbody>
          {res.map((r) => (
            <tr key={r} data-t={`rc-res-${r}`}>
              <td>
                {RES_ZH[r] ?? r}
                {d.cost[r] === d.base[r] && ` ${d.base[r]}`}
                {r === 'Food' && <small className="rc-res">按农田计</small>}
              </td>
              <td>
                {d.cost[r] !== d.base[r] && (
                  <span className="pk-wn">
                    <span className="pk-lbl">原价</span>
                    <s className="pk-was">{d.base[r]}</s>
                    <span className="pk-lbl">实际</span>
                    <b className="pk-now">{d.cost[r]}</b>
                    <span className="pk-lbl">用时</span>
                  </span>
                )}
                <b className="rc-t tl-num" data-t="rc-time">
                  {fmtClock(rc.per[r] ?? 0)}
                </b>
                {r === 'Food' && <NoSeed />}
              </td>
            </tr>
          ))}
          <tr data-t="rc-sum">
            <td>
              {isPair ? '每对用时' : '单个用时'}
              <small className="rc-res num nw">1 个村民</small>
            </td>
            <td>
              <b className="rc-t tl-num" data-t="rc-total">
                {fmtClock(rc.total)}
              </b>
              {rc.hasFood && <NoSeed />}
            </td>
          </tr>
          {!hideCount && (
            <tr className="pk-count" data-t="rc-count">
              <td>派出数量</td>
              <td>
                <span className="rc-count-val">
                  <b className="rc-big tl-num">{rc.total > 0 ? count : '—'}</b>
                  {rc.total > 0 && isPair && batches > 0 && (
                    <span className="pk-count-batches num nw" data-t="rc-batches">
                      {batches} 对
                    </span>
                  )}
                  {rc.total > 0 && count === 0 && (
                    <span className="rc-under-one num nw" data-t="pk-under-one">
                      {isPair ? `不足 1 对（${tc} 只）` : '不足 1 个'}
                    </span>
                  )}
                </span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {d.applied.map((a) => (
        <div key={'d' + a.techs.join()} className="pk-line pk-applied" data-t="rc-disc">
          <Icon name="check" className="ic" />
          <span>
            已计入：{civZh} {minus(a.label)} · 时间按实际价换算
          </span>
        </div>
      ))}
      {g.applied.map((a) => (
        <div key={'g' + a.label} className="pk-line pk-applied" data-t="rc-applied">
          <Icon name="check" className="ic" />
          <span>
            已计入：{civZh} {a.label}（来源：aoe2techtree 文明描述：{a.source}）
          </span>
        </div>
      ))}
      {g.unsupported.map((a) => (
        <div key={'u' + a.label} className="pk-line pk-unverified rc-unsupported" data-t="rc-unsupported">
          <Icon name="info" className="ic" />
          <span title={uncountedText(civ, civZh, a.label)}>{uncountedText(civ, civZh, a.label)}</span>
        </div>
      ))}
      {originNote && (
        <p className="note rc-form-origin-note" data-t="rc-form-origin">
          {originNote}
        </p>
      )}
      <Basis age={age} food={rc.hasFood} headingLevel={headingLevel} />
    </div>
  );
}

/** 口径行 + 浮层（与 #97「来源」浮层同一套 pk-pop 样式） */
export function Basis({ age, food, compact, headingLevel }: { age: number; food: boolean; compact?: boolean; headingLevel?: 3 | 4 }) {
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const click = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', key);
    document.addEventListener('mousedown', click);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('mousedown', click);
    };
  }, [open]);
  const a = AGE_ZH[age] ?? '';
  return (
    <div className={compact ? 'rc-basis rc-basis-c' : 'rc-basis'} ref={ref} data-t="rc-basis">
      {!compact && <Icon name="clock" className="ic" />}
      {!compact && <span>{`${a} · 经济科技全研究${food ? ' · 按农田计' : ''}`}</span>}
      <button type="button" className="linkish" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} data-t="rc-basis-btn">
        <Icon name="info" className="ic" />
        口径
      </button>
      {open && (
        <div id={id} className="pk-pop" role="dialog" aria-label="采集时间怎么算" data-t="rc-pop">
          <Heading className={headingLevel === undefined ? undefined : 'rc-pop-title'}>采集时间怎么算</Heading>
          <ol>
            <li>采集速度按{a}，该时代能研究的经济科技全部算上；选了文明就叠加文明加成。</li>
            <li>食物按农田算，播种耗时未核实，不计入。</li>
            <li>金和木离放置点 3 格，农田贴着磨坊；每趟 = 携带量 ÷ 采集速度 + 往返路程 ÷ 村民速度。</li>
            <li>有文明折扣先按折扣价，再换算成时间。</li>
          </ol>
          <small className="note">不模拟地图和资源分布，和实战会有出入。数据：游戏 .dat（DE Update {__DATA_SOURCES__.patch.build}）</small>
        </div>
      )}
    </div>
  );
}
