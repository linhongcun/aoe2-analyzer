/**
 * 外部骚扰情景配置面板（经典时间线 / 自由推演 / A/B 对照 B 侧复用，issue 1954）。
 * 默认 0 条时收拢为 44px 单行胶囊条；保留非法草稿不静默改写；协调全页唯一 role="alert"。
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MAX_GOLD_RELOCATE_EVENTS, MAX_HARASSMENT_EVENTS, type HarassmentEvent, type HarassmentMapGoldDefaults } from '../../domain/buildHarassmentTypes';
import {
  encodeHarassmentParam,
  eventToDraftRow,
  HARASSMENT_PRESETS,
  summarizeHarassmentEvents,
  validateHarassmentEventDrafts,
  type HarassmentEventDraftRow,
  type HarassmentPresetDef,
} from '../../domain/buildHarassment';
import type { SiteDistances } from '../../domain/buildSimPhysics';
import { Icon } from '../../shared/ui/Icon';
import { HarassmentEventCard } from './HarassmentEventCard';
import './harassment.css';

export function SandboxHarassmentPanel({
  events,
  civ,
  walkTiles = 4,
  siteDistances,
  mapGoldDefaults,
  compact = false,
  suppressAlert = false,
  revealSignal,
  onChange,
  onInvalidChange,
}: {
  events: readonly HarassmentEvent[];
  civ: string;
  walkTiles?: number;
  siteDistances?: Partial<SiteDistances>;
  mapGoldDefaults?: HarassmentMapGoldDefaults;
  compact?: boolean;
  suppressAlert?: boolean;
  /** 外部请求展开并定位聚焦的递增信号；仅在渲染期派生展开态，绝不改写草稿或事件。 */
  revealSignal?: number;
  onChange: (next: HarassmentEvent[]) => void;
  onInvalidChange?: (invalid: boolean) => void;
}) {
  const uid = useId().replace(/:/g, '');
  const seqRef = useRef(0);
  const nextId = () => {
    seqRef.current += 1;
    return `h-${uid}-${seqRef.current}`;
  };

  const externalKey = useMemo(() => encodeHarassmentParam(events), [events]);
  const [syncedKey, setSyncedKey] = useState(externalKey);
  const [rows, setRows] = useState<HarassmentEventDraftRow[]>(() => events.map((ev, i) => eventToDraftRow(ev, `init-${i}`)));
  const [open, setOpen] = useState(() => events.length > 0);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const [syncedReveal, setSyncedReveal] = useState(revealSignal ?? 0);
  if (revealSignal !== undefined && revealSignal !== syncedReveal) {
    setSyncedReveal(revealSignal);
    if (!open) setOpen(true);
  }
  useEffect(() => {
    if (!revealSignal) return;
    toggleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toggleRef.current?.focus({ preventScroll: true });
  }, [revealSignal]);

  if (externalKey !== syncedKey) {
    setSyncedKey(externalKey);
    setRows(events.map((ev, i) => eventToDraftRow(ev, `sync-${i}-${externalKey.length}`)));
    if (events.length > 0 && !open) setOpen(true);
  }

  const supportsThirdGold = mapGoldDefaults?.thirdGoldToTcTiles != null;
  const validation = useMemo(() => validateHarassmentEventDrafts(rows, { supportsThirdGold }), [rows, supportsThirdGold]);

  useEffect(() => {
    onInvalidChange?.(!validation.valid);
  }, [validation.valid, onInvalidChange]);

  const commitRows = (nextRows: HarassmentEventDraftRow[]) => {
    setRows(nextRows);
    const res = validateHarassmentEventDrafts(nextRows, { supportsThirdGold });
    if (res.valid) {
      setSyncedKey(encodeHarassmentParam(res.events));
      onChange(res.events);
    }
  };

  const goldRelocateCount = rows.filter((r) => r.type === 'gold_relocate').length;
  const atMaxTotal = rows.length >= MAX_HARASSMENT_EVENTS;
  const atMaxGoldRelocate = goldRelocateCount >= MAX_GOLD_RELOCATE_EVENTS;

  const addRaidShelter = () => {
    if (atMaxTotal) return;
    setOpen(true);
    commitRows([...rows, eventToDraftRow({ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }, nextId())]);
  };

  const addGoldRelocate = () => {
    if (atMaxTotal || atMaxGoldRelocate) return;
    setOpen(true);
    commitRows([...rows, eventToDraftRow({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' }, nextId())]);
  };

  const applyPreset = (preset: HarassmentPresetDef) => {
    if (atMaxTotal) return;
    if (preset.event.type === 'gold_relocate' && atMaxGoldRelocate) return;
    setOpen(true);
    commitRows([...rows, eventToDraftRow({ ...preset.event }, nextId())]);
  };

  const clearAll = () => {
    commitRows([]);
  };

  const updateRow = (idx: number, patch: Partial<HarassmentEventDraftRow>) => {
    const nextRows = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    commitRows(nextRows);
  };

  const deleteRow = (idx: number) => {
    const nextRows = rows.filter((_, i) => i !== idx);
    commitRows(nextRows);
  };

  const summaryText =
    rows.length === 0 ? '无骚扰（顺风基线）' : validation.valid ? summarizeHarassmentEvents(validation.events) : `含未修正草稿（共 ${rows.length} 条）`;

  const limitHint = atMaxTotal
    ? `已达单方案上限（${MAX_HARASSMENT_EVENTS} / ${MAX_HARASSMENT_EVENTS} 条），删除任一条后可继续添加。`
    : atMaxGoldRelocate
      ? `「主金被压转次金」单方案上限 1 条（已添加 1 条），仍可继续添加「停采躲 TC」（剩余 ${MAX_HARASSMENT_EVENTS - rows.length} 条）。`
      : `单方案最多 ${MAX_HARASSMENT_EVENTS} 条事件（其中「主金被压转次金」最多 1 条）；全部按确定性 0.1 秒状态机实算。`;

  const bodyId = `sbx-harass-body-${uid}`;

  return (
    <section
      className={`ds-card ds-grid-2 sbx-harass-panel${compact ? ' is-compact' : ''}`}
      aria-label="外部骚扰情景配置"
      data-testid="sandbox-harassment-panel"
    >
      <button
        ref={toggleRef}
        type="button"
        className="sbx-harass-toggle ds-subcard ds-row-wrap"
        aria-expanded={open}
        aria-controls={bodyId}
        data-testid="harass-toggle"
        onClick={() => setOpen((x) => !x)}
      >
        <span className="sbx-harass-toggle-title ds-row-sm">
          <Icon name="shield-half" />
          <span>外部骚扰情景</span>
        </span>
        <span className={`sbx-harass-count num nw${rows.length > 0 ? ' is-active' : ''}`} data-testid="harass-count-pill">
          {rows.length} / {MAX_HARASSMENT_EVENTS} 条
        </span>
        <span className="sbx-harass-summary ds-field-label">{summaryText}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} className="ic sbx-harass-chevron" />
      </button>

      {open && (
        <div id={bodyId} className="sbx-harass-body ds-grid-2">
          {!validation.valid && (
            <div className="sbx-harass-alert ds-row" role={suppressAlert ? 'status' : 'alert'} data-testid="harass-alert">
              <Icon name="circle-alert" />
              <div>
                <strong>外部骚扰参数有误（已保留当前草稿，修正前暂停复制分享链接）</strong>
                <ul>
                  {validation.summaryErrors.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div className="sbx-harass-bar ds-row-wrap">
            <div className="sbx-harass-presets" aria-label="高频骚扰预设">
              {HARASSMENT_PRESETS.map((preset) => {
                const disabled = atMaxTotal || (preset.event.type === 'gold_relocate' && atMaxGoldRelocate);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="sbx-harass-preset"
                    data-harass-preset={preset.id}
                    disabled={disabled}
                    onClick={() => applyPreset(preset)}
                  >
                    <span>{preset.titleZh}</span>
                    <span className="sbx-harass-preset-sub ds-field-label">{preset.subZh}</span>
                  </button>
                );
              })}
            </div>
            {rows.length > 0 && (
              <button type="button" className="sbx-harass-btn is-ghost nw" data-testid="harass-clear-all" onClick={clearAll}>
                <Icon name="rotate-ccw" />
                <span>清空全部骚扰</span>
              </button>
            )}
          </div>

          <div className="sbx-harass-bar ds-row-wrap">
            <button type="button" className="sbx-harass-btn is-warn" disabled={atMaxTotal} data-testid="harass-add-raid" onClick={addRaidShelter}>
              <Icon name="plus" />
              <span>添加「停采躲 TC」</span>
            </button>
            <button
              type="button"
              className="sbx-harass-btn is-link"
              disabled={atMaxTotal || atMaxGoldRelocate}
              data-testid="harass-add-relocate"
              onClick={addGoldRelocate}
            >
              <Icon name="plus" />
              <span>添加「主金被压转次金」</span>
            </button>
          </div>

          <p className="sbx-harass-limit ds-muted-xs" data-testid="harass-limit-hint">
            {limitHint}
          </p>

          {rows.length === 0 ? (
            <p className="sbx-harass-empty ds-muted-xs">当前未配置任何外部骚扰事件，时间线与无骚扰基线 100% 一致。可点上方高频预设或自定义添加事件。</p>
          ) : (
            <div className="sbx-harass-list ds-grid-2-sm">
              {rows.map((row, idx) => (
                <HarassmentEventCard
                  key={row.id}
                  row={row}
                  index={idx}
                  idPrefix={uid}
                  civ={civ}
                  walkTiles={walkTiles}
                  siteDistances={siteDistances}
                  mapGoldDefaults={mapGoldDefaults}
                  errors={validation.rowErrors[idx] ?? {}}
                  onChange={(patch) => updateRow(idx, patch)}
                  onDelete={() => deleteRow(idx)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
