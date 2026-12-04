/* Fighter portrait. Uses the agent's avatar art from public/avatars,
   and falls back to initials if there's no avatar. */

export type Fx = { kind: 'hit' | 'super' | 'parry' | 'block' | 'ko'; id: number } | null;

export function Avatar({
  name,
  avatar,
  color = '#38bdf8',
  size = 64,
  glow,
  fx,
}: {
  name: string;
  avatar?: string | null;
  color?: string;
  size?: number;
  glow?: 'windup' | 'block' | 'ready' | null;
  fx?: Fx;
}) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <div
      className={`avatar ${glow ? 'glow-' + glow : ''}`}
      style={{ width: size, height: size, borderColor: color, color, fontSize: size * 0.36 }}
    >
      {avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/avatars/${avatar}.svg`} alt={name} draggable={false} />
      ) : (
        initials
      )}
      {/* key re-mounts the layer so the animation replays on every event */}
      {fx && <span key={fx.id} className={`fx fx-${fx.kind}`} />}
    </div>
  );
}
