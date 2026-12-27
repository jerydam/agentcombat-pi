import type { MindInfo } from '@/lib/api';

const pct = (n: number) => `${Math.round(n * 100)}%`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** How far along an agent is. Full means it no longer uses the house rules. */
export function LearnedBar({ fights, fullAt }: { fights: number; fullAt: number }) {
  const share = Math.min(1, fights / fullAt);
  return (
    <div>
      <div className="bar thin learn"><i style={{ width: pct(share) }} /></div>
      <span className="muted small">
        {share >= 1 ? `Fights on its own · ${fights} fights learned from` : `${fights} of ${fullAt} fights to fight on its own`}
      </span>
    </div>
  );
}

/** What someone would notice about how this agent fights. */
function styleLines(m: MindInfo): [string, string][] {
  const s = m.style;
  if (!s) return [];
  const out: [string, string][] = [['Pace', `${s.attacks_per_10s.toFixed(1)} attacks every 10 seconds`]];
  if (s.kick_share !== null) {
    out.push(['Favourite', s.kick_share >= 0.6 ? `kicks (${pct(s.kick_share)})`
      : s.kick_share <= 0.4 ? `punches (${pct(1 - s.kick_share)})` : 'an even mix of punches and kicks']);
  }
  if (s.answers !== null) {
    out.push(['Defence', `answers ${pct(s.answers)} of attacks${s.jump_share !== null && s.jump_share >= 0.3 ? ', often by jumping' : ''}`]);
  }
  if (s.lead_ms !== null) {
    out.push(['Timing', s.lead_ms <= 160 ? 'waits for the last moment, looking for a parry' : `reacts ${secs(s.lead_ms)} before the hit lands`]);
  }
  if (s.super_wait_ms !== null) {
    out.push(['Super', s.super_wait_ms < 1000 ? 'fires it as soon as it is ready' : `holds it for about ${secs(s.super_wait_ms)}`]);
  }
  return out;
}

export function MindPanel({ name, mind }: { name: string; mind: MindInfo }) {
  const lines = styleLines(mind);
  return (
    <div className="mind">
      <b>What {name} has learned from you</b>
      <LearnedBar fights={mind.fights} fullAt={mind.full_at} />
      {lines.length > 0
        ? <dl>{lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        : <p className="muted small">Nothing yet. Play a fight: it copies when you attack, how you defend and when you use your super.</p>}
      {mind.held + mind.fell > 0 && (
        <p className="small">Challenged by other players: <span className="win">{mind.held} won</span>, <span className="loss">{mind.fell} lost</span>.</p>
      )}
    </div>
  );
}
