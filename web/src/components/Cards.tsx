import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { AlbumItem, ArtistItem } from '../lib/api';
import { albumKind, year } from '../lib/format';
import { Cover } from './Cover';
import { RequestButton } from './RequestButton';
import { StatusBadge } from './StatusBadge';

export function AlbumCard({ album: initial, showArtist = true }: { album: AlbumItem; showArtist?: boolean }) {
  const [album, setAlbum] = useState(initial);
  const meta = [year(album.releaseDate), album.albumType ? albumKind(album.albumType, album.secondaryTypes) : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <Link to={`/album/${album.mbid}`} className="card">
      <div className="card-art">
        <Cover src={album.image} alt={album.title} />
        <div className="card-badge">
          <StatusBadge status={album.status} type="album" compact />
        </div>
        <div className="card-action">
          <RequestButton
            type="album"
            mbid={album.mbid}
            name={album.title}
            status={album.status}
            size="sm"
            onStatus={(status) => setAlbum({ ...album, status })}
          />
        </div>
      </div>
      <div className="card-body">
        <div className="card-title" title={album.title}>
          {album.title}
        </div>
        {showArtist && album.artistName && <div className="card-sub">{album.artistName}</div>}
        {meta && <div className="card-meta">{meta}</div>}
      </div>
    </Link>
  );
}

export function ArtistCard({ artist: initial }: { artist: ArtistItem }) {
  const [artist, setArtist] = useState(initial);
  return (
    <Link to={`/artist/${artist.mbid}`} className="card card-artist">
      <div className="card-art">
        <Cover src={artist.image} alt={artist.name} round />
        <div className="card-badge">
          <StatusBadge status={artist.status} type="artist" compact />
        </div>
        <div className="card-action">
          <RequestButton
            type="artist"
            mbid={artist.mbid}
            name={artist.name}
            status={artist.status}
            size="sm"
            label="Request"
            onStatus={(status) => setArtist({ ...artist, status })}
          />
        </div>
      </div>
      <div className="card-body">
        <div className="card-title" title={artist.name}>
          {artist.name}
        </div>
        <div className="card-sub">{[artist.artistType, artist.disambiguation].filter(Boolean).join(' · ') || 'Artist'}</div>
      </div>
    </Link>
  );
}
