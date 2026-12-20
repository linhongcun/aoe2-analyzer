/* 文明加成证据详情页：复用 DetailHero + DetailShell，按需加载证据正文以在分包失败时保留原文与局部重试。 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { civByEn, civs, coreCache, loadCore, type Core } from '../../../data';
import { civBonuses, type CivBonusEnt } from '../../../domain/civBonus';
import { civEnCasePath } from '../../../domain/civRoute';
import { AGE_ZH } from '../../../domain/ratings';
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
type BonusUsageModule = typeof import('../../../domain/bonusUsage');
let cachedBodyMod: BonusBodyModule | null = null;
let bodyModPromise: Promise<BonusBodyModule> | null = null;
let cachedUsageMod: BonusUsageModule | null = null;
let usageModPromise: Promise<BonusUsageModule> | null = null;

function loadBonusBodyModule(): Promise<BonusBodyModule> {
  if (cachedBodyMod) return Promise.resolve(cachedBodyMod);
  bodyModPromise ??= import('../../../shared/ui/BonusBody')
    .then((mod) => ((cachedBodyMod = mod), mod))
    .catch((error: unknown) => {
      bodyModPromise = null;
      throw error;
    });
  return bodyModPromise;
}

function loadBonusUsageModule(): Promise<BonusUsageModule> {
  if (cachedUsageMod) return Promise.resolve(cachedUsageMod);
  usageModPromise ??= import('../../../domain/bonusUsage')
    .then((mod) => ((cachedUsageMod = mod), mod))
    .catch((error: unknown) => {
      usageModPromise = null;
      throw error;
    });
  return usageModPromise;
}

function useBonusEvidenceBundle(resetKey: string) {
  const [state, setState] = useState<{ status: 'pending' | 'ready' | 'error'; core: Core | null; mod: BonusBodyModule | null; usage: BonusUsageModule | null }>(() => ({
    status: coreCache && cachedBodyMod && cachedUsageMod ? 'ready' : 'pending',
    core: coreCache,
    mod: cachedBodyMod,
    usage: cachedUsageMod,
  }));
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    if (coreCache && cachedBodyMod && cachedUsageMod) return;
    let active = true;
    const ticket = ++generation.current;
    void Promise.all([loadCore(), loadBonusBodyModule(), loadBonusUsageModule()]).then(
      ([core, mod, usage]) => {
        if (active && generation.current === ticket) setState({ status: 'ready', core, mod, usage });
      },
      (error: unknown) => {
        handleDynamicImportError(
          error,
          () => {
            if (active && generation.current === ticket) setState({ status: 'error', core: null, mod: null, usage: null });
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
    setState({ status: 'pending', core: null, mod: null, usage: null });
    setAttempt((n) => n + 1);
  }, []);

  const readyCore = coreCache ?? state.core;
  const readyMod = cachedBodyMod ?? state.mod;
  const readyUsage = cachedUsageMod ?? state.usage;
  return readyCore && readyMod && readyUsage
    ? { status: 'ready' as const, core: readyCore, mod: readyMod, usage: readyUsage, retry }
    : { status: state.status, core: null, mod: null, usage: null, retry };
}

/** #/civ/:en/bonus/:idx（idx 为序号或 team） */

const bonusAgeText = (ages: readonly number[]) => `${ages.map((a) => AGE_ZH[a]!.slice(0, 2)).join('/')}时代`;

function heroSourceText(b: CivBonusEnt, show: boolean) {
  if (!show) return null;
  if (b.src === 'dat') return '数值来自游戏数据';
  if (b.src === 'manual') return '数值为本站手工规则（游戏数据缺少该项）';
  if (b.src === 'eco') return '游戏数据含原始记录（未计入计算）';
  return null;
}

export default function BonusDetail() {
  const { en = '', idx = '' } = useParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const errorHeadingRef = useRef<HTMLHeadingElement>(null);
  const evidence = useBonusEvidenceBundle(`${en}:${idx}`);

  useEffect(() => {
    if (navigationType !== 'POP' && typeof window !== 'undefined') window.scrollTo(0, 0);
  }, [en, idx, navigationType]);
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
  const background = civBackground(c.en);
  const BodyComp = evidence.status === 'ready' && evidence.mod ? evidence.mod.BonusBodyContent : null;
  const usage = evidence.status === 'ready' ? evidence.usage : null;
  const sourceText = usage ? heroSourceText(b, usage.showEcoSourceTag(b)) : null;
  const statusText = usage ? `本站工具 · ${usage.LEVEL_ZH[usage.bonusLevel(b)]}` : evidence.status === 'error' ? '本站工具 · 计入状态暂不可用' : '本站工具 · 读取中…';

  return (
    <section id="bonus" className="pane detail" key={b.id}>
      <DetailShell
        hero={
          <DetailHero
            artMode={background ? 'atmosphere' : 'token'}
            atmosphereArt={background ? { src: background.image, width: background.width, height: background.height } : undefined}
            topRow={<Breadcrumbs current={kind} />}
            className="bon-hero dhead"
            media={<div className="bon-hero-ic ds-surface ds-center"><CivIcon c={c} /></div>}
            title={
              <>
                <h1>
                  <BonusText b={b} linked={false} />
                </h1>
                {b.en ? <p className="bon-hero-en" lang="en"><NumWrappedText text={b.en} /></p> : null}
              </>
            }
            tags={
              <div className="bon-meta">
                <span className="bon-meta-group">{b.cats.join(' · ')}</span>
                {b.ages ? <span className="bon-meta-group num nw">{bonusAgeText(b.ages)}</span> : null}
                {b.team ? (
                  <span className="bon-meta-group">
                    <span className="num nw">1v1</span> 本方常驻
                  </span>
                ) : null}
                {sourceText ? <span className="bon-meta-group">{sourceText}</span> : null}
                {b.fresh === false ? <span className="bon-meta-group bon-meta-note">游戏说明文字与游戏数据数值不一致（以游戏数据为准）</span> : null}
              </div>
            }
            actions={
              <>
                <CopyPageLink className="bon-copy" />
                <p className="bon-status" role="status">{statusText}</p>
              </>
            }
          />
        }
        main={
          <div className="dmain ds-card">
            {BodyComp && evidence.core ? (
              <BodyComp b={b} core={evidence.core} head={false} />
            ) : evidence.status === 'error' ? (
              <div className="bonusbody">
                <div className="bonus-load-error" role="alert">
                  <h4 ref={errorHeadingRef} tabIndex={-1}>这条加成的明细读取失败。</h4>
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
              <p className="note bonus-loading" role="status">正在加载这条加成的明细…</p>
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
                      {x.team ? <>团队：<BonusText b={x} linked={false} /></> : <BonusText b={x} linked={false} />}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link className="ulink ds-cta-secondary bon-back-btn" to={`/civ/${c.en}`}>返回 {c.zh} 文明页</Link>
            </SideBlock>
          </div>
        }
        asideLabel={`${c.zh} 的全部加成`}
      />
    </section>
  );
}
