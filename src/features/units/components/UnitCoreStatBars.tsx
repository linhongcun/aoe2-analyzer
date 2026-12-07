/** 7 项双列四行属性条网格（含双层进度条、基础刻度线、外置夹紧胶囊与四类来源；零 Router 依赖，issue 1941）。 */
import { Fragment, type ReactNode } from 'react';
import { mainAttackType } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { Unit } from '../../../domain/types';
import { fmtTrim2, type UnitCoreGridStatKey, type UnitCorePreviewResult, type UnitCoreStatDelta } from '../../../domain/unitCorePreview';
import { clampRadarRatio, statBarScale, type UnitPortraitArchetype } from '../../../domain/unitPortrait';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { RangeB, rangeB } from '../../../shared/ui/RangeB';
import { RangeHelp } from '../../../shared/ui/RangeHelp';
import { CoreDeltaParts } from './unitCoreDeltaParts';

function CoreBaseRef({ delta }: { delta: UnitCoreStatDelta }) {
  return (
    <span className="ud-core-base-ref">
      基础 <span className="num nw">{delta.baseText}</span>
    </span>
  );
}

function previewSub(delta: UnitCoreStatDelta | null, extra?: ReactNode): ReactNode {
  if (!delta) return extra ?? null;
  return (
    <>
      {extra}
      {extra ? ' · ' : ''}
      <CoreBaseRef delta={delta} />
    </>
  );
}

function EliteDelta({ n, hp }: { n: number | undefined; hp?: boolean }) {
  if (n == null || n === 0) return null;
  const good = n > 0;
  const text = `${n > 0 ? '+' : ''}${hp ? formatHp(n) : Math.round(n * 100) / 100}`;
  return (
    <span className={good ? 'ud-up' : 'ud-down'}>
      相对普通 <span className="num nw">{text}</span>
    </span>
  );
}

function StatBarTile({
  stat,
  icon,
  label,
  valueText,
  scaleText,
  baseRatio,
  currentRatio,
  clampKind,
  clampNoteText,
  delta,
  hasComparison,
  sub,
  action,
}: {
  stat: UnitCoreGridStatKey;
  icon: IconName;
  label: string;
  valueText: string;
  scaleText: string;
  baseRatio: number;
  currentRatio: number;
  clampKind: 'high' | 'negative' | null;
  clampNoteText: string | null;
  delta: UnitCoreStatDelta | null;
  hasComparison: boolean;
  sub?: ReactNode;
  action?: ReactNode;
}) {
  const fillPct = Math.round(currentRatio * 1000) / 10;
  const basePct = Math.round(baseRatio * 1000) / 10;
  const fillTone =
    clampKind === 'high'
      ? ' is-warn'
      : clampKind === 'negative'
        ? ' is-bad'
        : hasComparison && delta
          ? delta.tone === 'bad'
            ? ' is-bad'
            : ' is-good'
          : '';
  return (
    <div className={action ? 'ud-stat ud-bar-tile has-action' : 'ud-stat ud-bar-tile'} data-stat={stat}>
      <div className="ud-stat-lab">
        <Icon name={icon} />
        <span>{label}</span>
      </div>
      <div className="ud-stat-val-row ds-wrap">
        <div className="ud-stat-val">
          <span className="num nw">{valueText}</span>
        </div>
        <span className="ud-bar-scale nw">/ {scaleText}</span>
        {clampNoteText && (
          <span className={`ud-clamp-pill is-${clampKind}`} data-t={`stat-clamp-${stat}`}>
            {clampNoteText}
          </span>
        )}
      </div>
      <div className="ud-bar-track" aria-hidden="true">
        <div className={`ud-bar-fill${fillTone}`} style={{ width: `${fillPct}%` }} />
        {hasComparison && delta && <span className="ud-bar-base-mark" style={{ left: `${basePct}%` }} />}
      </div>
      {hasComparison && delta ? <CoreDeltaParts parts={delta.parts} /> : null}
      {sub ? <div className="ud-stat-sub">{sub}</div> : null}
      {action}
    </div>
  );
}

