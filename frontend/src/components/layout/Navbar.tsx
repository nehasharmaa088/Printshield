import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ThemeButton } from './ThemeButton';
import { Menu, Upload, X, CircleUserRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ShieldLogo } from '../common/ShieldLogo';
import './PrintShell.css';

export const printLinks = [
  ['Home', '/'], ['Customer dashboard', '/customer'], ['Operator kiosk', '/operator'],
  ['Printing history', '/audit'], ['Receipt', '/verify-receipt'],
] as const;

export function Navbar() {
  const { role, user, isAuthenticated, switchRole } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (pathname === '/operator' || pathname === '/customer') {
      const selected = pathname === '/operator' ? 'operator' : 'customer';
      if (role !== selected) switchRole(selected);
    }
  }, [pathname, role, switchRole]);
  return <header className="ps-header">
    <div className="ps-nav-frame ps-corners">
      <Link to="/" aria-label="PrintShield home" className="ps-brand"><ShieldLogo size="sm" /></Link>
      <Link className="station-profile" to={isAuthenticated ? "/profile" : "/login"} title={isAuthenticated ? "Your profile" : "Sign in"}><CircleUserRound size={18}/><span>{isAuthenticated ? user?.name : "Sign in"}</span></Link>
      <ThemeButton/>
      <nav aria-label="Main navigation" className="ps-desktop-nav">{printLinks.map(([label, url]) =>
        <NavLink key={url} to={url} end>{label}</NavLink>)}</nav>
      <div className="ps-role" aria-label="Workspace view">
        <Link to="/customer" className={role === 'customer' ? 'selected' : ''}>Customer</Link>
        <Link to="/operator" className={role === 'operator' ? 'selected' : ''}>Operator</Link>
      </div>
      {pathname !== '/operator' && <Link className="ps-btn ps-light ps-upload" to="/customer?focus=upload"><Upload size={15}/>Upload document</Link>}
      <button type="button" className="ps-menu-button" aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open} aria-controls="print-menu" onClick={() => setOpen(!open)}>{open ? <X/> : <Menu/>}</button>

    </div>
    {open && <nav id="print-menu" className="ps-mobile-nav" aria-label="Mobile navigation">{printLinks.map(([label, url]) => <NavLink key={url} to={url} end onClick={() => setOpen(false)}>{label}</NavLink>)}<Link to={isAuthenticated ? '/profile' : '/login'}>{isAuthenticated ? 'Account settings' : 'Sign in'}</Link></nav>}
  </header>;
}
