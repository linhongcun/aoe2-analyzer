import { PAGE_META } from '../../../domain/sharePage';
import type { Civ } from '../../../domain/types';
import { img } from '../../../shared/ui/art';
import ShareImage from '../../../shared/ui/ShareImage';

export default function CivDetailShareCard({ civ }: { readonly civ: Civ }) {
  const meta = PAGE_META[`/civ/${civ.en}`];
  if (!meta || meta.kind !== 'civ' || !meta.stats || !meta.note) return null;

  return (
    <section className="ds-card civ-share-card" aria-labelledby="civ-share-title" data-testid="civ-share-card">
      <div className="civ-share-head">
        <img className="civ-share-crest" src={img(`civs/${civ.en.toLowerCase()}.webp`)} alt="" width={36} height={36} />
        <h2 id="civ-share-title">分享{civ.zh}资料</h2>
      </div>
      <ShareImage title={meta.title} stats={meta.stats} icon={meta.icon} note={meta.note} />
    </section>
  );
}
