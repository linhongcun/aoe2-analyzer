/** Component-level rendering checks for EconomyRelicSection layout, copy and states (issue 2693). */
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import type { EconomyContext } from '../../src/domain/dashboardEconomyProduction';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import type { Trees } from '../../src/domain/types';
import EconomyRelicSection from '../../src/features/dashboard/views/economy/EconomyRelicSection';

let core: Core;
let trees: Trees;
let ctx: EconomyContext;
let relicData: RelicIncomeData;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = { core, trees };
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('invalid relic data');
  relicData = RELIC_INCOME_RAW;
}, 30000);

function renderRelicSection(props: Partial<Parameters<typeof EconomyRelicSection>[0]> = {}) {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(
        MemoryRouter,
        null,
        createElement(EconomyRelicSection, {
          ctx,
          treesPending: false,
          treesError: false,
          onRetryTrees: () => {},
          data: relicData,
          pending: false,
          error: false,
          onRetry: () => {},
          ...props,
        }),
      ),
    );
  });
  return renderer;
}

const textOf = (node: ReactTestInstance | string): string => {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
};

describe('EconomyRelicSection (issue 2693)', () => {
  it('places 3-relic block before civ grid and passive gold with exact 5 card order', () => {
    const renderer = renderRelicSection();
    const section = renderer.root.findByProps({ id: 'dash-econ-relic' });
    const childKeys = section.findAll((el) => {
      const id = el.props.id;
      const cls = typeof el.props.className === 'string' ? el.props.className : '';
      return id === 'dash-econ-three-relics' || cls.split(/\s+/).includes('econ-relic-grid') || id === 'dash-econ-passive-gold';
    });
    expect(childKeys.map((el) => el.props.id || 'econ-relic-grid')).toEqual([
      'dash-econ-three-relics',
      'econ-relic-grid',
      'dash-econ-passive-gold',
    ]);

    const threeIds = renderer.root.findAll((el) => typeof el.props['data-three-relic-id'] === 'string').map((el) => el.props['data-three-relic-id']);
    expect(threeIds).toEqual([
      'romans-scorpion',
      'burgundians-hc',
      'poles-cavalier',
      'varangians-guard',
      'varangians-hersir-joint',
    ]);

    const passiveKeys = renderer.root.findAll((el) => typeof el.props['data-passive-gold-key'] === 'string').map((el) => el.props['data-passive-gold-key']);
    expect(passiveKeys).toEqual(['feitoria', 'varangian-trap', 'paper-money', 'vineyards']);
    renderer.unmount();
  });

  it('preserves 16 original hrefs byte-for-byte plus 1 custom entry and unique return keys', () => {
    const renderer = renderRelicSection();
    const links = renderer.root.findAllByType('a').filter((a) => typeof a.props.href === 'string' && a.props.href.startsWith('/production?'));
    expect(links).toHaveLength(17);

    const returnKeys = links.map((a) => a.props['data-dash-return-key']);
    expect(new Set(returnKeys).size).toBe(17);
    expect(returnKeys.every((k) => typeof k === 'string' && k.startsWith('relic:'))).toBe(true);

    const custom = links.filter((a) => a.props['data-dash-return-key'] === 'relic:custom');
    expect(custom).toHaveLength(1);
    expect(custom[0]!.props.href).toBe('/production?sup=1&relics=3');
    expect(custom[0]!.props['aria-label']).toContain(textOf(custom[0]!));

    const original16 = links
      .filter((a) => a.props['data-dash-return-key'] !== 'relic:custom')
      .map((a) => `#${a.props.href as string}`)
      .sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
    expect(original16).toHaveLength(16);
    const sha = createHash('sha256').update(original16.join('\n'), 'utf8').digest('hex');
    expect(sha).toBe('0dfad89f0bd1c43b2f991fefdfe2e457e066c60985f84e5066d0713ec7d7116e');

    // Every button link with explicit aria-label starts with its exact visible label
    for (const a of links) {
      const aria = a.props['aria-label'];
      if (typeof aria === 'string') {
        expect(aria.startsWith(textOf(a)), aria).toBe(true);
      }
    }
    renderer.unmount();
  });

  it('renders verbatim read-only copy, Burgundians dual rows, joint warning and zero stale instructions', () => {
    const renderer = renderRelicSection();
    const fullText = textOf(renderer.root);

    expect(fullText).not.toContain('填写的数量');
    expect(fullText).not.toContain('左栏');
    expect(fullText).not.toContain('右栏');
    expect(fullText).not.toContain('左侧');
    expect(fullText).toContain('不拿单位单价直比 90');
    expect(fullText).toContain('敌方无神论');
    expect(fullText).toContain('从 30 金/分降至 15 金/分');
    expect(fullText).toContain('已存放的免费圣物计入总数，持续生产页不会额外再加 1 件');
    expect(fullText).toContain('团战商路另列 7 项固定机制');
    expect(fullText).toContain('10 分钟共 600 金 + 400 食');
    expect(fullText).toContain('骆驼兵');
    expect(fullText).toContain('圣物不占人口，单独列于上方。');

    const burgCard = renderer.root.findByProps({ 'data-three-relic-id': 'burgundians-hc' });
    const burgText = textOf(burgCard);
    expect(burgText).toContain('无征招88.24 金/分余 +1.76 金/分');
    expect(burgText).toContain('开征招117.35 金/分缺 −25.63 金/分');
    expect(burgText).toContain('开征招已计葡萄园副产 +1.72 金/分。');
    expect(burgText).toContain('3 件圣物还供 60 食/分。开征招时，2 名葡萄园农夫能补足食物，但产金仍不够。');

    const jointCard = renderer.root.findByProps({ 'data-three-relic-id': 'varangians-hersir-joint' });
    const jointText = textOf(jointCard);
    expect(jointText).toContain('纯 3 件不够');
    expect(jointText).toContain('190.83 金/分');
    expect(jointText).toContain('41 艘养鱼场渔船');
    expect(jointText).toContain('约 4.6 名养鱼场续建伐木工，也未扣除建场停工时间。');
    renderer.unmount();
  });

  it('degrades relic and trees slices independently with single alert/busy per slice', () => {
    // Relic pending, trees ready
    const pendingRelic = renderRelicSection({ data: null, pending: true });
    expect(pendingRelic.root.findAllByProps({ 'aria-busy': 'true' })).toHaveLength(1);
    expect(pendingRelic.root.findAll((el) => el.props.className === 'econ-relic-grid er-civ-section')).toHaveLength(0);
    expect(pendingRelic.root.findAllByType('button').filter((b) => textOf(b).includes('文明收益与加攻'))).toHaveLength(0);
    expect(pendingRelic.root.findAll((el) => typeof el.props['data-passive-gold-key'] === 'string')).toHaveLength(4);
    expect(textOf(pendingRelic.root)).toContain('圣物不占人口，不参加本榜。');
    pendingRelic.unmount();

    // Relic error, trees ready
    const errorRelic = renderRelicSection({ data: null, error: true });
    const alerts = errorRelic.root.findAllByProps({ role: 'alert' });
    expect(alerts).toHaveLength(1);
    expect(textOf(alerts[0]!)).toContain('圣物收益 · 读取失败');
    expect(errorRelic.root.findAll((el) => typeof el.props['data-passive-gold-key'] === 'string')).toHaveLength(4);
    expect(errorRelic.root.findAll((el) => el.type === 'a' && el.props['data-dash-return-key'] === 'relic:custom')).toHaveLength(1);
    errorRelic.unmount();

    // Trees error, relic ready
    const errorTrees = renderRelicSection({ ctx: null, treesError: true });
    const treeAlerts = errorTrees.root.findAllByProps({ role: 'alert' });
    expect(treeAlerts).toHaveLength(2);
    expect(textOf(treeAlerts[0]!)).toContain('3 圣物产线收支 · 读取失败');
    expect(textOf(treeAlerts[1]!)).toContain('非贸易可再生金源 · 读取失败');
    expect(errorTrees.root.findAll((el) => el.type === 'a' && String(el.props['data-dash-return-key'] ?? '').startsWith('relic:sample:'))).toHaveLength(3);
    expect(errorTrees.root.findAll((el) => el.type === 'a' && String(el.props['data-dash-return-key'] ?? '').startsWith('relic:tier:'))).toHaveLength(4);
    errorTrees.unmount();

    // Both error: 1 relic alert + 1 trees alert
    const bothError = renderRelicSection({ ctx: null, treesError: true, data: null, error: true });
    const bothAlerts = bothError.root.findAllByProps({ role: 'alert' });
    expect(bothAlerts).toHaveLength(2);
    expect(textOf(bothAlerts[0]!)).toContain('圣物收益 · 读取失败');
    expect(textOf(bothAlerts[1]!)).toContain('非贸易可再生金源 · 读取失败');
    bothError.unmount();
  });
});
