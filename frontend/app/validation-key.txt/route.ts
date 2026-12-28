// The Pi Developer Portal checks https://<your-domain>/validation-key.txt
// to confirm you own the domain. The Testnet and Mainnet apps must be on
// different domains, and each has its own key: set both in your host's env.
export const dynamic = 'force-dynamic';

const MAINNET_HOST = 'agentcombat-arena.vercel.app';

export function GET(req: Request) {
  const mainnet = req.headers.get('host') === MAINNET_HOST;
  const key = mainnet ? process.env.PI_VALIDATION_KEY_MAINNET : process.env.PI_VALIDATION_KEY;
  return new Response(key || '', { headers: { 'Content-Type': 'text/plain' } });
}
