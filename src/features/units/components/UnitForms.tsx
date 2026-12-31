import { Link } from 'react-router-dom';
import type { Unit, UnitForm } from '../../../domain/types';
import { OrderedCost } from '../../../shared/ui/sim/SimEffectiveCost';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';

export interface FormRelation {
  owner: Unit;
  form: UnitForm;
  alternate: boolean;
  elite: boolean;
  href: (id: number) => string;
  otherTier?: UnitForm;
}

export function FormDifference({ owner, form }: { owner: Unit; form: UnitForm }) {
  const stats = [
    ['hp', '生命'],
    ['atk', '攻击'],
    ['rng', '射程'],
    ['spd', '移速'],
    ['rof', '间隔'],
    ['ma', '近防'],
    ['pa', '远防'],
    ['acc', '准确度'],
  ] as const;
  return (
    <div className="ud-form-diff">
      <h3>相对原形态差异速览</h3>
      {stats.map(([key, label]) => (
        <span key={key}>
          {label}{' '}
          <span className="num nw">
            {owner[key] === form[key] ? '同为 ' : owner[key] + ' 至 '}
            {form[key]}
            {key === 'rof' ? ' 秒' : key === 'acc' ? '%' : ''}
          </span>
        </span>
      ))}
    </div>
  );
}

export function FormAccess({ owner, form, elite, href }: Pick<FormRelation, 'owner' | 'form' | 'elite' | 'href'>) {
  const dismount = form.kind === 'dismount';
  const barrage = form.kind === 'barrage';
  return (
    <div className="ud-form-access">
      <h2 className="ds-card-title">形态归属与获取</h2>
      <p>
        {dismount
          ? '非独立训练单位，无独立训练造价。由' + owner.zh + '被击倒后自动生成。'
          : barrage
            ? '非独立训练单位。需先在攻城武器厂训练蜀国战车，再于游戏内切换为掩护模式。'
            : '非独立训练单位。需先在城堡训练' + (elite ? '精锐战车' : '普通战车') + '，再于游戏内主动切换至近战模式。'}
      </p>
      <p className="ud-kicker">
        训练造价（
        <OrderedCost cost={owner.cost} />
        ）与训练时间（<span className="num nw">{owner.tt} 秒</span>）归属{dismount ? '骑乘原单位' : '原单位'}，不单独进入持续生产。
      </p>
      {!dismount && (
        <Link className="ud-btn" to={href(owner.id)}>
          查看原单位（{barrage ? '集中射击' : '远程模式'}）
        </Link>
      )}
    </div>
  );
}

export function FormDescriptionSource({ owner, form, elite, alternate }: FormRelation) {
  if (form.kind === 'weapon') {
    const source = 'DE ' + DATA_SOURCES.patch?.build + ' 孟加拉科技树说明文本。';
    return (
      <p className="ud-kicker">
        {alternate ? '复用自战车（孟加拉 · ' + (elite ? '精锐' : '普通') + '）的单位级说明；来源：' : '单位级说明来源：'}
        {source}
      </p>
    );
  }
  return alternate ? <p className="ud-kicker">复用自{form.kind === 'barrage' ? '蜀国战车' : owner.zh}的单位级说明。</p> : null;
}
