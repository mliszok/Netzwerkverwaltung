import { lazy, Suspense, useEffect, useMemo, type ComponentType } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CssBaseline, ThemeProvider, CircularProgress, Box } from '@mui/material';
import { buildTheme } from './theme';
import { useUi } from './store/ui';
import { useAuth } from './store/auth';
import { useTenant, useCurrentTenant } from './store/tenant';
import { Layout } from './components/Layout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { PageSkeleton } from './components/PageSkeleton';
import { Login } from './pages/Login';

// Seiten werden code-gesplittet (route-basiertes Lazy-Loading), damit der initiale
// Bundle klein bleibt. Named-Exports werden für React.lazy in default verpackt.
function lazyPage<M, K extends keyof M>(loader: () => Promise<M>, name: K) {
  return lazy(() => loader().then((m) => ({ default: m[name] as ComponentType })));
}

const Dashboard = lazyPage(() => import('./pages/Dashboard'), 'Dashboard');
const Sites = lazyPage(() => import('./pages/Sites'), 'Sites');
const Switches = lazyPage(() => import('./pages/Switches'), 'Switches');
const SwitchDetail = lazyPage(() => import('./pages/SwitchDetail'), 'SwitchDetail');
const Topology = lazyPage(() => import('./pages/Topology'), 'Topology');
const Vlans = lazyPage(() => import('./pages/Vlans'), 'Vlans');
const VlanDetail = lazyPage(() => import('./pages/VlanDetail'), 'VlanDetail');
const Ipam = lazyPage(() => import('./pages/Ipam'), 'Ipam');
const Devices = lazyPage(() => import('./pages/Devices'), 'Devices');
const Racks = lazyPage(() => import('./pages/Racks'), 'Racks');
const RackDetail = lazyPage(() => import('./pages/RackDetail'), 'RackDetail');
const PatchPlans = lazyPage(() => import('./pages/PatchPlans'), 'PatchPlans');
const PatchPlanDetail = lazyPage(() => import('./pages/PatchPlanDetail'), 'PatchPlanDetail');
const Outlets = lazyPage(() => import('./pages/Outlets'), 'Outlets');
const PatchPanels = lazyPage(() => import('./pages/PatchPanels'), 'PatchPanels');
const PatchPanelDetail = lazyPage(() => import('./pages/PatchPanelDetail'), 'PatchPanelDetail');
const Settings = lazyPage(() => import('./pages/Settings'), 'Settings');
const SearchPage = lazyPage(() => import('./pages/Search'), 'SearchPage');
const DeviceDetail = lazyPage(() => import('./pages/DeviceDetail'), 'DeviceDetail');
const OutletDetail = lazyPage(() => import('./pages/OutletDetail'), 'OutletDetail');
const RoomDetail = lazyPage(() => import('./pages/RoomDetail'), 'RoomDetail');
const Consistency = lazyPage(() => import('./pages/Consistency'), 'Consistency');
const Changes = lazyPage(() => import('./pages/Changes'), 'Changes');
const QrScan = lazyPage(() => import('./pages/QrScan'), 'QrScan');
const ReleaseNotes = lazyPage(() => import('./pages/ReleaseNotes'), 'ReleaseNotes');
const NotFound = lazyPage(() => import('./pages/NotFound'), 'NotFound');

function FullscreenSpinner() {
  return (
    <Box
      sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}
      role="status"
      aria-label="Wird geladen"
    >
      <CircularProgress />
    </Box>
  );
}

function ProtectedRoutes() {
  const user = useAuth((s) => s.user);
  const tenantReady = useTenant((s) => s.ready);
  const currentTenant = useCurrentTenant();
  const location = useLocation();
  const patchPlanning = currentTenant?.patchPlanningEnabled ?? false;
  if (!user) return <Navigate to="/login" replace />;
  if (!tenantReady) return <FullscreenSpinner />;
  return (
    <Layout>
      {/* key = Pfad: Nach einem Render-Fehler setzt die nächste Navigation die Fehlerseite zurück. */}
      <ErrorBoundary key={location.pathname}>
        <Suspense fallback={<PageSkeleton />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/sites" element={<Sites />} />
            <Route path="/switches" element={<Switches />} />
            <Route path="/switches/:id" element={<SwitchDetail />} />
            <Route path="/topology" element={<Topology />} />
            <Route path="/racks" element={<Racks />} />
            <Route path="/racks/:id" element={<RackDetail />} />
            {patchPlanning && <Route path="/patchplans" element={<PatchPlans />} />}
            {patchPlanning && <Route path="/patchplans/:id" element={<PatchPlanDetail />} />}
            <Route path="/patchpanels" element={<PatchPanels />} />
            <Route path="/patchpanels/:id" element={<PatchPanelDetail />} />
            <Route path="/vlans" element={<Vlans />} />
            <Route path="/vlans/:id" element={<VlanDetail />} />
            <Route path="/ipam" element={<Ipam />} />
            <Route path="/devices" element={<Devices />} />
            <Route path="/outlets" element={<Outlets />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/scan" element={<QrScan />} />
            <Route path="/changes" element={<Changes />} />
            <Route path="/release-notes" element={<ReleaseNotes />} />
            <Route path="/consistency" element={<Consistency />} />
            <Route path="/devices/:id" element={<DeviceDetail />} />
            <Route path="/outlets/:id" element={<OutletDetail />} />
            <Route path="/rooms/:id" element={<RoomDetail />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Layout>
  );
}

export default function App() {
  const mode = useUi((s) => s.mode);
  const theme = useMemo(() => buildTheme(mode), [mode]);
  const loadMe = useAuth((s) => s.loadMe);
  const loading = useAuth((s) => s.loading);
  const user = useAuth((s) => s.user);
  const loadTenants = useTenant((s) => s.load);
  const resetTenants = useTenant((s) => s.reset);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  // Nach erfolgreicher Anmeldung die zugänglichen Mandanten laden und den
  // bevorzugten Standard-Mandanten des Benutzers vorauswählen.
  useEffect(() => {
    if (user) loadTenants(user.defaultTenantId ?? null).catch(() => undefined);
    else resetTenants();
  }, [user, loadTenants, resetTenants]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <ToastProvider>
        {loading ? (
          <FullscreenSpinner />
        ) : (
          <Routes>
            <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
            <Route path="/*" element={<ProtectedRoutes />} />
          </Routes>
        )}
      </ToastProvider>
    </ThemeProvider>
  );
}
