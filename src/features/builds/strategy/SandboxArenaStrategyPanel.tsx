/** 沙盘竞技场 1v1 展开态策略宿主（懒包）：触发固定圣物数据懒加载，承载上下文条、首层与次层四主题。 */
import { useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import type { DistanceTier, MapEnemyGoldPosition, MapHerdPresetId, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { SandboxStrategyAge } from '../../../domain/sandboxArabiaStrategy';
import { buildSandboxArenaStrategyModel, defaultArenaOverlayFor, toggleRangeTech } from '../../../domain/sandboxArenaStrategy';
import type { ArenaDropMode, ArenaOverlayBuildingId, ArenaRangeAnchor, ArenaStrategyTab } from '../../../domain/sandboxArenaStrategyTypes';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { SandboxArenaBreachTab, SandboxArenaDropTab } from './SandboxArenaDropBreachTabs';
import { SandboxArenaRangeSection } from './SandboxArenaRangeSection';
import { SandboxArenaRelicTab, SandboxArenaTreeCutTab } from './SandboxArenaRelicTreeTabs';
import { useBuildRelicData } from './useBuildRelicData';
import './sandboxMapStrategy.css';

const ARENA_TABS: readonly { readonly id: ArenaStrategyTab; readonly label: string; readonly icon: IconName }[] = [
  { id: 'castle', label: '前置拍堡 / 拍塔', icon: 'castle' },
  { id: 'breach', label: '破墙拆门', icon: 'swords' },
  { id: 'relic', label: '中场 5 圣物', icon: 'church' },
  { id: 'treecut', label: '帝王切树', icon: 'tree-deciduous' },
];

export default function SandboxArenaStrategyPanel({
  model,
  core,
  trees,
  civ,
  tier,
  herd,
  age,
  planTargetAge,
  isAgeOverridden,
  suppressAlert,
  onAgeChange,
  onResetAge,
}: {
  readonly model: MapPhysicalModel;
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly tier: DistanceTier;
  readonly herd: MapHerdPresetId;
  readonly age: SandboxStrategyAge;
  readonly planTargetAge: SandboxStrategyAge;
  readonly isAgeOverridden: boolean;
  readonly suppressAlert: boolean;
  readonly onAgeChange: (age: SandboxStrategyAge) => void;
  readonly onResetAge: () => void;
}) {
  const uid = useId().replace(/:/g, '');
  const tabRefs = useRef<Partial<Record<ArenaStrategyTab, HTMLButtonElement | null>>>({});
  const relicRes = useBuildRelicData(true);

  const [oppCiv, setOppCiv] = useState('');
  const [overlayBuildingId, setOverlayBuildingId] = useState<ArenaOverlayBuildingId>(() => defaultArenaOverlayFor(core, trees, civ, age));
  const [anchor, setAnchor] = useState<ArenaRangeAnchor>('enemy_outside_wall');
  const [goldpos, setGoldpos] = useState<MapEnemyGoldPosition>('unknown');
  const [rangeTechIds, setRangeTechIds] = useState<readonly number[]>([]);
  const [activeTab, setActiveTab] = useState<ArenaStrategyTab>('castle');
  const [dropMode, setDropMode] = useState<ArenaDropMode>('castle');
  const [builders, setBuilders] = useState(8);
  const [relics, setRelics] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [relicMinutes, setRelicMinutes] = useState<10 | 20>(10);
  const [normalizeNoteState, setNormalizeNoteState] = useState<{ key: string; note: string | null }>({ key: `${civ}|${age}`, note: null });

  const strategy = useMemo(
    () =>
      buildSandboxArenaStrategyModel({
        model, core, trees, civ, oppCiv, tier, age, herd, overlayBuildingId, anchor, goldpos, rangeTechIds, builders, relics, relicMinutes,
        relicData: relicRes.data, relicStatus: relicRes.status,
      }),
    [model, core, trees, civ, oppCiv, tier, age, herd, overlayBuildingId, anchor, goldpos, rangeTechIds, builders, relics, relicMinutes, relicRes.data, relicRes.status],
  );

  const envKey = `${civ}|${age}`;
  const normalizedTechIds = strategy.normalizedOverlay.techIds;
  const techIdsChanged = normalizedTechIds.length !== rangeTechIds.length || normalizedTechIds.some((id, i) => rangeTechIds[i] !== id);
  if (strategy.normalizedOverlay.buildingId !== overlayBuildingId || techIdsChanged) {
    if (strategy.normalizedOverlay.buildingId !== overlayBuildingId) {
      setOverlayBuildingId(strategy.normalizedOverlay.buildingId);
      setNormalizeNoteState({ key: envKey, note: strategy.normalizedOverlay.autoNormalizeNote });
    } else if (normalizeNoteState.key !== envKey && normalizeNoteState.note !== null) {
      setNormalizeNoteState({ key: envKey, note: null });
    }
    if (techIdsChanged) setRangeTechIds(normalizedTechIds);
  } else if (normalizeNoteState.key !== envKey && normalizeNoteState.note !== null) {
    setNormalizeNoteState({ key: envKey, note: null });
  }

  const autoNormalizeNote = normalizeNoteState.key === envKey ? normalizeNoteState.note : null;
  const handleTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    const nextIdx =
      e.key === 'ArrowRight' ? (idx + 1) % ARENA_TABS.length
        : e.key === 'ArrowLeft' ? (idx - 1 + ARENA_TABS.length) % ARENA_TABS.length
          : e.key === 'Home' ? 0 : e.key === 'End' ? ARENA_TABS.length - 1 : null;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextTab = ARENA_TABS[nextIdx]!.id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <div className="sbx-ms-panel" data-testid="arena-strategy-panel">
      <div className="sbx-ms-ctx-bar sbx-ms-arena-ctx">
        <div className="sbx-ms-ctx-head">
          <span className="sbx-ms-ctx-sync">
            同步沙盘：<strong>{strategy.civZh}</strong> · {model.name} <span className="num nw">1v1</span> · {BUILD_MAP_TIER_LABELS[tier]}档位（局部参数不改写沙盘链接）
          </span>
          <Link className="sbx-ms-phys-link nw" to={strategy.physicalHref} data-testid="sbx-ms-physical-link">
            <span>查看{model.name}物理模型</span><Icon name="arrow-right" />
          </Link>
        </div>

        <div className="sbx-arena-ctx-grid">
          <div className="sbx-arena-ctx-cell">
            <span className="sbx-ms-ctl-label">策略参照时代</span>
            <div className="sbx-ms-ctx-controls">
              <AgePicker
                variant="inline"
                inlineStyle="segmented"
                compact
                className="sbx-ms-age-picker"
                label="竞技场策略参照时代"
                value={String(age)}
                options={buildAgeOptions([2, 3, 4], { short: true })}
                onChange={(v) => onAgeChange(Number(v) as SandboxStrategyAge)}
              />
              {isAgeOverridden ? (
                <button type="button" className="sbx-ms-ghost-btn nw" onClick={onResetAge} data-testid="sbx-ms-reset-age">
                  <Icon name="rotate-ccw" /><span>恢复跟随{AGE_SHORT_ZH[planTargetAge] ?? `${planTargetAge}`}</span>
                </button>
              ) : <span className="sbx-ms-follow-tag nw">跟随方案</span>}
            </div>
          </div>
          <div className="sbx-arena-ctx-cell sbx-ms-opp-field">
            <div className="sbx-arena-opp-head">
              <span className="sbx-ms-ctl-label">对手文明（可选）</span>
              <span className="sbx-ms-muted">驱动守方墙血与匈奴无神论警示</span>
            </div>
            <CivPicker id={`sbx-arena-opp-${uid}`} label="竞技场策略对手文明" none="不指定（通用对手）" compactTrigger value={oppCiv} onChange={setOppCiv} />
          </div>
        </div>
      </div>

      {autoNormalizeNote && (
        <div className="sbx-ms-banner is-info" role="status" data-testid="arena-normalize-note"><Icon name="info" /><span>{autoNormalizeNote}</span></div>
      )}
      {strategy.isGeneric && (
        <div className="sbx-ms-banner is-info" role="status" data-testid="sbx-ms-generic-note">
          <Icon name="info" /><span>当前为通用文明基线（不含单文明加成）；按标准建筑、通用攻城线与 .dat 基础圣物速率实算。</span>
        </div>
      )}

      <SandboxArenaRangeSection
        strategy={strategy}
        core={core}
        anchor={anchor}
        goldpos={goldpos}
        onSelectBuilding={(nextId) => {
          setOverlayBuildingId(nextId);
          setNormalizeNoteState({ key: envKey, note: null });
        }}
        onSelectAnchor={setAnchor}
        onSelectGoldpos={setGoldpos}
        onToggleRangeTech={(techId) => setRangeTechIds((cur) => toggleRangeTech(techId, cur, strategy.normalizedOverlay.legalTechs, core.techById))}
      />

      <section className="sbx-ms-block sbx-arena-tabs-block" aria-label="竞技场攻防专题">
        <div className="sbx-arena-tablist" role="tablist" aria-label="竞技场四大攻防主题">
          {ARENA_TABS.map((item, idx) => {
            const selected = activeTab === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => { tabRefs.current[item.id] = el; }}
                type="button"
                role="tab"
                id={`sbx-arena-tab-${item.id}-${uid}`}
                aria-selected={selected}
                aria-controls={`sbx-arena-panel-${item.id}-${uid}`}
                tabIndex={selected ? 0 : -1}
                className={`sbx-arena-tab-btn${selected ? ' is-on' : ''}`}
                data-testid={`arena-tab-btn-${item.id}`}
                onClick={() => setActiveTab(item.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                <Icon name={item.icon} /><span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id={`sbx-arena-panel-${activeTab}-${uid}`} aria-labelledby={`sbx-arena-tab-${activeTab}-${uid}`} className="sbx-arena-tabpanel">
          {activeTab === 'castle' && (
            <SandboxArenaDropTab
              strategy={strategy} dropMode={dropMode} builders={builders} goldpos={goldpos}
              onDropModeChange={setDropMode} onBuildersChange={setBuilders} onSelectGoldpos={setGoldpos} onSetAge={onAgeChange}
            />
          )}
          {activeTab === 'breach' && <SandboxArenaBreachTab strategy={strategy} model={model} core={core} onSetAge={onAgeChange} />}
          {activeTab === 'relic' && (
            <SandboxArenaRelicTab
              strategy={strategy} core={core} relics={relics} relicMinutes={relicMinutes} suppressAlert={suppressAlert}
              onRelicsChange={setRelics} onRelicMinutesChange={setRelicMinutes} onRetryRelic={relicRes.retry}
            />
          )}
          {activeTab === 'treecut' && <SandboxArenaTreeCutTab strategy={strategy} core={core} onSetAge={onAgeChange} />}
        </div>
      </section>

      <p className="sbx-ms-dedup-note" data-testid="arena-dedup-note">
        墙内自然食物与安全矿枯竭拐点已由上方「墙内安全矿消耗与扩张拐点」动态实算，本区仅聚焦隔墙射程与攻防推演、不重复列示。
      </p>
    </div>
  );
}
