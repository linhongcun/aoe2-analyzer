/**
 * 单条外部骚扰事件卡（停采躲 TC / 主金被压转次金，issue 1954）。
 * 严守无障碍：条件绑定 aria-describedby（合法时完全移除）、行内错误不挂 role="alert"、44x44 触控热区、零 Unicode 箭头。
 */
import type { KeyboardEvent, ReactNode } from 'react';
import { ECO } from '../../data/eco';
import type { GoldRelocateCampStrategy, GoldRelocateTargetSite, HarassmentMapGoldDefaults, HarassmentTask } from '../../domain/buildHarassmentTypes';
import {
  describeCivMiningCamp,
  normalizeMiningDropOffBuilding,
  resolveGoldRelocateDistances,
  type HarassmentDraftRowErrors,
  type HarassmentEventDraftRow,
} from '../../domain/buildHarassment';
import { resolveCivBuildingQuote } from '../../domain/buildSim';
import { resolveSiteDistances, type SiteDistances } from '../../domain/buildSimPhysics';
import { Icon } from '../../shared/ui/Icon';

const RAID_TASK_OPTIONS: readonly { readonly value: HarassmentTask; readonly label: string }[] = [
  { value: 'wood', label: '伐木' },
  { value: 'gold', label: '采金' },
  { value: 'berries', label: '浆果' },
  { value: 'farm', label: '农田' },
  { value: 'stone', label: '采石' },
];
const DURATION_PRESETS = [20, 30, 45] as const;

function roamRadios<T extends string>(event: KeyboardEvent<HTMLButtonElement>, values: readonly T[], current: T, onPick: (next: T) => void) {
  const idx = values.indexOf(current);
  if (idx < 0) return;
  const k = event.key;
  const nextIdx =
    k === 'ArrowRight' || k === 'ArrowDown' ? (idx + 1) % values.length
    : k === 'ArrowLeft' || k === 'ArrowUp' ? (idx - 1 + values.length) % values.length
    : k === 'Home' ? 0
    : k === 'End' ? values.length - 1
    : -1;
  if (nextIdx < 0) return;
  event.preventDefault();
  onPick(values[nextIdx]!);
  event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIdx]?.focus();
}

function EvHeader({ tag, tagClass, index, onDelete }: { tag: string; tagClass: string; index: number; onDelete: () => void }) {
  return (
    <header className="sbx-ev-head ds-row-between">
      <div className="sbx-ev-title ds-row-sm">
        <span className={`sbx-ev-tag ${tagClass}`}>{tag}</span>
        <span>事件 <span className="num nw">{index + 1}</span></span>
      </div>
      <button type="button" className="sbx-ev-del ds-surface ds-center" aria-label={`删除事件 ${index + 1}`} data-testid={`harass-del-${index}`} onClick={onDelete}>
        <Icon name="x" />
      </button>
    </header>
  );
}

function EvTextField({
  id, label, value, placeholder, inputMode = 'text', ariaLabel, testId, error, zeroHint, span2, rowExtra, onChange,
}: {
  id: string;
  label: ReactNode;
  value: string;
  placeholder: string;
  inputMode?: 'text' | 'numeric' | 'decimal';
  ariaLabel?: string;
  testId: string;
  error?: string;
  zeroHint?: string;
  span2?: boolean;
  rowExtra?: ReactNode;
  onChange: (val: string) => void;
}) {
  const input = (
    <input
      id={id} type="text" inputMode={inputMode} className="sbx-ev-input num" value={value} placeholder={placeholder}
      aria-label={ariaLabel} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `${id}-err` : undefined}
      data-testid={testId} onChange={(e) => onChange(e.target.value)}
    />
  );
  return (
    <div className={`sbx-ev-field${span2 ? ' is-span2' : ''}`}>
      <label className="sbx-ev-label ds-inline-wrap" htmlFor={id}>{label}</label>
      {rowExtra !== undefined ? <div className="sbx-ev-input-row ds-row-wrap">{input}{rowExtra}</div> : input}
      {error ? <p id={`${id}-err`} className="sbx-field-err ds-field-label">{error}</p> : zeroHint ? <p className="sbx-ev-hint is-zero ds-muted-xs">{zeroHint}</p> : null}
    </div>
  );
}

