'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/Auth';
import { Avatar } from '@/components/Avatar';
import { ItemIcon } from '@/components/Icons';
import { MindPanel } from '@/components/Mind';
import { AVATARS, DEFAULT_FIGHTER, fighterDef } from '@/lib/avatars';
import { api, PERSONALITIES, TIERS, type Agent, type User } from '@/lib/api';

const STATS = [
  { key: 'attack', label: 'Attack', hint: 'Damage per hit' },
  { key: 'defense', label: 'Defense', hint: 'HP and damage reduction' },
  { key: 'speed', label: 'Speed', hint: 'Faster wind-ups' },
  { key: 'intelligence', label: 'Intelligence', hint: 'Crits, cheaper stamina' },
] as const;

const GEAR_NAMES: Record<string, string> = {
  titan_plating: 'Titan Plating',
  volt_gauntlets: 'Volt Gauntlets',
  reflex_chip: 'Reflex Chip',
  overclock_core: 'Overclock Core',
  second_wind: 'Second Wind Pack',
};

type Res = { agents: Agent[]; gear: string[]; fighters: string[]; user: User };

/** Every fighter. The ones you haven't unlocked lead to the shop. */
function FighterPicker({ value, owned, onPick }: { value: string; owned: string[]; onPick(a: string): void }) {
  const def = fighterDef(value);
  return (
    <>
      <div className="fighter-grid">
        {Object.entries(AVATARS).map(([id, a]) =>
          owned.includes(id) ? (
            <button key={id} className={`fighter-pick ${value === id ? 'on' : ''}`} onClick={() => onPick(id)} aria-label={a.name}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.src} alt="" />
            </button>
          ) : (
            <Link key={id} href="/shop" className="fighter-pick locked" aria-label={`Unlock ${a.name} in the shop`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.src} alt="" />
            </Link>
          ),
        )}
      </div>
      <p className="small move-notes">
        <b style={{ color: def.color }}>{def.name} · {def.ability.name}</b><br />{def.ability.desc}<br />
        <b className="accent-text">Super · {def.super.name}</b><br />{def.super.desc}
      </p>
    </>
  );
}

