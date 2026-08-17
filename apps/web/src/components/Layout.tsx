import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AppBar, Autocomplete, Avatar, Box, CircularProgress, Drawer, FormControl, GlobalStyles, IconButton,
  InputLabel, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, MenuItem, Select, TextField, Toolbar,
  Tooltip, Typography, Chip,
} from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import PlaceIcon from '@mui/icons-material/Place';
import RouterIcon from '@mui/icons-material/Router';
import DnsIcon from '@mui/icons-material/Dns';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import LanIcon from '@mui/icons-material/Lan';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import DevicesIcon from '@mui/icons-material/Devices';
import PowerIcon from '@mui/icons-material/Power';
import HistoryIcon from '@mui/icons-material/History';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import SearchIcon from '@mui/icons-material/Search';
import LightModeIcon from '@mui/icons-material/LightMode';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import SettingsIcon from '@mui/icons-material/Settings';
import HubIcon from '@mui/icons-material/Hub';
import LogoutIcon from '@mui/icons-material/Logout';
import MenuIcon from '@mui/icons-material/Menu';
import CloseIcon from '@mui/icons-material/Close';
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt';
import { useUi } from '../store/ui';
import { useAuth } from '../store/auth';
import { useTenant, useCurrentTenant } from '../store/tenant';
import { api } from '../api/client';
import { APP_VERSION_LABEL } from '../version';
import { useSystemUpdateStatus } from '../lib/systemUpdate';
import { searchResultPath, searchResultTypeLabel } from '../lib/search';
import type { SearchResult } from '../types';

const drawerWidth = 240;

// Verständliche Rollenbezeichnung für die AppBar.
const roleLabel: Record<string, string> = {
  ADMIN: 'Administrator',
  TECHNICIAN: 'Techniker',
  READER: 'Nur-Lese',
};

// Gruppen halten die lange Navigation auch bei täglicher Nutzung schnell erfassbar.
const navGroups = [
  {
    label: 'Infrastruktur',
    items: [
      { label: 'Dashboard', path: '/', icon: <DashboardIcon /> },
      { label: 'Standorte', path: '/sites', icon: <PlaceIcon /> },
      { label: 'Netzwerkknoten', path: '/switches', icon: <RouterIcon /> },
      { label: 'Racks', path: '/racks', icon: <DnsIcon /> },
      { label: 'Patchfelder', path: '/patchpanels', icon: <SettingsInputComponentIcon /> },
      { label: 'Patchplanung', path: '/patchplans', icon: <AccountTreeIcon />, feature: 'patchPlanning' as const },
    ],
  },
  {
    label: 'Netzwerk',
    items: [
      { label: 'Topologie', path: '/topology', icon: <HubIcon /> },
      { label: 'VLANs', path: '/vlans', icon: <LanIcon /> },
      { label: 'IP-Adressen', path: '/ipam', icon: <SettingsEthernetIcon /> },
      { label: 'Datendosen', path: '/outlets', icon: <PowerIcon /> },
      { label: 'Geräte', path: '/devices', icon: <DevicesIcon /> },
    ],
  },
  {
    label: 'Betrieb',
    items: [
      { label: 'Konsistenzprüfung', path: '/consistency', icon: <FactCheckIcon /> },
      { label: 'Änderungen', path: '/changes', icon: <HistoryIcon /> },
      { label: 'Suche', path: '/search', icon: <SearchIcon /> },
      { label: 'QR-Scan', path: '/scan', icon: <QrCodeScannerIcon /> },
    ],
  },
];

