import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgePicker, buildAgeOptions, type AgePickerProps } from '../../src/shared/ui/AgePicker';

vi.mock('react-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-dom')>();
  return {
    ...actual,
    createPortal: (node: unknown) => node,
  };
});

const ROOT = path.resolve(import.meta.dirname, '../..');

function mountPopover(props: Partial<AgePickerProps> & { viewportWidth?: number; viewportHeight?: number } = {}) {
  const { viewportWidth = 1280, viewportHeight = 900, ...rest } = props;
  const docListeners = new Map<string, Set<(e: unknown) => void>>();
  const winListeners = new Map<string, Set<(e: unknown) => void>>();
  let triggerFocusCalls = 0;
  const listFocusArgs: unknown[] = [];

  const triggerNode = {
    contains: (node: unknown) => node === triggerNode,
    focus: () => {
      triggerFocusCalls += 1;
    },
    getBoundingClientRect: () => ({ left: 120, top: 200, bottom: 244, right: 336, width: 216, height: 44 }),
  };
  const listNode = {
    scrollTop: 0,
    focus: (opts?: unknown) => {
      listFocusArgs.push(opts);
    },
    querySelector: () => null,
    getBoundingClientRect: () => ({ left: 120, top: 250, bottom: 450, right: 360, width: 240, height: 200 }),
  };
  const panelNode = {
    contains: (node: unknown) => node === panelNode || node === listNode,
    querySelectorAll: () => [],
  };

  const docMock = {
    body: {},
    activeElement: listNode as unknown,
    addEventListener: vi.fn((type: string, fn: (e: unknown) => void) => {
      const set = docListeners.get(type) ?? new Set();
      set.add(fn);
      docListeners.set(type, set);
    }),
    removeEventListener: vi.fn((type: string, fn: (e: unknown) => void) => {
      docListeners.get(type)?.delete(fn);
    }),
  };
  const winMock = {
    innerWidth: viewportWidth,
    innerHeight: viewportHeight,
    addEventListener: vi.fn((type: string, fn: (e: unknown) => void) => {
      const set = winListeners.get(type) ?? new Set();
      set.add(fn);
      winListeners.set(type, set);
    }),
    removeEventListener: vi.fn((type: string, fn: (e: unknown) => void) => {
      winListeners.get(type)?.delete(fn);
    }),
  };

  vi.stubGlobal('document', docMock);
  vi.stubGlobal('window', winMock);

  const baseProps: AgePickerProps = {
    variant: 'popover',
    id: 'test-age',
    label: '测试时代',
    value: '3',
    options: buildAgeOptions(),
    onChange: () => {},
    ...rest,
  };

  const makeEl = (override?: Partial<AgePickerProps>) => createElement(AgePicker, { ...baseProps, ...override });

  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(makeEl(), {
      createNodeMock(element) {
        if (element.type === 'button' && element.props.id === (baseProps.id ?? 'test-age')) return triggerNode;
        if (element.type === 'div' && element.props.role === 'dialog') return panelNode;
        if (element.type === 'div' && element.props.role === 'listbox') return listNode;
        return null;
      },
    });
  });

  return {
    renderer,
    makeEl,
    triggerNode,
    panelNode,
    listNode,
    dispatchDoc: (type: string, event: unknown) => {
      for (const fn of [...(docListeners.get(type) ?? [])]) fn(event);
    },
    getTriggerFocusCalls: () => triggerFocusCalls,
    getListFocusArgs: () => listFocusArgs,
  };
}

