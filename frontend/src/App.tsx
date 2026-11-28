import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AuthProvider } from './context/AuthContext';
import { JobProvider } from './context/JobContext';
import { JobDetailsPage } from './pages/JobDetailsPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { SettingsPage } from './pages/SettingsPage';
import { ReceiptPage } from './pages/ReceiptPage';
import { ReceiptVerificationPage } from './pages/ReceiptVerificationPage';
import { LandingPage } from './pages/LandingPage';
import { StationReceipt } from './pages/StationReceipt';
import { WorkspacePage } from './pages/WorkspacePage';

function Home() {
  const { hash } = useLocation();
  return new URLSearchParams(hash.slice(1)).has('room')
    ? <Navigate to={{ pathname: '/workspace', hash }} replace />
    : <LandingPage />;
}

function WorkspaceRoute() {
  const { pathname, hash } = useLocation();
  return <WorkspacePage key={pathname + hash} />;
}

function PageBackNavigation() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  if (pathname === '/') return null;

  const canGoBack = window.history.state?.idx > 0 ||
    (window as Window & { navigation?: { canGoBack: boolean } }).navigation?.canGoBack === true;

  return <nav className="page-back-nav" aria-label="Page navigation">
    <button type="button"
      title={canGoBack ? 'Return to the previous page' : 'Return to PrintShield home'}
      onClick={() => canGoBack ? navigate(-1) : navigate('/', { replace: true })}>
      <ArrowLeft size={16} aria-hidden="true"/> Back
    </button>
  </nav>;
}

export function App() {
  return <BrowserRouter><AuthProvider><PageBackNavigation/><Routes>
    <Route path="/" element={<Home />} />
    {['workspace', 'customer', 'operator', 'audit'].map(path =>
      <Route key={path} path={path} element={<WorkspaceRoute />} />)}
    <Route path="/receipt/:receiptId" element={<StationReceipt/>}/>
    <Route path="/profile" element={<LoginPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/verify-receipt" element={<ReceiptVerificationPage />} />
    <Route element={<JobProvider><Outlet /></JobProvider>}>
      <Route path="/settings" element={<SettingsPage />} />
      {['customer', 'operator'].map(role => <Route key={role} path={role}>
        <Route path="jobs/:jobId" element={<JobDetailsPage />} />
        <Route path="receipt/:receiptId" element={<ReceiptPage />} />
        <Route path="receipt/:receiptId/verify" element={<ReceiptVerificationPage />} />
      </Route>)}
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></AuthProvider></BrowserRouter>;
}

export default App;
