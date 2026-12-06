/// <reference types="youtube" />

let loader: Promise<typeof YT> | null = null;

/** Load the YouTube IFrame API exactly once and resolve with the global `YT`. */
export function loadYouTubeIframeApi(): Promise<typeof YT> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (loader) return loader;

  loader = new Promise<typeof YT>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      loader = null;
      reject(new Error('Failed to load the YouTube player. Check your connection or ad-blocker.'));
    };
    document.head.appendChild(script);
  });
  return loader;
}

export const PLAYER_ERRORS: Record<number, string> = {
  2: 'Invalid video id.',
  5: 'This video cannot be played in an HTML5 player.',
  100: 'Video not found — it may be private or removed.',
  101: 'The owner does not allow this video to be embedded.',
  150: 'The owner does not allow this video to be embedded.',
};

declare global {
  interface Window {
    onYouTubeIframeAPIReady?: () => void;
  }
}
