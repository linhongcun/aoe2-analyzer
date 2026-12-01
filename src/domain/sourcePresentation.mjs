/** Public citations are a projection; raw pins and original licenses stay intact. */
const guideUrl = /^https:\/\/aoe2guide\.com\/en\/builds\/([a-z0-9-]+)\/$/u;
const guidePath = /^src\/content\/build-orders\/([a-z0-9-]+)\.yaml$/u;
const guideRef = /^themkdemiiir\/aoe2-guide@([0-9a-f]{7,40})$/u;
const licensePin = /（MIT License，© 2026 Mehmet Kaan Demir，提交 ([0-9a-f]{7,40})）/u;

function guidePin(source) {
  const url = guideUrl.exec(source.url ?? '');
  const path = guidePath.exec(source.section ?? '');
  const ref = guideRef.exec(source.ref ?? '');
  return url && path && ref && url[1] === path[1] ? ref[1] : null;
}

export function publicBuildSources(sources) {
  return (sources ?? [])
    .filter((source) => typeof source?.title === 'string' && source.title.trim() !== '')
    .map((source) => ({
      title: source.title,
      url: source.url,
      author: source.author,
      accessed: source.accessed,
    }));
}

export function publicBuildLicense(license, sources) {
  const match = licensePin.exec(license);
  if (!match || licensePin.test(license.slice(match.index + match[0].length)) || !(sources ?? []).some((source) => guidePin(source) === match[1]))
    return license;
  return license.replace(match[0], '（MIT License，© 2026 Mehmet Kaan Demir）');
}

export function publicBuildPresentation(order) {
  return { sources: publicBuildSources(order.sources), license: publicBuildLicense(order.license, order.sources) };
}
