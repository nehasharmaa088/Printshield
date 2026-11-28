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

// Redirects root visits that include a `#room=...` hash directly into the shared workspace.
function Home() {
  const { hash } = useLocation();
  return new URLSearchParams(hash.slice(1)).has('room')
    ? <Navigate to={{ pathname: '/workspace', hash }} replace />
    : <LandingPage />;
}

// Re-mounts WorkspacePage when switching between /workspace, /customer, /operator, /audit, or room hashes.
function WorkspaceRoute() {
  const { pathname, hash } = useLocation();
  return <WorkspacePage key={pathname + hash} />;
}

// Floating back button shown on every sub-route except the landing page (`/`).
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

/** Root router configuring public, workspace, operator, and receipt verification views. */
export function App() {
  return <BrowserRouter><AuthProvider><PageBackNavigation/><Routes>
    <Route path="/" element={<Home />} />
    {/* Shared workspace views differentiated by route path */}
    {['workspace', 'customer', 'operator', 'audit'].map(path =>
      <Route key={path} path={path} element={<WorkspaceRoute />} />)}
    {/* Standalone station receipt and account routes */}
    <Route path="/receipt/:receiptId" element={<StationReceipt/>}/>
    <Route path="/profile" element={<LoginPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/verify-receipt" element={<ReceiptVerificationPage />} />
    {/* Role-scoped job details, receipt, and audit verification routes */}
    <Route element={<JobProvider><Outlet /></JobProvider>}>
      <Route path="/settings" element={<SettingsPage />} />
      {['customer', 'operator'].map(role => <Route key={role} path={role}>
        <Route path="jobs/:jobId" element={<JobDetailsPage />} />
        <Route path="receipt/:receiptId" element={<ReceiptPage />} />
        <Route path="receipt/:receiptId/verify" element={<ReceiptVerificationPage />} />
      </Route>)}
    </Route>
    {/* Fallback to landing page for unmatched URLs */}
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></AuthProvider></BrowserRouter>;
}

export default App;
