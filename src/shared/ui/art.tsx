/** 游戏美术图标（文明/单位/科技/属性/DLC），本地 public/img */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { entityCivLink } from '../../domain/civRoute';
import type { Building, Civ, Cost, Tech, Unit } from '../../domain/types';
import type { FamilyEntry } from '../../domain/family';
import { DLCS } from '../../domain/dlc';
import { AGE_ZH, RES_ZH } from '../../domain/ratings';
import { Icon, type IconName } from './Icon';

export const img = (p: string) => `${import.meta.env.BASE_URL}img/${p}`;

type FetchPriority = 'high' | 'low' | 'auto';
const imgPriorityAttr = (fetchPriority?: FetchPriority): Record<string, string> => (fetchPriority ? { fetchpriority: fetchPriority } : {});

export const CivIcon = ({ c, alt, eager = false, fetchPriority }: { c: Pick<Civ, 'en'>; alt?: string; eager?: boolean; fetchPriority?: FetchPriority }) => (
  <img
    className="ico"
    src={img(`civs/${c.en.toLowerCase()}.webp`)}
    alt={alt ?? c.en}
    width={96}
    height={96}
    loading={eager ? 'eager' : 'lazy'}
    {...imgPriorityAttr(fetchPriority)}
  />
);
export const UnitIcon = ({ u, big, eager = false, fetchPriority }: { u: Unit; big?: boolean; eager?: boolean; fetchPriority?: FetchPriority }) => (
  <img
    className={big ? 'uico big' : 'uico'}
    src={img(`units/${u.pic}.webp`)}
    alt=""
    width={128}
    height={128}
    loading={eager ? 'eager' : 'lazy'}
    decoding={eager ? 'sync' : 'async'}
    {...imgPriorityAttr(fetchPriority)}
  />
);
export const TechIcon = ({ t, big, eager = false, fetchPriority }: { t: Pick<Tech, 'pic'>; big?: boolean; eager?: boolean; fetchPriority?: FetchPriority }) => (
  <img
    className={big ? 'uico big' : 'uico'}
    src={img(`techs/${t.pic}.webp`)}
    alt=""
    width={128}
    height={128}
    loading={eager ? 'eager' : 'lazy'}
    {...imgPriorityAttr(fetchPriority)}
  />
);
/** 单位链接；传入 elite 时表示“普通+精锐”合并条目，名称后带「精锐」小标 */
export const UnitLink = ({ u, elite, civ, civLabel }: { u: Unit; elite?: Unit; civ?: string; civLabel?: string }) => (
  <Link className="ulink" to={entityCivLink('unit', u.id, civ)} title={elite ? `${u.zh} / ${elite.zh}` : undefined}>
    <UnitIcon u={u} />
    {u.zh}
    {civLabel && `（${civLabel}）`}
    {elite && <EliteBadge />}
  </Link>
);
export const EliteBadge = () => (
  <span className="ebadge" title="含精锐版本">
    精锐
  </span>
);
/** 合并精锐后的单位链接列表 */
export const UnitLinks = ({ list }: { list: FamilyEntry[] }) => (
  <>
    {list.map((x) => (
      <UnitLink key={x.u.id} u={x.u} elite={x.elite} />
    ))}
  </>
);
export const TechLink = ({ t }: { t: Tech }) => (
  <Link className="ulink tlink" to={`/tech/${t.id}`}>
    <TechIcon t={t} />
    {t.zh}
  </Link>
);

const STAT_IMG_ALIASES: Record<string, string> = {
  gar: 'garrison',
  regenPerMin: 'regen',
};

const STAT_LINE_ICONS: Record<string, IconName> = {
  los: 'eye',
  acc: 'crosshair',
  dps: 'swords',
  bdr: 'shield-half',
  minr: 'move-horizontal',
  barm: 'castle',
  'ignore-armor': 'sword',
};

/** 属性图标；支持游戏美术图标与 Lucide 线性图标双源渲染，k 为空时返回 null 不留占位。 */
export const StatIcon = ({
  k,
  t,
  loading = 'eager',
  decoding = 'sync',
}: {
  k: string;
  t?: string;
  loading?: 'eager' | 'lazy';
  decoding?: 'sync' | 'async' | 'auto';
}) => {
  if (!k) return null;
  const lineIcon = STAT_LINE_ICONS[k];
  if (lineIcon) return <Icon name={lineIcon} className="si si-line" />;
  const file = STAT_IMG_ALIASES[k] ?? k;
  return (
    <img
      className="si"
      src={img(`stats/${file}.webp`)}
      alt={t ?? k}
      title={t === '' ? undefined : (t ?? k)}
      width={40}
      height={40}
      loading={loading}
      decoding={decoding}
    />
  );
};