describe('issue 1942 AgePicker 契约与交互', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('buildAgeOptions 支持默认四代、子集、倒序、短名与单选项禁用', () => {
    expect(buildAgeOptions().map((o) => [o.value, o.age, o.label, o.ariaLabel])).toEqual([
      ['1', 1, '黑暗时代', undefined],
      ['2', 2, '封建时代', undefined],
      ['3', 3, '城堡时代', undefined],
      ['4', 4, '帝王时代', undefined],
    ]);
    const rev = buildAgeOptions([4, 3, 2], { short: true });
    expect(rev.map((o) => [o.value, o.label])).toEqual([
      ['4', '帝王'],
      ['3', '城堡'],
      ['2', '封建'],
    ]);
    const dis = buildAgeOptions([1, 2, 3, 4], { isDisabled: (age) => age < 3, disabledNote: '未解锁' });
    expect(dis.map((o) => [o.value, Boolean(o.disabled), o.disabledNote])).toEqual([
      ['1', true, '未解锁'],
      ['2', true, '未解锁'],
      ['3', false, undefined],
      ['4', false, undefined],
    ]);
  });

  it('popover：同步 preventScroll 聚焦、桌面无遮罩、移动端有遮罩、键盘跳过禁用项、Esc 阻断冒泡与外部点击不抢焦', () => {
    const changes: string[] = [];
    const options = buildAgeOptions([1, 2, 3, 4], { isDisabled: (age) => age < 3 });
    const h = mountPopover({ value: '3', options, onChange: (v) => changes.push(v) });
    const trigger = () => h.renderer.root.findByProps({ id: 'test-age', className: 'cp-trigger agep-trigger' });

    expect(trigger().props['aria-haspopup']).toBe('listbox');
    expect(trigger().props['aria-expanded']).toBe(false);
    expect(trigger().props['aria-label']).toBe('测试时代：城堡时代');
    expect(trigger().props['data-value']).toBe('3');

    // 打开：同步聚焦 listbox 且传 preventScroll: true；桌面端不渲染 .agep-mask
    act(() => {
      trigger().props.onClick();
    });
    expect(h.getListFocusArgs()).toEqual([{ preventScroll: true }]);
    expect(h.renderer.root.findAllByProps({ className: 'cp-mask agep-mask' })).toHaveLength(0);
    const panel = () => h.renderer.root.findByProps({ role: 'dialog' });
    const list = () => h.renderer.root.findByProps({ role: 'listbox' });

    // 点击禁用项无反应
    act(() => {
      h.renderer.root.findByProps({ 'data-option-value': '1' }).props.onClick();
    });
    expect(changes).toEqual([]);
    expect(h.renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(1);

    // Home / ArrowUp 跳过禁用项 1/2，停在 3；ArrowDown 移至 4 但不提交
    act(() => {
      panel().props.onKeyDown({ key: 'Home', preventDefault: vi.fn(), stopPropagation: vi.fn(), target: {} });
    });
    expect(list().props['aria-activedescendant']).toMatch(/-2$/);
    act(() => {
      panel().props.onKeyDown({ key: 'ArrowDown', preventDefault: vi.fn(), stopPropagation: vi.fn(), target: {} });
    });
    expect(list().props['aria-activedescendant']).toMatch(/-3$/);
    expect(changes).toEqual([]);

    // Esc 调用 preventDefault + stopPropagation，保留原值并回焦触发器
    const prevent = vi.fn();
    const stop = vi.fn();
    act(() => {
      panel().props.onKeyDown({ key: 'Escape', preventDefault: prevent, stopPropagation: stop, target: {} });
    });
    expect(prevent).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(changes).toEqual([]);
    expect(h.renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);
    expect(h.getTriggerFocusCalls()).toBe(1);

    // 重新打开 → End → Enter 确认帝王时代并回焦
    act(() => {
      trigger().props.onKeyDown({ key: 'ArrowDown', preventDefault: vi.fn() });
    });
    act(() => {
      panel().props.onKeyDown({ key: 'End', preventDefault: vi.fn(), stopPropagation: vi.fn(), target: {} });
    });
    act(() => {
      panel().props.onKeyDown({ key: 'Enter', preventDefault: vi.fn(), stopPropagation: vi.fn(), target: {} });
    });
    expect(changes).toEqual(['4']);
    expect(h.getTriggerFocusCalls()).toBe(2);

    // 桌面外部点击关闭不抢焦
    act(() => {
      trigger().props.onClick();
    });
    act(() => {
      h.dispatchDoc('mousedown', { target: {} });
    });
    expect(h.renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);
    expect(h.getTriggerFocusCalls()).toBe(2);

    // 移动端渲染遮罩
    const mobile = mountPopover({ viewportWidth: 390, viewportHeight: 844 });
    act(() => {
      mobile.renderer.root.findByProps({ id: 'test-age', className: 'cp-trigger agep-trigger' }).props.onClick();
    });
    expect(mobile.renderer.root.findAllByProps({ className: 'cp-mask agep-mask' })).toHaveLength(1);
  });

  it('popover：外部转禁用立即收起、空选项无图标、无效旧值告警占位且首项聚焦、断图降级纯文字', () => {
    // 1. 外部转 disabled 自动收起
    const h = mountPopover({ value: '2', disabled: false });
    act(() => {
      h.renderer.root.findByProps({ id: 'test-age', className: 'cp-trigger agep-trigger' }).props.onClick();
    });
    expect(h.renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(1);
    act(() => {
      h.renderer.update(h.makeEl({ disabled: true }));
    });
    expect(h.renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);

    // 2. 空选项：中性虚线占位，零 <img>
    const empty = mountPopover({
      value: '',
      options: [{ value: '', label: '全部时代' }, ...buildAgeOptions()],
    });
    const emptyBtn = empty.renderer.root.findByProps({ id: 'test-age', className: 'cp-trigger agep-trigger' });
    expect(emptyBtn.findAllByType('img')).toHaveLength(0);
    expect(emptyBtn.findAllByProps({ className: 'cp-noico agep-noico' })).toHaveLength(1);

    // 3. 无效旧值：告警图标、aria-invalid、aria-describedby、展开高亮首项
    const bad = mountPopover({
      value: '9',
      invalid: true,
      invalidText: '无效时代：9',
      describedBy: 'mix-a-age-error',
    });
    const badBtn = bad.renderer.root.findByProps({ id: 'test-age', className: 'cp-trigger agep-trigger' });
    expect(badBtn.props['aria-invalid']).toBe(true);
    expect(badBtn.props['aria-describedby']).toBe('mix-a-age-error');
    expect(badBtn.findAllByType('img')).toHaveLength(0);
    expect(badBtn.findAllByProps({ className: 'agep-warn-ico' })).toHaveLength(1);
    act(() => {
      badBtn.props.onClick();
    });
    expect(bad.renderer.root.findByProps({ role: 'listbox' }).props['aria-activedescendant']).toMatch(/-0$/);

    // 4. 图标 onError 卸载破图并保留文字
    const broken = mountPopover({ value: '3' });
    const imgEl = broken.renderer.root.findByType('img');
    expect(imgEl.props.alt).toBe('');
    expect(imgEl.props['aria-hidden']).toBe('true');
    act(() => {
      imgEl.props.onError();
    });
    expect(broken.renderer.root.findAllByType('img')).toHaveLength(0);
    expect(broken.renderer.root.findByProps({ className: 'agep-trigger-text' }).children).toEqual(['城堡时代']);
  });

  it('inline：radiogroup 直子 radio、roving tabIndex、.is-on 非 .on、非时代首项无图且图标 alt=""', () => {
    const picked: string[] = [];
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        createElement(AgePicker, {
          variant: 'inline',
          inlineStyle: 'chips',
          label: '时代快捷筛选',
          value: '3',
          options: [{ value: '', label: '全部' }, ...buildAgeOptions([1, 2, 3, 4], { short: true })],
          onChange: (v) => picked.push(v),
        }),
      );
    });
    const group = renderer.root.findByProps({ role: 'radiogroup' });
    const directChildren = group.children;
    expect(directChildren).toHaveLength(5);
    const radios = renderer.root.findAllByProps({ role: 'radio' });
    expect(radios).toHaveLength(5);

    // 首项「全部」无 <img>
    expect(radios[0]!.findAllByType('img')).toHaveLength(0);
    // 其余 4 项带装饰性图标（alt="" + aria-hidden="true"）
    for (const r of radios.slice(1)) {
      const im = r.findByType('img');
      expect(im.props.alt).toBe('');
      expect(im.props['aria-hidden']).toBe('true');
    }
    // roving tabIndex & 激活类名 .is-on（绝不用 .on）
    expect(radios.map((r) => r.props.tabIndex)).toEqual([-1, -1, -1, 0, -1]);
    expect(radios[3]!.props['aria-checked']).toBe(true);
    expect(String(radios[3]!.props.className).split(/\s+/)).toContain('is-on');
    expect(String(radios[3]!.props.className).split(/\s+/)).not.toContain('on');

    act(() => {
      radios[2]!.props.onClick();
    });
    expect(picked).toEqual(['2']);
  });

  it('Node SSR renderToStaticMarkup（popover & inline）零异常、零 useLayoutEffect 告警', () => {
    const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const popHtml = renderToStaticMarkup(
        createElement(AgePicker, {
          variant: 'popover',
          id: 'ssr-age',
          label: '时代',
          value: '3',
          options: buildAgeOptions(),
          onChange: () => {},
        }),
      );
      const inlineHtml = renderToStaticMarkup(
        createElement(AgePicker, {
          variant: 'inline',
          label: '时代',
          value: '3',
          options: buildAgeOptions([2, 3, 4], { short: true }),
          onChange: () => {},
        }),
      );
      expect(popHtml).toContain('城堡时代');
      expect(inlineHtml).toContain('role="radiogroup"');
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

function walkTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsxFiles(full));
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function jsxAttrString(el: ts.JsxOpeningLikeElement, name: string): string {
  for (const prop of el.attributes.properties) {
    if (!ts.isJsxAttribute(prop) || prop.name.getText() !== name || !prop.initializer) continue;
    if (ts.isStringLiteral(prop.initializer)) return prop.initializer.text;
    if (ts.isJsxExpression(prop.initializer) && prop.initializer.expression) {
      return prop.initializer.expression.getText();
    }
  }
  return '';
}

describe('issue 1942 AST 静态防回流守卫', () => {
  it('已删除遗留零引用文件 GarrisonPreview.tsx', () => {
    expect(fs.existsSync(path.join(ROOT, 'src/features/buildings/components/GarrisonPreview.tsx'))).toBe(false);
  });

  it('全仓 src/**/*.tsx 零游戏时代原生 <select>', () => {
    const AGE_ID_RE = /^(?:ta|simage|duel-[ab]-age|mix-[ab]-age|reverse-counter-age|.*-age)$/;
    const AGE_OPTION_RE = /\b(?:AGE_ZH|AGE_SHORT_ZH)\b|黑暗时代|封建时代|城堡时代|帝王时代|全部时代/;
    const violations: string[] = [];

    for (const file of walkTsxFiles(path.join(ROOT, 'src'))) {
      const text = fs.readFileSync(file, 'utf8');
      if (!text.includes('<select')) continue;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText(sf) === 'select') {
          const idVal = jsxAttrString(node.openingElement, 'id');
          const ariaLabel = jsxAttrString(node.openingElement, 'aria-label');
          const bodyText = node.getText(sf);
          const hitId = AGE_ID_RE.test(idVal) || ariaLabel.includes('时代');
          const hitOption = AGE_OPTION_RE.test(bodyText);
          if (hitId || hitOption) {
            const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
            violations.push(`${path.relative(ROOT, file)}:${line} (id=${idVal || '-'}, aria=${ariaLabel || '-'})`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(violations).toEqual([]);
  });

  it('全站 32 个目标消费者文件全部接入 AgePicker（或看板 DashboardAgeSegmented 薄包装）', () => {
    const directAgePickerFiles = [
      'src/features/garrisonHealing/GarrisonHealing.tsx',
      'src/features/buildings/components/GeneralGarrisonPreview.tsx',
      'src/features/construction/Construction.tsx',
      'src/features/ecoPayoff/EcoPayoff.tsx',
      'src/features/production/ProductionRowCard.tsx',
      'src/features/production/TrainTotal.tsx',
      'src/features/production/ArmyCost.tsx',
      'src/features/duel/components/DuelSelection.tsx',
      'src/features/duel/components/MixedSideEditor.tsx',
      'src/features/simulator/components/SimConfigCard.tsx',
      'src/shared/ui/sim/SimPanel.tsx',
      'src/features/techs/components/TechList.tsx',
      'src/features/units/components/ReverseCounterDetails.tsx',
      'src/features/units/components/UnitList.tsx',
      'src/features/buildings/components/BuildingList.tsx',
      'src/features/units/components/UnitCoreAgeSlot.tsx',
      'src/features/units/components/UnitCivRank.tsx',
      'src/features/buildings/components/BuildingCostSidebarCard.tsx',
      'src/features/buildings/components/BuildingCivRank.tsx',
      'src/features/maps/components/MapPhysicalWorkbench.tsx',
      'src/features/compare/components/CompareEvalControls.tsx',
      'src/features/builds/custom/CustomBuildForm.tsx',
      'src/features/siege/SiegeAttackerPanel.tsx',
      'src/features/siege/SiegeTargetPanel.tsx',
      'src/features/siege/SiegeBudgetCompare.tsx',
    ];
    const dashboardWrappedFiles = [
      'src/features/dashboard/views/WindowsView.tsx',
      'src/features/dashboard/views/ScissorsSection.tsx',
      'src/features/dashboard/views/CeilingsRangeSection.tsx',
      'src/features/dashboard/views/CeilingsDominanceSection.tsx',
      'src/features/dashboard/views/CeilingsEarlySection.tsx',
      'src/features/dashboard/views/CombatBreakpointsSection.tsx',
      'src/features/dashboard/views/economy/EconomyUnitsSection.tsx',
    ];
    for (const rel of directAgePickerFiles) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(content, rel).toContain('<AgePicker');
    }
    const dashPrimitives = fs.readFileSync(path.join(ROOT, 'src/features/dashboard/components/DashboardPrimitives.tsx'), 'utf8');
    expect(dashPrimitives).toContain('<AgePicker');
    for (const rel of dashboardWrappedFiles) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(content, rel).toContain('<DashboardAgeSegmented');
    }
    expect(fs.readFileSync(path.join(ROOT, 'src/features/units/components/UnitCorePanel.tsx'), 'utf8')).toContain('<UnitCoreTechConfig');
    expect(fs.readFileSync(path.join(ROOT, 'src/features/units/components/UnitCoreTechConfig.tsx'), 'utf8')).toContain('<UnitCoreAgeSlot');
  });
});
