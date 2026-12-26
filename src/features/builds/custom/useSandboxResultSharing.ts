/** 沙盘结果链接与纯文本清单复制：同源禁用、2 秒回执、手动降级与互斥清空。 */
import { useEffect, useState } from 'react';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { customBuildShareUrl } from './customBuildCodec';

export function useSandboxResultSharing({
  shareQuery,
  resultGeneration,
  isBfTrial,
  bfTierLabelZh,
  blocked,
  openingText,
}: {
  readonly shareQuery: string;
  readonly resultGeneration: number;
  readonly isBfTrial: boolean;
  readonly bfTierLabelZh?: string;
  readonly blocked: boolean;
  readonly openingText: string;
}) {
  const share = useShareLink({
    stateKey: `${shareQuery}:gen-${resultGeneration}`,
    maxLength: 1000,
    successMessage: isBfTrial ? `已复制黑森林 1v1 林道试算链接（${bfTierLabelZh ?? '典型 P50'}）。` : '已复制方案链接。',
    failureMessage: '未能自动复制。请从下方文本框复制完整链接。',
  });
  const openingTextShare = useShareLink({
    stateKey: `${shareQuery}:gen-${resultGeneration}:opening-text`,
    successMessage: '已复制开局清单。',
    failureMessage: '未能自动复制，请手动复制清单。',
    invalidMessage: '暂时无法生成清单，请重新生成方案。',
  });
  const [shareTrigger, setShareTrigger] = useState<'head' | 'tail' | null>(null);
  const shareReset = share.reset;
  const openingTextReset = openingTextShare.reset;

  useEffect(() => {
    if (!blocked) return;
    shareReset();
    openingTextReset();
  }, [blocked, shareReset, openingTextReset]);

  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(() => {
      shareReset();
      setShareTrigger(null);
    }, 2000);
    return () => clearTimeout(timer);
  }, [share.copied, shareReset]);

  useEffect(() => {
    if (!openingTextShare.copied) return;
    const timer = setTimeout(() => openingTextReset(), 2000);
    return () => clearTimeout(timer);
  }, [openingTextShare.copied, openingTextReset]);

  const copy = (trigger: 'head' | 'tail' = 'head') => {
    if (blocked) return;
    openingTextReset();
    setShareTrigger(trigger);
    void share.copy(customBuildShareUrl(shareQuery, document.baseURI));
  };

  const copyOpeningText = () => {
    if (blocked) return;
    shareReset();
    setShareTrigger(null);
    void openingTextShare.copy(openingText);
  };

  return {
    share,
    openingTextShare,
    copy,
    copyOpeningText,
    closeOpeningTextManual: openingTextReset,
    headShareCopied: shareTrigger === 'head' && share.copied,
    headShareStatus: shareTrigger === 'head' ? share.status : '',
    headShareManualLink: shareTrigger === 'head' ? share.manualLink : '',
    tailShareCopied: shareTrigger === 'tail' && share.copied,
    tailShareStatus: shareTrigger === 'tail' ? share.status : '',
    tailShareManualLink: shareTrigger === 'tail' ? share.manualLink : '',
  };
}
