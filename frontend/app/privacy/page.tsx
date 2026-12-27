import Link from 'next/link';

export const metadata = { title: 'Privacy Policy · Agent Combat' };

export default function Privacy() {
  return (
    <div className="stack prose">
      <h1>Privacy Policy</h1>
      <p className="muted small">Last updated: December 2026</p>

      <h3>What we collect</h3>
      <p>
        When you sign in with Pi, we receive your Pi username and an app-specific user ID from Pi Network. We store
        these to keep your account, agents, points, rating and match history. We do not ask for or store your email,
        phone number, real name or wallet passphrase.
      </p>

      <h3>Payments</h3>
      <p>
        Purchases are made in Pi through the Pi Wallet. We store the payment ID, the item bought, the amount and the
        blockchain transaction ID so we can deliver your item and resolve problems. We never see or store your wallet
        keys.
      </p>

      <h3>Gameplay data</h3>
      <p>
        We record your fights (moves, scores and results) to run the game, show your history, compute rankings and
        detect cheating. The moves you make are also used to train your own agent. Other players can fight that trained
        agent, and see its name, level, record and your username.
      </p>

      <h3>How we use it</h3>
      <p>
        Only to operate Agent Combat. We do not sell your data or share it with advertisers. Your username, rating and
        win/loss record appear on the public leaderboard and to opponents.
      </p>

      <h3>Storage and deletion</h3>
      <p>
        Data is stored on our servers for as long as your account is active. To have your account and data deleted,
        contact us at the address below.
      </p>

      <h3>Contact</h3>
      <p>Agent Combat — jerydan148@gmail.com</p>

      <Link href="/" className="btn">Back to the game</Link>
    </div>
  );
}
