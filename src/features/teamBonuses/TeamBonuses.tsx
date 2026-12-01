import { playerTeamNote, teamPrereqLabel } from '../../domain/teamSourceLabels';
export { playerTeamNote, teamPrereqLabel } from '../../domain/teamSourceLabels';
import { useEffect, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../data';
import { useCore } from '../../data/hooks';
import {
  TEAM_BONUS_DATA,
  TEAM_EFFECT_ZH,
  TEAM_TARGETS,
  TEAM_TARGET_ZH,
  decodeTeamBonuses,
  defaultTeamBonusConfig,
  encodeTeamBonuses,
  setTeamResearched,
  teamBonusErrors,
  teamBonusSources,
  teamTargetMatch,
  teamTechnologyStatus,
  updateTeamRoster,
  type TeamBonusConfig,
  type TeamProvider,
  type TeamTargetSource,
  type TeamTechnologyRow,
  type TeamPermanentRow,
} from '../../domain/teamBonuses';
import { AGE_ZH, RES_ZH } from '../../domain/ratings';
import type { Core } from '../../data';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { TeamSections } from '../../shared/ui/TeamSections';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolFooter } from '../../shared/ui/ToolShell';
import { Linked, Loading } from '../../shared/ui/widgets';
import { useShareLink } from '../../shared/ui/useShareLink';
import { teamFitHrefFromRoster } from '../../domain/teamTransfer';
import { useTeamPlanDestination } from '../../shared/utils/useTeamPlanDestination';
import { readTeamViewSearch, rememberTeamViewSearch } from '../../shared/utils/teamViewState';
import { stripTeamViewSearch, teamViewHref } from '../../shared/utils/teamViewRoute';
import './teamBonuses.css';

