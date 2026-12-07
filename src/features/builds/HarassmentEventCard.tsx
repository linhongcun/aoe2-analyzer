/**
 * 单条外部骚扰事件卡（停采躲 TC / 主金被压转次金，issue 1954）。
 * 严守无障碍：条件绑定 aria-describedby（合法时完全移除）、行内错误不挂 role="alert"、44x44 触控热区、零 Unicode 箭头。
 */
import type { KeyboardEvent } from 'react';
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
  let nextIdx: number;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIdx = (idx + 1) % values.length;
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIdx = (idx - 1 + values.length) % values.length;
  else if (event.key === 'Home') nextIdx = 0;
  else if (event.key === 'End') nextIdx = values.length - 1;
  else return;
  event.preventDefault();
  onPick(values[nextIdx]!);
  const group = event.currentTarget.closest('[role="radiogroup"]');
  const buttons = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
  buttons?.[nextIdx]?.focus();
}

export function HarassmentEventCard({
  row,
  index,
  idPrefix,
  civ,
  walkTiles = 4,
  siteDistances,
  mapGoldDefaults,
  errors,
  onChange,
  onDelete,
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
    const countId = `${baseId}-cnt`;
    const durId = `${baseId}-dur`;
    const countTrim = row.countText.trim();
    const durTrim = row.durationText.trim();
    const isZeroCount = !errors.countText && countTrim === '0';
    const isZeroDur = !errors.durationText && durTrim === '0';
    const taskValues = RAID_TASK_OPTIONS.map((x) => x.value);

    return (
      <article className="sbx-ev-card is-raid-shelter ds-grid-2-sm" data-testid={`harass-card-${index}`} data-ev-type="raid_shelter">
        <header className="sbx-ev-head ds-row-between">
          <div className="sbx-ev-title ds-row-sm">
            <span className="sbx-ev-tag is-raid">停采躲 TC</span>
            <span>
              事件 <span className="num nw">{index + 1}</span>
            </span>
          </div>
          <button type="button" className="sbx-ev-del ds-surface ds-center" aria-label={`删除事件 ${index + 1}`} data-testid={`harass-del-${index}`} onClick={onDelete}>
            <Icon name="x" />
          </button>
        </header>

        <div className="sbx-ev-grid ds-grid-2">
          <div className="sbx-ev-field">
            <label className="sbx-ev-label ds-inline-wrap" htmlFor={atId}>
              触发时刻（MM:SS 或秒，0–3600）
            </label>
            <input
              id={atId}
              type="text"
              inputMode="text"
              className="sbx-ev-input num"
              value={row.atText}
              placeholder="10:30"
              aria-invalid={errors.atText ? 'true' : undefined}
              aria-describedby={errors.atText ? `${atId}-err` : undefined}
              data-testid={`harass-at-${index}`}
              onChange={(e) => onChange({ atText: e.target.value })}
            />
            {errors.atText && (
              <p id={`${atId}-err`} className="sbx-field-err ds-field-label">
                {errors.atText}
              </p>
            )}
          </div>

          <div className="sbx-ev-field">
            <label className="sbx-ev-label ds-inline-wrap" htmlFor={countId}>
              受扰人数（0–80 人）
            </label>
            <input
              id={countId}
              type="text"
              inputMode="numeric"
              className="sbx-ev-input num"
              value={row.countText}
              placeholder="4"
              aria-invalid={errors.countText ? 'true' : undefined}
              aria-describedby={errors.countText ? `${countId}-err` : undefined}
              data-testid={`harass-count-${index}`}
              onChange={(e) => onChange({ countText: e.target.value })}
            />
            {errors.countText ? (
              <p id={`${countId}-err`} className="sbx-field-err ds-field-label">
                {errors.countText}
              </p>
            ) : isZeroCount ? (
              <p className="sbx-ev-hint is-zero ds-muted-xs">人数为 0 时将跳过全过程，与无骚扰基线一致</p>
            ) : null}
          </div>

          <div className="sbx-ev-field is-span2">
            <label className="sbx-ev-label ds-inline-wrap" htmlFor={durId}>
              抵 TC 后驻留（0–600 秒）
            </label>
            <div className="sbx-ev-input-row ds-row-wrap">
              <input
                id={durId}
                type="text"
                inputMode="numeric"
                className="sbx-ev-input num"
                value={row.durationText}
                placeholder="30"
                aria-invalid={errors.durationText ? 'true' : undefined}
                aria-describedby={errors.durationText ? `${durId}-err` : undefined}
                data-testid={`harass-dur-${index}`}
                onChange={(e) => onChange({ durationText: e.target.value })}
              />
              <div className="sbx-ev-chips ds-wrap" aria-label="快捷驻留时长">
                {DURATION_PRESETS.map((sec) => {
                  const active = durTrim === String(sec);
                  return (
                    <button
                      key={sec}
                      type="button"
                      className={`sbx-ev-chip num nw${active ? ' is-on' : ''}`}
                      aria-pressed={active}
                      onClick={() => onChange({ durationText: String(sec) })}
                    >
                      {sec} 秒
                    </button>
                  );
                })}
              </div>
            </div>
            {errors.durationText ? (
              <p id={`${durId}-err`} className="sbx-field-err ds-field-label">
                {errors.durationText}
              </p>
            ) : isZeroDur ? (
              <p className="sbx-ev-hint is-zero ds-muted-xs">驻留为 0 秒时跳过往返，与无骚扰基线一致</p>
            ) : null}
          </div>

          <div className="sbx-ev-field is-span2">
            <span className="sbx-ev-label ds-inline-wrap" id={`${baseId}-task-lbl`}>
              受扰陆地工种
            </span>
            <div className="sbx-ev-radios ds-wrap" role="radiogroup" aria-labelledby={`${baseId}-task-lbl`}>
              {RAID_TASK_OPTIONS.map((opt) => {
                const checked = row.task === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    className="sbx-ev-radio nw"
                    onKeyDown={(e) => roamRadios(e, taskValues, row.task, (task) => onChange({ task }))}
                    onClick={() => onChange({ task: opt.value })}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </article>
    );
  }

  // 主金被压转次金事件卡
  const secId = `${baseId}-sec`;
  const walkId = `${baseId}-walk`;
  const effectiveCiv = civ || 'Generic';
  const normCamp = normalizeMiningDropOffBuilding(effectiveCiv);
  const campQuote = resolveCivBuildingQuote(effectiveCiv, ECO, normCamp.buildingId, 1);
  const campDesc = describeCivMiningCamp(effectiveCiv, campQuote);
  const supportsThird = mapGoldDefaults?.thirdGoldToTcTiles != null;
  const sd = resolveSiteDistances(walkTiles, siteDistances);
  const previewDist = resolveGoldRelocateDistances(
    {
      type: 'gold_relocate',
      atSec: 720,
      campStrategy: row.campStrategy,
      targetSite: supportsThird ? row.targetSite : 'secondary',
      secondaryGoldToTcTiles: row.secTilesText.trim() && !errors.secTilesText ? Number(row.secTilesText.trim()) : undefined,
      relocateWalkTiles: row.walkTilesText.trim() && !errors.walkTilesText ? Number(row.walkTilesText.trim()) : undefined,
    },
    sd,
    mapGoldDefaults,
  );
  const campStrategies: readonly GoldRelocateCampStrategy[] = ['build_camp', 'walk_tc'];
  const siteOptions: readonly GoldRelocateTargetSite[] = ['secondary', 'third'];

  return (
    <article className="sbx-ev-card is-gold-relocate ds-grid-2-sm" data-testid={`harass-card-${index}`} data-ev-type="gold_relocate">
      <header className="sbx-ev-head ds-row-between">
        <div className="sbx-ev-title ds-row-sm">
          <span className="sbx-ev-tag is-relocate">主金被压转次金</span>
          <span>
            事件 <span className="num nw">{index + 1}</span>
          </span>
        </div>
        <button type="button" className="sbx-ev-del ds-surface ds-center" aria-label={`删除事件 ${index + 1}`} data-testid={`harass-del-${index}`} onClick={onDelete}>
          <Icon name="x" />
        </button>
      </header>

      <div className="sbx-ev-grid ds-grid-2">
        <div className="sbx-ev-field">
          <label className="sbx-ev-label ds-inline-wrap" htmlFor={atId}>
            触发时刻（MM:SS 或秒，0–3600）
          </label>
          <input
            id={atId}
            type="text"
            inputMode="text"
            className="sbx-ev-input num"
            value={row.atText}
            placeholder="12:00"
            aria-invalid={errors.atText ? 'true' : undefined}
            aria-describedby={errors.atText ? `${atId}-err` : undefined}
            data-testid={`harass-at-${index}`}
            onChange={(e) => onChange({ atText: e.target.value })}
          />
          {errors.atText && (
            <p id={`${atId}-err`} className="sbx-field-err ds-field-label">
              {errors.atText}
            </p>
          )}
        </div>

        <div className="sbx-ev-field is-span2">
          <span className="sbx-ev-label ds-inline-wrap" id={`${baseId}-camp-lbl`}>
            次金营地应对策略
          </span>
          <div className="sbx-ev-radios ds-wrap" role="radiogroup" aria-labelledby={`${baseId}-camp-lbl`}>
            <button
              type="button"
              role="radio"
              aria-checked={row.campStrategy === 'build_camp'}
              tabIndex={row.campStrategy === 'build_camp' ? 0 : -1}
              className="sbx-ev-radio"
              data-testid={`harass-camp-build-${index}`}
              onKeyDown={(e) => roamRadios(e, campStrategies, row.campStrategy, (campStrategy) => onChange({ campStrategy }))}
              onClick={() => onChange({ campStrategy: 'build_camp' })}
            >
              <span>补建新{campDesc.nameZh}</span>
              <span className="sbx-ev-radio-sub num nw">
                （{campDesc.costTextZh}
                {campQuote.popBonus > 0 ? ` · +${campQuote.popBonus} 人口` : ''}）
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={row.campStrategy === 'walk_tc'}
              tabIndex={row.campStrategy === 'walk_tc' ? 0 : -1}
              className="sbx-ev-radio"
              data-testid={`harass-camp-walk-${index}`}
              onKeyDown={(e) => roamRadios(e, campStrategies, row.campStrategy, (campStrategy) => onChange({ campStrategy }))}
              onClick={() => onChange({ campStrategy: 'walk_tc' })}
            >
              不补营长途回 TC
            </button>
          </div>
          <p className="sbx-ev-hint ds-muted-xs" data-testid={`harass-camp-summary-${index}`}>
            当前文明实算口径：{campDesc.summaryZh}
          </p>
        </div>

        {supportsThird && mapGoldDefaults && (
          <div className="sbx-ev-field is-span2">
            <span className="sbx-ev-label ds-inline-wrap" id={`${baseId}-site-lbl`}>
              目标矿点（{mapGoldDefaults.mapName}）
            </span>
            <div className="sbx-ev-radios ds-wrap" role="radiogroup" aria-labelledby={`${baseId}-site-lbl`}>
              <button
                type="button"
                role="radio"
                aria-checked={row.targetSite !== 'third'}
                tabIndex={row.targetSite !== 'third' ? 0 : -1}
                className="sbx-ev-radio"
                data-testid={`harass-site-secondary-${index}`}
                onKeyDown={(e) => roamRadios(e, siteOptions, row.targetSite, (targetSite) => onChange({ targetSite }))}
                onClick={() => onChange({ targetSite: 'secondary' })}
              >
                {mapGoldDefaults.thirdGoldIsOutsideWall === false ? '副金' : '墙内次金'}（
                <span className="num nw">{mapGoldDefaults.secondaryGoldToTcTiles} 格</span>）
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={row.targetSite === 'third'}
                tabIndex={row.targetSite === 'third' ? 0 : -1}
                className="sbx-ev-radio"
                data-testid={`harass-site-third-${index}`}
                onKeyDown={(e) => roamRadios(e, siteOptions, row.targetSite, (targetSite) => onChange({ targetSite }))}
                onClick={() => onChange({ targetSite: 'third' })}
              >
                {mapGoldDefaults.thirdGoldIsOutsideWall === false ? '三金' : '墙外三金'}（
                <span className="num nw">{mapGoldDefaults.thirdGoldToTcTiles} 格</span>）
              </button>
            </div>
          </div>
        )}

        <div className="sbx-ev-field is-span2">
          <label className="sbx-ev-label ds-inline-wrap" htmlFor={secId}>
            <span>次金回 TC 单程（格，1–60）</span>
            <span className="sbx-ev-src ds-tone-muted">{previewDist.secondarySourceLabelZh}</span>
          </label>
          <div className="sbx-ev-input-row ds-row-wrap">
            <input
              id={secId}
              type="text"
              inputMode="decimal"
              className="sbx-ev-input num"
              value={row.secTilesText}
              placeholder={`默认 ${previewDist.secondaryGoldToTcTiles} 格`}
              aria-invalid={errors.secTilesText ? 'true' : undefined}
              aria-describedby={errors.secTilesText ? `${secId}-err` : undefined}
              data-testid={`harass-sec-tiles-${index}`}
              onChange={(e) => onChange({ secTilesText: e.target.value })}
            />
            {row.secTilesText.trim() !== '' && (
              <button type="button" className="sbx-ev-reset nw" onClick={() => onChange({ secTilesText: '' })}>
                恢复默认
              </button>
            )}
          </div>
          {errors.secTilesText && (
            <p id={`${secId}-err`} className="sbx-field-err ds-field-label">
              {errors.secTilesText}
            </p>
          )}
        </div>

        <div className="sbx-ev-field is-span2">
          <label className="sbx-ev-label ds-inline-wrap" htmlFor={walkId}>
            <span>主金</span>
            <Icon name="arrow-right" className="ic sbx-inline-ic" />
            <span>次金转场单程（格，1–60）</span>
            <span className="sbx-ev-src ds-tone-muted">{previewDist.relocateSourceLabelZh}</span>
          </label>
          <div className="sbx-ev-input-row ds-row-wrap">
            <input
              id={walkId}
              type="text"
              inputMode="decimal"
              className="sbx-ev-input num"
              value={row.walkTilesText}
              placeholder={`默认 ${previewDist.relocateWalkTiles} 格`}
              aria-label="主金至次金转场单程（格，1–60）"
              aria-invalid={errors.walkTilesText ? 'true' : undefined}
              aria-describedby={errors.walkTilesText ? `${walkId}-err` : undefined}
              data-testid={`harass-walk-tiles-${index}`}
              onChange={(e) => onChange({ walkTilesText: e.target.value })}
            />
            {row.walkTilesText.trim() !== '' && (
              <button type="button" className="sbx-ev-reset nw" onClick={() => onChange({ walkTilesText: '' })}>
                恢复默认
              </button>
            )}
          </div>
          {errors.walkTilesText && (
            <p id={`${walkId}-err`} className="sbx-field-err ds-field-label">
              {errors.walkTilesText}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
