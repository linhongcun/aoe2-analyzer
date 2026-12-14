import { Icon } from '../../../shared/ui/Icon';

function openAndFocus(selector: string, focusSelector = 'summary') {
  const block = document.querySelector<HTMLElement>(selector);
  if (!block) return;
  if (block instanceof HTMLDetailsElement) block.open = true;
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  block.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  const focusTarget = block.querySelector<HTMLElement>(focusSelector) ?? block;
  if (!focusTarget.hasAttribute('tabindex') && focusTarget.tagName !== 'SUMMARY') focusTarget.tabIndex = -1;
  focusTarget.focus({ preventScroll: true });
}

/** 伤害原因卡内通往既有完整来源、升级与时代对照区块的真实跳转入口。 */
export function DuelAnalysisLinks() {
  return (
    <div className="duel-analysis-links ds-wrap" data-t="duel-analysis-links" aria-label="伤害与来源相关区块">
      <button type="button" className="br-link-btn" data-t="duel-open-damage-source" onClick={() => openAndFocus('[data-t="damage-breakdown"]')}>
        <Icon name="swords" />
        查看完整攻防与费用来源
      </button>
      <button type="button" className="br-link-btn" data-t="duel-open-upgrade-comparison" onClick={() => openAndFocus('[data-t="upgrade-comparison"]')}>
        <Icon name="arrow-up" />
        升级前后对比
      </button>
      <button type="button" className="br-link-btn" data-t="duel-open-age-comparison" onClick={() => openAndFocus('[data-t="age-comparison"]')}>
        <Icon name="clock" />
        查看各时代强弱变化
      </button>
    </div>
  );
}
