import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import evalJson from '../../data/game/civ_evaluation.json';
import { LAND_AXES, type CivEvaluationData } from '../../src/domain/civEvaluationTypes';
import { defaultTeamBonusConfig, encodeTeamBonuses, updateTeamRoster } from '../../src/domain/teamBonuses';
import Compare, { COMPARE_LEDE } from '../../src/features/compare/components/Compare';
import { CompareRubric } from '../../src/features/compare/components/CompareRubric';

const EVAL_DATA = evalJson as unknown as CivEvaluationData;
const PAGE_LEDE = '选定两个文明，对照资料与开局，查看陆战 7 维与海战 6 维客观评估及主观团战参考。';
const FACT_NOTE = '以下四项是文明机制资料，不由能力指数推导。';
const OPENINGS_TITLE = '参考开局（打法示例）';
const OPENINGS_NOTE = '以下开局由维护者整理，仅作可选打法示例，不是官方推荐，也不由能力指数推导。请按地图、对手和当前局势调整。';
const SUMMARY =
  '当前切片：帝王时代 · 黄金充足。基于 DE 188329 游戏数据自动派生，0–10 模型指数不是胜率或精确战力；可随时切换封建/城堡/帝王时代与后期缺金（无贸易线）对照。';
const POS_SUB = '以下为维护者主观经验参考，独立于上方基于 DE 188329 游戏数据派生的客观能力评估。';

function page(path: string, initialEvalData: CivEvaluationData | null = EVAL_DATA) {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(Compare, initialEvalData ? { initialEvalData } : {})));
}

function text(html: string) {
  return html.replace(/<[^>]+>/g, '');
}

