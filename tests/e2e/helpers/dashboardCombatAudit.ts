/**
 * 看板战斗断点 17/6 卡与「科技体检」跨页往返共享步骤（issue 2585）。
 */
import type { Locator, Page } from '@playwright/test';
import { expect } from './journey';

export async function summarizeCombatBreakpointLinks(bp: Locator) {
  return bp.locator('.combat-breakpoint-card').evaluateAll((cards) => {
    let beforePk = 0;
    let afterPk = 0;
    let fiveV5 = 0;
    let budget = 0;
    let audit = 0;
    let evidence = 0;
    const evidenceHrefs: string[] = [];
    for (const card of cards) {
      const links = Array.from(card.querySelectorAll<HTMLAnchorElement>('.combat-bp-actions a')).map((a) => ({
        text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
        href: a.getAttribute('href') ?? '',
      }));
      for (const l of links) {
        if (l.text === '变化前 PK' && l.href.startsWith('#/duel?') && l.href.includes('m=1')) beforePk++;
        else if (l.text === '变化后 PK' && l.href.startsWith('#/duel?') && l.href.includes('m=1')) afterPk++;
        else if (l.text === '5v5' && l.href.includes('m=n') && l.href.includes('na=5') && l.href.includes('nb=5')) fiveV5++;
        else if (l.text === '资源 1000' && l.href.includes('m=r') && l.href.includes('bud=1000')) budget++;
        else if (l.text === '科技体检' && l.href.startsWith('#/simulator?') && l.href.includes('opp=')) audit++;
      }
      for (const a of card.querySelectorAll<HTMLAnchorElement>('.combat-bp-control-note a.combat-bp-evidence-link')) {
        evidence++;
        evidenceHrefs.push(a.getAttribute('href') ?? '');
      }
    }
    return { beforePk, afterPk, fiveV5, budget, audit, evidence, total: beforePk + afterPk + fiveV5 + budget + audit + evidence, evidenceHrefs };
  });
}

export async function verifyCombatBreakpointAuditRoundTrip(page: Page, bp: Locator) {
  // Top CTA opens #/simulator focused on audit section inside viewport
  const cta = bp.getByRole('link', { name: '去科技模拟器体检任意对位' });
  await cta.click();
  await expect(page).toHaveURL(/#\/simulator$/);
  await expect(page.locator('#sim-tech-audit')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(250);
  const pos = await page.evaluate(() => {
    const h = document.getElementById('sim-tech-audit-heading');
    const header = document.querySelector('header.topbar');
    if (!h) return null;
    const r = h.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, vh: window.innerHeight, hb: header ? header.getBoundingClientRect().bottom : 0, scrollY: window.scrollY };
  });
  expect(pos).not.toBeNull();
  expect(pos!.scrollY).toBeGreaterThan(200);
  expect(pos!.top).toBeGreaterThanOrEqual(pos!.hb - 1);
  expect(pos!.bottom).toBeLessThanOrEqual(pos!.vh);
  await page.goBack();
  await expect(bp).toBeVisible({ timeout: 15_000 });
  await expect(cta).toBeFocused();

  // Imperial filter shows 6/17 including the 3 new 0-HTK trap cards
  await bp.getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(bp.locator('.combat-count')).toContainText('6 / 17');
  for (const id of [
    'halberdier-plate-mail-franks-paladin',
    'halberdier-blast-furnace-franks-paladin',
    'hand-cannoneer-ring-armor-champion',
  ]) {
    await expect(bp.locator(`[data-breakpoint-id="${id}"]`)).toBeVisible();
  }
  await bp.getByRole('radio', { name: '全部', exact: true }).click();
}
