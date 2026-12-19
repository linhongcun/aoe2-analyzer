import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, sourceFiles } from '../../../scripts/check-layers.mjs';
import treesJson from '../../../data/game/trees.json';
import { CORE } from '../../../src/data/core';
import { makeSimContext } from '../../../src/domain/simulator';
import type { Cost, Trees } from '../../../src/domain/types';

export const TREES = treesJson as unknown as Trees;
export const CORE_CATALOG = { core: CORE, trees: TREES };
export const SIM_CTX = makeSimContext(CORE.techs, TREES);

export const uniqueIds = (ids: readonly number[]) => [...new Set(ids)];

export const nonZeroCost = (cost: Cost | null | undefined): Cost =>
  Object.fromEntries(Object.entries(cost ?? {}).filter(([, value]) => (value ?? 0) > 0)) as Cost;

export function buildStaticImportGraph(includeDynamicAndType = false): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const file of sourceFiles()) {
    for (const edge of parseImports(file)) {
      if (!edge.to || (!includeDynamicAndType && (edge.typeOnly || edge.dynamic))) continue;
      let list = adj.get(edge.from);
      if (!list) {
        list = [];
        adj.set(edge.from, list);
      }
      list.push(edge.to);
    }
  }
  return adj;
}

export function reachableFrom(entry: string, adj: Map<string, string[]>): Set<string> {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  for (let head = 0; head < queue.length; head++) {
    for (const next of adj.get(queue[head]!) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

export function renderInRouter(element: ReactElement, initialEntries: string[] = ['/']): string {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries }, element));
}
