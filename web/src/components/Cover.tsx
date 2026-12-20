import { useState } from 'react';
import { Disc3, MicVocal } from 'lucide-react';

interface Props {
  src: string | null;
  alt: string;
  round?: boolean;
  className?: string;
  /** Load lazily (default) or eagerly for above-the-fold heroes. */
  eager?: boolean;
}

export function Cover({ src, alt, round, className = '', eager }: Props) {
  const [failed, setFailed] = useState(false);
  const shape = round ? 'cover-round' : '';
  if (!src || failed) {
    return (
      <div className={`cover cover-placeholder ${shape} ${className}`} role="img" aria-label={alt}>
        {round ? <MicVocal /> : <Disc3 />}
      </div>
    );
  }
  return (
    <img
      className={`cover ${shape} ${className}`}
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
