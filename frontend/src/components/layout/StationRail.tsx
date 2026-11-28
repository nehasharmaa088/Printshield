import { Link } from 'react-router-dom';
import { ArrowLeft, Boxes, ClipboardList, LayoutDashboard, DoorOpen, ShieldCheck, Terminal } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
export function StationRail({current}: {current: 'queue'|'history'|'receipt'}) {
  const {user} = useAuth();
  return <aside className="station-rail"><div className="station-identity"><span className="station-label">Operator station</span><strong>{user?.name || 'Guest operator'}</strong><small>PrintShield terminal</small></div>
    <nav aria-label="Station tools"><Link className={current === 'queue' ? 'active' : ''} to="/operator"><Terminal/>Incoming queue</Link>
    <Link to="/operator?focus=room"><DoorOpen/>Open room</Link>
    <Link className={current === 'history' ? 'active' : ''} to="/audit"><ClipboardList/>Printing history</Link>
    <Link className={current === 'receipt' ? 'active' : ''} to="/verify-receipt"><ShieldCheck/>Verify receipt</Link>
    <Link to="/customer"><LayoutDashboard/>Customer view</Link></nav>
    <div className="rail-end"><Boxes size={15}/> Station workspace<Link to="/"><ArrowLeft size={15}/>Back to home</Link></div></aside>;
}
