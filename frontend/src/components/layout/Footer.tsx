import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { ShieldLogo } from '../common/ShieldLogo';
import { printLinks } from './Navbar';

export function Footer() {
  return <footer className="ps-footer"><div className="ps-container ps-footer-grid">
    <div><ShieldLogo size="sm" /><p>Private document printing for shared stations, libraries, and cybercafés.</p></div>
    <div><h3>Application views</h3>{printLinks.map(([label, url]) => <Link key={url} to={url}>{label}</Link>)}</div>
    <div><h3>Security architecture</h3><ul><li>AES-256-GCM storage</li><li>Single-use print release</li><li>Direct printer submission</li><li>Signed cleanup receipts</li></ul></div>
    <aside><h3><ShieldAlert size={16}/>Privacy notice</h3><p>Anyone with the workspace link can release a job. Share it with the intended receiver and collect your printed pages promptly.</p></aside>
  </div></footer>;
}
