/**
 * 科技体检行组件辅助函数与分支渲染单测（issue 2694）。
 * 验证首项补兵提醒定位、兜底逻辑、不适用单行去重及边界分支守恒。
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { resolveAuditOpponent, runSimTechAudit, type AuditTechRow } from '../../src/domain/simTechAudit';
import { resolveSimWorkbenchState, type SimCatalogInput, type SimReadyState } from '../../src/domain/simWorkbench';
import {
  BUDGET_NOTICE_ID,
  hasBudgetEquiv,
  hasExtra2dLink,
  SimTechAuditRow,
  type AuditRowMatchup,
} from '../../src/features/simulator/components/SimTechAuditRow';
import { SIM_CTX as ctx } from './helpers/coreContext';

const catalog: SimCatalogInput = { units: CORE.units, unitById: CORE.unitById, techById: CORE.techById, fam: CORE.fam };

function getAudit(search: string, oppRaw: string, requestedN = 20) {
  const state = resolveSimWorkbenchState(search, null, catalog, ctx);
  expect(state.mode).toBe('ready');
  const opp = resolveAuditOpponent(ctx, CORE.unitById, CORE.techById, oppRaw);
  expect(opp.status).toBe('ready');
  if (state.mode !== 'ready' || opp.status !== 'ready') throw new Error('unexpected state');
  return runSimTechAudit({
    ctx,
    unitById: CORE.unitById,
    techById: CORE.techById,
    buildingById: CORE.buildingById,
    state: state as SimReadyState,
    opponent: opp,
    requestedN,
  });
}

function renderRow(row: AuditTechRow, matchup: AuditRowMatchup, opts?: { nInvalid?: boolean; showBudgetNotice?: boolean }) {
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(SimTechAuditRow, {
        row,
        matchup,
        myRanged: false,
        oppRanged: false,
        nInvalid: opts?.nInvalid,
        showBudgetNotice: opts?.showBudgetNotice,
        budgetNoticeId: BUDGET_NOTICE_ID,
      }),
    ),
  );
}

describe('SimTechAuditRow (issue 2694)', () => {
  it('detects extra 2D links, fallback equiv rows, and links aria-describedby on first extra action', () => {
    const franks = getAudit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '569.Franks.4.f');
    const r75 = franks.directRows.find((r) => r.tech.id === 75)!;
    const matchup: AuditRowMatchup = {
      myCivZh: '不列颠',
      myUnitZh: '长戟兵',
      oppCivZh: '法兰克',
      oppUnitZh: '游侠',
      oppHp: Math.round(franks.opp.stats.hp * 10) / 10,
    };

    expect(hasExtra2dLink(r75, false)).toBe(true);
    expect(hasExtra2dLink(r75, true)).toBe(false);
    expect(hasBudgetEquiv(r75, false)).toBe(true);
    expect(hasBudgetEquiv(r75, true)).toBe(false);

    const html = renderRow(r75, matchup, { showBudgetNotice: true });
    expect(html).toContain(`id="${BUDGET_NOTICE_ID}"`);
    expect(html).toContain(`aria-describedby="${BUDGET_NOTICE_ID}"`);
    expect(html).toContain('补兵按总资源等值折算，');
    expect(html).toContain('不列颠长戟兵');
    expect(html).toContain('法兰克游侠');
    expect(html).toContain('192 血');
    expect(html).toContain('20 / 28 名');
    expect(html).toContain('13 名');

    const htmlNoNotice = renderRow(r75, matchup, { showBudgetNotice: false });
    expect(htmlNoNotice).not.toContain(`id="${BUDGET_NOTICE_ID}"`);
    expect(htmlNoNotice).not.toContain('aria-describedby=');

    // Fallback when N=120 caps all rows: no extra link, but still has equiv reading
    const capped = getAudit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '569.Franks.4.f', 120);
    const r75Cap = capped.directRows.find((r) => r.tech.id === 75)!;
    expect(hasExtra2dLink(r75Cap, false)).toBe(false);
    expect(hasBudgetEquiv(r75Cap, false)).toBe(true);
    const capHtml = renderRow(r75Cap, matchup, { showBudgetNotice: true });
    expect(capHtml).toContain(`id="${BUDGET_NOTICE_ID}"`);
    expect(capHtml).toContain('我方已达上限，无法再补兵。');
  });

  it('deduplicates out-of-scope cards while preserving non-target details and full special cards', () => {
    const franks = getAudit('?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '569.Franks.4.f');
    const matchup: AuditRowMatchup = { myCivZh: '不列颠', myUnitZh: '长戟兵', oppCivZh: '法兰克', oppUnitZh: '游侠', oppHp: 192 };

    for (const tid of [3, 461]) {
      const row = franks.directRows.find((r) => r.tech.id === tid)!;
      const html = renderRow(row, matchup);
      expect(html).toContain('data-out-of-scope="true"');
      expect((html.match(/不适用/g) ?? []).length).toBe(1);
      expect(html).toContain('作用于城堡相关单位或建筑，不生成 PK 链接。');
      expect(html).toContain('实付 <span class="num nw">1200</span>');
    }

    // Wrong production building keeps building names
    const britTreb = getAudit('?u=280&civ=Britons&age=4&techs=', '569.Franks.4.f');
    const r315Wrong = britTreb.directRows.find((r) => r.tech.id === 315)!;
    const wrongHtml = renderRow(r315Wrong, { myCivZh: '不列颠', myUnitZh: britTreb.myUnit.zh, oppCivZh: '法兰克', oppUnitZh: '游侠', oppHp: 192 });
    expect(wrongHtml).toContain('不适用于当前单位的生产建筑');
    expect(wrongHtml).toContain('不生成 PK 链接。');

    // Zero food cost keeps badge and reason
    const gurjaras = getAudit('?u=4&civ=Gurjaras&age=3&techs=', '569.Franks.4.f');
    const r835 = gurjaras.directRows.find((r) => r.tech.id === 835)!;
    const zeroFoodHtml = renderRow(r835, { myCivZh: '瞿折罗', myUnitZh: gurjaras.myUnit.zh, oppCivZh: '法兰克', oppUnitZh: '游侠', oppHp: 192 });
    expect(zeroFoodHtml).toContain('无食物费可减');
    expect(zeroFoodHtml).toContain('不生成 PK 链接。');

    // Ballistics stays full card
    const arb = getAudit('?u=492&civ=Britons&age=4&techs=', '569.Franks.4.f');
    const r93 = arb.directRows.find((r) => r.tech.id === 93)!;
    const balHtml = renderRow(r93, { myCivZh: '不列颠', myUnitZh: '劲弩手', oppCivZh: '法兰克', oppUnitZh: '游侠', oppHp: 192 });
    expect(balHtml).not.toContain('data-out-of-scope="true"');
    expect(balHtml).toContain('弹道学提前量不计入静态单挑');

    // Khmer Double Crossbow vs Shu Arbalester keeps upgrade badge & 1v1 link; Varangians 1474 shows pure charge label
    const khmerVsShu = getAudit('?u=542&civ=Khmer&age=4&techs=', '492.Shu.4.f');
    const r623 = khmerVsShu.directRows.find((r) => r.tech.id === 623)!;
    const khmerHtml = renderRow(r623, { myCivZh: '高棉', myUnitZh: '重型弩炮', oppCivZh: '蜀', oppUnitZh: '劲弩手', oppHp: khmerVsShu.opp.stats.hp });
    expect(khmerHtml).toContain('另含群战穿透，未计入静态单挑');
    expect(khmerHtml).toContain('1v1 升级对比');
    const vg = getAudit('?u=2704&civ=Varangians&age=4&techs=', '569.Franks.4.f');
    const vgHtml = renderRow(vg.directRows.find((r) => r.tech.id === 1474)!, { myCivZh: '瓦兰吉', myUnitZh: vg.myUnit.zh, oppCivZh: '法兰克', oppUnitZh: '游侠', oppHp: 192 });
    expect(vgHtml).toContain('充能攻击');
    expect(vgHtml).not.toContain('额外弹矢');
    expect(vgHtml).not.toContain('特殊触发事件');
  });
});
