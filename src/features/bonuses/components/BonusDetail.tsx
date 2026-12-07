/* issue 1779：文明加成证据详情页复用共享 DetailHero + DetailShell，保留 dhead 兼容现役 E2E 与 bonusList.css。 */
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { civBonuses } from '../../../domain/civBonus';
import { civEnCasePath } from '../../../domain/civRoute';
import { CivIcon } from '../../../shared/ui/art';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { civBackground } from '../../../shared/utils/civBackgrounds';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { Breadcrumbs, SideBlock } from '../../../shared/ui/layout';
import BonusBody, { BonusTags, BonusText } from '../../../shared/ui/BonusBody';
import { NumWrappedText } from '../../../shared/ui/widgets';
import BonusList from './BonusList';
import './bonusList.css';

/** #/civ/:en/bonus/:idx（idx 为序号或 team） */
export default function BonusDetail() {
  const { en = '', idx = '' } = useParams();
  const location = useLocation();
  // 与文明详情同一规则。保留原来的 idx、查询和页内 hash；对不上的 idx 仍走下面的列表回退。
  const canonicalPath = civEnCasePath(civs, en, `/bonus/${idx}`);
  if (canonicalPath) return <Navigate to={{ pathname: canonicalPath, search: location.search, hash: location.hash }} replace />;
  const c = civByEn(en);
  const list = c ? civBonuses(c) : [];
  const b = list.find((x) => String(x.idx) === idx);
  if (!c || !b) return <BonusList />;
  const kind = b.team ? `${c.zh} · 团队加成` : `${c.zh} · 文明加成 ${+b.idx + 1}`;
  const kindBadge = b.team ? '团队加成 · 1v1 本方常驻' : kind;
  const background = civBackground(c.en);
  return (
    <section id="bonus" className="pane detail" key={b.id}>
      <DetailShell
        hero={
          <DetailHero
            artMode={background ? 'atmosphere' : 'token'}
            atmosphereArt={background ? { src: background.image, width: background.width, height: background.height } : undefined}
            topRow={<Breadcrumbs current={kind} />}
            className="bon-hero dhead"
            media={
              <div className="bon-hero-ic ds-surface ds-center">
                <CivIcon c={c} />
              </div>
            }
            eyebrow={<p className="dh-kicker">{b.team ? 'TEAM BONUS · 1V1 EVIDENCE' : 'CIVILIZATION BONUS EVIDENCE'}</p>}
            title={
              <h1>
                <BonusText b={b} linked={false} />
                {b.en ? (
                  <>
                    {' '}
                    <small>
                      <NumWrappedText text={b.en} />
                    </small>
                  </>
                ) : null}
              </h1>
            }
            tags={
              <div className="dhead-tags">
                <span className={b.team ? 'tag bon-kind is-team' : 'tag bon-kind'}>{kindBadge}</span>
                <BonusTags b={b} includeTeam={!b.team} />
              </div>
            }
            actions={<CopyPageLink />}
          />
        }
        main={
          <div className="dmain ds-card">
            <BonusBody b={b} head={false} />
          </div>
        }
        aside={
          <div className="ds-card dside bon-aside">
            <SideBlock title={`${c.zh} 的全部加成`}>
              <ul className="bside">
                {list.map((x) => (
                  <li key={x.id} className={x.id === b.id ? 'cur' : undefined}>
                    <Link to={`/civ/${c.en}/bonus/${x.idx}`}>
                      {x.team ? (
                        <>
                          团队：
                          <BonusText b={x} linked={false} />
                        </>
                      ) : (
                        <BonusText b={x} linked={false} />
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link className="ulink ds-cta-secondary bon-back-btn" to={`/civ/${c.en}`}>
                返回 {c.zh} 文明页
              </Link>
            </SideBlock>
          </div>
        }
        asideLabel={`${c.zh} 的全部加成`}
      />
    </section>
  );
}
