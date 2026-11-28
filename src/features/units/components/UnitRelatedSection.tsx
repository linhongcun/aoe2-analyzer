/** 单位详情「相关」区块（Issue 1456 从 UnitDetail 抽离，控制文件行数并保持零直引 SimPanel）。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { civNote } from '../../../domain/dupNames';
import type { unitRelatedTechs } from '../../../domain/relatedTechs';
import type { Unit, UnitForm } from '../../../domain/types';
import { CivChip } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { AvailableCivsHeader } from './UnitCivRank';
import { RelatedTechs } from './unitDetailParts';

export function UnitRelatedSection({
  u,
  alternate,
  peers,
  conf,
  rel,
  contextCiv,
  showCivRank,
  treeWaiting,
  cz,
}: {
  u: Unit;
  alternate: UnitForm | undefined;
  peers: Unit[];
  conf: { u: Unit | undefined; reason: string }[];
  rel: ReturnType<typeof unitRelatedTechs> | null;
  contextCiv?: string;
  showCivRank: boolean;
  treeWaiting: ReactNode;
  cz: (en: string) => string | undefined;
}) {
  return (
    <section className="ud-section" id="unit-related" aria-label="相关">
      <h2>相关</h2>
      {(peers.length > 0 || conf.length > 0) && (
        <div data-t="rel-first">
          {peers.map((p) => (
            <Link key={p.id} className="ud-rel" to={`/unit/${p.id}`} data-t="dup-link">
              <Icon name="copy" />
              <span>
                同名单位：{p.zh}
                <span className="civnote">{civNote(p, cz)}</span>
              </span>
            </Link>
          ))}
          {conf.map(({ u: other, reason }) => (
            <Link key={other!.id} className="ud-rel" to={`/unit/${other!.id}`} data-t="conf-link">
              <Icon name="info" />
              <span>
                别和 {other!.zh} 混淆
                {reason && <span className="ud-kicker">{reason}</span>}
              </span>
            </Link>
          ))}
        </div>
      )}
      <h3>相关科技</h3>
      {rel ? <RelatedTechs items={rel} civ={contextCiv} /> : treeWaiting}
      {alternate && <p className="ud-kicker">以上仅列作用于当前形态的已编码数值科技；如需对照主形态科技，请切换至原单位。</p>}
      <AvailableCivsHeader count={u.civs.length} total={civs.length} showRankLink={showCivRank} />
      <div className="ud-civs">
        {u.civs.map((name) => {
          const c = civByEn(name);
          return c ? <CivChip key={c.en} c={c} /> : <span key={name}>{name}</span>;
        })}
      </div>
    </section>
  );
}
