import { useState } from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
import { api, type ItemStatus, type RequestRow } from '../lib/api';
import { useToast } from '../lib/toast';

interface Props {
  type: 'artist' | 'album';
  mbid: string;
  name: string;
  status: ItemStatus;
  onStatus?: (status: ItemStatus) => void;
  size?: 'sm' | 'md' | 'lg';
  label?: string;
}

export function RequestButton({ type, mbid, name, status, onStatus, size = 'md', label }: Props) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  if (!status.requestable) {
    const done =
      status.availability === 'available' ? 'Available' : type === 'artist' ? 'Monitored' : 'Requested';
    return (
      <button className={`btn btn-${size} btn-done`} disabled>
        <Check size={size === 'sm' ? 14 : 16} /> {done}
      </button>
    );
  }

  async function go(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      const res = await api<{ request: RequestRow; status: ItemStatus }>('/request', { body: { type, mbid } });
      onStatus?.(res.status);
      toast({
        kind: 'success',
        title: 'Requested',
        body:
          type === 'artist'
            ? `${res.request.title} is now monitored in Lidarr.`
            : `${res.request.title}${res.request.artist_name ? ` by ${res.request.artist_name}` : ''} is now monitored in Lidarr.`,
      });
    } catch (err) {
      toast({ kind: 'error', title: `Couldn't request ${name}`, body: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className={`btn btn-${size} btn-primary`} onClick={go} disabled={busy}>
      {busy ? <Loader2 className="spin" size={size === 'sm' ? 14 : 16} /> : <Plus size={size === 'sm' ? 14 : 16} />}
      {label ?? (type === 'artist' ? 'Request artist' : 'Request')}
    </button>
  );
}
