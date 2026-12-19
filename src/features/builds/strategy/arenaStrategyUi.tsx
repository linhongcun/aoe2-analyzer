/** 竞技场 1v1 策略面板复用展示原语（仅限竞技场懒包内部消费，不混入阿拉伯或冷入口）。 */
import type { ReactNode } from 'react';
import { formatMapTiles1 } from '../../../domain/mapMetricFormat';
import type { MapEnemyGoldPosition } from '../../../domain/mapModelTypes';
import type { ArenaBadgeTone, SandboxArenaStrategyModel } from '../../../domain/sandboxArenaStrategyTypes';
import type { Cost } from '../../../domain/types';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';

export const fmt = (val: number | null | undefined, maxDecimals = 1) =>
  val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals });
export const fmtInt = (val: number | null | undefined) => (val == null ? '—' : Math.round(val).toLocaleString('en-US'));
export const fmtTiles = (val: number | null | undefined) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: 2 }));
export const fmtCost = (c: Cost | { food?: number; wood?: number; gold?: number; stone?: number } | null | undefined): string => {
  if (!c) return '—';
  const f = 'Food' in c ? c.Food : c.food;
  const w = 'Wood' in c ? c.Wood : c.wood;
  const g = 'Gold' in c ? c.Gold : c.gold;
  const s = 'Stone' in c ? c.Stone : c.stone;
  const parts = [f && `${Math.round(f)} 食`, w && `${Math.round(w)} 木`, g && `${Math.round(g)} 金`, s && `${Math.round(s)} 石`].filter(Boolean);
  return parts.length ? parts.join(' + ') : '—';
};

export const TONE_CLS: Record<ArenaBadgeTone, string> = { good: 'is-good', warn: 'is-warn', bad: 'is-bad', neutral: 'is-neutral' };

export function ArenaRadioSeg<T extends string | number>({
  label,
  value,
  options,
  variant = 'seg',
  testIdPrefix,
  onChange,
}: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly (readonly [T, string])[];
  readonly variant?: 'seg' | 'chip';
  readonly testIdPrefix?: string;
  readonly onChange: (val: T) => void;
}) {
  const wrapCls = variant === 'chip' ? 'sbx-arena-chip-row' : 'sbx-ms-seg';
  const btnCls = variant === 'chip' ? 'sbx-arena-chip num nw' : 'sbx-ms-seg-btn';
  return (
    <div className={wrapCls} role="radiogroup" aria-label={label} onKeyDown={radioKeyboard}>
      {options.map(([val, text]) => (
        <button
          key={String(val)}
          type="button"
          role="radio"
          aria-checked={value === val}
          className={`${btnCls}${value === val ? ' is-on' : ''}`}
          data-testid={testIdPrefix ? `${testIdPrefix}-${val}` : undefined}
          onClick={() => onChange(val)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function ArenaBackGoldNote({
  goldpos,
  backGoldDistribution,
  backGoldRef,
  prefix,
  testId,
}: {
  readonly goldpos: MapEnemyGoldPosition;
  readonly backGoldDistribution: SandboxArenaStrategyModel['backGoldDistribution'];
  readonly backGoldRef: SandboxArenaStrategyModel['backGoldRef'];
  readonly prefix?: string;
  readonly testId?: string;
}) {
  if ((goldpos !== 'unknown' && goldpos !== 'back') || (!backGoldDistribution && !backGoldRef?.sample)) return null;
  const sample = backGoldRef?.sample;
  return (
    <p className="sbx-arena-backgold-note" data-testid={testId}>
      <Icon name="info" className="ic sbx-ms-mini-ic" />
      {backGoldDistribution ? (
        <span>
          {prefix}
          <span className="num nw">{backGoldDistribution.sampleMatchCount} 局</span> <span className="nw">DE {backGoldDistribution.dataBuild}</span> 非前向主金实测分位：最近石墙外缘中位{' '}
          <strong className="num nw">{formatMapTiles1(backGoldDistribution.nearestWallExt.p50)} 格</strong>（
          <span className="num nw">P10–P90 {formatMapTiles1(backGoldDistribution.nearestWallExt.p10)}–{formatMapTiles1(backGoldDistribution.nearestWallExt.p90)} 格</span>）
          {backGoldDistribution.enemyGateWallExt && (
            <>、朝敌前门墙段外缘中位 <strong className="num nw">{formatMapTiles1(backGoldDistribution.enemyGateWallExt.p50)} 格</strong>（
              <span className="num nw">P10–P90 {formatMapTiles1(backGoldDistribution.enemyGateWallExt.p10)}–{formatMapTiles1(backGoldDistribution.enemyGateWallExt.p90)} 格</span>）</>
          )}。
        </span>
      ) : sample ? (
        <span>
          {prefix ?? '背金样本'}（{prefix ? `${sample.version} ` : ''}对局 <span className="num nw">{sample.matchId}</span> {sample.playerLabelZh}）：最近侧墙隔墙{' '}
          <strong className="num nw">{fmtTiles(sample.nearestSideWallAcrossTiles)} 格</strong>、朝敌前门墙段隔墙{' '}
          <strong className="num nw">{fmtTiles(sample.enemyFacingGateWallAcrossTiles)} 格</strong>。
        </span>
      ) : null}
    </p>
  );
}

export function ArenaAgeLockCard({
  testId,
  message,
  primaryIcon,
  primaryLabel,
  primaryTestId,
  onPrimary,
  extra,
}: {
  readonly testId: string;
  readonly message: string;
  readonly primaryIcon: IconName;
  readonly primaryLabel: string;
  readonly primaryTestId?: string;
  readonly onPrimary: () => void;
  readonly extra?: ReactNode;
}) {
  return (
    <div className="sbx-arena-lock-card" data-testid={testId}>
      <div className="sbx-ms-banner is-warn">
        <Icon name="triangle-alert" />
        <span>{message}</span>
      </div>
      <div className="sbx-arena-lock-actions">
        <button type="button" className="sbx-ms-btn is-primary" onClick={onPrimary} data-testid={primaryTestId}>
          <Icon name={primaryIcon} />
          <span>{primaryLabel}</span>
        </button>
        {extra}
      </div>
    </div>
  );
}
