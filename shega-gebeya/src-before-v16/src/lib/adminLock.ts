// ═══════════════════════════════════════
// Admin lock helpers — session flag + WebAuthn (fingerprint)
// ═══════════════════════════════════════

const SESSION_KEY = (uid: string) => `shega_admin_unlocked_${uid}`;
const CRED_KEY = (uid: string) => `shega_admin_webauthn_${uid}`;

export function isUnlocked(uid: string): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY(uid)) === '1';
  } catch {
    return false;
  }
}

export function markUnlocked(uid: string) {
  try {
    sessionStorage.setItem(SESSION_KEY(uid), '1');
  } catch {}
}

export function lockAdmin(uid: string) {
  try {
    sessionStorage.removeItem(SESSION_KEY(uid));
  } catch {}
}

// ═══ WebAuthn / fingerprint ═══

export async function isFingerprintAvailable(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!('PublicKeyCredential' in window)) return false;
  try {
    const fn = (window.PublicKeyCredential as any)
      .isUserVerifyingPlatformAuthenticatorAvailable;
    if (typeof fn !== 'function') return false;
    return await fn.call(window.PublicKeyCredential);
  } catch {
    return false;
  }
}

export function hasFingerprintEnrolled(uid: string): boolean {
  try {
    return !!localStorage.getItem(CRED_KEY(uid));
  } catch {
    return false;
  }
}

export async function enrollFingerprint(
  uid: string,
  userLabel: string
): Promise<boolean> {
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userBytes = new TextEncoder().encode(uid);
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Shega Gebeya', id: location.hostname },
        user: {
          id: userBytes,
          name: userLabel,
          displayName: userLabel
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000,
        attestation: 'none'
      }
    })) as PublicKeyCredential | null;

    if (!cred) return false;
    const rawId = new Uint8Array(cred.rawId);
    let str = '';
    rawId.forEach((b) => (str += String.fromCharCode(b)));
    localStorage.setItem(CRED_KEY(uid), btoa(str));
    return true;
  } catch (e) {
    console.warn('[WebAuthn enroll]', e);
    return false;
  }
}

export async function verifyFingerprint(uid: string): Promise<boolean> {
  try {
    const stored = localStorage.getItem(CRED_KEY(uid));
    if (!stored) return false;

    const raw = atob(stored);
    const credId = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) credId[i] = raw.charCodeAt(i);

    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: location.hostname,
        timeout: 60000,
        userVerification: 'required',
        allowCredentials: [
          { id: credId, type: 'public-key', transports: ['internal'] }
        ]
      }
    })) as PublicKeyCredential | null;

    return !!assertion;
  } catch (e) {
    console.warn('[WebAuthn verify]', e);
    return false;
  }
}

export function forgetFingerprint(uid: string) {
  try {
    localStorage.removeItem(CRED_KEY(uid));
  } catch {}
}
