import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { canStepQuantity, stepQuantity, type QtyStepBounds } from '../../src/domain/qtyStepper';

const stylesheetPath = 'src/features/production/productionQtyStepper.css';
const stylesheet = readFileSync(stylesheetPath, 'utf8');

describe('production quantity stepper scoped stylesheet contract', () => {
  it('parses as valid CSS and keeps every selector inside the two production page scopes', () => {
    const root = postcss.parse(stylesheet, { from: stylesheetPath });
    const selectors: string[] = [];
    root.walkRules((rule) => {
      selectors.push(...rule.selectors.map((selector) => selector.trim()));
    });
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector.startsWith('section.production-page'), selector).toBe(true);
      expect(selector.includes('production-page') || selector.includes('army-supply-page'), selector).toBe(true);
    }
    expect(stylesheet).not.toContain('.train-total-page');
    expect(
      selectors.some((selector) => selector.startsWith('.qty-stepper')),
      '不得出现裸数量步进器选择器',
    ).toBe(false);
  });

  it('locks the geometric contract without hard-coded colors or global control rewrites', () => {
    for (const required of [
      'column-gap: 2px',
      'min-width: 141px',
      'min-height: 47px',
      'overflow: visible',
      'flex: 0 0 45px',
      'width: 45px',
      'min-width: 45px',
      'min-height: 45px',
      'padding-inline: 0',
      'input.qty-stepper-input {\n  position: relative;\n  z-index: 1;',
      'left: 46px',
      'right: 45px',
      'z-index: 2',
      'container-type: inline-size',
      '@container (width < 328px)',
      'grid-template-columns: minmax(0, 1fr)',
      'outline-offset: -3px',
    ])
      expect(stylesheet, required).toContain(required);
    expect(stylesheet).not.toMatch(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])/);
    expect(stylesheet).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/i);
    expect(stylesheet).not.toContain('pointerdown');
    expect(stylesheet).not.toContain('TrainTotal');
  });

  it('is imported only by the two page entries and replaces the old demand-row width patch', () => {
    expect(readFileSync('src/features/production/Production.tsx', 'utf8')).toContain("import './productionQtyStepper.css';");
    expect(readFileSync('src/features/production/ArmySupply.tsx', 'utf8')).toContain("import './productionQtyStepper.css';");
    expect(readFileSync('src/features/production/production-d2.css', 'utf8')).not.toContain('.production-row .qty-stepper > .qty-stepper-btn');
    expect(readFileSync('src/features/production/TrainTotal.tsx', 'utf8')).not.toContain('productionQtyStepper');
    expect(readFileSync('src/features/production/trainTotal.css', 'utf8')).toContain('column-gap: 2px');
  });
});

describe('quantity stepping recovery matrix for production bounds', () => {
  const cases: [string, QtyStepBounds][] = [
    ['需求行建筑数', { min: 0, max: 100 }],
    ['圣物数量', { min: 0, max: 20 }],
    ['捕鱼船数量', { min: 0, max: 100 }],
    ['大商站座数', { min: 0, max: 10 }],
    ['绵羊类数量', { min: 0, max: 30 }],
    ['牛类数量', { min: 0, max: 30 }],
    ['合资格陆军存量', { min: 0, max: 200 }],
  ];

  it.each(cases)('%s keeps empty, invalid, fractional and out-of-range recovery deterministic', (_label, bounds) => {
    expect(stepQuantity('', -1, bounds)).toBe('0');
    expect(stepQuantity('', 1, bounds)).toBe('1');
    expect(stepQuantity('abc', -1, bounds)).toBe('0');
    expect(stepQuantity('abc', 1, bounds)).toBe('1');
    expect(stepQuantity('1.5', -1, bounds)).toBe('1');
    expect(stepQuantity('1.5', 1, bounds)).toBe('2');
    expect(stepQuantity('-1', -1, bounds)).toBe('0');
    expect(stepQuantity('-1', 1, bounds)).toBe('0');
    expect(stepQuantity(String(bounds.max + 1), -1, bounds)).toBe(String(bounds.max));
    expect(stepQuantity(String(bounds.max + 1), 1, bounds)).toBe(String(bounds.max));
  });

  it.each(cases)('%s keeps endpoint disabled directions and reverse recovery intact', (_label, bounds) => {
    expect(canStepQuantity(String(bounds.min), -1, bounds)).toBe(false);
    expect(canStepQuantity(String(bounds.min), 1, bounds)).toBe(bounds.min < bounds.max);
    expect(canStepQuantity(String(bounds.max), -1, bounds)).toBe(bounds.min < bounds.max);
    expect(canStepQuantity(String(bounds.max), 1, bounds)).toBe(false);
    expect(canStepQuantity('', -1, bounds)).toBe(false);
    expect(canStepQuantity('', 1, bounds)).toBe(true);
    expect(stepQuantity('4', -1, bounds)).toBe('3');
    expect(stepQuantity('4', 1, bounds)).toBe(bounds.max >= 5 ? '5' : String(bounds.max));
  });
});