export default function TeamBonuses() {
  const location = useLocation(),
    navigate = useNavigate(),
    core = useCore();
  const domainSearch = stripTeamViewSearch(location.search);
  const decoded = useMemo(() => decodeTeamBonuses(domainSearch), [domainSearch]);
  const {
    copy,
    status,
    manualLink,
    reset: resetShare,
    announce,
    statusProps,
  } = useShareLink({
    stateKey: location.search,
    successMessage: '阵容链接已复制，包含玩家顺序、筛选和此页的研究状态。',
    failureMessage: '自动复制失败，请手动复制下方链接。',
  });
  useEffect(() => {
    if (!decoded.locked) rememberTeamViewSearch('bonuses', domainSearch);
  }, [decoded.locked, domainSearch]);
  const config = decoded.config,
    sources = teamBonusSources(config);
  const valid = !decoded.locked && !teamBonusErrors(config).length;
  const stateRecord =
    location.state && typeof location.state === 'object' && !Array.isArray(location.state) ? (location.state as Record<string, unknown>) : null;
  const explicit = typeof stateRecord?.tbRosterExplicit === 'boolean' ? stateRecord.tbRosterExplicit : Boolean(domainSearch && !decoded.locked);
  const roster = valid && explicit ? config.players : [];
  const planDestination = useTeamPlanDestination(roster, 'team-bonuses');
  const fitSearch = readTeamViewSearch('fit');
  const bonusesSearch = readTeamViewSearch('bonuses');
  const planSearch = readTeamViewSearch('plan');
  const destinations = {
    fit: { to: fitSearch === null ? teamFitHrefFromRoster(roster) : teamViewHref('fit', fitSearch) },
    bonuses: { to: teamViewHref('bonuses', bonusesSearch ?? domainSearch) },
    plan: planSearch === null ? planDestination : { to: teamViewHref('plan', planSearch) },
  };
  const rosterNote = !valid ? 'empty' : explicit ? 'normal' : 'default-placeholder';
  const update = (next: TeamBonusConfig, rosterEdited = false) => {
    if (decoded.locked) return;
    const nextExplicit = rosterEdited ? true : explicit;
    navigate(
      teamViewHref('bonuses', encodeTeamBonuses(next)),
      { replace: true, state: { ...(stateRecord ?? {}), tbRosterExplicit: nextExplicit } },
    );
    resetShare();
  };
  const reset = () => {
    const search = '?' + encodeTeamBonuses(defaultTeamBonusConfig());
    navigate(teamViewHref('bonuses', search), { replace: true, state: { ...(stateRecord ?? {}), tbRosterExplicit: false } });
    announce('阵容已重置。', search);
  };
  const share = async () => {
    if (!valid) return;
    await copy(() => {
      const url = new URL(document.baseURI);
      url.hash = teamViewHref('bonuses', encodeTeamBonuses(config));
      return url.href;
    });
  };
  if (!core) return <Loading />;
  const permanent = sources.permanent.filter((row) => teamTargetMatch(row.source, config) === 'match');
  const technologies = sources.technologies.filter((row) => teamTargetMatch(row.source, config) === 'match');
  const unknownPermanent = sources.permanent.filter((row) => teamTargetMatch(row.source, config) === 'unknown');
  const unknownTechnologies = sources.technologies.filter((row) => teamTargetMatch(row.source, config) === 'unknown');
  return (
    <section className="pane team-bonuses-page" data-testid="team-bonuses-page">
      <ToolPageHeader
        crumb="团队加成"
        title="团队加成一屏汇总"
        description="选择队友文明，检查常驻效果与需要研究的团队科技。"
        subnav={<TeamSections destinations={destinations} roster={roster} rosterNote={rosterNote} step="bonuses" />}
        actions={[{ label: '复制队伍方案', icon: 'copy', disabled: !valid, onClick: () => void share() }]}
      />
      {decoded.locked && (
        <div className="team-error" role="alert">
          <p>{decoded.errors.join(' ')}</p>
          <p>损坏链接已锁定，重置后才能编辑。</p>
          <button className="btn" type="button" onClick={reset}>
            重置队伍方案
          </button>
        </div>
      )}
      {status && <p {...statusProps}>{status}</p>}
      {manualLink && (
        <label className="team-manual-link">
          手动复制队伍链接
          <textarea readOnly value={manualLink} rows={3} onFocus={(event) => event.target.select()} />
        </label>
      )}
      {!decoded.locked && (
        <div className="team-layout">
          <section className="team-panel" aria-labelledby="team-config-heading">
            <div className="team-heading">
              <h2 id="team-config-heading">玩家阵容</h2>
              <div className="team-roster-actions">
                <span className="team-number">{config.players.length} / 4 名玩家</span>
                <button
                  className="btn"
                  type="button"
                  disabled={config.players.length >= 4}
                  onClick={() => update(updateTeamRoster(config, [...config.players, config.players[0]!]), true)}
                >
                  <Icon name="plus" />
                  添加玩家
                </button>
              </div>
            </div>
            <div className="team-players">
              {config.players.map((civ, index) => (
                <div className="team-player" key={index}>
                  <label htmlFor={`team-player-${index}`}>
                    玩家 {index + 1}
                    {index === 0 ? '（本人）' : ''}
                  </label>
                  <CivPicker
                    id={`team-player-${index}`}
                    label={`玩家 ${index + 1} 文明`}
                    value={civ}
                    onChange={(value) =>
                      update(
                        updateTeamRoster(
                          config,
                          config.players.map((old, at) => (at === index ? value : old)),
                        ),
                        true,
                      )
                    }
                  />
                  <button
                    className="btn"
                    type="button"
                    aria-label={`移除玩家 ${index + 1}`}
                    disabled={config.players.length === 1}
                    onClick={() =>
                      update(
                        updateTeamRoster(
                          config,
                          config.players.filter((_, at) => at !== index),
                        ),
                        true,
                      )
                    }
                  >
                    <Icon name="x" />
                    移除
                  </button>
                </div>
              ))}
            </div>

            <section className="team-filter-panel" aria-labelledby="team-filter-heading">
              <h2 id="team-filter-heading">时代与查看范围</h2>
              <div className="team-filters">
                <label>
                  当前时代
                  <select value={config.age} onChange={(event) => update(updateTeamRoster(config, config.players, Number(event.target.value)))}>
                    {[1, 2, 3, 4].map((age) => (
                      <option key={age} value={age}>
                        {AGE_ZH[age]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  目标类别
                  <select
                    value={config.target}
                    onChange={(event) => update({ ...config, target: event.target.value as TeamBonusConfig['target'], unit: null })}
                  >
                    {TEAM_TARGETS.map((target) => (
                      <option key={target} value={target}>
                        {TEAM_TARGET_ZH[target]}
                      </option>
                    ))}
                  </select>
                </label>
                {config.target === 'units' && (
                  <label>
                    具体单位
                    <select
                      value={config.unit ?? ''}
                      onChange={(event) => update({ ...config, unit: event.target.value === '' ? null : Number(event.target.value) })}
                    >
                      <option value="">全部单位关联</option>
                      {core.units.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {unit.zh} · {unit.en}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <p className="note">目标筛选只采用已核对过的单位、建筑及生产关系；没有可靠对应关系的来源单列为“关联范围待核实”，不会用文字关键词猜测完整覆盖。</p>
              <p className="note">
                时代用于团队科技的研究门槛；常驻来源的目标关联覆盖不同时代，不代表当前已解锁。降低时代或移除科技来源时，会清除此页已经不适用的研究标记。
              </p>
            </section>
          </section>
          <div className="team-results">
            <section className="team-overview" aria-labelledby="team-overview-heading">
              <h2 id="team-overview-heading">阵容来源总览</h2>
              <p className="note">以下来源计数为整队总数，不随目标筛选缩减；已记录研究仅代表本页记录。</p>
              <div className="team-summary" data-testid="team-summary">
                <div>
                  <strong className="team-number">{sources.permanent.length}</strong>
                  <span>常驻加成来源</span>
                </div>
                <div>
                  <strong className="team-number">{sources.technologies.length}</strong>
                  <span>团队科技来源</span>
                </div>
                <div>
                  <strong className="team-number">{config.researched.length}</strong>
                  <span>已记录研究</span>
                </div>
              </div>
            </section>
            <section className="team-section" aria-labelledby="team-permanent-heading">
              <h2 id="team-permanent-heading">常驻团队加成</h2>
              <p className="note">按游戏数据里各文明的团队效果自动识别；不需要勾选研究。具体时代和条件以原说明与数据备注为准。</p>
              <div className="team-cards">
                {permanent.map((row) => (
                  <PermanentCard key={row.source.id} row={row} core={core} />
                ))}
              </div>
              {!permanent.length && <p className="team-empty">没有已确认匹配此筛选的常驻来源。</p>}
            </section>
            <section className="team-section" aria-labelledby="team-tech-heading">
              <h2 id="team-tech-heading">需要研究的团队科技</h2>
              <p className="note">默认未研究。勾选表示至少一名列出的来源玩家已研究；不是替游戏验证科技完成情况。</p>
              <div className="team-cards">
                {technologies.map((row) => (
                  <TechnologyCard key={row.source.id} row={row} core={core} config={config} update={update} />
                ))}
              </div>
              {!technologies.length && <p className="team-empty">没有已确认匹配此筛选的团队科技来源。</p>}
            </section>
            {!!(unknownPermanent.length + unknownTechnologies.length) && (
              <section className="team-section team-unknown" aria-labelledby="team-unknown-heading">
                <h2 id="team-unknown-heading">关联范围待核实</h2>
                <p>以下来源尚不能按当前目标可靠归类。未显示为已匹配，也不能据此认定没有作用。</p>
                <div className="team-cards">
                  {unknownPermanent.map((row) => (
                    <PermanentCard key={row.source.id} row={row} core={core} />
                  ))}
                  {unknownTechnologies.map((row) => (
                    <TechnologyCard key={row.source.id} row={row} core={core} config={config} update={update} />
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
      <ToolFooter
        related={{
          links: [{ to: '/relic-income', label: '按明确来源预览圣物收益' }],
        }}
      >
        <p>
          <strong>包含本人，按效果来源汇总</strong>
        </p>
        <p>重复文明的同一来源只列一条，保留全部提供者；来源合并用于查阅，不表示叠加倍率。不同来源分别列出，不计算总倍率。</p>
        <p>研究状态只用于此页记录，不读取对局，也不修改单位 PK、建筑或经济模拟器的数值与链接。</p>
        {!decoded.locked && (
          <details className="team-model">
            <summary>数据版本与覆盖边界</summary>
            <p>按 DE {__DATA_SOURCES__.patch.build} 版本游戏数据里的团队效果直接整理，没有在游戏里实测。</p>
            <ul>
              {TEAM_BONUS_DATA.meta.scopeNotes.map((note) => (
                <li key={note}>{playerTeamNote(note, core)}</li>
              ))}
            </ul>
            <p>不做阵容评分、胜率预测或效果总倍率；经济资源、共享解锁等特殊机制的部分目标关联仍待核实。</p>
          </details>
        )}
      </ToolFooter>
    </section>
  );
}
function Providers({ providers }: { providers: TeamProvider[] }) {
  return (
    <div className="team-providers" aria-label="来源玩家">
      {providers.map((provider) => (
        <Link className="team-entity" key={provider.player} to={`/civ/${provider.civ}`}>
          玩家 {provider.player} · {civByEn(provider.civ)?.zh}
        </Link>
      ))}
    </div>
  );
}
function Targets({ source, core }: { source: TeamTargetSource; core: Core }) {
  const civ = 'civ' in source ? civByEn(String(source.civ))?.zh : 'civs' in source ? civByEn(String((source.civs as string[])[0]))?.zh : undefined;
  const unitIds = [...new Set(source.targetUnits)],
    buildingIds = [...new Set(source.targetBuildings)];
  return (
    <details className="team-target-details">
      <summary>查看已核对的目标与条件</summary>
      <p className="note">
        目标覆盖：{source.targetCoverage === 'complete' ? '已全部核对' : source.targetCoverage === 'partial' ? '部分已核对，其余待核实' : '待核实'}
        。这些目标不会合并成一个数值。
      </p>
      {!!unitIds.length && (
        <div>
          <h4>直接单位关联</h4>
          <div className="team-entities">
            {unitIds.map(
              (id) =>
                core.unitById[id] && (
                  <Link className="team-entity" key={id} to={`/unit/${id}`}>
                    {core.unitById[id]!.zh}
                  </Link>
                ),
            )}
          </div>
        </div>
      )}
      {!!buildingIds.length && (
        <div>
          <h4>直接建筑关联</h4>
          <div className="team-entities">
            {buildingIds.map(
              (id) =>
                core.buildingById[id] && (
                  <Link className="team-entity" key={id} to={`/building/${id}`}>
                    {core.buildingById[id]!.zh}
                  </Link>
                ),
            )}
          </div>
        </div>
      )}
      {!!source.productionUnits.length && (
        <p className="note">另有 {source.productionUnits.length} 种单位由受影响建筑的训练目录建立间接关联；表示生产地点相关，不表示直接修改单位属性。</p>
      )}
      {source.notes.length > 0 && (
        <ul>
          {source.notes.map((note) => (
            <li key={note}>{playerTeamNote(note, core, civ)}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
function PermanentCard({ row, core }: { row: TeamPermanentRow; core: Core }) {
  const civ = civByEn(row.source.civ);
  return (
    <article className="team-card" data-testid={`team-bonus-${row.source.id}`}>
      <header>
        <h3>{civ?.zh} · 团队加成</h3>
        <span className="team-state">常驻来源</span>
      </header>
      <p>
        <Linked text={civ?.tb ?? '文明说明缺失，待核实'} wrapNums />
      </p>
      <div className="team-effect-types" aria-label="效果类别">
        {row.source.effectTypes?.map((type) => (
          <span key={type}>{TEAM_EFFECT_ZH[type]}</span>
        ))}
      </div>
      <Providers providers={row.providers} />
      <p className="note">本人及盟友均包含在团队范围内。下方目标是跨时代来源关联，不代表当前已解锁；精锐升级等条件仍需满足，详见已核对的条件。</p>
      <Link className="team-entity" to={`/civ/${row.source.civ}/bonus/team`}>
        查看原加成详情
      </Link>
      <Targets source={row.source} core={core} />
    </article>
  );
}
function TechnologyCard({
  row,
  core,
  config,
  update,
}: {
  row: TeamTechnologyRow;
  core: Core;
  config: TeamBonusConfig;
  update: (next: TeamBonusConfig) => void;
}) {
  const source = row.source,
    tech = core.techById[source.id],
    state = teamTechnologyStatus(source, config);
  return (
    <article className="team-card" data-testid={`team-technology-${source.id}`}>
      <header>
        <h3>{tech?.zh ?? `科技 #${source.id}`}</h3>
        <span className={'team-state ' + (state === 'researched' ? 'team-active' : 'team-pending')}>
          {state === 'unavailable' ? '当前时代不可用' : state === 'researched' ? '已记录研究' : '未研究'}
        </span>
      </header>
      <p>
        <Linked text={tech?.desc ?? '科技说明待核实'} />
      </p>
      <div className="team-effect-types" aria-label="效果类别">
        {row.source.effectTypes?.map((type) => (
          <span key={type}>{TEAM_EFFECT_ZH[type]}</span>
        ))}
      </div>
      <Providers providers={row.providers} />
      <dl className="team-requirements">
        <div>
          <dt>研究时代</dt>
          <dd>{AGE_ZH[source.age] ?? '待核实'}</dd>
        </div>
        <div>
          <dt>研究地点</dt>
          <dd>
            {core.buildingById[source.building] ? (
              <Link className="team-entity" to={`/building/${source.building}`}>
                {core.buildingById[source.building]!.zh}
              </Link>
            ) : (
              `建筑 #${source.building}（待核实）`
            )}
          </dd>
        </div>
        <div>
          <dt>基础费用</dt>
          <dd>
            {Object.entries(source.cost).map(([key, amount]) => (
              <span className="team-number" key={key}>
                {RES_ZH[key] ?? key} {amount}{' '}
              </span>
            ))}
          </dd>
        </div>
        <div>
          <dt>基础研究时间</dt>
          <dd className="team-number">{source.researchTime} 游戏秒</dd>
        </div>
      </dl>
      <details className="team-prerequisites">
        <summary>研究条件</summary>
        <p className="note">需满足下列条件中的 {source.requiredCount} 项；其中可能有时代要求，以及科技树里看不到的游戏内部条件。</p>
        <ul>
          {source.prerequisites.map((id) => (
            <li key={id}>
              {core.techById[id] ? (
                <Link className="team-entity" to={`/tech/${id}`}>
                  {teamPrereqLabel(id, core)}
                </Link>
              ) : (
                teamPrereqLabel(id, core)
              )}
            </li>
          ))}
        </ul>
      </details>
      <label className="team-research-check">
        <input
          type="checkbox"
          checked={state === 'researched'}
          disabled={state === 'unavailable'}
          onChange={(event) => update(setTeamResearched(config, source.id, event.target.checked))}
        />
        记录已研究：{tech?.zh ?? source.id}
      </label>
      {state === 'unavailable' && (
        <p className="note">
          当前为{AGE_ZH[config.age]}，到达{AGE_ZH[source.age]}后才可记录研究。
        </p>
      )}
      <Link className="team-entity" to={`/tech/${source.id}`}>
        查看科技详情
      </Link>
      <Targets source={source} core={core} />
    </article>
  );
}
