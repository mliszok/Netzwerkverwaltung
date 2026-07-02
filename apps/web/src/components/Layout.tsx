import { useState, type ReactNode } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AppBar, Autocomplete, Avatar, Box, CircularProgress, Drawer, FormControl, GlobalStyles, IconButton,
  InputLabel, List, ListItemButton, ListItemIcon, ListItemText, MenuItem, Select, TextField, Toolbar,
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
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import { useUi } from '../store/ui';
import { useAuth } from '../store/auth';
import { useTenant, useCurrentTenant } from '../store/tenant';
import { api } from '../api/client';
import { APP_VERSION } from '../version';
import type { SearchResult } from '../types';

const drawerWidth = 240;

// Verständliche Rollenbezeichnung für die AppBar.
const roleLabel: Record<string, string> = {
  ADMIN: 'Administrator',
  TECHNICIAN: 'Techniker',
  READER: 'Nur-Lese',
};

// Marker `feature` schaltet einen Eintrag nur frei, wenn das Tool aktiv ist.
const nav = [
  { label: 'Dashboard', path: '/', icon: <DashboardIcon /> },
  { label: 'Standorte', path: '/sites', icon: <PlaceIcon /> },
  { label: 'Netzwerkknoten', path: '/switches', icon: <RouterIcon /> },
  { label: 'Topologie', path: '/topology', icon: <HubIcon /> },
  { label: 'Racks', path: '/racks', icon: <DnsIcon /> },
  { label: 'Patchfelder', path: '/patchpanels', icon: <SettingsInputComponentIcon /> },
  { label: 'Patchplanung', path: '/patchplans', icon: <AccountTreeIcon />, feature: 'patchPlanning' as const },
  { label: 'VLANs', path: '/vlans', icon: <LanIcon /> },
  { label: 'IP-Adressen', path: '/ipam', icon: <SettingsEthernetIcon /> },
  { label: 'Datendosen', path: '/outlets', icon: <PowerIcon /> },
  { label: 'Geräte', path: '/devices', icon: <DevicesIcon /> },
  { label: 'Konsistenzprüfung', path: '/consistency', icon: <FactCheckIcon /> },
  { label: 'Änderungen', path: '/changes', icon: <HistoryIcon /> },
  { label: 'Suche', path: '/search', icon: <SearchIcon /> },
  { label: 'QR-Scan', path: '/scan', icon: <QrCodeScannerIcon /> },
];

const resultPath = (r: SearchResult) => {
  switch (r.type) {
    case 'switch': return `/switches/${r.id}`;
    case 'port': return `/switches?port=${r.id}`;
    case 'vlan': return `/vlans`;
    case 'device': return `/devices/${r.id}`;
    case 'outlet': return `/outlets/${r.id}`;
    case 'room': return `/rooms/${r.id}`;
    default: return `/search?q=${encodeURIComponent(r.title)}`;
  }
};

export function Layout({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { mode, toggleMode } = useUi();
  const { user, logout } = useAuth();
  const { tenants, currentId, setCurrent } = useTenant();
  const currentTenant = useCurrentTenant();
  const navItems = nav.filter((item) =>
    item.feature === 'patchPlanning' ? !!currentTenant?.patchPlanningEnabled : true);

  // Copyright-Jahre: ab 2026; sobald ein neues Jahr beginnt als Bereich, z.B. 2026-2027.
  const nowYear = new Date().getFullYear();
  const copyrightYears = nowYear > 2026 ? `2026-${nowYear}` : '2026';

  const [options, setOptions] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  // Temporärer Drawer für Mobil & Tablet-Hochformat (<md) – ab 900px ist der Drawer permanent sichtbar.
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

  const onSearch = async (q: string) => {
    if (q.trim().length < 1) {
      setOptions([]);
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.get<SearchResult[]>('/search', { params: { q } });
      setOptions(data);
    } finally {
      setLoading(false);
    }
  };

  const drawerContent = (
    <>
      <Toolbar />
      <Box sx={{ overflow: 'auto', display: 'flex', flexDirection: 'column', height: '100%' }}>
        <List>
          {navItems.map((item) => (
            <ListItemButton
              key={item.path}
              selected={location.pathname === item.path}
              onClick={() => goTo(item.path)}
            >
              <ListItemIcon>{item.icon}</ListItemIcon>
              <ListItemText primary={item.label} />
            </ListItemButton>
          ))}
        </List>
        <Box sx={{ flexGrow: 1 }} />
        <Box sx={{ p: 2 }}>
          <Typography variant="caption" color="text.secondary" display="block">
            Version {APP_VERSION}
          </Typography>
          <Typography variant="caption" color="text.secondary" display="block">
            © {copyrightYears} Max Liszok. Alle Rechte vorbehalten.
          </Typography>
        </Box>
      </Box>
    </>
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
      <AppBar position="fixed" color="default" sx={{ zIndex: (t) => t.zIndex.drawer + 1 }}>
        <Toolbar sx={{ gap: { xs: 1, sm: 2 } }}>
          <IconButton
            aria-label="Menü öffnen"
            edge="start"
            onClick={() => setMobileOpen(true)}
            sx={{ display: { md: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Typography
            variant="h6"
            sx={{
              fontWeight: 700, color: 'primary.main', flexShrink: 0,
              width: { md: drawerWidth - 32 }, display: { xs: 'none', md: 'block' },
            }}
          >
            Netzwerkverwaltung
          </Typography>
          <Autocomplete
            sx={{ flexGrow: 1, maxWidth: 560 }}
            size="small"
            options={options}
            filterOptions={(x) => x}
            loading={loading}
            getOptionLabel={(o) => (typeof o === 'string' ? o : o.title)}
            onInputChange={(_, v) => onSearch(v)}
            onChange={(_, v) => v && typeof v !== 'string' && navigate(resultPath(v))}
            renderOption={(props, o) => (
              <Box component="li" {...props} key={`${o.type}-${o.id}`}>
                <Chip label={o.type} size="small" sx={{ mr: 1 }} />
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
          <Box sx={{ flexGrow: 1 }} />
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
            <IconButton onClick={toggleMode}>{mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}</IconButton>
          </Tooltip>
          <Tooltip title="Einstellungen">
            <IconButton onClick={() => navigate('/settings')}><SettingsIcon /></IconButton>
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
            <IconButton onClick={logout}><LogoutIcon /></IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>

      <Box component="nav" sx={{ width: { md: drawerWidth }, flexShrink: { md: 0 }, displayPrint: 'none' }}>
        {/* Mobil & Tablet-Hochformat (<900px): temporärer Drawer, über das Hamburger-Menü gesteuert. */}
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: 'block', md: 'none' },
            [`& .MuiDrawer-paper`]: { width: drawerWidth, boxSizing: 'border-box' },
          }}
        >
          {drawerContent}
        </Drawer>
        {/* Desktop: permanenter Drawer. */}
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: 'none', md: 'block' },
            [`& .MuiDrawer-paper`]: { width: drawerWidth, boxSizing: 'border-box' },
          }}
          open
        >
          {drawerContent}
        </Drawer>
      </Box>

      <Box component="main" sx={{ flexGrow: 1, p: { xs: 2, sm: 3 }, width: { md: `calc(100% - ${drawerWidth}px)` } }}>
        <Toolbar />
        {children}
      </Box>
    </Box>
  );
}
