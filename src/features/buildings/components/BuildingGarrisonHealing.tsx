/**
 * 建筑详情内嵌单目标驻军回血主控制器（issue 2626）。
 * 锁定当前 b.id，使用独立 htechs 键（与建筑 techs / 火力 gtechs 完全隔离），
 * 跨楼不适用检查直接读取原始 URL civ/age（不被 profile=full 或归一化覆盖）。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import { useCore, useTrees } from '../../../data/hooks';
import { unitTierOf } from '../../../domain/family';
import { FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../../../domain/gameIds';
import { getGarrisonBuildingAge } from '../../../domain/garrisonGeneral';
import {
  DEFAULT_HEALING_CONFIG,
  availableHealingTechs,
  calculateGarrisonHealing,
  freeHealingTechs,
  getHealingCandidates,
  isHealingCandidateEntryLegal,
  maxHealingHp,
  readBuildingHealingParams,
  writeBuildingHealingParams,
  type HealingConfig,
  type HealingContext,
} from '../../../domain/garrisonHealing';
import { hasGarrisonHealing } from '../../../domain/garrisonHealingData';
import { AGE_ZH } from '../../../domain/ratings';
import { sharePageUrl } from '../../../domain/shareUrl';
import type { Building } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { Loading } from '../../../shared/ui/widgets';
import { healingSharePolicy } from '../logic/healingDisplay';
import { BuildingHealingForm, HEALING_ENTRY_LABEL, healingCandidateEntries } from './BuildingHealingForm';
import { BuildingHealingQuickSwitch } from './BuildingHealingQuickSwitch';
import { BuildingHealingResult } from './BuildingHealingResult';

export interface HealingDraftSnapshot {
  readonly civ: string;
  readonly age: number;
  readonly u: number;
  readonly entry: HealingConfig['entry'];
  readonly htechs: number[];
  readonly current: string;
  readonly target: string;
  readonly hv: boolean;
}

const HEALING_OWNED_KEYS = ['hv', 'u', 'entry', 'htechs', 'current', 'target'] as const;
const SHARED_PASSTHROUGH_KEYS = ['techs', 'cmp', 'profile', 'gv', 'gtechs', 'army', 'garrison'] as const;

function buildDefaultHealingConfig(ctx: HealingContext, b: Building, civ: string, age: number): HealingConfig {
  const base: HealingConfig = {
    buildingId: b.id,
    civ,
    age,
    unitId: VILLAGER_UNIT_ID,
    entry: 'enter',
    techs: [],
    currentHp: '1',
    targetHp: '1',
  };
  const candidates = getHealingCandidates(ctx, base);
  const organic = candidates.filter((u) => u.id === VILLAGER_UNIT_ID || u.canEnter || u.canCreate);
  const picked =
    organic.find((u) => u.id === VILLAGER_UNIT_ID && u.canEnter) ??
    organic.find((u) => u.canEnter) ??
    organic.find((u) => u.canCreate) ??
    candidates[0];
  if (!picked) return base;
  const entry = picked.canEnter ? 'enter' : picked.canCreate ? 'created' : 'deposit';
  const next: HealingConfig = { ...base, unitId: picked.id, entry };
  const maxHp = maxHealingHp(ctx, next) ?? 1;
  const isDefaultExample = (b.id === 109 || b.id === 82) && picked.id === VILLAGER_UNIT_ID && entry === 'enter' && maxHp >= 25;
  return {
    ...next,
    currentHp: isDefaultExample ? '10' : '1',
    targetHp: isDefaultExample ? '25' : String(maxHp),
  };
}

function normalizeSearch(search: string): string {
  const s = search.startsWith('?') ? search.slice(1) : search;
  return new URLSearchParams(s).toString();
}

function isSnapshotPersistable(ctx: HealingContext, c: HealingConfig): boolean {
  const res = calculateGarrisonHealing(ctx, c);
  if (res.status === 'invalid') return false;
  if (res.status === 'ineligible' && c.entry !== 'deposit') return false;
  return getHealingCandidates(ctx, c).length > 0 && isHealingCandidateEntryLegal(ctx, c);
}

function mergeHealingSearch(prev: URLSearchParams, c: HealingConfig): URLSearchParams {
  const next = writeBuildingHealingParams(c);
  for (const key of SHARED_PASSTHROUGH_KEYS) {
    const val = prev.get(key);
    if (val !== null) next.set(key, val);
  }
  return next;
}

export default function BuildingGarrisonHealing(props: {
  readonly b: Building;
  readonly initialDraft: HealingDraftSnapshot | null;
  readonly onDraftChange: (draft: HealingDraftSnapshot | null) => void;
  readonly onSwitchToFirepower: () => void;
  readonly healCivChangeRef: MutableRefObject<((nextCiv: string) => boolean) | null>;
}) {
  const core = useCore();
  const trees = useTrees();
  if (!core || !trees) return <Loading />;
  return <ReadyBuildingHealing key={props.b.id} {...props} ctx={{ core, trees }} />;
}

function ReadyBuildingHealing({
  b,
  ctx,
  initialDraft,
  onDraftChange,
  onSwitchToFirepower,
  healCivChangeRef,
}: {
  readonly b: Building;
  readonly ctx: HealingContext;
  readonly initialDraft: HealingDraftSnapshot | null;
  readonly onDraftChange: (draft: HealingDraftSnapshot | null) => void;
  readonly onSwitchToFirepower: () => void;
  readonly healCivChangeRef: MutableRefObject<((nextCiv: string) => boolean) | null>;
}) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const rawCiv = params.get('civ');
  const rawAgeStr = params.get('age');
  const rawAge = rawAgeStr && /^[1-4]$/.test(rawAgeStr) ? Number(rawAgeStr) : null;
  const zeroRate = !hasGarrisonHealing(b.id);
  const civValid = Boolean(rawCiv && b.civs.includes(rawCiv));
  const minAge = civValid && rawCiv ? getGarrisonBuildingAge(b, rawCiv, ctx.trees) : null;
  const ageTooLow = Boolean(civValid && rawAge !== null && minAge !== null && rawAge < minAge);

  const hasExplicitHv = params.get('hv') === '1';
  const decoded = useMemo(() => {
    if (!hasExplicitHv) return null;
    return readBuildingHealingParams(params, b.id, ctx, location.search.startsWith('?') ? location.search.slice(1) : location.search);
  }, [hasExplicitHv, params, b.id, ctx, location.search]);

  const initialConfig = useMemo<HealingConfig>(() => {
    if (decoded) return decoded.config;
    const effectiveCiv = civValid && rawCiv ? rawCiv : (b.civs[0] ?? DEFAULT_HEALING_CONFIG.civ);
    const effMin = getGarrisonBuildingAge(b, effectiveCiv, ctx.trees);
    const effectiveAge = rawAge !== null ? Math.max(rawAge, effMin) : Math.max(effMin, 3);
    if (initialDraft && initialDraft.civ === effectiveCiv && initialDraft.age === effectiveAge) {
      const draftCfg: HealingConfig = {
        buildingId: b.id,
        civ: initialDraft.civ,
        age: initialDraft.age,
        unitId: initialDraft.u,
        entry: initialDraft.entry,
        techs: [...initialDraft.htechs],
        currentHp: initialDraft.current,
        targetHp: initialDraft.target || '1',
      };
      if (!initialDraft.target) {
        const maxHp = maxHealingHp(ctx, draftCfg) ?? 1;
        return { ...draftCfg, targetHp: String(maxHp) };
      }
      return draftCfg;
    }
    return buildDefaultHealingConfig(ctx, b, effectiveCiv, effectiveAge);
  }, [decoded, civValid, rawCiv, rawAge, b, ctx, initialDraft]);

  const [config, setConfig] = useState<HealingConfig>(initialConfig);
  const currentNormSearch = normalizeSearch(location.search);
  const [observedSearch, setObservedSearch] = useState(currentNormSearch);
  const [autoChangeNotice, setAutoChangeNotice] = useState('');

  if (observedSearch !== currentNormSearch) {
    setObservedSearch(currentNormSearch);
    setConfig(decoded ? decoded.config : initialConfig);
    setAutoChangeNotice('');
  }

  const locked = Boolean(decoded && decoded.errors.length > 0);
  const syncedHandoffRef = useRef<string | null>(null);

  // P1-1：仅持久化已通过校验的有效快照，错误草稿不污染往返 URL 或锁死输入。
  useEffect(() => {
    if (locked || !civValid || ageTooLow || zeroRate) return;
    if (!isSnapshotPersistable(ctx, config)) return;
    onDraftChange({
      civ: config.civ,
      age: config.age,
      u: config.unitId,
      entry: config.entry,
      htechs: [...config.techs],
      current: config.currentHp,
      target: config.targetHp,
      hv: true,
    });
  }, [locked, civValid, ageTooLow, zeroRate, ctx, config, onDraftChange]);

  // P1-3：从火力列表「测此单位回血」带入时，立即将解析好的完整 hv=1 条件写回 URL 以便刷新重读。
  useEffect(() => {
    if (hasExplicitHv || locked || !civValid || ageTooLow || zeroRate) return;
    if (!initialDraft || initialDraft.hv || initialDraft.target !== '') return;
    if (!isSnapshotPersistable(ctx, initialConfig)) return;
    const key = `${b.id}:${initialDraft.civ}:${initialDraft.age}:${initialDraft.u}:${initialDraft.entry}`;
    if (syncedHandoffRef.current === key) return;
    syncedHandoffRef.current = key;
    const nextParams = mergeHealingSearch(params, initialConfig);
    setObservedSearch(nextParams.toString());
    setParams(nextParams, { replace: true });
  }, [hasExplicitHv, locked, civValid, ageTooLow, zeroRate, initialDraft, ctx, initialConfig, b.id, params, setParams]);

  const share = useShareLink({
    stateKey: JSON.stringify([b.id, config]),
    successMessage: '回血方案链接已复制。',
    failureMessage: '自动复制失败，请手动复制下方链接。',
  });

  const commitConfig = useCallback(
    (next: HealingConfig, notice = '', stripProfile = false) => {
      if (locked) return;
      setAutoChangeNotice(notice);
      setConfig(next);
      share.reset();
      if (isSnapshotPersistable(ctx, next)) {
        const nextParams = mergeHealingSearch(params, next);
        if (stripProfile) nextParams.delete('profile');
        setObservedSearch(nextParams.toString());
        setParams(nextParams, { replace: true });
      }
    },
    [locked, ctx, params, setParams, share],
  );

  const changeContext = useCallback(
    (patch: Partial<HealingConfig>, fromHeader = false) => {
      if (locked) return false;
      let next: HealingConfig = { ...config, ...patch, buildingId: b.id, techs: [] };
      const notes: string[] = [];
      if (config.techs.length > 0) notes.push('已清空自选科技');
      const effMin = getGarrisonBuildingAge(b, next.civ, ctx.trees);
      if (next.age < effMin) next = { ...next, age: effMin };
      const units = getHealingCandidates(ctx, next);
      const picked = units.find((u) => u.id === next.unitId) ?? units.find((u) => u.id === VILLAGER_UNIT_ID) ?? units[0];
      if (picked) {
        const choices = healingCandidateEntries(picked);
        const nextEntry = choices.includes(next.entry) ? next.entry : (choices[0] ?? 'enter');
        if (picked.id !== next.unitId) notes.push(`对象已切换为${picked.zh}`);
        if (nextEntry !== next.entry) notes.push(`方式已切换为${HEALING_ENTRY_LABEL[nextEntry]}`);
        next = { ...next, unitId: picked.id, entry: nextEntry };
      }
      commitConfig(next, notes.length ? `${notes.join('，')}。` : '', fromHeader && params.get('profile') === 'full');
      return true;
    },
    [locked, config, b, ctx, commitConfig, params],
  );

  // P1-2：建筑顶部文明选择器与回血面板文明选择器复用同一主动换文明处理。
  useEffect(() => {
    if (zeroRate || !civValid || ageTooLow || locked) {
      healCivChangeRef.current = null;
      return;
    }
    healCivChangeRef.current = (nextCiv: string) => {
      if (!nextCiv || !b.civs.includes(nextCiv)) return false;
      return changeContext({ civ: nextCiv }, true);
    };
    return () => {
      healCivChangeRef.current = null;
    };
  }, [zeroRate, civValid, ageTooLow, locked, b.civs, changeContext, healCivChangeRef]);

  // 分支 A：零治疗速率宿主（无论是否已选文明，均先给出零速率提示 + 13 快捷入口）。
  if (zeroRate) {
    return (
      <div className="healing-zero-host" data-testid="healing-zero-rate-host">
        <div className="healing-paused-box is-warn" role="status">
          <p><strong>此建筑基础治疗速率为 0，不支持驻军回血。</strong></p>
          <p>可切回火力与容量，或选择下方建筑。</p>
          <button type="button" className="healing-action-btn" onClick={onSwitchToFirepower}>
            驻军火力与容量
          </button>
        </div>
        <BuildingHealingQuickSwitch ctx={ctx} currentBuildingId={b.id} civ={rawCiv} age={rawAge} />
      </div>
    );
  }

  // 分支 B：站内主动跨楼速切后原始文明不适用。
  if (rawCiv && !civValid) {
    const reqZh = civByEn(rawCiv)?.zh ?? rawCiv;
    const preservedAgeText = rawAge !== null ? (AGE_ZH[rawAge] ?? `第 ${rawAge} 时代`) : '当前时代';
    return (
      <div className="healing-cross-guard" data-testid="healing-cross-civ-guard">
        <div className="healing-inline-civ-card">
          <h3>选择文明后查看驻军</h3>
          <p>{reqZh}不能建造{b.zh}。已保留{preservedAgeText}，请选择拥有该建筑的文明。</p>
          <CivPicker
            id="healing-guard-civ"
            label="选择文明"
            value=""
            allowed={b.civs}
            scope={{ kind: 'building', name: b.zh }}
            onChange={(nextCiv) => {
              if (!nextCiv) return;
              const next = new URLSearchParams(params);
              next.set('tab', 'garrison');
              next.set('gmode', 'heal');
              next.set('civ', nextCiv);
              for (const k of HEALING_OWNED_KEYS) next.delete(k);
              setParams(next, { replace: true });
            }}
          />
        </div>
        <BuildingHealingQuickSwitch ctx={ctx} currentBuildingId={b.id} civ={rawCiv} age={rawAge} />
      </div>
    );
  }

  // 分支 C：无文明时内联选择文明（保留速切条）。
  if (!rawCiv) {
    return (
      <div className="healing-cross-guard" data-testid="healing-needs-civ">
        <div className="healing-inline-civ-card">
          <h3>选择文明后查看驻军</h3>
          <p>只列出能建造{b.zh}的文明。选好后即可查看火力与容量或测算回血。</p>
          <CivPicker
            id="healing-inline-civ"
            label="选择文明"
            value=""
            allowed={b.civs}
            scope={{ kind: 'building', name: b.zh }}
            onChange={(nextCiv) => {
              if (!nextCiv) return;
              const next = new URLSearchParams(params);
              next.set('tab', 'garrison');
              next.set('gmode', 'heal');
              next.set('civ', nextCiv);
              setParams(next, { replace: true });
            }}
          />
        </div>
        <BuildingHealingQuickSwitch ctx={ctx} currentBuildingId={b.id} civ={null} age={rawAge} />
      </div>
    );
  }

  // 分支 D：跨楼速切后原始时代低于建筑解锁时代。
  if (ageTooLow && minAge !== null) {
    const ageLabel = AGE_ZH[minAge] ?? `第 ${minAge} 时代`;
    return (
      <div className="healing-cross-guard" data-testid="healing-cross-age-guard">
        <div className="healing-paused-box is-warn" role="status">
          <p><strong>请切换至{ageLabel}或更晚时代。</strong></p>
          <button
            type="button"
            className="healing-action-btn is-primary"
            onClick={() => {
              const next = new URLSearchParams(params);
              next.set('age', String(minAge));
              for (const k of HEALING_OWNED_KEYS) next.delete(k);
              setParams(next, { replace: true });
            }}
          >
            切换至{ageLabel}
          </button>
        </div>
        <BuildingHealingQuickSwitch ctx={ctx} currentBuildingId={b.id} civ={rawCiv} age={rawAge} />
      </div>
    );
  }

  const result = calculateGarrisonHealing(ctx, config);
  const candidates = getHealingCandidates(ctx, config);
  const candidate = candidates.find((u) => u.id === config.unitId);
  const entryOptions = healingCandidateEntries(candidate);
  const availableTechs = availableHealingTechs(ctx, config);
  const freeSet = new Set(freeHealingTechs(ctx, config));
  const selectedSet = new Set([...result.selected, ...freeSet]);
  const errors = [...new Set([...(decoded?.errors ?? []), ...result.errors])];
  const currentHpError = !locked ? result.fieldErrors.currentHp : undefined;
  const targetHpError = !locked ? result.fieldErrors.targetHp : undefined;

  const lookupUnit = (id: number) => ctx.core.unitById[id] ?? (id === FEMALE_VILLAGER_ID ? ctx.core.unitById[VILLAGER_UNIT_ID] : undefined);
  const currentUnit = lookupUnit(config.unitId);
  const unitName =
    candidate?.zh ??
    (config.unitId === FEMALE_VILLAGER_ID ? '女村民' : (currentUnit?.zh ?? ctx.core.buildingById[config.unitId]?.zh ?? `单位 ${config.unitId}`));

  const unitOptions = candidates.map((unit) => {
    const catUnit = lookupUnit(unit.id);
    return {
      value: String(unit.id),
      unitId: catUnit?.id,
      zh: unit.zh,
      en: unit.en,
      pic: catUnit?.pic ?? null,
      tier: unitTierOf(unit.id, ctx.core.fam),
      triggerMeta: unit.category,
      optionMeta: unit.en ? `${unit.en} · ${unit.category}` : unit.category,
      py: catUnit?.py,
      pyi: catUnit?.pyi,
      keywords: [unit.category],
    };
  });
  const unitFallback = !candidate
    ? {
        zh: unitName,
        pic: currentUnit?.pic ?? null,
        tier: unitTierOf(config.unitId, ctx.core.fam),
        unknown: !currentUnit && config.unitId !== FEMALE_VILLAGER_ID,
      }
    : undefined;

  const sharePolicy = healingSharePolicy({ locked, result, config, hasCandidates: candidates.length > 0, ready: true });
  const baseUri = typeof document === 'undefined' ? 'https://example.invalid/' : document.baseURI;
  const shareUrl = sharePageUrl(`/building/${b.id}`, writeBuildingHealingParams(config).toString(), baseUri);

  const handleReset = () => {
    const effCiv = civValid && rawCiv ? rawCiv : (b.civs[0] ?? DEFAULT_HEALING_CONFIG.civ);
    const effMin = getGarrisonBuildingAge(b, effCiv, ctx.trees);
    const effAge = rawAge !== null ? Math.max(rawAge, effMin) : Math.max(effMin, 3);
    const next = buildDefaultHealingConfig(ctx, b, effCiv, effAge);
    const nextParams = mergeHealingSearch(params, next);
    setAutoChangeNotice('');
    setConfig(next);
    setObservedSearch(nextParams.toString());
    share.reset();
    onDraftChange(null);
    setParams(nextParams, { replace: true });
  };

  return (
    <div className="building-healing-wrap" data-testid="building-healing-panel">
      <div className="healing-columns">
        <BuildingHealingForm
          ctx={ctx}
          building={b}
          config={config}
          result={result}
          candidates={candidates}
          candidate={candidate}
          entryOptions={entryOptions}
          availableTechs={availableTechs}
          freeTechs={freeSet}
          selectedTechs={selectedSet}
          unitOptions={unitOptions}
          unitFallback={unitFallback}
          locked={locked}
          currentHpError={currentHpError}
          targetHpError={targetHpError}
          autoChangeNotice={autoChangeNotice}
          sharePolicy={sharePolicy}
          shareCopied={share.copied}
          shareStatus={share.status}
          shareStatusProps={share.statusProps}
          manualLink={share.manualLink}
          onUpdate={(next) => commitConfig(next)}
          onChangeContext={changeContext}
          onCopy={() => {
            if (sharePolicy.mode !== 'disabled') void share.copy(shareUrl);
          }}
          onReset={handleReset}
        />
        <BuildingHealingResult
          config={config}
          result={result}
          building={b}
          unit={currentUnit}
          unitName={unitName}
          hasCandidates={candidates.length > 0}
          locked={locked}
          errors={errors}
          hasHerbalAvailable={availableTechs.some((t) => t.id === 441)}
          isHerbalFree={freeSet.has(441)}
          isHerbalActive={selectedSet.has(441)}
          onFixTargetHp={() => document.getElementById('healing-target-hp')?.focus()}
          onReset={handleReset}
        />
      </div>
      <BuildingHealingQuickSwitch ctx={ctx} currentBuildingId={b.id} civ={config.civ} age={config.age} />
    </div>
  );
}
