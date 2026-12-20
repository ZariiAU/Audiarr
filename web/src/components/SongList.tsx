import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { SongItem } from '../lib/api';
import { duration, year } from '../lib/format';
import { Cover } from './Cover';
import { RequestButton } from './RequestButton';
import { badgeAddsInfo, StatusBadge } from './StatusBadge';

function SongRow({ song: initial }: { song: SongItem }) {
  const [song, setSong] = useState(initial);
  const album = song.album;
  return (
    <div className="song">
      {album ? (
        <Link to={`/album/${album.mbid}`} className="song-art">
          <Cover src={album.image} alt={album.title} />
        </Link>
      ) : (
        <div className="song-art">
          <Cover src={null} alt={song.title} />
        </div>
      )}
      <div className="song-main">
        <div className="song-title">{song.title}</div>
        <div className="song-sub">
          {song.artistMbid ? <Link to={`/artist/${song.artistMbid}`}>{song.artistName}</Link> : song.artistName}
          {album && (
            <>
              {' · '}
              <Link to={`/album/${album.mbid}`}>{album.title}</Link>
              {album.releaseDate && <span className="muted"> ({year(album.releaseDate)})</span>}
            </>
          )}
        </div>
      </div>
      <div className="song-len">{duration(song.length)}</div>
      <div className="song-actions">
        {album && badgeAddsInfo(album.status) && <StatusBadge status={album.status} type="album" compact />}
        {album ? (
          <RequestButton
            type="album"
            mbid={album.mbid}
            name={album.title}
            status={album.status}
            size="sm"
            label={album.albumType === 'Single' ? 'Request single' : 'Request album'}
            onStatus={(status) => setSong({ ...song, album: { ...album, status } })}
          />
        ) : (
          <span className="muted small">No release found</span>
        )}
      </div>
    </div>
  );
}

export function SongList({ songs }: { songs: SongItem[] }) {
  return (
    <div className="songs">
      {songs.map((s) => (
        <SongRow key={s.mbid} song={s} />
      ))}
    </div>
  );
}
