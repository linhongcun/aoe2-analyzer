/** 建筑详情概览驻军回血按需懒加载 Hook：仅已选文明 + 正治疗速率建筑 + trees 就绪时动态导入 garrisonHealing。 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Core } from '../../data';
import { hasGarrisonHealing } from '../../domain/garrisonHealingData';
import type { Trees } from '../../domain/types';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

type GarrisonHealingMod = typeof import('../../domain/garrisonHealing');

let healingModCache: GarrisonHealingMod | null = null;
let healingModPromise: Promise<GarrisonHealingMod> | null = null;

function loadGarrisonHealingModule(): Promise<GarrisonHealingMod> {
  if (healingModCache) return Promise.resolve(healingModCache);
  healingModPromise ??= import('../../domain/garrisonHealing').then(
    (mod) => {
      healingModCache = mod;
      return mod;
    },
    (err: unknown) => {
      healingModPromise = null;
      throw err;
    },
  );
  return healingModPromise;
}

const ENTRY_TEXT: Readonly<Record<string, string>> = {
  enter: '外部进入',
  created: '生产后留驻',
  deposit: '存放圣物',
};

export interface BuildingHealingLinkState {
  readonly supported: boolean;
  readonly status: 'unsupported' | 'idle' | 'loading' | 'error' | 'no-target' | 'ready';
  readonly href: string | null;
  readonly summary: string | null;
  readonly retry: () => void;
}

export function useBuildingHealingLink(input: {
  readonly core: Core | null;
  readonly trees: Trees | null;
  readonly buildingId: number | null;
  readonly civ: string | null;
  readonly age: number;
  readonly selectedTechIds: readonly number[];
}): BuildingHealingLinkState {
  const { core, trees, buildingId, civ, age, selectedTechIds } = input;
  const supported = buildingId !== null && hasGarrisonHealing(buildingId);
  const enabled = Boolean(supported && core && trees && civ);

  const [mod, setMod] = useState<GarrisonHealingMod | null>(() => healingModCache);
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled || mod) return;
    let active = true;
    void loadGarrisonHealingModule().then(
      (loaded) => {
        if (active) {
          setMod(loaded);
          setFailedAttempt(null);
        }
      },
      (err: unknown) => {
        if (!active) return;
        handleDynamicImportError(
          err,
          () => {
            if (active) setFailedAttempt(attempt);
          },
          { manual: attempt > 0, shouldProceed: () => active },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, mod, attempt, buildingId, civ]);

  const retry = useCallback(() => {
    if (!enabled || mod) return;
    setFailedAttempt(null);
    setAttempt((n) => n + 1);
  }, [enabled, mod]);

  const resolvedMod = mod ?? healingModCache;
  const techsKey = selectedTechIds.join(',');

  return useMemo<BuildingHealingLinkState>(() => {
    if (!supported) {
      return { supported: false, status: 'unsupported', href: null, summary: null, retry };
    }
    if (!civ || !core || !trees || buildingId === null) {
      return { supported: true, status: 'idle', href: null, summary: null, retry };
    }
    if (!resolvedMod) {
      if (failedAttempt === attempt) {
        return { supported: true, status: 'error', href: null, summary: null, retry };
      }
      return { supported: true, status: 'loading', href: null, summary: null, retry };
    }
    const href = resolvedMod.healingLink({ core, trees }, { buildingId, civ, age, techs: selectedTechIds });
    if (!href) {
      return { supported: true, status: 'no-target', href: null, summary: null, retry };
    }
    const q = new URLSearchParams(href.includes('?') ? href.slice(href.indexOf('?') + 1) : '');
    const unitId = Number(q.get('u'));
    const unitZh = core.unitById[unitId]?.zh ?? `单位 ${unitId}`;
    const entryLabel = ENTRY_TEXT[q.get('entry') ?? 'enter'] ?? '外部进入';
    const currentHp = q.get('current') ?? '1';
    const targetHp = q.get('target') ?? '';
    const summary = targetHp ? `${unitZh} · ${entryLabel} · ${currentHp} 到 ${targetHp} HP` : `${unitZh} · ${entryLabel}`;
    return { supported: true, status: 'ready', href, summary, retry };
    // techsKey 稳定追踪已选科技集合
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported, civ, core, trees, buildingId, age, techsKey, resolvedMod, failedAttempt, attempt, retry]);
}
