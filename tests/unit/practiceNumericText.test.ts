import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { PracticeNumericText } from '../../src/features/builds/custom/PracticeNumericText';

function renderParts(text: string): readonly { readonly text: string; readonly className: string }[] {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(PracticeNumericText, { text }));
  });
  const parts = renderer.root.findAllByType('span').map((node) => ({
    text: node.children.join(''),
    className: (node.props.className as string | undefined) ?? '',
  }));
  act(() => renderer.unmount());
  return parts;
}

describe('PracticeNumericText numeric token ownership', () => {
  it('keeps numeric-leading text on the original split parity', () => {
    expect(renderParts('2 项扣费 10:01.1 · 点封建 10:26.1')).toEqual([
      { text: '2 项', className: 'num nw' },
      { text: '扣费 ', className: '' },
      { text: '10:01.1', className: 'num nw' },
      { text: ' · 点封建 ', className: '' },
      { text: '10:26.1', className: 'num nw' },
    ]);
  });

  it('keeps middle and trailing numeric tokens numeric without marking Chinese prose', () => {
    expect(renderParts('每块用木材 60。')).toEqual([
      { text: '每块用木材 ', className: '' },
      { text: '60', className: 'num nw' },
      { text: '。', className: '' },
    ]);
    expect(renderParts('从伐木转去种田，调配 1 人。')).toEqual([
      { text: '从伐木转去种田，调配 ', className: '' },
      { text: '1 人', className: 'num nw' },
      { text: '。', className: '' },
    ]);
  });
});
