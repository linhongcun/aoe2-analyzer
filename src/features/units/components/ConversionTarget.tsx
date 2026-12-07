import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Tech, Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { baselineIntervalText, CONVERSION_ANCHOR, conversionFacts, DEVOTION_ID, FAITH_ID, formatSigned, MONK_ID } from '../conversion';
import './unit-notes-traits.css';

const fields = ['chanceMod', 'minTimeMod', 'maxTimeMod'] as const;
const known = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

type ResistanceUnit = Pick<Unit, 'conversionResistance' | 'bengaliConversion'>;
type LayerKey = 'partial' | 'base' | 'bengali';

const layerProps = (key: LayerKey) => (key === 'bengali' ? { 'data-conversion-target': 'bengali' as const } : { 'data-conversion-layer': key });

export function hasConversionTargetTrait(unit: ResistanceUnit, civ?: string): boolean {
  const base = unit.conversionResistance;
  const partial = fields.some((key) => !known(base?.[key]));
  const zero = !partial && fields.every((key) => base?.[key] === 0);
  const bonus = !civ || civ === 'Bengalis' ? unit.bengaliConversion : undefined;
  return partial || !zero || Boolean(bonus);
}

function Sep() {
  return (
    <span className="ud-trait-sep" aria-hidden="true">
      ·
    </span>
  );
}

export function ConversionTarget({ unit, civ, techs }: { unit: Unit; civ?: string; techs: Tech[] }) {
  if (!hasConversionTargetTrait(unit, civ)) return null;
  const base = unit.conversionResistance;
  const partial = fields.some((key) => !known(base?.[key]));
  const zero = !partial && fields.every((key) => base?.[key] === 0);
  const bonus = !civ || civ === 'Bengalis' ? unit.bengaliConversion : undefined;
  const facts = conversionFacts(techs);
  const layers: { key: LayerKey; body: ReactNode }[] = [];

  const chance = base?.chanceMod;
  const minTime = base?.minTimeMod;
  const maxTime = base?.maxTimeMod;

  if (partial) {
    layers.push({
      key: 'partial',
      body: (
        <>
          <span className="ud-trait-pill is-warn">部分抗性数据缺失</span>
          <span>
            缺失项不补 <span className="num nw">0</span>
          </span>
          <Sep />
          <span>机会修正 {known(chance) ? <strong className="num nw">{chance}</strong> : '暂无数据'}</span>
          <Sep />
          <span>
            招降时间修正 {known(minTime) ? <strong className="num nw">{formatSigned(minTime)}</strong> : '暂无数据'} /{' '}
            {known(maxTime) ? <strong className="num nw">{formatSigned(maxTime)}</strong> : '暂无数据'}
          </span>
        </>
      ),
    });
  } else if (!zero) {
    const parts: ReactNode[] = [];
    if (known(chance) && chance !== 0) {
      parts.push(
        <span key="chance">
          机会修正 <strong className="num nw">{chance}</strong>
        </span>,
      );
    }
    if (known(minTime) && known(maxTime) && (minTime !== 0 || maxTime !== 0)) {
      parts.push(
        <span key="time">
          招降时间修正{' '}
          <strong className="num nw">
            {formatSigned(minTime)} / {formatSigned(maxTime)}
          </strong>
        </span>,
      );
    }
    layers.push({
      key: 'base',
      body: (
        <>
          <span className="ud-trait-pill is-link">自带抗性</span>
          {parts.map((part, index) => (
            <span key={index} className="ud-trait-inline-group ds-inline-sm">
              {index > 0 && <Sep />}
              {part}
            </span>
          ))}
        </>
      ),
    });
  }

  if (bonus) {
    layers.push({
      key: 'bengali',
      body: (
        <>
          <span className="ud-trait-pill is-civ">{civ ? '孟加拉加成' : '仅孟加拉适用'}</span>
          <span>
            招降时间修正{' '}
            <strong className="num nw">
              {formatSigned(bonus.minTimeMod)} / {formatSigned(bonus.maxTimeMod)}
            </strong>
          </span>
        </>
      ),
    });
  }

  const [first, ...rest] = layers;
  if (!first) return null;
  const devotionDelta = facts.devotion?.delta;
  const faithDelta = facts.faith?.delta;
  const deltaText = (delta: { min: number; max: number } | undefined) => (delta ? formatSigned(delta.min) + ' / ' + formatSigned(delta.max) : '待确认');

  return (
    <div className="ud-trait-row" data-trait="conversion" data-conversion-target="panel">
      <span className="ud-trait-label ds-row-sm ds-field-label">
        <Icon name={partial ? 'triangle-alert' : 'shield'} />
        招降抗性
      </span>
      <div className="ud-trait-main" {...layerProps(first.key)}>
        {first.body}
      </div>
      {rest.map((layer) => (
        <div key={layer.key} className="ud-trait-extra" {...layerProps(layer.key)}>
          {layer.body}
        </div>
      ))}
      <div className="ud-trait-links">
        <span className="ud-trait-links-label">修道院科技：</span>
        <Link to={'/tech/' + DEVOTION_ID}>
          虔诚（<span className="num nw">{deltaText(devotionDelta)}</span>）
        </Link>
        <Sep />
        <Link to={'/tech/' + FAITH_ID}>
          信念（<span className="num nw">{deltaText(faithDelta)}</span>）
        </Link>
        <Sep />
        <Link to={'/unit/' + MONK_ID + '#' + CONVERSION_ANCHOR}>
          僧侣招降机制（<span className="num nw">{baselineIntervalText()}</span>）
        </Link>
      </div>
    </div>
  );
}
