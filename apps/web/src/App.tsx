import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { Approvals } from './pages/Approvals';
import { ClaimEditor } from './pages/ClaimEditor';
import { Finance } from './pages/Finance';
import { MyClaims } from './pages/MyClaims';
import { Settings } from './pages/Settings';
import { SyncIssues } from './pages/SyncIssues';

const NAV: NavItem[] = [
  { to: '/', label: 'My claims' },
  { to: '/new', label: 'New' },
  { to: '/approvals', label: 'Approve' },
  { to: '/finance', label: 'Finance' },
  { to: '/sync', label: 'Sync' },
  { to: '/settings', label: 'Settings' },
];

export function App() {
  return (
    <Layout title="Spendcard" nav={NAV}>
      <Routes>
        <Route path="/" element={<MyClaims />} />
        <Route path="/new" element={<ClaimEditor />} />
        <Route path="/approvals" element={<Approvals />} />
        <Route path="/finance" element={<Finance />} />
        <Route path="/sync" element={<SyncIssues />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
