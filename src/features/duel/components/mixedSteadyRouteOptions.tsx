/** 混编稳态双侧与单侧 B 共用路线选项构建器（issue 2625）：含 1-3 兵种缩略图、断图重试与巨投忽略标注。 */
import { useState } from 'react';
import type { Core } from '../../../data/core';
import { TREBUCHET_UNIT_ID } from '../../../domain/gameIds';
import { img } from '../../../shared/ui/art';
import type { EntityOptionItem } from '../../../shared/ui/EntityOptionPicker';
import { Icon } from '../../../shared/ui/Icon';
import type { MixedSteadyRouteOption } from '../logic/mixedSteadyLoad';

function RouteUnitThumb({ pic, ignored }: { readonly pic?: number | string | null; readonly ignored: boolean }) {
  const key = pic !== undefined && pic !== null && String(pic) !== '' ? String(pic) : '';
  const [prevKey, setPrevKey] = useState(key);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  if (prevKey !== key) {
    setPrevKey(key);
    setFailedKey(null);
  }
  const cls = `eop-route-unit${ignored ? ' is-ignored' : ''}`;
  if (key && failedKey !== key) {
    return (
      <span className={cls} aria-hidden="true">
        <img
          key={key}
          data-pic-key={key}
          className="uico"
          src={img(`units/${key}.webp`)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={(e) => {
            if (e.currentTarget.dataset.picKey === key) setFailedKey(key);
          }}
        />
      </span>
    );
  }
  return (
    <span className={`${cls} uop-noico`} aria-hidden="true">
      <Icon name="swords" />
    </span>
  );
}

export function RouteUnitThumbs({
  unitIds,
  unitById,
}: {
  readonly unitIds: readonly number[];
  readonly unitById: Core['unitById'];
}) {
  return (
    <span className="eop-route-thumbs" aria-hidden="true">
      {unitIds.map((uid) => (
        <RouteUnitThumb key={uid} pic={unitById[uid]?.pic} ignored={uid === TREBUCHET_UNIT_ID} />
      ))}
    </span>
  );
}

export function buildMixedSteadyRouteOptions(
  options: readonly MixedSteadyRouteOption[],
  unitById: Core['unitById'],
): EntityOptionItem[] {
  return options.map((opt) => {
    const hasTreb = opt.unitIds.includes(TREBUCHET_UNIT_ID);
    const unitNames = opt.unitIds.map((uid) => unitById[uid]?.zh ?? `单位 ${uid}`).join('、');
    const ariaParts = [opt.label];
    if (hasTreb) ariaParts.push('PK 不含巨投');
    if (unitNames && unitNames !== opt.label) ariaParts.push(`含 ${unitNames}`);
    return {
      value: opt.key,
      label: opt.label,
      ariaLabel: ariaParts.join('，'),
      badges: hasTreb ? [{ text: 'PK 不含巨投', tone: 'warn' }] : undefined,
      icon: <RouteUnitThumbs unitIds={opt.unitIds} unitById={unitById} />,
      dataAttrs: { 'data-route-key': opt.key },
    };
  });
}
