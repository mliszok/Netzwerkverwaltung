import { useEffect, useMemo } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { CssBaseline, ThemeProvider, CircularProgress, Box } from '@mui/material';
import { buildTheme } from './theme';
import { useUi } from './store/ui';
import { useAuth } from './store/auth';
import { useTenant, useCurrentTenant } from './store/tenant';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Sites } from './pages/Sites';
import { Switches } from './pages/Switches';
import { SwitchDetail } from './pages/SwitchDetail';
import { Topology } from './pages/Topology';
import { Vlans } from './pages/Vlans';
import { Ipam } from './pages/Ipam';
import { Devices } from './pages/Devices';
import { Racks } from './pages/Racks';
import { RackDetail } from './pages/RackDetail';
import { PatchPlans } from './pages/PatchPlans';
import { PatchPlanDetail } from './pages/PatchPlanDetail';
import { Outlets } from './pages/Outlets';
import { PatchPanels } from './pages/PatchPanels';
import { PatchPanelDetail } from './pages/PatchPanelDetail';
import { Settings } from './pages/Settings';
import { SearchPage } from './pages/Search';
import { DeviceDetail } from './pages/DeviceDetail';
import { OutletDetail } from './pages/OutletDetail';
import { RoomDetail } from './pages/RoomDetail';
import { Consistency } from './pages/Consistency';
import { Changes } from './pages/Changes';

function ProtectedRoutes() {
  const user = useAuth((s) => s.user);
  const tenantReady = useTenant((s) => s.ready);
  const currentTenant = useCurrentTenant();
  const patchPlanning = currentTenant?.patchPlanningEnabled ?? false;
  if (!user) return <Navigate to="/login" replace />;
  if (!tenantReady) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <CircularProgress />
      </Box>
    );
  }
  return (
    <Layout>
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
        <Route path="/ipam" element={<Ipam />} />
        <Route path="/devices" element={<Devices />} />
        <Route path="/outlets" element={<Outlets />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/changes" element={<Changes />} />
        <Route path="/consistency" element={<Consistency />} />
        <Route path="/devices/:id" element={<DeviceDetail />} />
        <Route path="/outlets/:id" element={<OutletDetail />} />
        <Route path="/rooms/:id" element={<RoomDetail />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  const mode = useUi((s) => s.mode);
  const theme = useMemo(() => buildTheme(mode), [mode]);
  const { loadMe, loading, user } = useAuth();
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
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
          <CircularProgress />
        </Box>
      ) : (
        <Routes>
          <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
          <Route path="/*" element={<ProtectedRoutes />} />
        </Routes>
      )}
    </ThemeProvider>
  );
}
