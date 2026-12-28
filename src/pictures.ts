/**
 * A list that pools photos from several reports shows each picture once, the first report
 * that carries it (decision 156): iNaturalist lets one photo be on two observations. Two
 * pictures are the same when their `src` is; one without an address is never a repeat.
 */
export function oncePerPicture<T>(photos: readonly T[], src: (photo: T) => string | null): T[] {
  const seen = new Set<string>();
  return photos.filter(photo => {
    const of = src(photo);
    if (!of) return true;
    if (seen.has(of)) return false;
    seen.add(of);
    return true;
  });
}
