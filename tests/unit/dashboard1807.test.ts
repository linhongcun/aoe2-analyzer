import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore } from '../../src/data';
import { search, type SearchItem } from '../../src/domain/search';
import { useSearchIndex } from '../../src/features/search/hooks';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { joinWarnings } from '../../src/features/dashboard/views/economy/economyShared';
import { DashboardCivNames } from '../../src/features/dashboard/components/DashboardPrimitives';

export const DASHBOARD_BANNED_TERMS = [
  '剪刀差', '权力窗口', '极化度', '极化特征', '破阈值', '破线榜', '天花板',
  '经济杠杆', '资源结构异类', '确定性评估切片', '确定性派生', '确定性复用',
  '确定性战斗目录', '零手写评语', '零手写结果表', '带参验算闭环', '单排净口径',
  '黄金依赖断崖', '主战 4 轴峰值', '缺金主战峰', '四态互斥分桶', '有限值可比',
  '独立施工物理量', 'float32 伪差异', 'atheism=none', 'combatAbility', '属性 24',
  'bit 1', 'bit 2', 'deltas', '验证动作', '裸 DPS', '。；',
] as const;

let items: SearchItem[];
function IndexProbe() {
  return h('script', { dangerouslySetInnerHTML: { __html: JSON.stringify(useSearchIndex()) } });
}
beforeAll(async () => {
  await loadCore();
  const html = renderToStaticMarkup(h(IndexProbe));
  items = JSON.parse(html.slice('<script>'.length, -'</script>'.length)) as SearchItem[];
}, 30000);

describe('issue 1807 plain-language punctuation and registry contracts', () => {
  it('joinWarnings normalizes terminal punctuation without producing reversed or doubled separators', () => {
    expect(joinWarnings([])).toBe('');
    expect(joinWarnings(['只有一条。'])).toBe('只有一条。');
    expect(joinWarnings(['第一条。', '第二条。'])).toBe('第一条。第二条。');
    expect(joinWarnings(['第一条', '第二条'])).toBe('第一条；第二条');
    expect(joinWarnings(['第一条；', '第二条', '第三条'])).toBe('第一条；第二条；第三条');
    expect(joinWarnings(['第一条。', '第二条。'])).not.toContain('。；');
    expect(joinWarnings(['第一条。', '第二条。'])).not.toContain('；；');
  });

  it('dashboard registry copy avoids banned jargon and keeps old plus new search aliases reachable', () => {
    const dashboard = PAGES.find((page) => page.key === 'dashboard')!;
    const copy = `${dashboard.desc}\n${dashboard.metaDescription}`;
    for (const term of DASHBOARD_BANNED_TERMS) expect(copy, term).not.toContain(term);
    for (const alias of ['各时代强势', '后期缺金', '后期缺金榜', '满科之最', '提前解锁', '经济与爆兵', '实战冷知识', '没金', '垃圾兵', '封建谁强', '射程最远']) {
      expect(dashboard.searchAliases, alias).toContain(alias);
    }
    for (const query of ['各时代强势', '后期缺金', '满科之最', '提前解锁', '经济与爆兵', '实战冷知识', '没金', '垃圾兵', '封建谁强', '射程最远', '剪刀差', '无金转化']) {
      expect(search(items, query).some((item) => item.href === '/dashboard'), query).toBe(true);
    }
  });

  it('DashboardCivNames renders atomic postposed-comma plain text nowrap spans separated by wbr', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(h(MemoryRouter, null, h(DashboardCivNames, { ens: ['Armenians', 'Danes', 'Vikings'] })));
    });
    const list = view.root.findByProps({ className: 'dash-civ-list' });
    const atoms = list.findAllByProps({ className: 'dash-civ-item nw' });
    expect(atoms).toHaveLength(3);
    expect(atoms.map((node) => node.children.join(''))).toEqual(['亚美尼亚、', '丹麦人、', '维京']);
    expect(atoms.every((node) => node.type === 'span')).toBe(true);
    expect(list.findAllByType('wbr')).toHaveLength(2);
    expect(list.findAll((node) => node.props.className === 'dash-civ-name')).toHaveLength(0);
    view.unmount();
  });
});
