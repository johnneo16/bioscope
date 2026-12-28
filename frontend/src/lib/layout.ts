export const DESKTOP = 1024
/** Width kept free for one column of side labels. */
export const LABEL_ROOM = 112

/** Space covered by panels, in CSS pixels, so the scene can centre on what is left. */
export function insetsFor(width: number, height: number, hasRegion: boolean, bannerBottom: number) {
  if (width >= DESKTOP)
    return { left: 224, right: 384, top: Math.max(hasRegion ? 48 : 24, bannerBottom + 16), bottom: 72 }
  return {
    left: 0,
    right: 0,
    top: Math.max(112, bannerBottom + 8),
    bottom: hasRegion ? height * 0.56 : height * 0.36,
  }
}