describe('#941 / Issue 1563 文明对比信息层级与陆战 7 维客观评估', () => {
  it('资料与参考开局先于客观评估，完整口径默认收起且 7 维对照、雷达与底部主观位置清晰区隔', () => {
    expect(COMPARE_LEDE).toBe(PAGE_LEDE);
    const html = page('/compare?a=Franks&b=Britons');
    const body = text(html);
    expect(body).toContain(PAGE_LEDE);
    expect(html).toContain('data-testid="compare-rating-summary"');
    expect(body).toContain(SUMMARY);
    expect(html).not.toContain('data-testid="compare-rating-full"');
    expect(body).toContain('查看完整计算口径');
    expect(body).toContain('客观能力评估（陆战 7 维）');
    expect(body).toContain('DE 188329 数据派生');
    expect(body).not.toContain('主观评分参考');
    expect(body).not.toContain('规则待核');
    expect(html.indexOf('compare-toolbar')).toBeLessThan(html.indexOf('class="compare-section-nav"'));
    expect(html.indexOf('class="compare-section-nav"')).toBeLessThan(html.indexOf('id="compare-facts-title"'));
    expect(html).toContain('aria-label="本页分区"');
    expect(body).toContain('资料');
    expect(body).toContain('能力评估');
    expect(html.indexOf('id="compare-facts-title"')).toBeLessThan(html.indexOf('id="compare-openings-title"'));
    expect(html.indexOf('id="compare-openings-title"')).toBeLessThan(html.indexOf('id="compare-eval-title"'));
    expect(html.indexOf('data-testid="compare-rating-basis"')).toBeLessThan(html.indexOf('id="compare-scores-title"'));
    expect(html.indexOf('id="compare-scores-title"')).toBeLessThan(html.indexOf('陆战 <span class="num nw">7</span> 轴雷达'));
    expect(html.indexOf('id="crd"')).toBeLessThan(html.indexOf('id="compare-pos-title"'));
    const facts = html.match(/<section class="compare-facts"[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(facts.match(/<tr(?:\s|>)/g) ?? []).toHaveLength(5);
    expect(body).toContain(FACT_NOTE);
    expect(body).toContain(OPENINGS_TITLE);
    expect(body).toContain(OPENINGS_NOTE);
    expect(body).toContain('文明 A · 法兰克');
    expect(body).toContain('文明 B · 不列颠');
    expect(body).toContain('团战位置适配（主观参考）');
    expect(body).toContain('维护者主观参考');
    expect(body).toContain(POS_SUB);
    for (const axis of LAND_AXES) expect(html).toContain(`data-axis="${axis.key}"`);
    expect(html).not.toContain('>海军<');
    expect(html).toContain('href="/team-bonuses?');
    expect(html).toContain(encodeTeamBonuses(updateTeamRoster(defaultTeamBonusConfig(), ['Franks', 'Britons'])).replace(/&/g, '&amp;'));
    expect(body).not.toContain('赢家');
    expect(body).not.toContain('总分');
  });

  it('未预加载 initialEvalData 时首屏渲染不阻塞的懒加载骨架，上方资料和下方位置立即可见', () => {
    const html = page('/compare?a=Franks&b=Britons', null);
    const body = text(html);
    expect(html).toContain('data-testid="compare-eval-loading"');
    expect(body).toContain('正在加载「帝王时代 · 黄金充足」切片数据…');
    expect(body).toContain('切片数据按需加载中，上方参考开局、切换控件与下方团战位置均保持可用');
    expect(body).toContain('资料对照');
    expect(body).toContain('参考开局（打法示例）');
    expect(body).toContain('团战位置适配（主观参考）');
  });

  it('CompareRubric 渲染 4 张规则卡与 DE 188329 基线注记', () => {
    const html = renderToStaticMarkup(createElement(CompareRubric, { rubric: EVAL_DATA.rubric, civCount: EVAL_DATA.meta.civCount }));
    const body = text(html);
    expect(body).toContain('完整计算口径');
    expect(body).toContain('数据基线：DE 188329（2026-10-28）· 全站 56 国同源标定');
    for (const card of EVAL_DATA.rubric.cards) {
      expect(body).toContain(card.title);
      expect(body).toContain(card.body);
    }
    expect(html).not.toMatch(/<h1(?:\s|>)/);
  });

  it('同文明不加高亮，非法和缺侧沿用原提示，团队链接跟当前双方', () => {
    expect(page('/compare?a=Franks&b=Franks')).not.toContain('compare-higher');
    expect(text(page('/compare?a=Nope&b=Britons'))).toContain('链接中的文明无效，已整组回退为默认对比。');
    expect(text(page('/compare?a=Britons'))).toContain('链接缺少对手文明，已自动选择「亚美尼亚」，请按实际补选。');
    expect(page('/compare?a=Japanese&b=Mongols')).toContain('players=Japanese%2CMongols');
  });

  it('Issue 1471 / Issue 1563 主标题渲染唯一 h1「文明对比」，.lhead 不含 h2 且后续分区层级清晰', () => {
    for (const path of ['/compare', '/compare?a=Franks&b=Britons', '/compare?a=Nope&b=Britons', '/compare?a=Britons', '/compare?a=Franks&b=Franks']) {
      const html = page(path);
      expect(html.match(/<h1(?:\s|>)/g) ?? [], path).toHaveLength(1);
      expect(html, path).toContain('<div class="lhead"><h1>文明对比</h1>');
      const lhead = html.match(/<div class="lhead">[\s\S]*?<\/div>/)?.[0] ?? '';
      expect(lhead, path).not.toMatch(/<h2(?:\s|>)/);
      expect(html, path).toContain('<h2 id="compare-facts-title" tabindex="-1">资料对照</h2>');
      expect(html, path).toContain('<h2 class="compare-section-title" id="compare-openings-title">参考开局（打法示例）</h2>');
      expect(html, path).toContain(
        '<h2 id="compare-eval-title" class="compare-section-title" tabindex="-1">客观能力评估（陆战 <span class="num nw">7</span> 维）</h2>',
      );
      expect(html, path).toContain('<h2 id="compare-pos-title">团战位置适配（主观参考）</h2>');
    }
  });
});
