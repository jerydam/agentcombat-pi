'use client';

/* Thin wrapper around the Pi SDK (loaded from sdk.minepi.com in layout.tsx).
   Only works inside the Pi Browser (or the Pi Sandbox when sandbox=true). */

type PiPayment = {
  identifier: string;
  transaction: { txid: string } | null;
  [k: string]: unknown;
};

type PiSDK = {
  init(cfg: { version: string; sandbox?: boolean }): void;
  authenticate(
    scopes: string[],
    onIncompletePaymentFound: (p: PiPayment) => void
  ): Promise<{ accessToken: string; user: { uid: string; username: string } }>;
  createPayment(
    data: { amount: number; memo: string; metadata: Record<string, unknown> },
    callbacks: {
      onReadyForServerApproval(paymentId: string): void;
      onReadyForServerCompletion(paymentId: string, txid: string): void;
      onCancel(paymentId: string): void;
      onError(error: Error, payment?: PiPayment): void;
    }
  ): void;
};

declare global {
  interface Window {
    Pi?: PiSDK;
  }
}

let ready: Promise<PiSDK | null> | null = null;

/** Resolves to the SDK, or null if we're not in the Pi Browser. */
export function getPi(): Promise<PiSDK | null> {
  if (ready) return ready;
  ready = new Promise((resolve) => {
    let tries = 0;
    const check = () => {
      if (window.Pi) {
        window.Pi.init({ version: '2.0', sandbox: inPiSandbox() });
        resolve(window.Pi);
      } else if (tries++ > 30) {
        resolve(null);
      } else {
        setTimeout(check, 100);
      }
    };
    check();
  });
  return ready;
}

/** True when running inside the Pi Browser (best effort). */
export function inPiBrowser(): boolean {
  return typeof navigator !== 'undefined' && /PiBrowser/i.test(navigator.userAgent);
}

/** True inside the Pi Sandbox on a desktop browser. PiNet, the public web
 *  view of the app, frames it too, but Pi sign-in never answers there. */
function inPiSandbox(): boolean {
  if (process.env.NEXT_PUBLIC_PI_SANDBOX !== 'true' || inPiBrowser() || window.self === window.top) return false;
  const parent = window.location.ancestorOrigins?.[0] || document.referrer;
  return !/^https:\/\/([\w-]+\.)*pinet\.com(\/|$)/i.test(parent);
}

/** True when Pi sign-in can actually answer: the Pi Browser, or the
 *  Pi Sandbox (which loads the app inside its own frame). */
export function piAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return inPiBrowser() || inPiSandbox();
}

export async function piAuthenticate(onIncomplete: (p: PiPayment) => void) {
  // In a normal browser tab Pi.authenticate never answers, so fail fast
  // with a clear message instead of hanging.
  if (!piAvailable()) {
    throw new Error(
      'Pi sign-in only works inside the Pi Browser (or the Pi Sandbox). For local testing, use Dev sign-in.'
    );
  }
  const Pi = await getPi();
  if (!Pi) throw new Error('The Pi SDK did not load. Check your connection and reload.');
  return Promise.race([
    Pi.authenticate(['username', 'payments'], onIncomplete),
    new Promise<never>((_, rej) =>
      setTimeout(() => rej(new Error('Pi sign-in timed out. Reload the app in the Pi Browser.')), 20000)
    ),
  ]);
}

export type PayHandlers = {
  approve(paymentId: string): Promise<void>;
  complete(paymentId: string, txid: string): Promise<void>;
  cancel(paymentId: string): Promise<void>;
};

/** Starts a user-to-app Pi payment. Resolves when the server has granted the item. */
export async function piPay(
  item: { key: string; name: string; price: number },
  h: PayHandlers
): Promise<'done' | 'cancelled'> {
  const Pi = await getPi();
  if (!Pi) throw new Error('Pi payments only work in the Pi Browser');
  return new Promise((resolve, reject) => {
    Pi.createPayment(
      { amount: item.price, memo: `Agent Combat: ${item.name}`, metadata: { item: item.key } },
      {
        onReadyForServerApproval: (id) => {
          h.approve(id).catch(reject);
        },
        onReadyForServerCompletion: (id, txid) => {
          h.complete(id, txid).then(() => resolve('done'), reject);
        },
        onCancel: (id) => {
          h.cancel(id).finally(() => resolve('cancelled'));
        },
        onError: (err) => reject(err),
      }
    );
  });
}

export type { PiPayment };
