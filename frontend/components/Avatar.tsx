import { fighterDef } from '@/lib/avatars';

/* Fighter portrait. Uses the agent's avatar art from public/avatars,
   and falls back to initials if there's no avatar. */

export function Avatar({
  name,
  avatar,
  color = '#38bdf8',
  size = 64,
  glow,
}: {
  name: string;
  avatar?: string | null;
  color?: string;
  size?: number;
  glow?: 'ready';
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
        <img src={fighterDef(avatar).src} alt={name} draggable={false} />
      ) : (
        initials
      )}
    </div>
  );
}
