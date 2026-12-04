/* Small original icons for shop items and personalities (inline SVG, no files). */

const S = { width: 40, height: 40, viewBox: '0 0 40 40', fill: 'none', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export function ItemIcon({ k }: { k: string }) {
  switch (k) {
    case 'titan_plating':
      return (
        <svg {...S} stroke="#94a3b8"><path d="M20 4 34 9v10c0 9-6 15-14 17C12 34 6 28 6 19V9z" fill="#1e293b" /><path d="M20 10v20M12 16h16" /></svg>
      );
    case 'volt_gauntlets':
      return (
        <svg {...S} stroke="#38bdf8"><rect x="9" y="14" width="22" height="18" rx="5" fill="#0c2a3d" /><path d="M13 14V9m5 5V7m5 7V8m5 6v-3" /><path d="m21 18-4 6h5l-3 5" stroke="#fde047" /></svg>
      );
    case 'reflex_chip':
      return (
        <svg {...S} stroke="#a3e635"><rect x="10" y="10" width="20" height="20" rx="3" fill="#1a2e05" /><path d="M14 4v6m6-6v6m6-6v6M14 30v6m6-6v6m6-6v6M4 14h6m-6 6h6m-6 6h6M30 14h6m-6 6h6m-6 6h6" /><circle cx="20" cy="20" r="4" /></svg>
      );
    case 'overclock_core':
      return (
        <svg {...S} stroke="#f97316"><circle cx="20" cy="20" r="14" fill="#2a1206" /><path d="M20 20 28 12" /><path d="M20 6v3m14 11h-3M20 34v-3M6 20h3" /><circle cx="20" cy="20" r="2.5" fill="#f97316" /></svg>
      );
    case 'second_wind':
      return (
        <svg {...S} stroke="#e2e8f0"><path d="M5 15h19a5 5 0 1 0-5-5" /><path d="M5 22h26a5 5 0 1 1-5 5" /><path d="M5 29h11" /></svg>
      );
    case 'agent_slot':
      return (
        <svg {...S} stroke="#38bdf8"><circle cx="17" cy="14" r="6" fill="#0c2a3d" /><path d="M6 33c1-7 6-10 11-10s10 3 11 10" /><path d="M31 8v10m-5-5h10" stroke="#f97316" /></svg>
      );
    default:
      return (
        <svg {...S} stroke="#fde047"><path d="M20 5 24 15l11 1-8 7 2 11-9-6-9 6 2-11-8-7 11-1z" fill="#3f3a0b" /></svg>
      );
  }
}
