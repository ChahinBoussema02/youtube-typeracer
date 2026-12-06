import { memo } from 'react';
import { Link } from 'react-router-dom';
import { formatDuration, formatRelative } from '../lib/format';
import type { VideoSummary } from '../types';

function VideoCardImpl({ video }: { video: VideoSummary }) {
  return (
    <Link to={`/watch/${video.id}`} className="group block rounded-xl outline-offset-4" title={video.title}>
      <div className="relative aspect-video overflow-hidden rounded-xl bg-surface ring-1 ring-line">
        <img
          src={video.thumbnail}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-0 grid place-items-center bg-bg/60 opacity-0 transition-opacity group-hover:opacity-100">
          <span className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-bg">Type along</span>
        </div>
        {video.duration > 0 && (
          <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-xs text-white">
            {formatDuration(video.duration)}
          </span>
        )}
        {video.hasCaptions && (
          <span className="absolute bottom-2 left-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[0.65rem] font-semibold text-white" title="Has creator-provided captions">
            CC
          </span>
        )}
      </div>
      <h3 className="mt-3 line-clamp-2 text-sm leading-snug text-text group-hover:text-bright">{video.title}</h3>
      <p className="mt-1 text-xs text-sub">
        {video.channelTitle} · {formatRelative(video.publishedAt)}
      </p>
    </Link>
  );
}

export const VideoCard = memo(VideoCardImpl);

export function VideoCardSkeleton() {
  return (
    <div aria-hidden>
      <div className="aspect-video animate-pulse rounded-xl bg-surface" />
      <div className="mt-3 h-4 w-11/12 animate-pulse rounded bg-surface" />
      <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-surface" />
    </div>
  );
}

export function VideoGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{children}</div>;
}
