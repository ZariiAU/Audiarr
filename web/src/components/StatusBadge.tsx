import type { ItemStatus } from '../lib/api';

const LABELS: Record<string, { album: string; artist: string }> = {
  available: { album: 'Available', artist: 'Available' },
  partial: { album: 'Partially available', artist: 'Partially available' },
  monitored: { album: 'Requested', artist: 'Monitored' },
  unmonitored: { album: 'Unmonitored', artist: 'Unmonitored' },
};

/**
 * Next to a Request button that already says "Requested"/"Monitored"/"Available", a badge saying the
 * same thing is noise. Only show the badge when it adds information.
 */
export function badgeAddsInfo(status: ItemStatus): boolean {
  if (status.availability === 'none') return false;
  if (status.availability === 'partial' || status.availability === 'unmonitored') return true;
  return status.requestable; // e.g. an artist that is only partly monitored
}

export function StatusBadge({ status, type, compact }: { status: ItemStatus; type: 'artist' | 'album'; compact?: boolean }) {
  if (status.availability === 'none') return null;
  const partlyMonitored = type === 'artist' && status.availability === 'monitored' && status.requestable;
  const label = partlyMonitored ? 'Partly monitored' : LABELS[status.availability][type];
  const showCount = !compact && status.availability === 'partial' && status.trackCount;
  return (
    <span className={`badge badge-${status.availability}`} title={label}>
      <span className="badge-dot" />
      {label}
      {showCount ? ` · ${status.trackFileCount}/${status.trackCount}` : ''}
    </span>
  );
}
