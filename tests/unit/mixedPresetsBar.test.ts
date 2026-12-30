/**
 * issue 2696：MixedPresetsBar 纯函数与渲染契约单元测试（全 12 组预设守恒、原局归属 4 态、
 * aria-describedby 零悬空 ID、失败单错误节点位置、数字单位不断行与收起重置）。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { civByEn } from '../../src/data';
import {
  buildPresetDescribedBy,
  formatCurrentStateCopy,
  MixedPresetsBar,
  splitPresetSummary,
  tokenizeNumUnits,
  type MixedPresetCurrentState,
} from '../../src/features/duel/components/MixedPresetsBar';
import { MIXED_HIGHLIGHT_PRESETS, type MixedPresetUndoSnapshot } from '../../src/features/duel/logic/mixedPresets';

const OVERWRITE_COPY =
  '载入将替换当前 A、B 双方配置（含建筑、驻军与科技）与战场环境并立即推演，可撤销恢复。双方均为帝王时代满战斗科技，未列建筑即纯野战，未标散阵即标准阵。';

const renderBar = (override: Partial<Parameters<typeof MixedPresetsBar>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(MixedPresetsBar, {
      open: true,
      onToggleOpen: () => {},
      onLoadPreset: () => {},
      undoSnapshot: null,
      receiptError: null,
      onUndo: () => {},
      ...override,
    }),
  );

describe('issue 2696: MixedPresetsBar helpers and markup contracts', () => {
  it('splits all 12 preset summaries cleanly without losing any unit, building, garrison, relic or kite detail', () => {
    expect(MIXED_HIGHLIGHT_PRESETS).toHaveLength(12);
    for (const preset of MIXED_HIGHLIGHT_PRESETS) {
      const aZh = civByEn(preset.a.civ)?.zh ?? preset.a.civ;
      const bZh = civByEn(preset.b.civ)?.zh ?? preset.b.civ;
      const { a, b } = splitPresetSummary(preset.summary, aZh, bZh);
      expect(`${aZh} ${a} vs ${bZh} ${b}`, preset.id).toBe(preset.summary);
      expect(a.startsWith(`${aZh} `), `${preset.id} A prefix`).toBe(false);
      expect(b.startsWith(`${bZh} `), `${preset.id} B prefix`).toBe(false);
    }
  });

  it('groups numeric + unit/range/decimal phrases into .num.nw without swallowing surrounding verbs', () => {
    const tag12 = tokenizeNumUnits('平地开阔 · 1 教堂存 3 圣物（无箭塔）')
      .filter((t) => t.isNumUnit)
      .map((t) => t.text);
    expect(tag12).toEqual(['1 教堂', '3 圣物']);

    const tag2 = tokenizeNumUnits('平地开阔 · 13 射程双塔')
      .filter((t) => t.isNumUnit)
      .map((t) => t.text);
    expect(tag2).toEqual(['13 射程']);

    const tag7 = tokenizeNumUnits('窄口 4.0 格')
      .filter((t) => t.isNumUnit)
      .map((t) => t.text);
    expect(tag7).toEqual(['4.0 格']);

    const receipt12 = tokenizeNumUnits('野战 20 兵（另存 3 圣物）vs 25 兵')
      .filter((t) => t.isNumUnit)
      .map((t) => t.text);
    expect(receipt12).toEqual(['20 兵', '3 圣物', '25 兵']);

    const receipt5 = tokenizeNumUnits('野战 24 兵（另 2 座炮塔）vs 24 兵')
      .filter((t) => t.isNumUnit)
      .map((t) => t.text);
    expect(receipt5).toEqual(['24 兵', '2 座炮塔', '24 兵']);

    const note12 = tokenizeNumUnits('与趣味版（5 圣物＋斯万箭塔＋25 莫纳斯帕）配置不同，勿同名混淆。')
      .filter((t) => t.isNumUnit)
      .map((t) => t.text);
    expect(note12).toEqual(['5 圣物', '25 莫纳斯帕']);
  });

  it('formats all 4 current-state origin copies verbatim and prioritizes bPending', () => {
    expect(formatCurrentStateCopy(false, { kind: 'result', aCiv: 'Franks', bCiv: 'Japanese' })).toEqual({
      kind: 'result',
      lines: ['页面与底栏战果仍属原局', 'A 法兰克 vs B 日本'],
    });
    expect(formatCurrentStateCopy(true, { kind: 'result', aCiv: 'Malians', bCiv: 'Japanese' })).toEqual({
      kind: 'b-pending',
      lines: ['当前仅带入 A 方（马里），B 方待配置，尚无战果。'],
    });
    expect(formatCurrentStateCopy(false, { kind: 'stale' })).toEqual({
      kind: 'stale',
      lines: ['当前配置已修改，需重新计算，暂无有效战果。'],
    });
    expect(formatCurrentStateCopy(false, { kind: 'none' })).toEqual({
      kind: 'none',
      lines: ['当前配置暂无有效战果。'],
    });
  });

  it('builds aria-describedby strictly with present IDs in required order', () => {
    expect(buildPresetDescribedBy(false)).toBe('mix-presets-origin mix-presets-overwrite-note');
    expect(buildPresetDescribedBy(true)).toBe('mix-presets-origin mix-presets-overwrite-note mix-presets-bpending-note');
  });

  it('renders single load button, radiogroup semantics, verbatim notices and no dangling aria-describedby', () => {
    const cases: readonly { bPending: boolean; state: MixedPresetCurrentState; expectIds: readonly string[] }[] = [
      {
        bPending: false,
        state: { kind: 'result', aCiv: 'Franks', bCiv: 'Japanese' },
        expectIds: ['mix-presets-origin', 'mix-presets-overwrite-note'],
      },
      {
        bPending: true,
        state: { kind: 'b-pending', aCiv: 'Malians' },
        expectIds: ['mix-presets-origin', 'mix-presets-overwrite-note', 'mix-presets-bpending-note'],
      },
    ];
    for (const c of cases) {
      const html = renderBar({ bPending: c.bPending, currentState: c.state });
      expect(html).toContain('role="radiogroup"');
      expect((html.match(/role="radio"/g) ?? []).length).toBe(12);
      expect((html.match(/aria-checked="true"/g) ?? []).length).toBe(1);
      expect((html.match(/tabindex="0"/g) ?? []).length).toBe(1);
      expect((html.match(/data-t="mix-preset-load-/g) ?? []).length).toBe(1);
      expect(html).toContain('尚未载入');
      expect(html).toContain(OVERWRITE_COPY);
      expect(html).toContain(`aria-describedby="${c.expectIds.join(' ')}"`);
      for (const id of c.expectIds) {
        expect((html.match(new RegExp(`id="${id}"`, 'g')) ?? []).length, id).toBe(1);
      }
      if (!c.bPending) expect(html).not.toContain('mix-presets-bpending-note');
      else expect(html).toContain('将覆盖刚带入的 A 方阵地，撤销可还原');
    }
  });

  it('renders single failure alert right before primary load button when open, without duplicating outside or adding receipt', () => {
    const openErr = renderBar({
      open: true,
      receiptError: '无法载入，已保留当前配置。',
      currentState: { kind: 'result', aCiv: 'Franks', bCiv: 'Japanese' },
    });
    expect((openErr.match(/data-t="mix-preset-error"/g) ?? []).length).toBe(1);
    expect(openErr).toContain('无法载入，已保留当前配置。');
    expect(openErr.indexOf('data-t="mix-preset-error"')).toBeLessThan(openErr.indexOf('data-t="mix-preset-load-'));
    expect(openErr).not.toContain('data-t="mix-preset-receipt"');

    const closedErr = renderBar({ open: false, receiptError: '无法载入，已保留当前配置。' });
    expect((closedErr.match(/data-t="mix-preset-error"/g) ?? []).length).toBe(1);

    const snap: MixedPresetUndoSnapshot = {
      presetId: 'fortified-church-push',
      presetName: '强化教堂推进',
      fieldSummary: '野战 20 兵（另存 3 圣物）vs 25 兵',
      prevRaw: '',
      prevInput: {} as MixedPresetUndoSnapshot['prevInput'],
      prevWasSubmitted: true,
      prevHadRun: true,
      prevBPending: false,
      prevNotice: null,
      prevSteadyOrigin: null,
    };
    const receiptHtml = renderBar({ open: false, undoSnapshot: snap });
    expect(receiptHtml).toContain('<span class="num nw">20 兵</span>');
    expect(receiptHtml).toContain('<span class="num nw">3 圣物</span>');
    expect(receiptHtml).toContain('<span class="num nw">25 兵</span>');
    expect(receiptHtml).toContain('已开始推演。');
  });

  it('switches selection with zero load calls, resets candidate on close, and invokes onLoadPreset only on primary button', () => {
    const onLoadPreset = vi.fn();
    const onToggleOpen = vi.fn();
    const baseProps = {
      disabled: false,
      bPending: false,
      currentState: { kind: 'result' as const, aCiv: 'Franks', bCiv: 'Japanese' },
      onToggleOpen,
      onLoadPreset,
      undoSnapshot: null,
      receiptError: null,
      onUndo: () => {},
    };
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(createElement(MixedPresetsBar, { ...baseProps, open: true }));
    });
    const lastPreset = MIXED_HIGHLIGHT_PRESETS[11]!;
    const lastRadio = renderer.root.find((n) => n.type === 'button' && n.props['data-t'] === `mix-preset-item-${lastPreset.id}`);
    act(() => {
      lastRadio.props.onClick();
    });
    expect(onLoadPreset).not.toHaveBeenCalled();
    const loadBtn = renderer.root.find((n) => n.type === 'button' && n.props['data-t'] === `mix-preset-load-${lastPreset.id}`);
    expect(loadBtn.children.join('')).toBe(`载入${lastPreset.name}`);
    const title = renderer.root.findByProps({ id: 'mix-presets-confirm-title' });
    expect(title.children.join('')).toBe(lastPreset.name);

    // 确认 3 处特例文案可分别完整切换
    for (const [id, expectedNote] of [
      ['saxons-retainer-double-keep', '含箭矢随机掷骰，默认单局与多局均值可能存在自然差异。'],
      ['rear-aura-caocao', '曹操位于输入末行，近战站位仍在虎豹骑与鲜卑掠骑兵之后。'],
      ['fortified-church-push', '与趣味版（5 圣物＋斯万箭塔＋25 莫纳斯帕）配置不同，勿同名混淆。'],
    ] as const) {
      const radio = renderer.root.find((n) => n.type === 'button' && n.props['data-t'] === `mix-preset-item-${id}`);
      act(() => {
        radio.props.onClick();
      });
      const note = renderer.root.find((n) => n.type === 'p' && n.props.className === 'mix-preset-note');
      const rendered = note.children
        .map((c) => (typeof c === 'string' ? c : c.props.text ?? ''))
        .join('');
      expect(rendered, id).toBe(expectedNote);
    }
    expect(onLoadPreset).not.toHaveBeenCalled();

    // 收起再展开必须重置回第 1 项
    act(() => {
      renderer.update(createElement(MixedPresetsBar, { ...baseProps, open: false }));
    });
    act(() => {
      renderer.update(createElement(MixedPresetsBar, { ...baseProps, open: true }));
    });
    expect(renderer.root.findByProps({ id: 'mix-presets-confirm-title' }).children.join('')).toBe(MIXED_HIGHLIGHT_PRESETS[0]!.name);

    // 仅点主按钮触发一次载入
    const firstLoad = renderer.root.find((n) => n.type === 'button' && n.props['data-t'] === `mix-preset-load-${MIXED_HIGHLIGHT_PRESETS[0]!.id}`);
    act(() => {
      firstLoad.props.onClick();
    });
    expect(onLoadPreset).toHaveBeenCalledTimes(1);
    expect(onLoadPreset).toHaveBeenCalledWith(MIXED_HIGHLIGHT_PRESETS[0]);
    act(() => renderer.unmount());
  });
});
