import { lazy, Suspense, useEffect, useMemo, type ComponentType } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CssBaseline, ThemeProvider, CircularProgress, Box, Alert, Button, Stack, Typography } from '@mui/material';
import { buildTheme } from './theme';
import { useUi } from './store/ui';
import { useAuth } from './store/auth';
import { useTenant, useCurrentTenant } from './store/tenant';
import { Layout } from './components/Layout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { PageSkeleton } from './components/PageSkeleton';
import { Login } from './pages/Login';
import { UnsavedChangesGuard } from './components/UnsavedChangesGuard';
import { requestLeave } from './lib/unsavedChanges';
import { useNavigate } from 'react-router-dom';

// Seiten werden code-gesplittet (route-basiertes Lazy-Loading), damit der initiale
// Bundle klein bleibt. Named-Exports werden für React.lazy in default verpackt.
function lazyPage<M, K extends keyof M>(loader: () => Promise<M>, name: K) {
  return lazy(() => loader().then((m) => ({ default: m[name] as ComponentType })));
}

const Dashboard = lazyPage(() => import('./pages/Dashboard'), 'Dashboard');
const ExportWorkspace = lazyPage(() => import('./pages/ExportWorkspace'), 'ExportWorkspace');
const Sites = lazyPage(() => import('./pages/Sites'), 'Sites');
const BuildingPlans = lazyPage(() => import('./pages/BuildingPlans'), 'BuildingPlans');
const Switches = lazyPage(() => import('./pages/Switches'), 'Switches');
const SwitchDetail = lazyPage(() => import('./pages/SwitchDetail'), 'SwitchDetail');
const Equipment = lazyPage(() => import('./pages/Equipment'), 'Equipment');
const EquipmentDetail = lazyPage(() => import('./pages/EquipmentDetail'), 'EquipmentDetail');
const EquipmentObjectLink = lazyPage(() => import('./pages/EquipmentObjectLink'), 'EquipmentObjectLink');
const Topology = lazyPage(() => import('./pages/Topology'), 'Topology');
const Vlans = lazyPage(() => import('./pages/Vlans'), 'Vlans');
const VlanDetail = lazyPage(() => import('./pages/VlanDetail'), 'VlanDetail');
const Ipam = lazyPage(() => import('./pages/Ipam'), 'Ipam');
const Devices = lazyPage(() => import('./pages/Devices'), 'Devices');
const Racks = lazyPage(() => import('./pages/Racks'), 'Racks');
const RackDetail = lazyPage(() => import('./pages/RackDetail'), 'RackDetail');
const PatchPlans = lazyPage(() => import('./pages/PatchPlans'), 'PatchPlans');
const PatchPlanDetail = lazyPage(() => import('./pages/PatchPlanDetail'), 'PatchPlanDetail');
const ChangeRequests = lazyPage(() => import('./pages/ChangeRequests'), 'ChangeRequests');
const Outlets = lazyPage(() => import('./pages/Outlets'), 'Outlets');
const PatchPanels = lazyPage(() => import('./pages/PatchPanels'), 'PatchPanels');
const PatchPanelDetail = lazyPage(() => import('./pages/PatchPanelDetail'), 'PatchPanelDetail');
const Settings = lazyPage(() => import('./pages/Settings'), 'Settings');
const SearchPage = lazyPage(() => import('./pages/Search'), 'SearchPage');
const DeviceDetail = lazyPage(() => import('./pages/DeviceDetail'), 'DeviceDetail');
const OutletDetail = lazyPage(() => import('./pages/OutletDetail'), 'OutletDetail');
const RoomDetail = lazyPage(() => import('./pages/RoomDetail'), 'RoomDetail');
const Consistency = lazyPage(() => import('./pages/Consistency'), 'Consistency');
const Documentation = lazyPage(() => import('./pages/Documentation'), 'Documentation');
const Changes = lazyPage(() => import('./pages/Changes'), 'Changes');
const QrScan = lazyPage(() => import('./pages/QrScan'), 'QrScan');
const ReleaseNotes = lazyPage(() => import('./pages/ReleaseNotes'), 'ReleaseNotes');
const NotFound = lazyPage(() => import('./pages/NotFound'), 'NotFound');
const ObjectLink = lazyPage(() => import('./pages/ObjectLink'), 'ObjectLink');
const OfflineWalkthrough = lazyPage(() => import('./pages/OfflineWalkthrough'), 'OfflineWalkthrough');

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
  const navigate = useNavigate();
  const tenants = useTenant(s => s.tenants);
  const setTenant = useTenant(s => s.setCurrent);
  const user = useAuth((s) => s.user);
  const tenantReady = useTenant((s) => s.ready);
  const tenantError = useTenant((s) => s.error);
  const retryTenants = useTenant((s) => s.load);
  const currentTenant = useCurrentTenant();
  const location = useLocation();
  const patchPlanning = currentTenant?.patchPlanningEnabled ?? false;
  if (!user)
    return <Navigate to={'/login?returnTo=' + encodeURIComponent(location.pathname + location.search)} replace />;
  if (tenantError)
    return (
      <Stack spacing={2} sx={{ p: 4 }}>
        <Alert severity="error">{tenantError}</Alert>
        <Button onClick={() => void retryTenants(user.defaultTenantId).catch(() => undefined)}>Erneut versuchen</Button>
      </Stack>
    );
  if (!tenantReady) return <FullscreenSpinner />;
  if (user.role === 'EXPORTER') return <Suspense fallback={<PageSkeleton />}><ExportWorkspace /></Suspense>;
  const desired = Number(new URLSearchParams(location.search).get('tenant'));
  if (Number.isSafeInteger(desired) && desired > 0 && desired !== currentTenant?.id) {
    const target = tenants.find(t => t.id === desired);
    return <Layout key={user.id}><Stack spacing={2} sx={{ p: 3 }}><Alert severity={target ? 'info' : 'error'}>{target ? `Dieses Objekt gehört zu „${target.name}“. Zum Öffnen den Mandanten wechseln.` : 'Kein Zugriff auf den Mandanten dieses Objektlinks.'}</Alert>
      {target && <Button variant="contained" onClick={() => requestLeave(() => { setTenant(target.id); navigate(location.pathname + location.search, { replace: true }); })}>Mandanten wechseln und Objekt öffnen</Button>}
      <Button onClick={() => navigate('/')}>Zum Dashboard</Button></Stack></Layout>;
  }
  if (!currentTenant && !['/settings', '/release-notes', '/go'].includes(location.pathname)) {
    return <Layout key={user.id}><Stack spacing={2} sx={{ p: 3 }}>
      <Typography variant="h4" component="h1">Mein Zugang</Typography>
      <Alert severity="info">Noch kein Mandant zugewiesen. Bitte einen Administrator um eine Zuordnung bitten.</Alert>
      <Button href="/settings">{user.role === 'ADMIN' ? 'Mandanten einrichten / Mein Konto' : 'Mein Konto öffnen'}</Button>
      <Button onClick={() => void retryTenants().catch(() => undefined)}>Zuordnung erneut prüfen</Button>
    </Stack></Layout>;
  }
  return (
    <Layout key={user.id + ':' + currentTenant?.id}>
      {/* key = Pfad: Nach einem Render-Fehler setzt die nächste Navigation die Fehlerseite zurück. */}
      <ErrorBoundary key={location.pathname}>
        <Suspense fallback={<PageSkeleton />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/sites" element={<Sites />} />
            <Route path="/buildings/:id/plans" element={<BuildingPlans />} />
            <Route path="/switches" element={<Switches />} />
            <Route path="/switches/:id" element={<SwitchDetail />} />
            <Route path="/equipment" element={<Equipment />} />
            <Route path="/equipment/:id" element={<EquipmentDetail />} />
            <Route path="/equipment/object/:kind/:id" element={<EquipmentObjectLink />} />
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
            <Route path="/change-requests" element={<ChangeRequests />} />
            <Route path="/release-notes" element={<ReleaseNotes />} />
            <Route path="/consistency" element={<Consistency />} />
            <Route path="/documentation" element={<Documentation />} />
            <Route path="/go" element={<ObjectLink />} />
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

function LoginDestination() {
  const location = useLocation();
  const target = new URLSearchParams(location.search).get('returnTo') ?? '/';
  const safe =
    target.startsWith('/') && !target.startsWith('//') && !target.includes('\\') && !target.startsWith('/login');
  return <Navigate to={safe ? target : '/'} replace />;
}

export default function App() {
  const mode = useUi((s) => s.mode);
  const theme = useMemo(() => buildTheme(mode), [mode]);
  const loadMe = useAuth((s) => s.loadMe);
  const loading = useAuth((s) => s.loading);
  const authError = useAuth((s) => s.error);
  const user = useAuth((s) => s.user);
  const loadTenants = useTenant((s) => s.load);
  const resetTenants = useTenant((s) => s.reset);
  const location = useLocation();

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  // Nach erfolgreicher Anmeldung die zugänglichen Mandanten laden und den
  // bevorzugten Standard-Mandanten des Benutzers vorauswählen.
  useEffect(() => {
    if (user) loadTenants(user.defaultTenantId ?? null).catch(() => undefined);
    else if (!loading) resetTenants();
  }, [user, loading, loadTenants, resetTenants]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <ToastProvider>
        <UnsavedChangesGuard />
        {location.pathname === '/offline' ? <Suspense fallback={<FullscreenSpinner />}><OfflineWalkthrough /></Suspense> : loading ? (
          <FullscreenSpinner />
        ) : authError && location.pathname !== '/login' ? <Stack spacing={2} sx={{ p: 4 }}><Alert severity="error">{authError}</Alert><Button onClick={() => void loadMe()}>Erneut versuchen</Button></Stack> : (
          <Routes>
            <Route path="/login" element={user ? <LoginDestination /> : <Login />} />
            <Route path="/*" element={<ProtectedRoutes />} />
          </Routes>
        )}
      </ToastProvider>
    </ThemeProvider>
  );
}
