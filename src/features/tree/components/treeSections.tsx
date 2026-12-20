import type { Core } from '../../../data';
import type { Civ, Trees } from '../../../domain/types';
import { TechLink, UnitLink } from '../../../shared/ui/art';
import { extraItems } from '../logic/layout';

export function Legend({ mine, other }: { mine: string; other: string | null }) {
  return (
    <div className="tleg">
      <span>
        <i className="tl1" />
        可用
      </span>
      <span>
        <i className="tl1 na" />
        不可用
      </span>
      <span>
        <i className="tl1 unit-identity uq" />
        独特单位
      </span>
      <span>
        <i className="tl1 unit-identity rg" />
        区域单位
      </span>
      <span>
        <i className="tl1 uq" />
        独特科技／建筑
      </span>
      <span>
        <i className="tl1 rg" />
        区域科技／建筑
      </span>
      {other && (
        <span className="tleg-diff">
          <span>
            <i className="tl1 onlyA" />仅 {mine} 有
          </span>
          <span>
            <i className="tl1 onlyB" />仅 {other} 有
          </span>
        </span>
      )}
    </div>
  );
}

export function DiffLists({ trees, core, mine, other }: { trees: Trees; core: Core; mine: Civ; other: Civ }) {
  const items = (x: string, y: string) =>
    extraItems(trees, x, y)
      .map(([k, id]) => {
        if (k === 'b') return null;
        const o = k === 'u' ? core.unitById[id] : core.techById[id];
        return o ? k === 'u' ? <UnitLink key={k + id} u={core.unitById[id]!} /> : <TechLink key={k + id} t={core.techById[id]!} /> : null;
      })
      .filter(Boolean);
  const missingHere = items(mine.en, other.en);
  const missingThere = items(other.en, mine.en);
  return (
    <div className="civ-tt-diff">
      <h3>
        {other.zh} 有而 {mine.zh} 树中没有的项目（<span className="num nw">{missingHere.length}</span>）
      </h3>
      <div className="uchips">{missingHere.length ? missingHere : '—'}</div>
      <h3>
        {mine.zh} 有而 {other.zh} 树中没有的项目（<span className="num nw">{missingThere.length}</span>）
      </h3>
      <div className="uchips">{missingThere.length ? missingThere : '—'}</div>
    </div>
  );
}
