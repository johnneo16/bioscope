export const DESKTOP = 1024
/** Lower edge of the strip that shows the body above a profile screen on a phone. */
export const PROFILE_BODY = 232
/** Height of the profile menu on a phone. */
const PROFILE_MENU = 40
/** Width kept free for one column of side labels. */
export const LABEL_ROOM = 112

/** Space covered by panels, in CSS pixels, so the scene can centre on what is left. */
export function insetsFor(width: number, height: number, hasRegion: boolean, bannerBottom: number, profile: false | 'plain' | 'menu' = false) {
  if (profile)
    return width >= DESKTOP
      ? { left: width >= 1280 ? 264 : 216, right: width >= 1280 ? 480 : 416, top: 24, bottom: 24 }
      : profile === 'menu'
        ? { left: 0, right: 0, top: 48 + PROFILE_MENU, bottom: height - PROFILE_BODY - PROFILE_MENU }
        : { left: 0, right: 0, top: 48, bottom: height - PROFILE_BODY }
  if (width >= DESKTOP)
    return { left: 224, right: 384, top: Math.max(hasRegion ? 48 : 24, bannerBottom + 16), bottom: 24 }
  return {
    left: 0,
    right: 0,
    top: Math.max(68, bannerBottom + 8),
    bottom: height * 0.6 + 12,
  }
}
