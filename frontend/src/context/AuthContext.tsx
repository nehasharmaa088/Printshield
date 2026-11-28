import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User, UserRole } from '../types';
import { API_BASE_URL } from '../services/api';

type Member = Pick<User, 'id' | 'name' | 'keyFingerprint' | 'terminalId' | 'organization' | 'createdDate'> & {
  email?: string; phone?: string; provider: string;
};
type Providers = { googleClientId: string; phoneEnabled: boolean };
// Sends unauthenticated/session requests to `/api/account` with cache disabled.
export async function accountRequest(path: string, body?: object) {
  const response = await fetch(API_BASE_URL + '/account' + path, body === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Check the information and try again.');
  return data;
}
interface Auth {
  user: Member | null; role: UserRole; isAuthenticated: boolean; providers: Providers;
  switchRole: (role: UserRole) => void; authenticate: (path: string, body: object) => Promise<void>;
  logout: () => Promise<void>;
}
const Context = createContext<Auth | null>(null);

/** Provides session state, auth provider metadata, and login/logout actions across the app. */
export function AuthProvider({children}: {children: ReactNode}) {
  const [user, setUser] = useState<Member | null>(null);
  const [role, switchRole] = useState<UserRole>('customer');
  const [providers, setProviders] = useState<Providers>({googleClientId: '', phoneEnabled: false});

  // Restore active user session and OAuth/phone provider flags on initial mount.
  useEffect(() => {
    let active = true;
    accountRequest('').then(data => { if (active) { setUser(data.user); setProviders(data); } }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function authenticate(path: string, body: object) { setUser(await accountRequest(path, body)); }

  // Clear backend session cookie and ephemeral workspace keys stored in sessionStorage.
  async function logout() {
    await accountRequest('/logout', {});
    sessionStorage.removeItem('printshield-room');
    sessionStorage.removeItem('ps-open-job');
    sessionStorage.removeItem('ps-preview-key');
    setUser(null);
  }
  return <Context.Provider value={{user, role, isAuthenticated: !!user, providers, authenticate, logout, switchRole}}>{children}</Context.Provider>;
}

/** Hook for accessing AuthContext; throws if called outside AuthProvider. */
export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing account context');
  return value;
}
