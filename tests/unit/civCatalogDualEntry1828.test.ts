import { StrictMode, createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { civs } from '../../src/data';
import CivCatalogResults from '../../src/features/civs/components/CivCatalogResults';
import CivList from '../../src/features/civs/components/CivList';
import { CIV_BROWSE_RETURN_KEY } from '../../src/features/civs/logic/browseReturnSnapshot';

function textOf(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function hostTypes(node: ReactTestInstance): string[] {
  return [node.type, ...node.children.flatMap((child) => (typeof child === 'string' ? [] : hostTypes(child)))].filter(
    (type): type is string => typeof type === 'string',
  );
}

describe('issue 1828 文明目录双入口', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('网格与紧凑卡片均为非交互容器，双入口零嵌套且保留网格信息字段', async () => {
    const civ = civs.find((item) => item.en === 'Aztecs')!;
    let view: ReactTestRenderer | undefined;
    try {
      for (const mode of ['grid', 'compact'] as const) {
        await act(async () => {
          view = create(
            createElement(
              MemoryRouter,
              null,
              createElement(CivCatalogResults, {
                civs: [civ],
                view: mode,
                detailOpen: false,
                detailEn: null,
                listReturnTargetEn: null,
                detailPath: (en: string) => `/civ/${en}`,
                onOpenDetail: () => {},
                onPreview: () => {},
                onReset: () => {},
              }),
            ),
          );
        });
        const article = view!.root.find((node) => node.type === 'article');
        expect(article.props.className).toBe('card');
        expect(article.props.tabIndex).toBeUndefined();
        expect(article.props.onClick).toBeUndefined();
        const link = article.find((node) => node.type === 'a' && node.props.className === 'civ-card-link');
        const button = article.find((node) => node.type === 'button' && node.props.className === 'civ-preview-btn');
        expect(link.props.href).toBe('/civ/Aztecs');
        expect(textOf(link)).toBe('阿兹特克 Aztecs');
        expect(button.props['aria-label']).toBe('速览 阿兹特克 Aztecs');
        expect(button.props['aria-controls']).toBe('civ-preview');
        expect(button.props['aria-pressed']).toBe(false);
        expect(hostTypes(link)).not.toContain('button');
        expect(hostTypes(button)).not.toContain('a');
        expect(article.findAll((node) => node.props.className === 'civ-go')).toHaveLength(0);
        if (mode === 'grid') {
          for (const className of ['civ-card-identity', 'civ-identity-meta', 'civ-type', 'civ-card-playstyle', 'civ-bonus-preview', 'civ-unique']) {
            expect(article.findAll((node) => node.props.className === className)).toHaveLength(1);
          }
          expect(article.findAll((node) => node.props.className === 'civ-type-badges')).toHaveLength(0);
        }
        await act(async () => view?.unmount());
      }
    } finally {
      await act(async () => view?.unmount());
    }
  });

  it('波希米亚网格卡渲染 2 枚补充标签且保持双入口零嵌套', async () => {
    const civ = civs.find((item) => item.en === 'Bohemians')!;
    let view: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        view = create(
          createElement(
            MemoryRouter,
            null,
            createElement(CivCatalogResults, {
              civs: [civ],
              view: 'grid',
              detailOpen: false,
              detailEn: null,
              listReturnTargetEn: null,
              detailPath: (en: string) => `/civ/${en}`,
              onOpenDetail: () => {},
              onPreview: () => {},
              onReset: () => {},
            }),
          ),
        );
      });
      const article = view!.root.find((node) => node.type === 'article');
      const link = article.find((node) => node.type === 'a' && node.props.className === 'civ-card-link');
      const button = article.find((node) => node.type === 'button' && node.props.className === 'civ-preview-btn');
      expect(article.props.tabIndex).toBeUndefined();
      expect(article.props.onClick).toBeUndefined();
      expect(hostTypes(link)).not.toContain('button');
      expect(hostTypes(button)).not.toContain('a');
      expect(article.findAll((node) => node.props.className === 'civ-go')).toHaveLength(0);
      expect(article.findAll((node) => node.props.className === 'civ-type-badges')).toHaveLength(1);
      const badges = article.findAll((node) => node.props.className === 'civ-type-badge');
      expect(badges.map((badge) => textOf(badge))).toEqual(['步兵', '攻城']);
    } finally {
      await act(async () => view?.unmount());
    }
  });

  it('显式两阶段挂载下回程快照只在存活的 RAF 回调中消费并聚焦直达链接', async () => {
    const values = new Map<string, string>();
    const originId = '1828-test-origin';
    values.set(
      CIV_BROWSE_RETURN_KEY,
      JSON.stringify([{ version: 1, id: originId, sourceKey: originId, sourceIdx: 1, view: 'list', search: 'q=Britons', civ: 'Britons', createdAt: 1 }]),
    );
    const sessionStorage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    };
    const frames = new Map<number, FrameRequestCallback>();
    const cancelled: number[] = [];
    let nextFrame = 0;
    const requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    };
    const cancelAnimationFrame = (id: number) => {
      cancelled.push(id);
      frames.delete(id);
    };
    const scrollIntoView = vi.fn();
    const focus = vi.fn();
    const link = { focus };
    const card = {
      scrollIntoView,
      querySelector: (selector: string) => (selector === '.civ-card-link' ? link : null),
    };
    vi.stubGlobal('window', {
      sessionStorage,
      history: { state: { aoe2ReturnEntry: originId, idx: 1 } },
      requestAnimationFrame,
      cancelAnimationFrame,
      matchMedia: () => ({ matches: true }),
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (selector.includes('[data-civ="Britons"]') ? card : null),
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    vi.stubGlobal('CSS', { escape: (value: string) => value });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

    let first: ReactTestRenderer | undefined;
    let second: ReactTestRenderer | undefined;
    const tree = () => createElement(StrictMode, null, createElement(MemoryRouter, { initialEntries: ['/civs?q=Britons'] }, createElement(CivList)));
    const snapshot = () => (JSON.parse(values.get(CIV_BROWSE_RETURN_KEY) ?? '[]') as { consumed?: boolean }[])[0];
    try {
      await act(async () => {
        first = create(tree());
      });
      expect(frames.size).toBe(1);
      const firstFrameId = [...frames.keys()][0]!;
      expect(snapshot()?.consumed).toBeUndefined();
      await act(async () => first?.unmount());
      expect(cancelled).toContain(firstFrameId);
      expect(snapshot()?.consumed).toBeUndefined();
      expect(focus).not.toHaveBeenCalled();

      await act(async () => {
        second = create(tree());
      });
      expect(frames.size).toBe(1);
      const frame = [...frames.values()][0];
      expect(frame).toBeTypeOf('function');
      await act(async () => frame?.(0));
      expect(snapshot()?.consumed).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      const target = second!.root.find((node) => node.type === 'article' && node.props['data-civ'] === 'Britons');
      expect(target.props.className).toContain('is-return-target');
    } finally {
      await act(async () => {
        first?.unmount();
        second?.unmount();
      });
      vi.unstubAllGlobals();
    }
  });
});
