import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { civs } from '../../src/data';
import { CivPicker, civMatches, enterTarget, type CivPickerCloseReason } from '../../src/shared/ui/CivPicker';

/** #73：Enter 只能选中匹配当前输入的文明，或什么都不选 */
const all = [{ en: '' }, ...civs.map((c) => ({ en: c.en, c }))];
const filtered = (q: string) => civs.filter((c) => civMatches(c, q.trim().toLowerCase())).map((c) => ({ en: c.en, c }));

describe('#73 enterTarget', () => {
  it('过滤未完成（列表仍是全部）时，按输入框文字取第一个匹配', () => {
    const act = all.findIndex((o) => o.en === 'Britons');
    expect(enterTarget('法兰克', '', all, act, civs, true)).toBe('Franks');
    expect(enterTarget('法兰克', '', all, 0, civs, true)).toBe('Franks');
  });
  it('高亮项不匹配当前输入时绝不选它', () => {
    const act = all.findIndex((o) => o.en === 'Aztecs');
    expect(enterTarget('法兰克', '', all, act, civs, true)).not.toBe('Aztecs');
  });
  it('没有匹配时什么都不选', () => {
    expect(enterTarget('zzzz', '', all, 3, civs, true)).toBeUndefined();
    expect(enterTarget('zzzz', 'zzzz', [], 0, civs, true)).toBeUndefined();
  });
  it('列表已按当前输入过滤：取高亮项（方向键行为不变）', () => {
    const f = filtered('an');
    expect(f.length).toBeGreaterThan(1);
    expect(enterTarget('an', 'an', f, 1, civs, true)).toBe(f[1]!.en);
  });
  it('空输入：高亮「无」选项照常选「无」', () => {
    expect(enterTarget('', '', all, 0, civs, true)).toBe('');
  });
});

function mountCivPicker(props: {
  restoreFocusOnSelect?: boolean;
  none?: string;
  onChange?: (en: string) => void;
  onClose?: (reason: CivPickerCloseReason) => void;
}) {
  const events: string[] = [];
  let btnFocusCalls = 0;
  let inputFocusCalls = 0;
  const docListeners = new Map<string, Set<(e: unknown) => void>>();
  const triggerNode = {
    contains: (node: unknown) => node === triggerNode,
    focus: () => {
      btnFocusCalls += 1;
      events.push('focus');
    },
  };
  const inputNode = {
    value: '',
    focus: () => {
      inputFocusCalls += 1;
    },
  };
  const maskNode = {
    contains: (node: unknown) => node === maskNode,
  };
  const panelNode = {
    contains: (node: unknown) => node === panelNode || node === inputNode,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const docMock = {
    activeElement: inputNode as unknown,
    addEventListener: vi.fn((type: string, fn: (e: unknown) => void) => {
      const set = docListeners.get(type) ?? new Set();
      set.add(fn);
      docListeners.set(type, set);
    }),
    removeEventListener: vi.fn((type: string, fn: (e: unknown) => void) => {
      docListeners.get(type)?.delete(fn);
    }),
  };
  vi.stubGlobal('document', docMock);
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(CivPicker, {
        id: 'test-civ',
        label: '测试文明',
        value: '',
        none: props.none,
        emptyText: props.none ? undefined : '跳到文明…',
        restoreFocusOnSelect: props.restoreFocusOnSelect,
        onChange: props.onChange ?? (() => {}),
        onClose: props.onClose
          ? (reason) => {
              events.push(`close:${reason}`);
              props.onClose?.(reason);
            }
          : undefined,
      }),
      {
        createNodeMock(element) {
          if (element.type === 'button' && element.props.id === 'test-civ') return triggerNode;
          if (element.type === 'input' && element.props.className === 'cp-q') return inputNode;
          if (element.type === 'div' && element.props.className === 'cp-mask') return maskNode;
          if (element.type === 'div' && element.props.className === 'cp-panel') return panelNode;
          return null;
        },
      },
    );
  });
  return {
    renderer,
    inputNode,
    maskNode,
    docMock,
    events,
    dispatchDoc: (type: string, event: unknown) => {
      for (const fn of [...(docListeners.get(type) ?? [])]) fn(event);
    },
    getBtnFocusCalls: () => btnFocusCalls,
    getInputFocusCalls: () => inputFocusCalls,
    resetFocusCalls: () => {
      btnFocusCalls = 0;
      inputFocusCalls = 0;
      events.length = 0;
    },
  };
}

