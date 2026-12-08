/**
 * #/builds 共享地图环境选择器条（issue 1868）。
 * 置于「01 选择文明」下方、「02 选择开局战术」上方，跨经典模板 / 自定义规划 / 收藏对照透传生效。
 */
import { Link } from 'react-router-dom';
import { BUILD_MAP_TIER_LABELS, buildPureMapModelHref, mapNominalMineCaps, MODELED_BUILD_MAPS, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import { resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { DistanceTier, MapHerdPresetId } from '../../domain/mapModelTypes';
import { Icon } from '../../shared/ui/Icon';
import { radioKeyboard } from '../../shared/ui/radioKeyboard';
import './buildMapEnv.css';

const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];

export interface BuildMapNotice {
  readonly text: string;
  readonly catalogMap?: { readonly id: string; readonly name: string; readonly hasPhysicalModel?: boolean } | null;
}

export interface BuildMapEnvBarProps {
  readonly env: ResolvedBuildMapEnv;
  readonly activeHerd?: MapHerdPresetId;
  readonly statusNotice?: BuildMapNotice | null;
  readonly onSelectMap: (mapId: string | null) => void;
  readonly onSelectTier: (tier: DistanceTier) => void;
}

export function BuildMapEnvBar({ env, activeHerd = 'sheep', statusNotice, onSelectMap, onSelectTier }: BuildMapEnvBarProps) {
  const isModeled = env.kind === 'modeled' && env.model !== null;
  const caps = mapNominalMineCaps(env.model);
  const calibration = env.model ? resolveMapCalibrationSummary(env.model) : null;
  const mapDetailHref = buildPureMapModelHref(env.model?.mapId ?? null, env.tier, activeHerd);

  return (
    <section className={`bo-map-env${isModeled ? ' is-modeled' : ''}`} aria-labelledby="bo-map-env-title" data-testid="build-map-env-bar">
      <div className="bo-map-env-top">
        <div className="bo-map-env-head">
          <Icon name="map" />
          <h3 id="bo-map-env-title">地图环境</h3>
          <span className={`bo-map-pill nw${isModeled ? ' is-link' : ''}`}>{isModeled ? '1v1 物理模型' : '默认兼容模式'}</span>
        </div>

        <div className="bo-map-controls">
          <div className="bo-map-seg" role="radiogroup" aria-label="地图环境" onKeyDown={radioKeyboard}>
            <button type="button" role="radio" aria-checked={!isModeled} className={!isModeled ? 'is-on' : undefined} onClick={() => onSelectMap(null)}>
              通用标准陆图
            </button>
            {MODELED_BUILD_MAPS.map((model) => {
              const checked = env.mapId === model.mapId;
              return (
                <button
                  key={model.mapId}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  className={checked ? 'is-on' : undefined}
                  onClick={() => onSelectMap(model.mapId)}
                >
                  {model.name} <span className="num nw">1v1</span>
                </button>
              );
            })}
          </div>

          {isModeled && (
            <div className="bo-map-tier-wrap">
              <span className="bo-map-tier-label">布局档位</span>
              <div className="bo-map-seg is-compact" role="radiogroup" aria-label="布局档位" onKeyDown={radioKeyboard}>
                {TIERS.map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    role="radio"
                    aria-checked={env.tier === tier}
                    className={env.tier === tier ? 'is-on' : undefined}
                    onClick={() => onSelectTier(tier)}
                  >
                    {BUILD_MAP_TIER_LABELS[tier]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {isModeled && env.model && (
        <div className="bo-map-summary" data-testid="build-map-env-summary">
          <p>
            {env.model.topology.enclosedKind === 'open' ? (
              calibration?.state === 'calibrated' ? (
                <>
                  开放地形无预置围墙 ·{' '}
                  {caps?.gold !== null && caps?.gold !== undefined && caps?.stone !== null && caps?.stone !== undefined && (
                    <>
                      名义主矿 <span className="num nw">{caps.gold.toLocaleString('zh-CN')} 金</span> /{' '}
                      <span className="num nw">{caps.stone.toLocaleString('zh-CN')} 石</span>（<span className="nw">.dat / RMS</span>） ·{' '}
                    </>
                  )}
                  <span className="num nw">{calibration.sampleMatchCount} 局</span> <span className="nw">DE {calibration.dataBuild}</span> 排位实测校准（
                  <span className="num nw">P10 / P50 / P90</span>） · {!env.model.topology.hasWater ? '无水体 · ' : ''}
                  站距已单次注入模型（不重复扣行军）
                </>
              ) : (
                <>
                  开放地形无预置围墙 ·{' '}
                  {caps?.gold !== null && caps?.gold !== undefined && caps?.stone !== null && caps?.stone !== undefined && (
                    <>
                      名义主矿 <span className="num nw">{caps.gold.toLocaleString('zh-CN')} 金</span> /{' '}
                      <span className="num nw">{caps.stone.toLocaleString('zh-CN')} 石</span>（
                      {env.model.rmsAnchor.scriptFile.split('/').pop() ?? `${env.model.en}.rms`} 估算）·{' '}
                    </>
                  )}
                  {calibration && calibration.sampleMatchCount > 0 ? (
                    <>
                      <span className="num nw">{calibration.sampleMatchCount} 局</span>同版实测直线下界（未满{' '}
                      <span className="num nw">30 局</span>校准门槛） ·{' '}
                    </>
                  ) : (
                    <>RMS 脚本约束区间（0 局实测） · </>
                  )}
                  {!env.model.topology.hasWater ? '无水体 · ' : ''}
                  站距已单次注入模型（不重复扣行军）
                </>
              )
            ) : calibration?.state === 'calibrated' ? (
              <>
                {env.model.startingAssets.freeEarlyEnclosure ? '墙内封闭免早期木栅栏围家 · ' : ''}
                {caps?.gold !== null && caps?.gold !== undefined && caps?.stone !== null && caps?.stone !== undefined && (
                  <>
                    名义主矿 <span className="num nw">{caps.gold.toLocaleString('zh-CN')} 金</span> /{' '}
                    <span className="num nw">{caps.stone.toLocaleString('zh-CN')} 石</span>（<span className="nw">.dat / RMS</span>） ·{' '}
                  </>
                )}
                <span className="num nw">{calibration.sampleMatchCount} 局</span> <span className="nw">DE {calibration.dataBuild}</span> 排位实测校准（
                <span className="num nw">P10 / P50 / P90</span>） · {!env.model.topology.hasWater ? '无水体 · ' : ''}
                墙内采集与次金站距已单次注入模型（不重复扣行军）
              </>
            ) : (
              <>
                {env.model.startingAssets.freeEarlyEnclosure ? '墙内封闭免早期木栅栏围家 · ' : ''}
                {caps?.gold !== null && caps?.gold !== undefined && caps?.stone !== null && caps?.stone !== undefined && (
                  <>
                    名义主矿 <span className="num nw">{caps.gold.toLocaleString('zh-CN')} 金</span> /{' '}
                    <span className="num nw">{caps.stone.toLocaleString('zh-CN')} 石</span>
                    （RMS 估算） ·{' '}
                  </>
                )}
                {!env.model.topology.hasWater ? '无水体 · ' : ''}
                站距已单次注入模型（不重复扣行军）
              </>
            )}
          </p>
          <Link className="bo-map-model-link nw" to={mapDetailHref}>
            查看{env.model.name}物理模型
            <Icon name="arrow-right" />
          </Link>
        </div>
      )}

      {statusNotice && (
        <div className="bo-map-status" role="status" data-testid="build-map-env-status">
          <Icon name="info" />
          <span>{statusNotice.text}</span>
          {statusNotice.catalogMap && (
            <Link className="bo-map-status-link nw" to={`/maps?map=${encodeURIComponent(statusNotice.catalogMap.id)}`}>
              {statusNotice.catalogMap.hasPhysicalModel ? `查看${statusNotice.catalogMap.name}物理模型` : `查看${statusNotice.catalogMap.name}简介`}
              <Icon name="arrow-right" />
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
