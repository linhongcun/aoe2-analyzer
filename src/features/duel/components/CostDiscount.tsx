/** #24 常驻文明训练折扣的已计入 / 未计入句式。单价在卡头，派出数量在预算区。 */
import { Link } from 'react-router-dom';
import type { CostDiscount } from '../../../domain/costDiscount';
import { AGE_ZH as AGE, RES_ZH } from '../../../domain/ratings';
import { useDismissiblePopover } from '../../../shared/ui/DataDisplay';
import { Icon } from '../../../shared/ui/Icon';
import { minus } from '../../../shared/utils/minus';

const ORDER = ['Food', 'Wood', 'Gold', 'Stone'];

export function CostDiscountBlock({ unit, civ, d }: { unit: string; civ: string; d: CostDiscount }) {
  if (!d.applied.length && !d.unsupported.length && !d.half.length) return null;
  const pop = <SourcePop civ={civ} unit={unit} d={d} />;
  return (
    <div className="pk-civ">
      {d.applied.map((a) => (
        <div key={a.techs.join()} className="pk-line pk-applied" data-t="pk-applied">
          <Icon name="check" className="ic" />
          <span>已计入：{civ}<small className="pk-orig" data-t="pk-orig">{minus(a.text)}</small></span>
          {pop}
        </div>
      ))}
      {d.unsupported.map((a, i) => (
        <div key={a.techs.join()} className="pk-line pk-unverified" data-t="pk-unsupported">
          <Icon name="info" className="ic" />
          <span>折扣未计入：{civ} {a.label}<small className="note">数据读不出或与加成文本对不上，按原价计算</small></span>
          {!d.applied.length && i === 0 && pop}
        </div>
      ))}
      {d.half.map((a, i) => (
        <div key={a.techs.join()} className="pk-line pk-unverified" data-t="pk-half">
          <Icon name="info" className="ic" />
          <span>未计入：{civ} {a.label}<small className="note">尚未核实，暂不计入</small></span>
          {!d.applied.length && !d.unsupported.length && i === 0 && pop}
        </div>
      ))}
    </div>
  );
}

function SourcePop({ civ, unit, d }: { civ: string; unit: string; d: CostDiscount }) {
  const { open, setOpen, ref, id } = useDismissiblePopover<HTMLSpanElement>();
  const res = ORDER.filter((r) => d.base[r] && d.cost[r] !== d.base[r]);
  const sections = [
    { list: d.applied, title: '已计入', icon: 'check' as const, body: (a: (typeof d.applied)[number]) => `${minus(a.label)} −${a.pct}%（${AGE[d.age]}）`, note: () => res.map((r) => `${RES_ZH[r] ?? r} ${d.base[r]} → ${d.cost[r]}`).join(' · ') },
    { list: d.unsupported, title: '折扣未计入', icon: 'info' as const, body: (a: (typeof d.unsupported)[number]) => a.label, note: () => '按原价，不显示估算值' },
    { list: d.half, title: '未计入', dataT: 'pk-pop-half', icon: 'info' as const, body: (a: (typeof d.half)[number]) => a.label, note: () => '尚未核实，暂不计入' },
    { list: d.noCost, title: '不影响费用', dataT: 'pk-nocost', icon: 'info' as const, body: (a: (typeof d.noCost)[number]) => `${minus(a.text)}（科技费用或研究时间，仍需研究）`, note: () => '不改变数量与攻击数值' },
  ];
  return (
    <span className="pk-src" ref={ref}>
      <button type="button" className="linkish" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} data-t="pk-src-btn">
        <Icon name="info" className="ic" />来源
      </button>
      {open && (
        <div id={id} className="pk-pop" role="dialog" aria-label={`${civ} · ${unit} 的费用`} data-t="pk-pop">
          <h3 className="pk-pop-title">{civ} · {unit} 的费用</h3>
          {sections.map((sec) =>
            sec.list.length > 0 ? (
              <section key={sec.title} data-t={sec.dataT}>
                <h4 className="pk-pop-subtitle">{sec.title}</h4>
                {sec.list.map((a) => (
                  <p key={a.techs.join()}>
                    <Icon name={sec.icon} className="ic" /> {sec.body(a as never)}
                    <small className="note">{sec.note()}</small>
                  </p>
                ))}
              </section>
            ) : null,
          )}
          <Link to="/bonuses" className="pk-pop-link">查看文明加成 <Icon name="arrow-right" className="ic" /></Link>
        </div>
      )}
    </span>
  );
}