export function UnitCoreStatBars({
  u,
  base,
  elite,
  meleeForm,
  archetype,
  preview,
}: {
  u: Unit;
  base: Unit;
  elite: boolean;
  meleeForm?: boolean;
  archetype: UnitPortraitArchetype;
  preview?: UnitCorePreviewResult;
}) {
  const hasComparison = Boolean(preview);
  const rangeLike = preview ? { rng: preview.grid.rng.value, rngB: preview.rngB ?? undefined } : u;
  const minr = preview ? preview.minr : u.minr;
  const rangeParts: ReactNode[] = [];
  if (preview) {
    if (rangeB(rangeLike) !== null) rangeParts.push(<RangeB key="rngb" u={rangeLike} />);
    if (minr > 0) {
      rangeParts.push(
        <span key="minr">
          最小射程 <span className="num nw">{fmtTrim2(minr)}</span>
        </span>,
      );
    }
    if (preview.grid.rng.delta) rangeParts.push(<CoreBaseRef key="base" delta={preview.grid.rng.delta} />);
  }
  const hasRangeSub = preview ? rangeParts.length > 0 : (elite && u.rng !== base.rng) || rangeB(u) !== null || Boolean(u.minr);
  const rangeSub = hasRangeSub ? (
    preview ? (
      <>
        {rangeParts.map((part, index) => (
          <Fragment key={index}>
            {index > 0 ? ' · ' : null}
            {part}
          </Fragment>
        ))}
      </>
    ) : (
      <>
        <EliteDelta n={elite ? u.rng - base.rng : undefined} />
        <RangeB u={u} />
        {u.minr ? (
          <span>
            最小射程 <span className="num nw">{u.minr}</span>
          </span>
        ) : null}
      </>
    )
  ) : undefined;

  const metric = (key: UnitCoreGridStatKey, rawBase: number, hp = false) => {
    const baseText = hp ? formatHp(rawBase) : String(rawBase);
    const cell = preview?.grid[key];
    const currentVal = cell ? cell.value : rawBase;
    const valueText = cell ? cell.valueText : baseText;
    const scale = statBarScale(key, archetype);
    const baseClamp = clampRadarRatio(rawBase, scale.max, baseText);
    const curClamp = clampRadarRatio(currentVal, scale.max, valueText);
    return {
      valueText,
      scaleText: scale.scaleText,
      baseRatio: baseClamp.ratio,
      currentRatio: curClamp.ratio,
      clampKind: curClamp.clampKind,
      clampNoteText: curClamp.clampNoteText,
      delta: cell?.delta ?? null,
    };
  };

  const hpM = metric('hp', u.hp, true);
  const atkM = metric('atk', u.atk);
  const maM = metric('ma', u.ma);
  const paM = metric('pa', u.pa);
  const spdM = metric('spd', u.spd);
  const rngM = metric('rng', u.rng);
  const losM = metric('los', u.los);

  const atkLabel = u.id === 331 ? '攻击力（展开态）' : archetype === 'suicide' ? '单次攻击' : '攻击力';

  return (
    <div className="ud-stat-bars ud-stat-grid">
      <StatBarTile
        stat="hp"
        icon="heart"
        label="生命值"
        {...hpM}
        hasComparison={hasComparison}
        sub={preview ? previewSub(hpM.delta) : <EliteDelta n={elite ? u.hp - base.hp : undefined} hp />}
      />
      <StatBarTile
        stat="atk"
        icon={mainAttackType(u) === '穿刺' ? 'bow-arrow' : 'sword'}
        label={atkLabel}
        {...atkM}
        hasComparison={hasComparison}
        sub={
          preview ? (
            previewSub(atkM.delta, meleeForm ? '近战攻击' : undefined)
          ) : meleeForm ? (
            '近战攻击'
          ) : (
            <EliteDelta n={elite ? u.atk - base.atk : undefined} />
          )
        }
      />
      <StatBarTile
        stat="ma"
        icon="shield"
        label={u.id === 331 ? '近战护甲（打包态）' : '近战护甲'}
        {...maM}
        hasComparison={hasComparison}
        sub={preview ? previewSub(maM.delta) : <EliteDelta n={elite ? u.ma - base.ma : undefined} />}
      />
      <StatBarTile
        stat="pa"
        icon="shield-half"
        label={u.id === 331 ? '穿刺护甲（打包态）' : '穿刺护甲'}
        {...paM}
        hasComparison={hasComparison}
        sub={preview ? previewSub(paM.delta) : <EliteDelta n={elite ? u.pa - base.pa : undefined} />}
      />
      <StatBarTile
        stat="spd"
        icon="footprints"
        label={u.id === 331 ? '移动速度（打包态）' : '移动速度'}
        {...spdM}
        hasComparison={hasComparison}
        sub={preview ? previewSub(spdM.delta) : <EliteDelta n={elite ? u.spd - base.spd : undefined} />}
      />
      <StatBarTile
        stat="rng"
        icon="crosshair"
        label={u.id === 331 ? '射程（展开态）' : '射程'}
        {...rngM}
        hasComparison={hasComparison}
        sub={rangeSub}
        action={<RangeHelp u={u} />}
      />
      <StatBarTile
        stat="los"
        icon="eye"
        label="视野"
        {...losM}
        hasComparison={hasComparison}
        sub={preview ? previewSub(losM.delta) : <EliteDelta n={elite ? u.los - base.los : undefined} />}
      />
    </div>
  );
}
