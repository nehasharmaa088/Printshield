import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Fingerprint, UserRound } from 'lucide-react';
import { useAuth, accountRequest } from '../context/AuthContext';
import { Navbar } from '../components/layout/Navbar';

type GoogleIdentity = {
  initialize: (options: {client_id: string; callback: (data: {credential: string}) => void}) => void;
  renderButton: (node: HTMLElement, options: object) => void;
};
declare global { interface Window { google?: {accounts: {id: GoogleIdentity}} } }
export function AccountPage() {
  const { user, providers, authenticate, logout } = useAuth();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const register = pathname === '/register';
  const [method, setMethod] = useState<'email' | 'phone'>('email');
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const googleButton = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!providers.googleClientId || user) return;
    let active = true;
    const init = () => {
      if (!active || !googleButton.current || !window.google) return;
      window.google.accounts.id.initialize({client_id: providers.googleClientId, callback: async ({credential}) => {
        try { await authenticate('/google', {credential}); nav('/profile'); }
        catch (e) { setError((e as Error).message); }
      }});
      window.google.accounts.id.renderButton(googleButton.current, {theme: 'outline', size: 'large'});
    };
    let script = document.querySelector<HTMLScriptElement>('script[data-google-signin]');
    if (!script) {
      script = document.createElement('script'); script.dataset.googleSignin = 'true';
      script.src = 'https://accounts.google.com/gsi/client'; script.async = true; document.head.append(script);
    }
    const failed = () => setError('Google sign-in could not load. Please try email or guest access.');
    if (window.google) init();
    script.addEventListener('load', init); script.addEventListener('error', failed);
    return () => { active = false; script.removeEventListener('load', init); script.removeEventListener('error', failed); };
  }, [providers.googleClientId, user, authenticate, nav]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(''); setBusy(true);
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (method === 'phone' && !sent) {
        const result = await accountRequest('/phone', {phone});
        if (!result.sent) throw new Error('The code could not be sent.');
        setSent(true);
      } else {
        await authenticate(method === 'phone' ? '/phone' : register ? '/email/register' : '/email/login', fields);
        nav('/profile');
      }
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <div className="workspace"><Navbar/><main className="account-card ws-panel">
    <div className="station-glyph">{user ? <UserRound/> : <Fingerprint/>}</div>
    <p className="station-label">PrintShield account</p><h1>{user ? 'Your profile' : register ? 'Create an account' : 'Welcome back'}</h1>
    {user ? <><h2>{user.name}</h2><p>{user.email || user.phone}</p><p>Signed in with {user.provider}.</p>
      <Link className="ws-primary" to="/customer">Open dashboard</Link>
      <button className="ws-secondary" onClick={async () => { try { await logout(); nav('/'); } catch (e) { setError((e as Error).message); } }}>Log out</button></> :
      <><p>Keep your job history across visits, or print for free as a guest.</p>
      <div className="account-tabs"><button aria-pressed={method === 'email'} onClick={() => {setMethod('email'); setError('');}}>Email</button>
      <button aria-pressed={method === 'phone'} onClick={() => {setMethod('phone'); setError('');}}>Phone number</button></div>
      <form onSubmit={submit} key={method + pathname}>
        {method === 'email' ? <>{register && <label>Name<input name="name" required autoComplete="name" maxLength={80}/></label>}
          <label>Email address<input name="email" type="email" required autoComplete="email"/></label>
          <label>Password<input name="password" type="password" required minLength={8} maxLength={256} autoComplete={register ? 'new-password' : 'current-password'}/></label></> :
          <><label>Phone number with country code<input name="phone" type="tel" placeholder="+91…" required value={phone} onChange={e => {setPhone(e.target.value); setSent(false);}}/></label>
          {sent && <label>SMS code<input name="code" autoComplete="one-time-code" inputMode="numeric" required/></label>}
          {!providers.phoneEnabled && <small>SMS sign-in is awaiting station setup.</small>}</>}
        <button className="ws-primary" disabled={busy || (method === 'phone' && !providers.phoneEnabled)}>{busy ? 'Please wait…' : method === 'phone' ? sent ? 'Verify code' : 'Send SMS code' : register ? 'Create account' : 'Sign in'}</button>
      </form><div ref={googleButton}/>{!providers.googleClientId && <small>Google sign-in is awaiting station setup.</small>}
      <div className="account-links"><Link to={register ? '/login' : '/register'}>{register ? 'Sign in with an existing account' : 'Create an account'}</Link><Link to="/customer">Continue as guest →</Link></div></>}
      {error && <p role="alert" className="ws-alert">{error}</p>}</main></div>;
}