describe('CivPicker restoreFocusOnSelect 焦点契约', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('默认 restoreFocusOnSelect=true：选中文明后回调并回焦触发按钮', () => {
    const picked: string[] = [];
    const h = mountCivPicker({ onChange: (en) => picked.push(en) });
    const trigger = () => h.renderer.root.findByProps({ id: 'test-civ', className: 'cp-trigger' });
    act(() => {
      trigger().props.onClick();
    });
    expect(h.renderer.root.findAllByProps({ className: 'cp-panel' })).toHaveLength(1);
    act(() => {
      h.renderer.root.findByProps({ 'data-civ': 'Franks' }).props.onClick();
    });
    expect(picked).toEqual(['Franks']);
    expect(h.renderer.root.findAllByProps({ className: 'cp-panel' })).toHaveLength(0);
    expect(h.getBtnFocusCalls()).toBe(1);
  });

  it('restoreFocusOnSelect=false：点击选项与 Enter 选中均不抢回触发器焦点', () => {
    const picked: string[] = [];
    const h = mountCivPicker({ restoreFocusOnSelect: false, onChange: (en) => picked.push(en) });
    const trigger = () => h.renderer.root.findByProps({ id: 'test-civ', className: 'cp-trigger' });

    act(() => {
      trigger().props.onClick();
    });
    act(() => {
      h.renderer.root.findByProps({ 'data-civ': 'Khmer' }).props.onClick();
    });
    expect(picked).toEqual(['Khmer']);
    expect(h.renderer.root.findAllByProps({ className: 'cp-panel' })).toHaveLength(0);
    expect(h.getBtnFocusCalls()).toBe(0);

    act(() => {
      trigger().props.onClick();
    });
    h.inputNode.value = 'Franks';
    act(() => {
      h.renderer.root.findByProps({ className: 'cp-panel' }).props.onKeyDown({
        key: 'Enter',
        target: null,
        preventDefault: () => {},
      });
    });
    expect(picked).toEqual(['Khmer', 'Franks']);
    expect(h.renderer.root.findAllByProps({ className: 'cp-panel' })).toHaveLength(0);
    expect(h.getBtnFocusCalls()).toBe(0);
  });

  it('restoreFocusOnSelect=false：Esc、遮罩、关闭按钮与再点触发器取消时仍回焦触发器', () => {
    const picked: string[] = [];
    const h = mountCivPicker({ restoreFocusOnSelect: false, onChange: (en) => picked.push(en) });
    const trigger = () => h.renderer.root.findByProps({ id: 'test-civ', className: 'cp-trigger' });

    // 1. Esc
    act(() => {
      trigger().props.onClick();
    });
    act(() => {
      h.renderer.root.findByProps({ className: 'cp-panel' }).props.onKeyDown({
        key: 'Escape',
        preventDefault: () => {},
      });
    });
    expect(h.getBtnFocusCalls()).toBe(1);

    // 2. 遮罩 onMouseDown
    act(() => {
      trigger().props.onClick();
    });
    act(() => {
      h.renderer.root.findByProps({ className: 'cp-mask' }).props.onMouseDown({ preventDefault: () => {} });
    });
    expect(h.getBtnFocusCalls()).toBe(2);

    // 3. 关闭按钮 .cp-x
    act(() => {
      trigger().props.onClick();
    });
    act(() => {
      h.renderer.root.findByProps({ className: 'cp-x' }).props.onClick();
    });
    expect(h.getBtnFocusCalls()).toBe(3);

    // 4. 再次点击触发器关闭
    act(() => {
      trigger().props.onClick();
    });
    act(() => {
      trigger().props.onClick();
    });
    expect(h.getBtnFocusCalls()).toBe(4);
    expect(picked).toEqual([]);
  });
});

