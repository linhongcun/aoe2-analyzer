import { expectAxeClean, test } from './fixtures';

const cases = [
  ['windows', '/dashboard', '#dash-age-windows .dash-mini-ranking li'],
  ['nogold', '/dashboard?tab=nogold', { desktop: '#dash-scissors tbody tr[data-en]', mobile: '#dash-scissors .dash-mobile-list li[data-en]' }],
  ['ceilings', '/dashboard?tab=ceilings', '#thresholds-range .ceil-range-row'],
  ['early', '/dashboard?tab=early', '#thresholds-early .ceil-early-card'],
  ['economy', '/dashboard?tab=economy', '#dash-econ-resources .econ-a1-card'],
  ['combat', '/dashboard?tab=combat', '#dash-combat-breakpoints .combat-card'],
] as const;

test.describe('Issue 2250 dashboard all-view axe audit', () => {
  for (const [name, hash, ready] of cases) {
    for (const width of [1280, 390] as const) {
      for (const theme of ['light', 'dark'] as const) {
        test(`${name} ${width} ${theme}`, async ({ page, openHash }) => {
          test.setTimeout(90_000);
          const readySelector = typeof ready === 'string' ? ready : width <= 720 ? ready.mobile : ready.desktop;
          await openHash(hash, { ready: readySelector, viewport: { width, height: 900 }, theme, waitFonts: true });
          await expectAxeClean(page, { include: '#dashboard', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `${name} ${width} ${theme}` });
        });
      }
    }
  }
});
