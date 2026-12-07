/** 科技模拟器三种不可算态卡片（不可训练 / 单位不存在 / 资料异常，Issue 1912）。 */
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { SimInvalidDataState, SimNotFoundState, SimUntrainableState } from '../../../domain/simWorkbench';

export interface SimUncalculableCardProps {
  state: SimUntrainableState | SimNotFoundState | SimInvalidDataState;
  onSwitchSuggestedCiv: (civ: string) => void;
  onRestoreDefault: () => void;
}

export function SimUncalculableCard({ state, onSwitchSuggestedCiv, onRestoreDefault }: SimUncalculableCardProps) {
  if (state.mode === 'untrainable') {
    const civZh = civByEn(state.civ)?.zh ?? state.civ;
    const suggestedZh = civByEn(state.suggestedCiv)?.zh ?? state.suggestedCiv;
    const unitZh = state.resolved.unit.zh;
    return (
      <section className="simw-error-card is-warn ds-stack-md" aria-labelledby="simw-unavail-title" data-t="simw-untrainable">
        <h2 id="simw-unavail-title">
          {civZh}无法训练{unitZh}
        </h2>
        <p>因此不给出该文明的近似模拟值。可以切换到能训练{unitZh}的文明，或在上方换一个单位。</p>
        <div className="simw-error-actions ds-row-wrap">
          <button type="button" className="simw-primary-btn ds-center" onClick={() => onSwitchSuggestedCiv(state.suggestedCiv)}>
            切换至可训练文明（{suggestedZh}）
          </button>
        </div>
      </section>
    );
  }

  if (state.mode === 'not-found') {
    return (
      <section className="simw-error-card is-bad ds-stack-md" role="alert" aria-labelledby="simw-notfound-title" data-t="simw-not-found">
        <h2 id="simw-notfound-title">找不到这个单位</h2>
        <p>链接里的单位不在当前版本的数据中，所以没有可以模拟的属性。可以在上方重新选择单位，或回到默认示例。</p>
        <div className="simw-error-actions ds-row-wrap">
          <button type="button" className="simw-primary-btn ds-center" onClick={onRestoreDefault}>
            回到默认示例（骑士 · 法兰克）
          </button>
          <Link className="simw-secondary-link" to="/units">
            浏览全部单位
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="simw-error-card is-bad ds-stack-md" role="alert" aria-labelledby="simw-invalid-title" data-t="simw-invalid-data">
      <h2 id="simw-invalid-title">该单位资料异常</h2>
      <p>本单位攻击或护甲类别资料异常，已停用模拟器；不会用清理后的零值代替原始数据。</p>
      <div className="simw-error-actions ds-row-wrap">
        <button type="button" className="simw-primary-btn ds-center" onClick={onRestoreDefault}>
          回到默认示例（骑士 · 法兰克）
        </button>
        <Link className="simw-secondary-link" to="/units">
          浏览全部单位
        </Link>
      </div>
    </section>
  );
}
