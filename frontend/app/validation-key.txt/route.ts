// The Pi Developer Portal checks https://<your-domain>/validation-key.txt
// to confirm you own the domain. Set PI_VALIDATION_KEY in your host's env.
export const dynamic = 'force-dynamic';

export function GET() {
  return new Response(process.env.PI_VALIDATION_KEY || '', {
    headers: { 'Content-Type': 'text/plain' },
  });
}