export function Layout({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { mode, toggleMode } = useUi();
  const { user, logout } = useAuth();
  const { tenants, currentId, setCurrent } = useTenant();
  const currentTenant = useCurrentTenant();
  const updateStatus = useSystemUpdateStatus(user?.role === 'ADMIN');
  const updateAvailable = updateStatus.data?.configured && updateStatus.data.updateAvailable;
  const visibleNavGroups = navGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      item.feature === 'patchPlanning' ? !!currentTenant?.patchPlanningEnabled : true),
  }));

  const isSelected = (path: string) => path === '/'
    ? location.pathname === '/'
    : location.pathname === path || location.pathname.startsWith(`${path}/`);

  // Copyright-Jahre: ab 2026; sobald ein neues Jahr beginnt als Bereich, z.B. 2026-2027.
  const nowYear = new Date().getFullYear();
  const copyrightYears = nowYear > 2026 ? `2026-${nowYear}` : '2026';

  const [options, setOptions] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const searchTimer = useRef<number>();
  const searchRequest = useRef<AbortController | null>(null);
  // Bis 1200 px bleibt die Navigation im temporaeren Drawer, damit die AppBar genug Platz hat.
  const [mobileOpen, setMobileOpen] = useState(false);

  const goTo = (path: string) => {
    navigate(path);
    setMobileOpen(false);
  };

  const switchTenant = (id: number) => {
    if (id === currentId) return;
    setCurrent(id);
    // Alle mandantenabhängigen Daten neu laden – aktive Queries (z.B. das
    // gerade sichtbare Dashboard) werden sofort neu abgerufen, inaktive beim
    // nächsten Aufruf. refetchType 'all' erfasst auch nicht sichtbare.
    qc.invalidateQueries({ refetchType: 'all' });
  };

  useEffect(() => () => {
    if (searchTimer.current != null) window.clearTimeout(searchTimer.current);
    searchRequest.current?.abort();
    searchRequest.current = null;
  }, []);

  const onSearch = (q: string) => {
    if (searchTimer.current != null) window.clearTimeout(searchTimer.current);
    searchRequest.current?.abort();
    searchRequest.current = null;

    const term = q.trim();
    if (term.length < 1) {
      setOptions([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    searchTimer.current = window.setTimeout(async () => {
      searchTimer.current = undefined;
      const controller = new AbortController();
      searchRequest.current = controller;
      try {
        const { data } = await api.get<SearchResult[]>('/search', {
          params: { q: term },
          signal: controller.signal,
        });
        setOptions(data);
      } catch {
        if (!controller.signal.aborted) setOptions([]);
      } finally {
        if (searchRequest.current === controller) {
          searchRequest.current = null;
          setLoading(false);
        }
      }
    }, 250);
  };

  const drawerContent = (mobile = false) => (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {mobile ? (
        <Toolbar sx={{ justifyContent: 'space-between', gap: 1 }}>
          <Typography sx={{ fontWeight: 700, color: 'primary.main' }}>
            Netzwerkverwaltung
          </Typography>
          <IconButton aria-label="Menü schließen" onClick={() => setMobileOpen(false)}>
            <CloseIcon />
          </IconButton>
        </Toolbar>
      ) : <Toolbar />}

      {mobile && (
        <Box sx={{ px: 2, pb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
            <Avatar sx={{ width: 36, height: 36 }}>{user?.name?.[0]?.toUpperCase()}</Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" noWrap>{user?.name}</Typography>
              <Typography variant="caption" color="text.secondary">
                {roleLabel[user?.role ?? ''] ?? user?.role}
              </Typography>
            </Box>
          </Box>

          {tenants.length > 0 && (
            <FormControl size="small" fullWidth>
              <InputLabel id="mobile-tenant-switch-label">Mandant</InputLabel>
              <Select
                labelId="mobile-tenant-switch-label"
                label="Mandant"
                value={currentId ?? ''}
                onChange={(e) => switchTenant(Number(e.target.value))}
              >
                {tenants.map((t) => (
                  <MenuItem key={t.id} value={t.id}>{t.name}</MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
            <Tooltip title={mode === 'dark' ? 'Light Mode' : 'Dark Mode'}>
              <IconButton aria-label={mode === 'dark' ? 'Light Mode' : 'Dark Mode'} onClick={toggleMode}>
                {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
              </IconButton>
            </Tooltip>
            <Tooltip title="Einstellungen">
              <IconButton aria-label="Einstellungen" onClick={() => goTo('/settings')}>
                <SettingsIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="Abmelden">
              <IconButton aria-label="Abmelden" onClick={logout}>
                <LogoutIcon />
              </IconButton>
            </Tooltip>
          </Box>
          {updateAvailable && (
            <Chip
              icon={<SystemUpdateAltIcon />}
              label={`Update ${updateStatus.data?.latest?.version ?? ''}`}
              color="warning"
              size="small"
              onClick={() => goTo('/settings?tab=updates')}
              sx={{ mt: 1, width: '100%' }}
            />
          )}
        </Box>
      )}
      <Box sx={{ overflow: 'auto', display: 'flex', flexDirection: 'column', height: '100%' }}>
        <List sx={{ py: 0.5 }}>
          {visibleNavGroups.map((group) => (
            <Box key={group.label} component="li" sx={{ listStyle: 'none' }}>
              <ListSubheader
                disableSticky
                sx={{ bgcolor: 'transparent', color: 'text.disabled', fontSize: 11, lineHeight: '32px', textTransform: 'uppercase' }}
              >
                {group.label}
              </ListSubheader>
              {group.items.map((item) => (
                <ListItemButton
                  key={item.path}
                  selected={isSelected(item.path)}
                  onClick={() => goTo(item.path)}
                  sx={{ minHeight: 44 }}
                >
                  <ListItemIcon sx={{ minWidth: 40 }}>{item.icon}</ListItemIcon>
                  <ListItemText primary={item.label} />
                </ListItemButton>
              ))}
            </Box>
          ))}
        </List>
        <Box sx={{ flexGrow: 1 }} />
        <Box sx={{ p: 2 }}>
          <Typography
            component="button"
            type="button"
            variant="caption"
            color="text.secondary"
            onClick={() => goTo('/release-notes')}
            sx={{ p: 0, mb: 0.25, border: 0, bgcolor: 'transparent', cursor: 'pointer', '&:hover': { color: 'primary.main', textDecoration: 'underline' } }}
          >
            Version {APP_VERSION_LABEL}
          </Typography>
          <Typography variant="caption" color="text.secondary" display="block">
            © {copyrightYears} Max Liszok. Alle Rechte vorbehalten.
          </Typography>
        </Box>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex' }}>
      {/* Druckansicht: Chrome (AppBar, Navigation, seitliche Drawer) ausblenden,
          Inhalt auf volle Breite – Seiten steuern Details über displayPrint.
          Dialoge bleiben sichtbar (der QR-Etikettendruck läuft über einen Dialog). */}
      <GlobalStyles styles={{
        '@media print': {
          '.MuiAppBar-root, .MuiDrawer-root': { display: 'none !important' },
          main: { width: '100% !important', padding: '0 !important' },
          // Statusfarben (Port-Kacheln, Rack-Einbauten, Chips) mitdrucken.
          body: { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' },
        },
      }} />
      <AppBar
        position="fixed"
        color="default"
        sx={(t) => ({ zIndex: { xs: t.zIndex.appBar, lg: t.zIndex.drawer + 1 } })}
      >
        <Toolbar sx={{ gap: { xs: 1, sm: 2 }, minWidth: 0 }}>
          <IconButton
            aria-label="Menü öffnen"
            edge="start"
            onClick={() => setMobileOpen(true)}
            sx={{ display: { lg: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Typography
            variant="h6"
            sx={{
              fontWeight: 700, color: 'primary.main', flexShrink: 0,
              width: { lg: drawerWidth - 32 }, display: { xs: 'none', lg: 'block' },
            }}
          >
            Netzwerkverwaltung
          </Typography>
          <Autocomplete
            sx={{ flexGrow: 1, minWidth: 0, maxWidth: 560 }}
            size="small"
            options={options}
            filterOptions={(x) => x}
            loading={loading}
            getOptionLabel={(o) => (typeof o === 'string' ? o : o.title)}
            onInputChange={(_, v, reason) => {
              if (reason === 'input' || reason === 'clear') onSearch(v);
            }}
            onChange={(_, v) => v && typeof v !== 'string' && navigate(searchResultPath(v))}
            renderOption={(props, o) => (
              <Box component="li" {...props} key={`${o.type}-${o.id}`}>
                <Chip label={searchResultTypeLabel[o.type]} size="small" sx={{ mr: 1 }} />
                <Box>
                  <Typography variant="body2">{o.title}</Typography>
                  <Typography variant="caption" color="text.secondary">{o.subtitle}</Typography>
                </Box>
              </Box>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder="Globale Suche: Switch, Port, VLAN, Dose, IP, MAC ..."
                InputProps={{
                  ...params.InputProps,
                  startAdornment: <SearchIcon sx={{ mr: 1, color: 'text.secondary' }} />,
                  endAdornment: (
                    <>
                      {loading ? <CircularProgress size={16} /> : null}
                      {params.InputProps.endAdornment}
                    </>
                  ),
                }}
              />
            )}
          />
          <Box sx={{ flexGrow: 1, display: { xs: 'none', lg: 'block' } }} />
          <Box sx={{ display: { xs: 'none', lg: 'flex' }, alignItems: 'center', gap: 1 }}>
            {updateAvailable && (
              <Tooltip title="Ein neues Update ist verfügbar">
                <Chip
                  icon={<SystemUpdateAltIcon />}
                  label={`Update ${updateStatus.data?.latest?.version ?? ''}`}
                  color="warning"
                  size="small"
                  onClick={() => navigate('/settings?tab=updates')}
                  clickable
                />
              </Tooltip>
            )}
            {tenants.length > 0 && (
            <FormControl size="small" sx={{ minWidth: 170 }}>
              <InputLabel id="tenant-switch-label">Mandant</InputLabel>
              <Select
                labelId="tenant-switch-label"
                label="Mandant"
                value={currentId ?? ''}
                onChange={(e) => switchTenant(Number(e.target.value))}
              >
                {tenants.map((t) => (
                  <MenuItem key={t.id} value={t.id}>{t.name}</MenuItem>
                ))}
              </Select>
            </FormControl>
            )}
            <Tooltip title={mode === 'dark' ? 'Light Mode' : 'Dark Mode'}>
              <IconButton aria-label={mode === 'dark' ? 'Light Mode' : 'Dark Mode'} onClick={toggleMode}>
                {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
              </IconButton>
            </Tooltip>
            <Tooltip title="Einstellungen">
              <IconButton aria-label="Einstellungen" onClick={() => navigate('/settings')}><SettingsIcon /></IconButton>
            </Tooltip>
            <Tooltip
              title={user?.role === 'READER'
                ? 'Nur-Lese-Zugriff – Anlegen, Bearbeiten und Löschen sind Technikern und Administratoren vorbehalten'
                : `Rolle: ${roleLabel[user?.role ?? ''] ?? user?.role ?? ''}`}
            >
              <Chip
                label={roleLabel[user?.role ?? ''] ?? user?.role}
                size="small"
                color={user?.role === 'READER' ? 'default' : 'primary'}
                variant="outlined"
              />
            </Tooltip>
            <Tooltip title={user?.name ?? ''}>
              <Avatar sx={{ width: 32, height: 32 }}>{user?.name?.[0]?.toUpperCase()}</Avatar>
            </Tooltip>
            <Tooltip title="Abmelden">
              <IconButton aria-label="Abmelden" onClick={logout}><LogoutIcon /></IconButton>
            </Tooltip>
          </Box>
        </Toolbar>
      </AppBar>

      <Box component="nav" sx={{ width: { lg: drawerWidth }, flexShrink: { lg: 0 }, displayPrint: 'none' }}>
        {/* Mobil und Tablet (<1200px): temporaerer Drawer ueber das Hamburger-Menue. */}
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: 'block', lg: 'none' },
            [`& .MuiDrawer-paper`]: { width: drawerWidth, boxSizing: 'border-box' },
          }}
        >
          {drawerContent(true)}
        </Drawer>
        {/* Desktop: permanenter Drawer. */}
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: 'none', lg: 'block' },
            [`& .MuiDrawer-paper`]: { width: drawerWidth, boxSizing: 'border-box' },
          }}
          open
        >
          {drawerContent()}
        </Drawer>
      </Box>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          minWidth: 0,
          maxWidth: '100%',
          boxSizing: 'border-box',
          overflowX: 'hidden',
          p: { xs: 2, sm: 3 },
          width: { lg: `calc(100% - ${drawerWidth}px)` },
        }}
      >
        <Toolbar />
        {children}
      </Box>
    </Box>
  );
}
