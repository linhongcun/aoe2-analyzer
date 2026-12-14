/* 文明加成证据详情页复用共享 DetailHero + DetailShell，按需加载证据正文以在分包失败时保留原文与局部重试。 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { civByEn, civs, coreCache, loadCore, type Core } from '../../../data';
import { civBonuses } from '../../../domain/civBonus';
import { civEnCasePath } from '../../../domain/civRoute';
import { CivIcon } from '../../../shared/ui/art';
import { BonusText } from '../../../shared/ui/BonusText';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { DetailHero } from '../../../shared/ui/DetailHero';
import { DetailShell } from '../../../shared/ui/DetailShell';
import { Breadcrumbs, SideBlock } from '../../../shared/ui/layout';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { civBackground } from '../../../shared/utils/civBackgrounds';
import './bonusList.css';

const BonusList = lazy(() => import('./BonusList'));

type BonusBodyModule = typeof import('../../../shared/ui/BonusBody');
let cachedBodyMod: BonusBodyModule | null = null;
let bodyModPromise: Promise<BonusBodyModule> | null = null;

function loadBonusBodyModule(): Promise<BonusBodyModule> {
  if (cachedBodyMod) return Promise.resolve(cachedBodyMod);
  bodyModPromise ??= import('../../../shared/ui/BonusBody')
    .then((mod) => {
      cachedBodyMod = mod;
      return mod;
    })
    .catch((error: unknown) => {
      bodyModPromise = null;
      throw error;
    });
  return bodyModPromise;
}

function useBonusEvidenceBundle(resetKey: string) {
  const [state, setState] = useState<{ status: 'pending' | 'ready' | 'error'; core: Core | null; mod: BonusBodyModule | null }>(() => ({
    status: coreCache && cachedBodyMod ? 'ready' : 'pending',
    core: coreCache,
    mod: cachedBodyMod,
  }));
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    if (coreCache && cachedBodyMod) return;
    let active = true;
    const ticket = ++generation.current;
    void Promise.all([loadCore(), loadBonusBodyModule()]).then(
      ([core, mod]) => {
        if (active && generation.current === ticket) setState({ status: 'ready', core, mod });
      },
      (error: unknown) => {
        handleDynamicImportError(
          error,
          () => {
            if (active && generation.current === ticket) setState({ status: 'error', core: null, mod: null });
          },
          { manual: attempt > 0, shouldProceed: () => active && generation.current === ticket },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, resetKey]);

  const retry = useCallback(() => {
    generation.current += 1;
    setState({ status: 'pending', core: null, mod: null });
    setAttempt((n) => n + 1);
  }, []);

  const readyCore = coreCache ?? state.core;
  const readyMod = cachedBodyMod ?? state.mod;
  if (readyCore && readyMod) return { status: 'ready' as const, core: readyCore, mod: readyMod, retry };
  return { status: state.status, core: null, mod: null, retry };
}

/** #/civ/:en/bonus/:idx（idx 为序号或 team） */
export default function BonusDetail() {
  const { en = '', idx = '' } = useParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const errorHeadingRef = useRef<HTMLHeadingElement>(null);
  const evidence = useBonusEvidenceBundle(`${en}:${idx}`);

  useEffect(() => {
    if (navigationType !== 'POP' && typeof window !== 'undefined') window.scrollTo(0, 0);
  }, [en, idx, navigationType]);
  // 与文明详情同一规则。保留原来的 idx、查询和页内 hash；对不上的 idx 仍走下面的列表回退。
  const canonicalPath = civEnCasePath(civs, en, `/bonus/${idx}`);
  if (canonicalPath) return <Navigate to={{ pathname: canonicalPath, search: location.search, hash: location.hash }} replace />;
  const c = civByEn(en);
  const list = c ? civBonuses(c) : [];
  const b = list.find((x) => String(x.idx) === idx);
  if (!c || !b) {
    return (
      <Suspense fallback={<p className="note" role="status">读取中…</p>}>
        <BonusList invalidNotice="未找到这条加成，已返回加成目录。" />
      </Suspense>
    );
  }
  const kind = b.team ? `${c.zh} · 团队加成` : `${c.zh} · 文明加成 ${+b.idx + 1}`;
  const kindBadge = b.team ? '团队加成 · 1v1 本方常驻' : kind;
  const background = civBackground(c.en);
  const TagsComp = evidence.status === 'ready' && evidence.mod ? evidence.mod.BonusTags : null;
  const BodyComp = evidence.status === 'ready' && evidence.mod ? evidence.mod.BonusBodyContent : null;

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
                {TagsComp ? (
                  <TagsComp b={b} includeTeam={!b.team} />
                ) : (
                  <>
                    {b.cats.map((cat) => (
                      <span key={cat} className="tag">
                        {cat}
                      </span>
                    ))}
                    <span className="tag txt">{evidence.status === 'error' ? '计入状态暂不可用' : '读取中…'}</span>
                  </>
                )}
              </div>
            }
            actions={<CopyPageLink />}
          />
        }
        main={
          <div className="dmain ds-card">
            {BodyComp && evidence.core ? (
              <BodyComp b={b} core={evidence.core} head={false} />
            ) : evidence.status === 'error' ? (
              <div className="bonusbody">
                <div className="bonus-load-error" role="alert">
                  <h4 ref={errorHeadingRef} tabIndex={-1}>
                    这条加成的明细读取失败。
                  </h4>
                  <p>上方中英文原文仍可阅读，也可以重试加载作用对象、数值示例与逐工具计入情况。</p>
                  <button
                    type="button"
                    className="ds-cta-secondary"
                    onClick={() => {
                      errorHeadingRef.current?.focus({ preventScroll: true });
                      evidence.retry();
                    }}
                  >
                    重试读取明细
                  </button>
                </div>
              </div>
            ) : (
              <p className="note bonus-loading" role="status">
                正在加载这条加成的明细…
              </p>
            )}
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
