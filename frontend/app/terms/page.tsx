import Link from 'next/link';

export const metadata = { title: 'Terms of Service · Agent Combat' };

export default function Terms() {
  return (
    <div className="stack prose">
      <h1>Terms of Service</h1>
      <p className="muted small">Last updated: December 2026</p>

      <p>By playing Agent Combat you agree to these terms. If you do not agree, please do not use the game.</p>

      <h3>The game</h3>
      <p>
        Agent Combat is a real-time fighting game. Every fight is free to play. Nothing is staked or wagered, and
        winning a fight does not pay out Pi or any other currency.
      </p>

      <h3>Your account</h3>
      <p>
        You sign in with your own Pi account and must follow Pi Network&apos;s terms and its age rules. You are
        responsible for what happens on your account. Please keep your wallet passphrase private: we will never ask
        for it.
      </p>

      <h3>Purchases</h3>
      <p>
        Fighters, gear, agent slots and point packs can be bought with Pi through the Pi Wallet. The price is shown
        before you confirm. Purchases are digital items for use inside this game only. They cannot be sold, transferred
        or exchanged for money. Pi payments are recorded on the blockchain and cannot be reversed by us. If you paid
        and did not receive your item, contact us and we will put it right.
      </p>

      <h3>Points and ratings</h3>
      <p>Points, XP and ratings have no cash value. We may adjust them to fix mistakes or undo cheating.</p>

      <h3>Your agent</h3>
      <p>
        Your agent learns from the fights you play. Once trained, other players can fight it, including while you are
        offline. See the <Link href="/privacy">Privacy Policy</Link> for what we store.
      </p>

      <h3>Fair play</h3>
      <p>
        Do not use bots or modified clients, exploit bugs, disrupt the service, or choose offensive names. We may reset,
        suspend or remove accounts that do.
      </p>

      <h3>Changes and availability</h3>
      <p>
        We may change the game, its balance and its prices, and we may update these terms by changing this page. The
        game is provided as it is, and we cannot promise that it will always be available or free of errors.
      </p>

      <h3>Independent app</h3>
      <p>Agent Combat is an independent app. It is not owned or endorsed by Pi Network.</p>

      <h3>Contact</h3>
      <p>Agent Combat — jerydan148@gmail.com</p>

      <Link href="/" className="btn">Back to the game</Link>
    </div>
  );
}