function EvRadioGroup<T extends string>({
  labelId, label, value, options, onChange, extraClass = '', footer,
}: {
  labelId: string;
  label: ReactNode;
  value: T;
  options: readonly { value: T; label: ReactNode; testId?: string; checked?: boolean }[];
  onChange: (v: T) => void;
  extraClass?: string;
  footer?: ReactNode;
}) {
  const values = options.map((o) => o.value);
  return (
    <div className="sbx-ev-field is-span2">
      <span className="sbx-ev-label ds-inline-wrap" id={labelId}>{label}</span>
      <div className="sbx-ev-radios ds-wrap" role="radiogroup" aria-labelledby={labelId}>
        {options.map((opt) => {
          const checked = opt.checked ?? opt.value === value;
          return (
            <button
              key={opt.value} type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1}
              className={`sbx-ev-radio${extraClass}`} data-testid={opt.testId}
              onKeyDown={(e) => roamRadios(e, values, value, onChange)} onClick={() => onChange(opt.value)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {footer}
    </div>
  );
}

export function HarassmentEventCard({
  row, index, idPrefix, civ, walkTiles = 4, siteDistances, mapGoldDefaults, errors, onChange, onDelete,
}: {
  row: HarassmentEventDraftRow;
  index: number;
  idPrefix: string;
  civ: string;
  walkTiles?: number;
  siteDistances?: Partial<SiteDistances>;
  mapGoldDefaults?: HarassmentMapGoldDefaults;
  errors: HarassmentDraftRowErrors;
  onChange: (patch: Partial<HarassmentEventDraftRow>) => void;
  onDelete: () => void;
}) {
  const baseId = `${idPrefix}-ev-${index}`;
  const atId = `${baseId}-at`;

  if (row.type === 'raid_shelter') {
    const durTrim = row.durationText.trim();
    return (
      <article className="sbx-ev-card is-raid-shelter ds-grid-2-sm" data-testid={`harass-card-${index}`} data-ev-type="raid_shelter">
        <EvHeader tag="停采躲 TC" tagClass="is-raid" index={index} onDelete={onDelete} />
        <div className="sbx-ev-grid ds-grid-2">
          <EvTextField id={atId} label="触发时刻（MM:SS 或秒，0–3600）" value={row.atText} placeholder="10:30" testId={`harass-at-${index}`} error={errors.atText} onChange={(atText) => onChange({ atText })} />
          <EvTextField
            id={`${baseId}-cnt`} label="受扰人数（0–80 人）" value={row.countText} placeholder="4" inputMode="numeric"
            testId={`harass-count-${index}`} error={errors.countText}
            zeroHint={!errors.countText && row.countText.trim() === '0' ? '人数为 0 时将跳过全过程，与无骚扰基线一致' : undefined}
            onChange={(countText) => onChange({ countText })}
          />
          <EvTextField
            id={`${baseId}-dur`} label="抵 TC 后驻留（0–600 秒）" value={row.durationText} placeholder="30" inputMode="numeric" span2
            testId={`harass-dur-${index}`} error={errors.durationText}
            zeroHint={!errors.durationText && durTrim === '0' ? '驻留为 0 秒时跳过往返，与无骚扰基线一致' : undefined}
            onChange={(durationText) => onChange({ durationText })}
            rowExtra={
              <div className="sbx-ev-chips ds-wrap" aria-label="快捷驻留时长">
                {DURATION_PRESETS.map((sec) => {
                  const active = durTrim === String(sec);
                  return (
                    <button key={sec} type="button" className={`sbx-ev-chip num nw${active ? ' is-on' : ''}`} aria-pressed={active} onClick={() => onChange({ durationText: String(sec) })}>
                      {sec} 秒
                    </button>
                  );
                })}
              </div>
            }
          />
          <EvRadioGroup
            labelId={`${baseId}-task-lbl`} label="受扰陆地工种" value={row.task} extraClass=" nw"
            options={RAID_TASK_OPTIONS} onChange={(task) => onChange({ task })}
          />
        </div>
      </article>
    );
  }

  const effectiveCiv = civ || 'Generic';
  const normCamp = normalizeMiningDropOffBuilding(effectiveCiv);
  const campQuote = resolveCivBuildingQuote(effectiveCiv, ECO, normCamp.buildingId, 1);
  const campDesc = describeCivMiningCamp(effectiveCiv, campQuote);
  const supportsThird = mapGoldDefaults?.thirdGoldToTcTiles != null;
  const previewDist = resolveGoldRelocateDistances(
    {
      type: 'gold_relocate', atSec: 720, campStrategy: row.campStrategy, targetSite: supportsThird ? row.targetSite : 'secondary',
      secondaryGoldToTcTiles: row.secTilesText.trim() && !errors.secTilesText ? Number(row.secTilesText.trim()) : undefined,
      relocateWalkTiles: row.walkTilesText.trim() && !errors.walkTilesText ? Number(row.walkTilesText.trim()) : undefined,
    },
    resolveSiteDistances(walkTiles, siteDistances),
    mapGoldDefaults,
  );
  const resetBtn = (val: string, clear: () => void) =>
    val.trim() !== '' ? <button type="button" className="sbx-ev-reset nw" onClick={clear}>恢复默认</button> : null;

  return (
    <article className="sbx-ev-card is-gold-relocate ds-grid-2-sm" data-testid={`harass-card-${index}`} data-ev-type="gold_relocate">
      <EvHeader tag="主金被压转次金" tagClass="is-relocate" index={index} onDelete={onDelete} />
      <div className="sbx-ev-grid ds-grid-2">
        <EvTextField id={atId} label="触发时刻（MM:SS 或秒，0–3600）" value={row.atText} placeholder="12:00" testId={`harass-at-${index}`} error={errors.atText} onChange={(atText) => onChange({ atText })} />
        <EvRadioGroup<GoldRelocateCampStrategy>
          labelId={`${baseId}-camp-lbl`} label="次金营地应对策略" value={row.campStrategy}
          onChange={(campStrategy) => onChange({ campStrategy })}
          options={[
            {
              value: 'build_camp', testId: `harass-camp-build-${index}`,
              label: <><span>补建新{campDesc.nameZh}</span><span className="sbx-ev-radio-sub num nw">（{campDesc.costTextZh}{campQuote.popBonus > 0 ? ` · +${campQuote.popBonus} 人口` : ''}）</span></>,
            },
            { value: 'walk_tc', testId: `harass-camp-walk-${index}`, label: '不补营长途回 TC' },
          ]}
          footer={<p className="sbx-ev-hint ds-muted-xs" data-testid={`harass-camp-summary-${index}`}>当前文明实算口径：{campDesc.summaryZh}</p>}
        />
        {supportsThird && mapGoldDefaults && (
          <EvRadioGroup<GoldRelocateTargetSite>
            labelId={`${baseId}-site-lbl`} label={`目标矿点（${mapGoldDefaults.mapName}）`} value={row.targetSite}
            onChange={(targetSite) => onChange({ targetSite })}
            options={[
              {
                value: 'secondary', testId: `harass-site-secondary-${index}`, checked: row.targetSite !== 'third',
                label: <>{mapGoldDefaults.thirdGoldIsOutsideWall === false ? '副金' : '墙内次金'}（<span className="num nw">{mapGoldDefaults.secondaryGoldToTcTiles} 格</span>）</>,
              },
              {
                value: 'third', testId: `harass-site-third-${index}`, checked: row.targetSite === 'third',
                label: <>{mapGoldDefaults.thirdGoldIsOutsideWall === false ? '三金' : '墙外三金'}（<span className="num nw">{mapGoldDefaults.thirdGoldToTcTiles} 格</span>）</>,
              },
            ]}
          />
        )}
        <EvTextField
          id={`${baseId}-sec`} span2 inputMode="decimal" value={row.secTilesText} placeholder={`默认 ${previewDist.secondaryGoldToTcTiles} 格`}
          testId={`harass-sec-tiles-${index}`} error={errors.secTilesText} onChange={(secTilesText) => onChange({ secTilesText })}
          label={<><span>次金回 TC 单程（格，1–60）</span><span className="sbx-ev-src ds-tone-muted">{previewDist.secondarySourceLabelZh}</span></>}
          rowExtra={resetBtn(row.secTilesText, () => onChange({ secTilesText: '' }))}
        />
        <EvTextField
          id={`${baseId}-walk`} span2 inputMode="decimal" value={row.walkTilesText} placeholder={`默认 ${previewDist.relocateWalkTiles} 格`}
          ariaLabel="主金至次金转场单程（格，1–60）" testId={`harass-walk-tiles-${index}`} error={errors.walkTilesText} onChange={(walkTilesText) => onChange({ walkTilesText })}
          label={<><span>主金</span><Icon name="arrow-right" className="ic sbx-inline-ic" /><span>次金转场单程（格，1–60）</span><span className="sbx-ev-src ds-tone-muted">{previewDist.relocateSourceLabelZh}</span></>}
          rowExtra={resetBtn(row.walkTilesText, () => onChange({ walkTilesText: '' }))}
        />
      </div>
    </article>
  );
}