describe('CivPicker onClose 四类关闭回调契约', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('不传 onClose 时点击与取消行为完全不变', () => {
    const picked: string[] = [];
    const h = mountCivPicker({ none: '不指定', onChange: (en) => picked.push(en) });
    const trigger = () => h.renderer.root.findByProps({ id: 'test-civ', className: 'cp-trigger' });
    act(() => trigger().props.onClick());
    act(() => h.renderer.root.findByProps({ 'data-civ': '__none' }).props.onClick());
    expect(picked).toEqual(['']);
    expect(h.getBtnFocusCalls()).toBe(1);
    act(() => trigger().props.onClick());
    act(() => h.dispatchDoc('mousedown', { target: {} }));
    expect(h.renderer.root.findAllByProps({ className: 'cp-panel' })).toHaveLength(0);
    expect(h.getBtnFocusCalls()).toBe(1);
  });

  it('select / clear / cancel / outside 四类关闭各回调一次且在默认回焦之后执行', () => {
    const reasons: CivPickerCloseReason[] = [];
    const h = mountCivPicker({ none: '不指定', onClose: (reason) => reasons.push(reason) });
    const trigger = () => h.renderer.root.findByProps({ id: 'test-civ', className: 'cp-trigger' });

    // select：点击文明选项
    act(() => trigger().props.onClick());
    act(() => h.renderer.root.findByProps({ 'data-civ': 'Franks' }).props.onClick());
    expect(reasons).toEqual(['select']);
    expect(h.events).toEqual(['focus', 'close:select']);

    // clear：点击「不指定」
    h.resetFocusCalls();
    act(() => trigger().props.onClick());
    act(() => h.renderer.root.findByProps({ 'data-civ': '__none' }).props.onClick());
    expect(reasons).toEqual(['select', 'clear']);
    expect(h.events).toEqual(['focus', 'close:clear']);

    // cancel 1：弹层内 Esc（即使随后冒泡到 document 也不重复触发）
    h.resetFocusCalls();
    act(() => trigger().props.onClick());
    act(() => {
      h.renderer.root.findByProps({ className: 'cp-panel' }).props.onKeyDown({ key: 'Escape', preventDefault: () => {} });
      h.docMock.activeElement = null;
      h.dispatchDoc('keydown', { key: 'Escape' });
    });
    expect(reasons.at(-1)).toBe('cancel');
    expect(h.events).toEqual(['focus', 'close:cancel']);

    // cancel 2：焦点在弹层外按 Esc
    h.resetFocusCalls();
    act(() => trigger().props.onClick());
    h.docMock.activeElement = null;
    act(() => h.dispatchDoc('keydown', { key: 'Escape' }));
    expect(h.events).toEqual(['focus', 'close:cancel']);

    // cancel 3：关闭按钮 .cp-x
    h.resetFocusCalls();
    act(() => trigger().props.onClick());
    act(() => h.renderer.root.findByProps({ className: 'cp-x' }).props.onClick());
    expect(h.events).toEqual(['focus', 'close:cancel']);

    // cancel 4：点遮罩且原生 mousedown 冒泡到 document 时仅回调一次 cancel，不误报 outside
    h.resetFocusCalls();
    act(() => trigger().props.onClick());
    act(() => {
      h.renderer.root.findByProps({ className: 'cp-mask' }).props.onMouseDown({ preventDefault: () => {} });
      h.dispatchDoc('mousedown', { target: h.maskNode });
    });
    expect(h.events).toEqual(['focus', 'close:cancel']);

    // cancel 5：再次点击触发器
    h.resetFocusCalls();
    act(() => trigger().props.onClick());
    act(() => trigger().props.onClick());
    expect(h.events).toEqual(['focus', 'close:cancel']);

    // outside：document 外部 mousedown，不回焦触发器，回调一次 outside
    h.resetFocusCalls();
    act(() => trigger().props.onClick());
    act(() => h.dispatchDoc('mousedown', { target: { outside: true } }));
    expect(h.renderer.root.findAllByProps({ className: 'cp-panel' })).toHaveLength(0);
    expect(h.getBtnFocusCalls()).toBe(0);
    expect(h.events).toEqual(['close:outside']);
    expect(reasons).toEqual(['select', 'clear', 'cancel', 'cancel', 'cancel', 'cancel', 'cancel', 'outside']);
  });
});
