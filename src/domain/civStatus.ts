import { treeBlocks } from './availabilityAge';
import type { Trees } from './types';

const civStatusCache = new WeakMap<Trees, Map<string, Record<string, number>>>();

/** 某文明科技树中可用项目，键为 "u<id>" / "t<id>"。只问格子是否点亮，不代替 techAvailable、productionTechs、simTechs。手写例外见 techAvailability.ts。 */
export function civStatus(trees: Trees, civ: string): Record<string, number> {
  let byCiv = civStatusCache.get(trees);
  if (!byCiv) {
    byCiv = new Map();
    civStatusCache.set(trees, byCiv);
  }
  const cached = byCiv.get(civ);
  if (cached) return cached;
  const s: Record<string, number> = {};
  (treeBlocks(trees, civ) ?? []).forEach((b) =>
    b[3].forEach((c) => {
      s[c[2] + c[3]] = c[4];
    }),
  );
  byCiv.set(civ, s);
  return s;
}
