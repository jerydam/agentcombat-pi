'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/Auth';
import { Avatar } from '@/components/Avatar';
import { api } from '@/lib/api';

type Row = { rank: number; username: string; rating: number; wins: number; losses: number; avatar: string | null; agent: string | null };

const MEDAL = ['#fde047', '#cbd5e1', '#f97316'];

export default function RanksPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    api<Row[]>('/ranks').then(setRows);
  }, []);

  const top = rows?.slice(0, 3) || [];
  // podium order: 2nd, 1st, 3rd
  const podium = [top[1], top[0], top[2]].filter(Boolean) as Row[];

  return (
    <div className="stack">
      <h1>Ranks</h1>
      <p className="muted small">Rating moves with ranked PvP results. Top 100 shown.</p>
      {!rows ? (
        <div className="muted">Loading…</div>
      ) : rows.length === 0 ? (
        <p className="muted">No ranked fights yet. Be the first.</p>
      ) : (
        <>
          <div className="podium">
            <div className="arena-bg" aria-hidden />
            {podium.map((r) => (
              <div key={r.rank} className={`podium-spot p${r.rank}`}>
                <span className="crown" style={{ color: MEDAL[r.rank - 1] }}>{r.rank === 1 ? '♛' : `#${r.rank}`}</span>
                <Avatar name={r.agent || r.username} avatar={r.avatar} size={r.rank === 1 ? 92 : 70} color={MEDAL[r.rank - 1]} />
                <b>@{r.username}</b>
                <span className="muted small">{r.rating}</span>
                <div className="block" style={{ borderColor: MEDAL[r.rank - 1] }} />
              </div>
            ))}
          </div>
          <div className="list">
            {rows.map((r) => (
              <div key={r.rank} className={`list-row ${r.username === user?.username ? 'me' : ''}`}>
                <span className="rank" style={r.rank <= 3 ? { color: MEDAL[r.rank - 1] } : undefined}>#{r.rank}</span>
                <Avatar name={r.agent || r.username} avatar={r.avatar} size={36} />
                <span className="grow">@{r.username}</span>
                <span className="muted small">
                  {r.wins}W {r.losses}L
                </span>
                <b>{r.rating}</b>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
