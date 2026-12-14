/** 单位详情「如何获得与升级」及驻军区块（升级路线节点继承合法文明与配置意图）。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { Civ, Trees, Unit } from '../../../domain/types';
import type { UpgradeNote } from '../../../domain/unitDetailView';
import { uniqueCivs } from '../../../domain/units';
import type { trainingSites } from '../../../domain/unitTrainingSites';
import { CostView, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { TargetLinkSpec } from './UnitFormArchetypeSwitch';
import UnitGarrison from './UnitGarrison';
import { UnitTrainingConditions } from './UnitTrainingConditions';
import { UpgradeLine } from './UpgradeLine';

export function UnitObtainSection({
  u,
  core,
  trees,
  context,
  training,
  trainingBuilding,
  showPrior,
  showEliteResearch,
  elite,
  line,
  notes,
  treeWaiting,
  workspace,
  treesError,
  treesPending,
  retryTrees,
  targetLinkFor,
  onTransitionNotice,
}: {
  u: Unit;
  core: Core;
  trees: Trees | null;
  context: Civ | undefined;
  training: ReturnType<typeof trainingSites> | null;
  trainingBuilding: ReactNode;
  showPrior: boolean;
  showEliteResearch: boolean;
  elite: Unit | undefined;
  line: Unit[];
  notes: UpgradeNote[];
  treeWaiting: ReactNode;
  workspace: boolean;
  treesError: boolean;
  treesPending: boolean;
  retryTrees: () => void;
  targetLinkFor: (targetId: number) => TargetLinkSpec;
  onTransitionNotice?: (targetId: number, notice: string | null) => void;
}) {
  const forkCivs = (id: number) => {
    if (!trees) return '';
    const target = core.unitById[id];
    if (!target) return '';
    const names = uniqueCivs(target, trees).map((en) => civByEn(en)?.zh ?? en);
    if (!names.length || names.length > 4) return '';
    return `（${names.join('、')}）`;
  };
  const nodeCiv = (x: Unit, tree: Trees) => {
    if (x.type !== 'UniqueUnit') return null;
    const names = uniqueCivs(x, tree).map((en) => civByEn(en)?.zh ?? en);
    if (!names.length || names.length > 3) return null;
    return <span className="ud-node-meta ds-muted-sm">{names.join('、')}</span>;
  };
  return (
    <>
      <section className="ud-section" id="unit-obtain" aria-label="如何获得与升级">
        <h2>如何获得与升级</h2>
        <p className="ud-obtain ds-row-wrap">
          {trainingBuilding}
          <span className="num nw">
            <Icon name="clock" />
            {u.tt}秒
          </span>
        </p>
        <UnitTrainingConditions training={training} core={core} unit={u} civ={context?.en} />
        {showPrior && u.up && (
          <p>
            从上一级升级为{u.zh}：<CostView c={u.up[0]} />{' '}
            <span className="num nw">
              <Icon name="clock" />
              {u.up[1]}秒
            </span>
          </p>
        )}
        {showEliteResearch && elite?.up && (
          <p id="ediff">
            精锐升级研究：
            <CostView c={elite.up[0]} />{' '}
            <span className="num nw">
              <Icon name="clock" />
              {elite.up[1]}秒
            </span>
          </p>
        )}
        {trees ? (
          <UpgradeLine>
            {line.map((x, index) => {
              const link = x.id === u.id ? null : targetLinkFor(x.id);
              return (
                <span key={x.id} className="ud-line-step">
                  {index > 0 && <Icon name="chevron-right" className="ic ud-line-connector" />}
                  {x.id === u.id || !link ? (
                    <span className="ud-node is-current" aria-current="true">
                      <UnitIcon u={x} />
                      <span>
                        <span className="ud-node-name">{x.zh}</span>
                        {nodeCiv(x, trees)}
                      </span>
                    </span>
                  ) : (
                    <Link
                      className="ud-node"
                      to={link.to}
                      state={link.state}
                      onClick={() => onTransitionNotice?.(x.id, link.notice)}
                    >
                      <UnitIcon u={x} />
                      <span>
                        <span className="ud-node-name">{x.zh}</span>
                        {nodeCiv(x, trees)}
                      </span>
                    </Link>
                  )}
                </span>
              );
            })}
          </UpgradeLine>
        ) : (
          treeWaiting
        )}
        {notes.map((note) => (
          <p key={note.id} className="ud-kicker" data-t="upgrade-note">
            {note.kind === 'fork' ? `另有独特升级：${note.zh}${forkCivs(note.id)}` : `该文明没有${note.zh}这一升级形态`}
          </p>
        ))}
      </section>

      {!workspace && (
        <UnitGarrison core={core} trees={trees} unitId={u.id} civ={context?.en ?? ''} error={treesError} pending={treesPending} retry={retryTrees} />
      )}
    </>
  );
}
