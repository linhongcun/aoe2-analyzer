import { useId, type ReactNode, type Ref } from 'react';
import { formatGames } from '../../domain/ladder';
import { ALL_MAPS, ARABIA_SOLO, ARABIA_TEAM, SLICES, type SliceKey, type StatsResult } from '../../domain/ladderStats';
import { Icon } from '../ui/Icon';
import './stats-panel.css';

export function StatsPanel({
  title,
  mapOnly = false,
  selected,
  onSelect,
  children,
}: {
  title: string;
  mapOnly?: boolean;
  selected?: SliceKey;
  onSelect: (key: SliceKey) => void;
  children: ReactNode;
}) {
  const id = useId();
  const slice = selected && SLICES[selected];
  const Heading = mapOnly ? 'h4' : 'h2';
  return (
    <section className="stats-panel" aria-labelledby={id}>
      <Heading id={id} className="stats-heading">
        <Icon name={mapOnly ? 'map' : 'database'} />
        {title}
      </Heading>
      <div className="stats-conditions">
        <label>
          <span>模式</span>
          <select
            value={slice ? slice.mode : ''}
            onChange={(event) => onSelect(event.target.value === '1v1' ? ARABIA_SOLO : mapOnly || (slice && slice.map === 'arabia') ? ARABIA_TEAM : ALL_MAPS)}
          >
            {!slice && (
              <option value="" disabled>
                请选择模式
              </option>
            )}
            <option value="4v4">
              {slice && slice.mode === '4v4'
                ? '4v4 随机地图'
                : `4v4 随机地图 · ${mapOnly || (slice && slice.map === 'arabia') ? '阿拉伯' : '全图'} · Elo 1200–1400`}
            </option>
            <option value="1v1">{slice && slice.mode === '1v1' ? '1v1 随机地图' : '1v1 随机地图 · 阿拉伯 · 全 Elo'}</option>
          </select>
        </label>
        {mapOnly ? (
          <div>
            <span>地图</span>
            <strong>阿拉伯</strong>
          </div>
        ) : (
          <label>
            <span>地图</span>
            <select
              value={slice ? slice.map : ''}
              onChange={(event) => onSelect(event.target.value === 'all' ? ALL_MAPS : slice && slice.mode === '1v1' ? ARABIA_SOLO : ARABIA_TEAM)}
            >
              {!slice && (
                <option value="" disabled>
                  请选择地图
                </option>
              )}
              <option value="all">{slice && slice.mode === '1v1' ? '全图 · 4v4 随机地图 · Elo 1200–1400' : '全图'}</option>
              <option value="arabia">阿拉伯</option>
            </select>
          </label>
        )}
        <div>
          <span>Elo 档</span>
          <strong className="num nw">{slice ? slice.eloLabel : '—'}</strong>
        </div>
        <div>
          <span>统计窗口</span>
          <strong className="nw">
            近 <span className="num">90 天</span>
          </strong>
        </div>
      </div>
      {children}
    </section>
  );
}

export function StatsVersion({ pin, label = '指定版本' }: { pin: string; label?: string }) {
  return (
    <details className="stats-version">
      <summary>
        {label}{' '}
        <span className="nw">
          {pin.slice(0, 8)}…{pin.slice(-8)}
        </span>
      </summary>
      <code>{pin}</code>
    </details>
  );
}

export function StatsSource({ sliceKey }: { sliceKey: SliceKey }) {
  return (
    <div className="stats-source">
      <a href={SLICES[sliceKey].source} rel="noopener noreferrer" target="_blank">
        <Icon name="external-link" />在 AoE2Scout 查看此条件（新标签页）
      </a>
    </div>
  );
}

export function StatsFeedback({
  result,
  error,
  onRetry,
  onUnpin,
  focusTarget,
  retryTarget,
  mapOnly = false,
  children,
}: {
  result: StatsResult | null;
  error?: string;
  onRetry?: () => void;
  onUnpin?: () => void;
  focusTarget?: Ref<HTMLHeadingElement>;
  retryTarget?: Ref<HTMLButtonElement>;
  mapOnly?: boolean;
  children?: ReactNode;
}) {
  const status = result?.status ?? 'unsupported';
  const slice = result && SLICES[result.requestedKey];
  const Heading = mapOnly ? 'h5' : 'h3';
  const title =
    status === 'ready'
      ? '旧快照 · 非当前平衡'
      : status === 'loading'
        ? '正在读取此条件的统计…'
        : status === 'static-read-error'
          ? '此条件的统计资源读取失败，请重试。'
          : status === 'version-unavailable'
            ? '此条件的资料版本不可用'
            : status === 'unsupported'
              ? '无法识别统计条件'
              : '此条件暂无统计';
  const description = status === 'never-published' ? '此条件尚无已核验数据。' : status === 'no-public-version' ? '此条件当前没有可用的已核验数据。' : error;
  return (
    <>
      <p className="stats-announcement" role="status" aria-live="polite" aria-atomic="true">
        {slice && `${slice.modeLabel} · ${slice.mapLabel} · ${slice.eloLabel}。`}
        {title}
        {description ? `。${description}` : ''}
      </p>
      <div className="stats-feedback" data-testid="stats-feedback" data-status={status}>
        <Heading ref={focusTarget} tabIndex={-1} className="stats-state-title">
          {status !== 'ready' && <Icon name={status === 'static-read-error' ? 'triangle-alert' : status === 'version-unavailable' ? 'info' : 'database'} />}
          {title}
        </Heading>
        {description && <p>{description}</p>}
        {(status === 'version-unavailable' || status === 'static-read-error') && result?.requestedVersion && <StatsVersion pin={result.requestedVersion} />}
        {status === 'static-read-error' && (
          <button type="button" onClick={onRetry} ref={retryTarget}>
            <Icon name="rotate-ccw" />
            重试
          </button>
        )}
        {status === 'version-unavailable' && (
          <button className="stats-unpin" type="button" onClick={onUnpin}>
            不指定版本查看
          </button>
        )}
        {result?.status === 'ready' && (
          <>
            <p data-testid="ladder-cutoff">
              <span className="nw">
                对局统计截至 <time className="num">{result.provenance.to}</time>
              </span>
              {' · '}适用补丁未知
            </p>
            <p className="nw">
              最近成功获取 <time className="num">{result.provenance.fetchedAt}</time>
            </p>
            <StatsVersion pin={result.effectiveVersion} label="来源 AoE2Scout · 本站快照版本" />
          </>
        )}
        {children}
      </div>
      {result && <StatsSource sliceKey={result.requestedKey} />}
    </>
  );
}

export function StatsSample({ result }: { result: Extract<StatsResult, { status: 'ready' }> }) {
  return (
    <p data-testid="ladder-sample">
      <span className="num nw">{result.sample.civilizations} 个文明</span>
      {' · '}
      <span className="num nw">{formatGames(result.sample.appearances)} 玩家出场人次</span>
    </p>
  );
}