export const RK: Record<string, string> = { Food: 'food', Wood: 'wood', Gold: 'gold', Stone: 'stone' };
export function CostView({ c }: { c: Cost }) {
  const e = Object.entries(c).filter(([, v]) => v);
  if (!e.length) return <>—</>;
  return (
    <>
      {e.map(([k, v], i) => (
        <span key={k}>
          {i > 0 && ' '}
          {RK[k] ? (
            <span className="res">
              <StatIcon k={RK[k]} t={RES_ZH[k]} />
              {v}
            </span>
          ) : (
            `${v} ${k}`
          )}
        </span>
      ))}
    </>
  );
}
export const costText = (c: Cost) =>
  Object.entries(c)
    .map(([k, v]) => `${v} ${RES_ZH[k] ?? k}`)
    .join(' + ') || '—';

export const AgeImg = ({ age, className = 'dlci', draggable }: { age: number; className?: string; draggable?: boolean }) => {
  const zh = AGE_ZH[age] ?? '';
  return <img className={className} src={img(`ages/${age}.webp`)} alt={zh} title={zh} draggable={draggable} />;
};
export const DlcImg = ({
  i,
  className = 'dlci',
  loading,
  decoding,
}: {
  i: number;
  className?: string;
  loading?: 'eager' | 'lazy';
  decoding?: 'sync' | 'async' | 'auto';
}) => {
  const d = DLCS[i]!;
  return (
    <img
      className={className}
      src={img(`dlc/${i}.webp`)}
      alt={`${d.zh} ${d.en}`}
      title={`${d.zh} · ${d.en} (${d.year})`}
      loading={loading}
      decoding={decoding}
    />
  );
};
function DlcBadge({ i }: { i: number | null }) {
  if (i == null) return null;
  const d = DLCS[i]!;
  return (
    <span className="dlcb" title={`${d.zh} · ${d.en} (${d.year})`}>
      <DlcImg i={i} />
    </span>
  );
}
export function DlcBadgeL({ i }: { i: number | null }) {
  if (i == null) return null;
  const d = DLCS[i]!;
  return (
    <span className="dlcb big" title={`${d.en} (${d.year})`}>
      <DlcImg i={i} />
      <span>
        {d.zh} · {d.year}
      </span>
    </span>
  );
}

/** 科技独立免费更新与未核实状态也显式展示，不冒用资料片图标。 */
export function TechReleaseBadge({ t, large = false }: { t: Pick<Tech, 'dlc' | 'introducedUpdate'>; large?: boolean }) {
  if (t.introducedUpdate || t.dlc === null)
    return (
      <span className="tag" data-tech-release={t.introducedUpdate ? 'update' : 'none'}>
        {t.introducedUpdate ? `免费更新 · ${t.introducedUpdate}` : '首发版本未标注'}
      </span>
    );
  return large ? <DlcBadgeL i={t.dlc} /> : <DlcBadge i={t.dlc} />;
}

export const BuildingIcon = ({ b, big, eager = false, fetchPriority }: { b: Pick<Building, 'pic'>; big?: boolean; eager?: boolean; fetchPriority?: FetchPriority }) => (
  <img
    className={big ? 'uico big' : 'uico'}
    src={img(`buildings/${b.pic}.webp`)}
    alt=""
    width={128}
    height={128}
    loading={eager ? 'eager' : 'lazy'}
    {...imgPriorityAttr(fetchPriority)}
  />
);
export const BuildingLink = ({ b }: { b: Building }) => (
  <Link className="ulink bl" to={`/building/${b.id}`}>
    <BuildingIcon b={b} />
    {b.zh}
  </Link>
);

export interface EntityThumbProps {
  readonly pic?: number | string | null;
  readonly size?: 'sm' | 'md';
  readonly invalid?: boolean;
  readonly dimmed?: boolean;
  readonly className?: string;
}

/** 通用建筑/科技缩略图（issue 2625）：支持缺图占位与 A->B->A 换键重试，忽略迟到错误。 */
function EntityArtThumb({
  folder,
  fallbackIcon,
  pic,
  size = 'sm',
  invalid = false,
  dimmed = false,
  className,
}: EntityThumbProps & { readonly folder: 'buildings' | 'techs'; readonly fallbackIcon: IconName }) {
  const key = pic !== undefined && pic !== null && String(pic) !== '' ? String(pic) : '';
  const [prevKey, setPrevKey] = useState(key);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  if (prevKey !== key) {
    setPrevKey(key);
    setFailedKey(null);
  }
  const cls = `${size === 'md' ? ' uop-av-md' : ''}${invalid ? ' is-invalid' : ''}${dimmed ? ' is-dimmed' : ''}${className ? ` ${className}` : ''}`;
  if (key && failedKey !== key) {
    return (
      <img
        key={key}
        data-pic-key={key}
        className={`uico uop-av${cls}`}
        src={img(`${folder}/${key}.webp`)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={(e) => {
          if (e.currentTarget.dataset.picKey === key) setFailedKey(key);
        }}
      />
    );
  }
  return (
    <span className={`uop-noico${cls}`} aria-hidden="true">
      <Icon name={fallbackIcon} />
    </span>
  );
}

export const BuildingThumb = (props: EntityThumbProps) => (
  <EntityArtThumb {...props} folder="buildings" fallbackIcon="castle" />
);

export const TechThumb = (props: EntityThumbProps) => (
  <EntityArtThumb {...props} folder="techs" fallbackIcon="flask-conical" />
);
