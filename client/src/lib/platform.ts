export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/** How to label the Alt key for this platform. */
export const ALT_KEY = IS_MAC ? '⌥' : 'alt';
