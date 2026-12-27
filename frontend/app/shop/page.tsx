'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/Auth';
import { api, type User } from '@/lib/api';
import { piPay } from '@/lib/pi';
import { ItemIcon } from '@/components/Icons';
import { fighterDef } from '@/lib/avatars';

type Item = { key: string; kind: string; name: string; desc: string; price: number; points_price?: number; owned: boolean };

export default function ShopPage() {
  const { user, setUser } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ items: Item[]; user: User }>('/shop');
    setItems(r.items);
    setUser(r.user);
  }, [setUser]);

  useEffect(() => {
    load();
  }, [load]);

  async function buy(it: Item) {
    setBusy(it.key);
    setMsg(null);
    try {
      const outcome = await piPay(it, {
        approve: (id) => api('/payments/approve', { body: { payment_id: id } }),
        complete: (id, txid) => api('/payments/complete', { body: { payment_id: id, txid } }),
        cancel: (id) => api('/payments/cancel', { body: { payment_id: id } }),
      });
      if (outcome === 'done') {
        setMsg({ text: `${it.name} is yours!`, ok: true });
        await load();
      }
    } catch (e) {
      setMsg({ text: (e as Error).message || 'Payment failed', ok: false });
    } finally {
      setBusy(null);
    }
  }

  async function redeem(it: Item) {
    setBusy(it.key);
    setMsg(null);
    try {
      await api('/shop/redeem', { body: { item: it.key } });
      setMsg({ text: `${it.name} is yours!`, ok: true });
      await load();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy(null);
    }
  }

  if (!items || !user) return <div className="center muted">Loading…</div>;
  const groups = [
    { title: 'Gear', sub: 'Owned forever. Equip on any agent. Small edges — skill still wins.', kind: 'gear' },
    { title: 'Agents', sub: 'Build a roster of fighting styles.', kind: 'agent' },
    { title: 'Training points', sub: 'Train stats faster. You also earn points from every fight.', kind: 'points' },
  ];

  return (
    <div className="stack">
      <header className="row between">
        <h1>Shop</h1>
        <div className="pill">{user.points.toLocaleString()} pts</div>
      </header>
      <div className="shop-banner">
        <div className="arena-bg" aria-hidden />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/avatars/av_titan.webp" alt="" />
        <div>
          <b>Armory</b>
          <p className="muted small">Paid in Pi through your Pi Wallet. Every purchase is recorded on the Pi blockchain.</p>
        </div>
      </div>
      {msg && <p className={msg.ok ? 'note' : 'error'}>{msg.text}</p>}

      <section>
        <h3>Fighters</h3>
        <p className="muted small">Each has its own skill and super. Unlock with Pi, or with points you earn by fighting.</p>
        <div className="shop-fighters">
          {items.filter((i) => i.kind === 'fighter').map((it) => {
            const def = fighterDef(it.key);
            return (
              <article key={it.key} className="card shop-fighter" style={{ borderColor: it.owned ? def.color : undefined }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={def.src} alt="" />
                <b>{it.name}</b>
                <p className="muted small">{it.desc}</p>
                <p className="small"><b style={{ color: def.color }}>{def.ability.name}</b> · {def.super.name}</p>
                {it.owned ? <span className="btn small">Owned</span> : (
                  <>
                    <button className="btn primary small" disabled={busy !== null} onClick={() => buy(it)}>
                      {busy === it.key ? '…' : `${it.price} π`}
                    </button>
                    <button className="btn small" disabled={busy !== null || user.points < (it.points_price ?? 0)} onClick={() => redeem(it)}>
                      {it.points_price?.toLocaleString()} pts
                    </button>
                  </>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {groups.map((g) => (
        <section key={g.kind}>
          <h3>{g.title}</h3>
          <p className="muted small">{g.sub}</p>
          <div className="list">
            {items
              .filter((i) => i.kind === g.kind)
              .map((it) => (
                <div key={it.key} className="list-row item">
                  <div className="item-icon"><ItemIcon k={it.key} /></div>
                  <div className="grow">
                    <b>{it.name}</b>
                    <div className="muted small">{it.desc}</div>
                  </div>
                  <button className="btn primary small" disabled={it.owned || busy !== null} onClick={() => buy(it)}>
                    {it.owned ? (it.kind === 'gear' ? 'Owned' : 'Max') : busy === it.key ? '…' : `${it.price} π`}
                  </button>
                </div>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
