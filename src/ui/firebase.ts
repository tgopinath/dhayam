/**
 * Firebase client. Config comes from VITE_FIREBASE_CONFIG (the web-app config object from the
 * Firebase console, as one-line JSON). These values are public by design; access is enforced by
 * firestore.rules and the /api/game checks.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider, OAuthProvider, connectAuthEmulator, getAuth, linkWithPopup, onAuthStateChanged, signInAnonymously, signInWithPopup, signOut as fbSignOut, type Auth, type User,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

function config(): Record<string, string> | null {
  const raw = import.meta.env.VITE_FIREBASE_CONFIG as string | undefined;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

export const firebaseConfigured = () => !!config();

export function fb() {
  if (!app) {
    const c = config();
    if (!c) throw new Error('Online play is not set up yet');
    app = initializeApp(c);
    auth = getAuth(app);
    db = getFirestore(app);
    // Local development / e2e only: VITE_FIREBASE_EMULATORS="host:authPort:firestorePort"
    const emu = import.meta.env.VITE_FIREBASE_EMULATORS as string | undefined;
    if (emu) {
      const [host, authPort, fsPort] = emu.split(':');
      connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
      connectFirestoreEmulator(db, host, Number(fsPort));
    }
  }
  return { app: app!, auth: auth!, db: db! };
}

export const API_BASE: string = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** Resolves once Firebase has restored (or not) the previous session. */
export function restoredUser(): Promise<User | null> {
  if (!firebaseConfigured()) return Promise.resolve(null);
  const { auth } = fb();
  return new Promise((resolve) => {
    const off = onAuthStateChanged(auth, (u) => {
      off();
      resolve(u);
    });
  });
}

export async function guestSignIn(): Promise<User> {
  return (await signInAnonymously(fb().auth)).user;
}

export async function providerSignIn(kind: 'google' | 'apple'): Promise<User> {
  const { auth } = fb();
  const provider = kind === 'google' ? new GoogleAuthProvider() : new OAuthProvider('apple.com');
  if (provider instanceof OAuthProvider) provider.addScope('name');
  // A guest who signs in keeps their progress: link the provider to the anonymous account.
  if (auth.currentUser?.isAnonymous) {
    try {
      return (await linkWithPopup(auth.currentUser, provider)).user;
    } catch (e: any) {
      if (e?.code !== 'auth/credential-already-in-use') throw e;
    }
  }
  return (await signInWithPopup(auth, provider)).user;
}

export async function signOutUser() {
  if (firebaseConfigured()) await fbSignOut(fb().auth);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** POST /api/game with the user's Firebase ID token. */
export async function call<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const user = fb().auth.currentUser;
  if (!user) throw new ApiError(401, 'auth', 'Sign in first');
  const token = await user.getIdToken();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/game`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...body }) });
  } catch {
    throw new ApiError(0, 'offline', "Can't reach the Dhayam server. Offline games still work.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? 'error', data.error ?? 'Request failed');
  return data as T;
}