export default function AgentsPage() {
  const { user, setUser } = useAuth();
  const [data, setData] = useState<Res | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [name, setName] = useState('');
  const [pers, setPers] = useState(0);
  const [look, setLook] = useState(DEFAULT_FIGHTER);
  const [changingLook, setChangingLook] = useState(false);

  const load = useCallback(async () => {
    const r = await api<Res>('/agents');
    setData(r);
    setUser(r.user);
    setSel((s) => s ?? r.agents.find((a) => a.active)?.id ?? r.agents[0]?.id ?? null);
  }, [setUser]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setMsg('');
    try {
      await fn();
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  if (!data || !user) return <div className="center muted">Loading…</div>;
  const agent = data.agents.find((a) => a.id === sel);
  const canRecruit = data.agents.length < user.agent_slots;

  return (
    <div className="stack">
      <header className="row between">
        <h1>Agents</h1>
        <div className="pill">{user.points.toLocaleString()} pts</div>
      </header>

      {data.agents.length > 0 && (
        <div className="roster">
          {data.agents.map((a) => (
            <button key={a.id} className={`roster-item ${a.id === sel ? 'on' : ''}`} onClick={() => setSel(a.id)}>
              <Avatar name={a.name} avatar={a.avatar} color={a.color} size={56} />
              <span>{a.name}</span>
              {a.active && <em>★ Active</em>}
            </button>
          ))}
        </div>
      )}

      {agent && (
        <div className="card stack">
          <div className="profile">
            <div className="arena-bg" aria-hidden />
            <Avatar name={agent.name} avatar={agent.avatar} color={agent.color} size={120} glow="ready" />
            <div className="grow">
              <div className="tier-tag">{TIERS[agent.tier]}</div>
              <h2>{agent.name}</h2>
              <div className="muted small">
                {fighterDef(agent.avatar).name} · {PERSONALITIES[agent.personality].name} · Lv {agent.level}
              </div>
              <div className="muted small">
                {agent.wins}W – {agent.losses}L · {agent.xp_into_level}/100 XP
              </div>
              <div className="row wrap">
                {!agent.active && (
                  <button className="btn small primary" onClick={() => run(() => api(`/agents/${agent.id}/activate`, { method: 'POST' }))}>
                    Use in fights
                  </button>
                )}
                <button className="btn small" onClick={() => setChangingLook((v) => !v)}>
                  {changingLook ? 'Done' : 'Change fighter'}
                </button>
              </div>
            </div>
          </div>

          {changingLook && (
            <FighterPicker
              value={agent.avatar}
              owned={data.fighters}
              onPick={(a) => run(() => api(`/agents/${agent.id}/avatar`, { body: { avatar: a } }))}
            />
          )}

          <MindPanel name={agent.name} mind={agent.mind} />

          <div className="evo">
            {[1, 2, 3].map((tier) => (
              <div key={tier} className={agent.tier >= tier ? 'on' : ''}>
                <b>{TIERS[tier]}</b>
                <span>{tier === 1 ? 'Start' : tier === 2 ? '25 wins · counters' : '60 wins · quantum guard'}</span>
              </div>
            ))}
          </div>

          {STATS.map((s) => {
            const v = agent[s.key];
            const cost = agent.train_costs[s.key];
            return (
              <div key={s.key} className="stat">
                <div className="grow">
                  <div className="row between">
                    <b>{s.label}</b>
                    <span>{v}/100</span>
                  </div>
                  <div className={`bar thin s-${s.key}`}><i style={{ width: `${v}%` }} /></div>
                  <div className="muted small">{s.hint}</div>
                </div>
                <button
                  className="btn small"
                  disabled={v >= 100 || user.points < cost}
                  onClick={() => run(() => api(`/agents/${agent.id}/train`, { body: { stat: s.key } }))}
                >
                  +1 · {cost}
                </button>
              </div>
            );
          })}

          <div>
            <b>Gear</b>
            {data.gear.length === 0 ? (
              <p className="muted small">
                No gear yet. <Link href="/shop">Get some in the Shop</Link>.
              </p>
            ) : (
              <div className="gear-row">
                <button
                  className={`gear-pick ${!agent.gear_key ? 'on' : ''}`}
                  onClick={() => run(() => api(`/agents/${agent.id}/equip`, { body: { gear_key: null } }))}
                >
                  <span className="none">∅</span>
                  <small>None</small>
                </button>
                {data.gear.map((g) => (
                  <button
                    key={g}
                    className={`gear-pick ${agent.gear_key === g ? 'on' : ''}`}
                    onClick={() => run(() => api(`/agents/${agent.id}/equip`, { body: { gear_key: g } }))}
                  >
                    <ItemIcon k={g} />
                    <small>{GEAR_NAMES[g] || g}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}

      <section className="card stack">
        <h3>Recruit an agent</h3>
        {canRecruit ? (
          <>
            <div className="row">
              <Avatar name={name || '?'} avatar={look} size={72} glow="ready" />
              <input placeholder="Agent name" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="muted small">Choose a fighter</div>
            <FighterPicker value={look} owned={data.fighters} onPick={setLook} />
            <div className="muted small">Choose a fighting style</div>
            <div className="grid3">
              {PERSONALITIES.map((p, i) => (
                <button key={p.name} className={`pick ${pers === i ? 'on' : ''}`} onClick={() => setPers(i)}>
                  <span>{p.icon}</span>
                  <b>{p.name}</b>
                  <small>{p.blurb}</small>
                </button>
              ))}
            </div>
            <button
              className="btn primary"
              disabled={name.trim().length < 2}
              onClick={() =>
                run(async () => {
                  await api('/agents', { body: { name: name.trim(), personality: pers, avatar: look } });
                  setName('');
                })
              }
            >
              Recruit {data.agents.length === 0 ? '(free)' : ''}
            </button>
          </>
        ) : (
          <p className="muted small">
            All {user.agent_slots} slot{user.agent_slots > 1 ? 's' : ''} used. <Link href="/shop">Buy an agent slot</Link> to recruit more.
          </p>
        )}
      </section>
    </div>
  );
}
