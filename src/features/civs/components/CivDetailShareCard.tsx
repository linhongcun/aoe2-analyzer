import { PAGE_META } from '../../../domain/sharePage';
import type { Civ } from '../../../domain/types';
import { img } from '../../../shared/ui/art';
import ShareImage from '../../../shared/ui/ShareImage';

export default function CivDetailShareCard({ civ }: { readonly civ: Civ }) {
  const meta = PAGE_META[`/civ/${civ.en}`];
  if (!meta || meta.kind !== 'civ' || !meta.stats || !meta.note) return null;

  return (
    <div className="ds-card detail-share-card civ-share-card" role="region" aria-labelledby="civ-share-title" data-testid="civ-share-card">
      <div className="detail-share-head">
        <img className="detail-share-icon" src={img(`civs/${civ.en.toLowerCase()}.webp`)} alt="" width={36} height={36} />
        <div className="detail-share-copy">
          <h2 id="civ-share-title">分享{civ.zh}资料</h2>
        </div>
      </div>
      <ShareImage title={meta.title} stats={meta.stats} icon={meta.icon} note={meta.note} embedded />
    </div>
  );
}
