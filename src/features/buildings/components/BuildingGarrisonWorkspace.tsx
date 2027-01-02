/**
 * 建筑详情驻军双视角容器（issue 2626）：
 * - 统一渲染「{图标} {建筑名} · 驻军」与「驻军火力与容量 / 单目标驻军回血」双切钮
 * - 承接一次性迁移横幅（location.state.buildingHealingMigrationNotice）
 * - 维护同建筑双视角内存草稿表（往返不丢 htechs=441）
 * - 懒加载 GeneralGarrisonPreview 与 BuildingGarrisonHealing，保持 BuildingDetail- 分包纯净
 */
import { lazy, Suspense, useCallback, useRef, useState, type MutableRefObject } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { GarrisonEntry } from '../../../domain/garrisonGeneral';
import { hasGarrisonHealing } from '../../../domain/garrisonHealingData';
import type { Building } from '../../../domain/types';
import { BuildingIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { Loading } from '../../../shared/ui/widgets';
import type { HealingDraftSnapshot } from './BuildingGarrisonHealing';
import './garrison.css';

const GeneralGarrisonPreview = lazy(() => import('./GeneralGarrisonPreview'));
const BuildingGarrisonHealing = lazy(() => import('./BuildingGarrisonHealing'));

interface FirepowerDraftSnapshot {
  readonly civ: string | null;
  readonly age: string | null;
  readonly gv: string | null;
  readonly army: string | null;
  readonly gtechs: string | null;
}

const HEALING_KEYS = ['gmode', 'hv', 'u', 'entry', 'htechs', 'current', 'target'] as const;
const FIREPOWER_KEYS = ['gv', 'army', 'gtechs', 'garrison'] as const;

export default function BuildingGarrisonWorkspace({
  b,
  civ,
  unavailableCivZh,
  healCivChangeRef,
}: {
  readonly b: Building;
  readonly civ: string | null;
  readonly unavailableCivZh: string | null;
  readonly healCivChangeRef: MutableRefObject<((nextCiv: string) => boolean) | null>;
}) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const rawGmode = params.get('gmode');
  const mode: 'firepower' | 'heal' =
    rawGmode === 'heal' || (rawGmode !== 'firepower' && params.get('hv') === '1') ? 'heal' : 'firepower';

  const locState = typeof location.state === 'object' && location.state !== null
    ? (location.state as Record<string, unknown>)
    : null;
  const migrationNotice = typeof locState?.buildingHealingMigrationNotice === 'string' && locState.buildingHealingMigrationNotice.trim()
    ? locState.buildingHealingMigrationNotice
    : null;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const showBanner = Boolean(migrationNotice && dismissedKey !== location.key);

  const healingDraftByBuildingRef = useRef<Map<number, HealingDraftSnapshot>>(new Map());
  const firepowerDraftByBuildingRef = useRef<Map<number, FirepowerDraftSnapshot>>(new Map());
  const [handoffHealDraft, setHandoffHealDraft] = useState<HealingDraftSnapshot | null>(null);

  const handleHealingDraftChange = useCallback(
    (draft: HealingDraftSnapshot | null) => {
      if (draft) healingDraftByBuildingRef.current.set(b.id, draft);
      else healingDraftByBuildingRef.current.delete(b.id);
    },
    [b.id],
  );

  const switchToFirepower = () => {
    const next = new URLSearchParams(params);
    for (const k of HEALING_KEYS) next.delete(k);
    const saved = firepowerDraftByBuildingRef.current.get(b.id);
    if (saved && saved.civ === next.get('civ') && (saved.age === null || next.get('age') === null || saved.age === next.get('age'))) {
      if (saved.gv !== null) next.set('gv', saved.gv);
      if (saved.army !== null) next.set('army', saved.army);
      if (saved.gtechs !== null) next.set('gtechs', saved.gtechs);
    }
    setHandoffHealDraft(null);
    setParams(next, { replace: true });
    document.getElementById('garrison-mode-firepower')?.focus({ preventScroll: true });
  };

  const switchToHeal = () => {
    firepowerDraftByBuildingRef.current.set(b.id, {
      civ: params.get('civ'),
      age: params.get('age'),
      gv: params.get('gv'),
      army: params.get('army'),
      gtechs: params.get('gtechs'),
    });
    const next = new URLSearchParams(params);
    next.set('tab', 'garrison');
    next.set('gmode', 'heal');
    const saved = healingDraftByBuildingRef.current.get(b.id);
    const curCiv = next.get('civ');
    const curAge = next.get('age');
    if (
      saved &&
      saved.hv &&
      saved.current !== '' &&
      saved.target !== '' &&
      (!curCiv || saved.civ === curCiv) &&
      (!curAge || String(saved.age) === curAge)
    ) {
      setHandoffHealDraft(saved);
      next.set('hv', '1');
      next.set('civ', saved.civ);
      next.set('age', String(saved.age));
      next.set('u', String(saved.u));
      next.set('entry', saved.entry);
      next.set('htechs', saved.htechs.join(','));
      next.set('current', saved.current);
      next.set('target', saved.target);
    } else {
      setHandoffHealDraft(null);
    }
    setParams(next, { replace: true });
    document.getElementById('garrison-mode-heal')?.focus({ preventScroll: true });
  };

  const handleInspectUnitHealing = useCallback(
    (unitId: number, entry: GarrisonEntry) => {
      firepowerDraftByBuildingRef.current.set(b.id, {
        civ: params.get('civ'),
        age: params.get('age'),
        gv: params.get('gv'),
        army: params.get('army'),
        gtechs: params.get('gtechs'),
      });
      const prevHeal = healingDraftByBuildingRef.current.get(b.id);
      const next = new URLSearchParams(params);
      next.set('tab', 'garrison');
      next.set('gmode', 'heal');
      next.set('hv', '1');
      if (!next.get('civ') && civ) next.set('civ', civ);
      next.set('u', String(unitId));
      next.set('entry', entry);
      const effCiv = next.get('civ') ?? civ ?? '';
      const rawAgeStr = next.get('age');
      const effAge = rawAgeStr && /^[1-4]$/.test(rawAgeStr) ? Number(rawAgeStr) : (prevHeal?.civ === effCiv ? prevHeal.age : 3);
      next.set('age', String(effAge));
      if (prevHeal && prevHeal.hv && prevHeal.current !== '' && prevHeal.target !== '' && prevHeal.u === unitId && prevHeal.civ === effCiv) {
        // R2 P1（issue 2626）：以火力页当前时代为准；同代保留科技，跨时代清空自选科技并重算免费科技。
        const sameAge = prevHeal.age === effAge;
        const keptTechs = sameAge ? [...prevHeal.htechs] : [];
        setHandoffHealDraft({
          civ: effCiv,
          age: effAge,
          u: unitId,
          entry,
          htechs: keptTechs,
          current: prevHeal.current,
          target: prevHeal.target,
          hv: true,
        });
        next.set('htechs', keptTechs.join(','));
        next.set('current', prevHeal.current);
        next.set('target', prevHeal.target);
      } else {
        // 首次从火力单行切入时设为默认 1 → 最大生命（target 留空交由子面板按真实 maxHp 补齐并写回完整 URL）
        next.delete('hv');
        next.delete('htechs');
        next.delete('current');
        next.delete('target');
        const nextDraft: HealingDraftSnapshot = {
          civ: effCiv,
          age: effAge,
          u: unitId,
          entry,
          htechs: [],
          current: '1',
          target: '',
          hv: false,
        };
        setHandoffHealDraft(nextDraft);
      }
      setParams(next, { replace: true });
      requestAnimationFrame(() => {
        document.getElementById('garrison-mode-heal')?.focus({ preventScroll: true });
      });
    },
    [b.id, civ, params, setParams],
  );

  const dismissBanner = () => {
    setDismissedKey(location.key);
    const nextState = { ...(locState ?? {}) };
    delete nextState.buildingHealingMigrationNotice;
    navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: Object.keys(nextState).length ? nextState : null },
    );
    document.getElementById(mode === 'heal' ? 'garrison-mode-heal' : 'garrison-mode-firepower')?.focus({ preventScroll: true });
  };

  const zeroRateHeal = mode === 'heal' && !hasGarrisonHealing(b.id);
  const initialDraft = params.get('hv') === '1' ? null : handoffHealDraft;

  return (
    <div className="garrison-workspace" data-testid="building-garrison-workspace">
      <header className="garrison-workspace-head">
        <div className="garrison-workspace-title">
          {b.pic !== null && b.pic !== undefined && <BuildingIcon b={b} />}
          <h2>{b.zh} · 驻军</h2>
        </div>
        <div className="garrison-mode-switch" role="group" aria-label="驻军视角">
          <button
            id="garrison-mode-firepower"
            type="button"
            className="garrison-mode-btn"
            aria-pressed={mode === 'firepower'}
            onClick={switchToFirepower}
          >
            驻军火力与容量
          </button>
          <button
            id="garrison-mode-heal"
            type="button"
            className="garrison-mode-btn"
            aria-pressed={mode === 'heal'}
            onClick={switchToHeal}
          >
            单目标驻军回血
          </button>
        </div>
      </header>

      {showBanner && (
        <div className="garrison-migration-banner" role="status" aria-live="polite" data-testid="building-healing-migration-banner">
          <Icon name="info" />
          <p>{migrationNotice}</p>
          <button type="button" aria-label="关闭提示" onClick={dismissBanner}>
            <Icon name="x" />
          </button>
        </div>
      )}

      <Suspense fallback={<Loading />}>
        {mode === 'heal' ? (
          <BuildingGarrisonHealing
            b={b}
            initialDraft={initialDraft}
            onDraftChange={handleHealingDraftChange}
            onSwitchToFirepower={switchToFirepower}
            healCivChangeRef={healCivChangeRef}
          />
        ) : civ ? (
          <GeneralGarrisonPreview b={b} onInspectUnitHealing={hasGarrisonHealing(b.id) ? handleInspectUnitHealing : undefined} />
        ) : (
          <div className="healing-inline-civ-card" data-testid="garrison-needs-civ">
            <h3>选择文明后查看驻军</h3>
            <p>
              {unavailableCivZh
                ? `${unavailableCivZh}不能建造${b.zh}。只列出能建造${b.zh}的文明。选好后即可查看火力与容量或测算回血。`
                : `只列出能建造${b.zh}的文明。选好后即可查看火力与容量或测算回血。`}
            </p>
            <CivPicker
              id="garrison-inline-civ"
              label="选择文明"
              value=""
              allowed={b.civs}
              scope={{ kind: 'building', name: b.zh }}
              onChange={(nextCiv) => {
                if (!nextCiv) return;
                const next = new URLSearchParams(params);
                next.set('tab', 'garrison');
                next.set('civ', nextCiv);
                for (const k of FIREPOWER_KEYS) next.delete(k);
                setParams(next, { replace: true });
              }}
            />
          </div>
        )}
      </Suspense>

      {zeroRateHeal && <span className="sr-only">当前建筑零治疗速率</span>}
    </div>
  );
}
