import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useLocation, Link as RouterLink } from 'react-router-dom';
import {
  AppBar,
  Autocomplete,
  Avatar,
  Box,
  CircularProgress,
  Collapse,
  Drawer,
  FormControl,
  GlobalStyles,
  IconButton,
  InputLabel,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Select,
  TextField,
  Toolbar,
  Tooltip,
  Typography,
  Chip,
} from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import PlaceIcon from '@mui/icons-material/Place';
import RouterIcon from '@mui/icons-material/Router';
import DnsIcon from '@mui/icons-material/Dns';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import LanIcon from '@mui/icons-material/Lan';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import DevicesIcon from '@mui/icons-material/Devices';
import HistoryIcon from '@mui/icons-material/History';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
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
import { usePersistentState } from '../lib/usePersistentState';
import { useAuth } from '../store/auth';
import { useTenant, useCurrentTenant } from '../store/tenant';
import { api } from '../api/client';
import { requestLeave } from '../lib/unsavedChanges';
import { NavigationContext } from './NavigationContext';
import { SessionNotice } from './SessionNotice';
import { ContextResources } from './ContextResources';
import { ApprovalProposalDialog } from './ApprovalProposalDialog';
import { Notifications } from './Notifications';
import { APP_VERSION_LABEL } from '../version';
import { useSystemUpdateStatus } from '../lib/systemUpdate';
import { labelRole } from '../lib/labels';
import { searchResultPath, searchResultTypeLabel } from '../lib/search';
import type { SearchResult } from '../types';

const drawerWidth = 240;

interface NavItem {
  label: string;
  path: string;
  icon: ReactNode;
  /** Weitere Pfad-Präfixe, die diesen Menüpunkt als aktiv markieren (z. B. /rooms → Standorte). */
  alsoMatches?: string[];
  feature?: 'patchPlanning' | 'approval';
}

// Direkte Einstiege und flache, aufklappbare Arbeitsbereiche.
const navGroups: { label: string | null; items: NavItem[] }[] = [
  {
    label: null,
    items: [
      { label: 'Dashboard', path: '/', icon: <DashboardIcon /> },
      { label: 'Standorte & Räume', path: '/sites', icon: <PlaceIcon />, alsoMatches: ['/rooms', '/buildings'] },
    ],
  },
  {
    label: 'Verkabelung',
    items: [
      { label: 'Racks', path: '/racks', icon: <DnsIcon /> },
      { label: 'Patchfelder', path: '/patchpanels', icon: <SettingsInputComponentIcon /> },
      { label: 'Datendosen', path: '/outlets', icon: <SettingsInputHdmiIcon /> },
      { label: 'Patchplanung', path: '/patchplans', icon: <AccountTreeIcon />, feature: 'patchPlanning' },
    ],
  },
  {
    label: 'Geräte',
    items: [
      { label: 'Netzwerkgeräte', path: '/switches', icon: <RouterIcon /> },
      { label: 'Endgeräte', path: '/devices', icon: <DevicesIcon /> },
      { label: 'Infrastruktur & Inventar', path: '/equipment', icon: <SettingsEthernetIcon /> },
    ],
  },
  {
    label: 'Netzwerk',
    items: [
      { label: 'Topologie', path: '/topology', icon: <HubIcon /> },
      { label: 'VLANs', path: '/vlans', icon: <LanIcon /> },
      { label: 'IP-Adressen', path: '/ipam', icon: <SettingsEthernetIcon /> },
    ],
  },
  {
    label: 'Betrieb',
    items: [
      { label: 'Prüfungen', path: '/consistency', icon: <FactCheckIcon />, alsoMatches: ['/documentation'] },
      { label: 'Änderungen', path: '/changes', icon: <HistoryIcon /> },
      { label: 'Freigaben', path: '/change-requests', icon: <FactCheckIcon />, feature: 'approval' },
    ],
  },
  { label: null, items: [{ label: 'QR-Scan', path: '/scan', icon: <QrCodeScannerIcon /> }] },
];
const DEFAULT_NAV_GROUPS: Record<string, boolean> = { Verkabelung: true, Geräte: true, Netzwerk: false, Betrieb: false };

const startsWithPath = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

/** Detailroute (`/<liste>/<id>`)? Beim Mandantenwechsel dorthin nicht stehen bleiben (404). */
const isDetailRoute = (pathname: string) => /^\/[a-z-]+\/\d+/.test(pathname);

/**
 * Navigationsliste (einmal gebaut, in beiden Drawern verwendet). Als memoisierte
 * Komponente rendert sie nur bei Pfad-/Feature-Wechsel neu.
 */
const NavList = memo(function NavList({
  pathname,
  patchPlanning,
  approval,
  onNavigate,
}: {
  pathname: string;
  patchPlanning: boolean;
  approval: boolean;
  onNavigate: () => void;
}) {
  const id = useId();
  const [storedGroups, setGroups] = usePersistentState('nv_navigation_groups', DEFAULT_NAV_GROUPS);
  const groups = storedGroups && typeof storedGroups === 'object' ? storedGroups : DEFAULT_NAV_GROUPS;
  const previousPath = useRef<string | undefined>(undefined);
  const isSelected = (item: NavItem) =>
    item.path === '/'
      ? pathname === '/'
      : startsWithPath(pathname, item.path) || (item.alsoMatches ?? []).some((p) => startsWithPath(pathname, p));
  const activeGroup = navGroups.find(group => group.label && group.items.some(isSelected))?.label;
  // Nur ein tatsächlicher Seitenwechsel öffnet die aktive Gruppe erneut.
  // Manuelles Einklappen bleibt auf der aktuellen Seite möglich.
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    if (activeGroup && groups[activeGroup] === false) setGroups({ ...groups, [activeGroup]: true });
  }, [pathname, activeGroup, groups, setGroups]);
  return (
    <List component="nav" aria-label="Hauptnavigation" sx={{ py: 0.5 }}>
      {navGroups.map((group, gi) => {
        const items = group.items.filter((item) => item.feature === 'patchPlanning' ? patchPlanning : item.feature === 'approval' ? approval : true);
        if (items.length === 0) return null;
        return (
          <Box key={group.label ?? gi} component="li" sx={{ listStyle: 'none' }}>
            {group.label && (
              <ListItemButton component="button" aria-expanded={groups[group.label] !== false}
                aria-controls={`${id}-group-${gi}`} onClick={() => setGroups({ ...groups, [group.label!]: groups[group.label!] === false })}
                sx={{ width: '100%', minHeight: 44, color: 'text.secondary', bgcolor: activeGroup === group.label ? 'action.hover' : undefined }}>
                <ListItemText primary={group.label} slotProps={{ primary: { sx: { fontSize: 12, fontWeight: 700 } } }} />
                <ExpandMoreIcon fontSize="small" sx={{ transform: groups[group.label] === false ? 'rotate(-90deg)' : undefined }} />
              </ListItemButton>
            )}
            <Collapse in={!group.label || groups[group.label] !== false} timeout="auto" unmountOnExit id={`${id}-group-${gi}`}>
            <List disablePadding>
              {items.map((item) => {
                const selected = isSelected(item);
                return (
                  <ListItemButton
                    key={item.path}
                    component={RouterLink}
                    to={item.path}
                    selected={selected}
                    aria-current={selected ? 'page' : undefined}
                    onClick={onNavigate}
                    sx={{ minHeight: 44, pl: group.label ? 2.5 : 2 }}
                  >
                    <ListItemIcon sx={{ minWidth: 40 }}>{item.icon}</ListItemIcon>
                    <ListItemText primary={item.label} />
                  </ListItemButton>
                );
              })}
            </List>
            </Collapse>
          </Box>
        );
      })}
    </List>
  );
});

export function Layout({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  // Store-Selektoren statt Vollabonnement: das Layout rendert nur bei relevanten Änderungen.
  const mode = useUi((s) => s.mode);
  const toggleMode = useUi((s) => s.toggleMode);
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const tenants = useTenant((s) => s.tenants);
  const currentId = useTenant((s) => s.currentId);
  const setCurrent = useTenant((s) => s.setCurrent);
  const currentTenant = useCurrentTenant();
  const patchPlanning = !!currentTenant?.patchPlanningEnabled;
  const approval = !!currentTenant?.changeApprovalEnabled;
  const updateStatus = useSystemUpdateStatus(user?.role === 'ADMIN');
  const updateAvailable = updateStatus.data?.configured && updateStatus.data.updateAvailable;
  const roleText = labelRole(user?.role);

  // Copyright-Jahre: ab 2026; sobald ein neues Jahr beginnt als Bereich, z.B. 2026-2027.
  const nowYear = new Date().getFullYear();
  const copyrightYears = nowYear > 2026 ? `2026-${nowYear}` : '2026';

  const [options, setOptions] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const searchTimer = useRef<number | undefined>(undefined);
  const searchRequest = useRef<AbortController | null>(null);
  // Bis 1200 px bleibt die Navigation im temporaeren Drawer, damit die AppBar genug Platz hat.
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const goTo = (path: string) => {
    navigate(path);
    setMobileOpen(false);
  };

  const switchTenant = (id: number) => {
    if (id === currentId) return;
    requestLeave(() => {
    setCurrent(id);
    // Auf einer Detailseite (/racks/12 …) gehört das Objekt zum alten Mandanten –
    // dort bliebe nur ein 404. Daher zum Dashboard wechseln.
    if (isDetailRoute(location.pathname)) navigate('/', { replace: true });
    // Alle mandantenabhängigen Daten neu laden – aktive Queries (z.B. das
    // gerade sichtbare Dashboard) werden sofort neu abgerufen, inaktive beim
    // nächsten Aufruf. refetchType 'all' erfasst auch nicht sichtbare.
    // Der neue Kontext verwendet einen eigenen Cache und wird frisch geladen.
    setOptions([]);
    searchRequest.current?.abort();
    });
  };

  useEffect(
    () => () => {
      if (searchTimer.current != null) window.clearTimeout(searchTimer.current);
      searchRequest.current?.abort();
      searchRequest.current = null;
    },
    [],
  );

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

  // Navigationsliste nur einmal bauen – beide Drawer (mobil/permanent) teilen sie.
  const navList = useMemo(
    () => <NavList pathname={location.pathname} patchPlanning={patchPlanning} approval={approval} onNavigate={closeMobile} />,
    [location.pathname, patchPlanning, approval, closeMobile],
  );

  const versionFooter = (
    <Box sx={{ p: 2 }}>
      <Typography
        component={RouterLink}
        to="/release-notes"
        variant="caption"
        onClick={closeMobile}
        sx={{
          color: 'text.secondary',
          display: 'block',
          mb: 0.25,
          textDecoration: 'none',
          '&:hover': { color: 'primary.main', textDecoration: 'underline' },
        }}
      >
        Version {APP_VERSION_LABEL}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          display: 'block',
          // In der 240 px schmalen Leiste wurde die Zeile sonst hinter
          // „Alle Rechte" abgeschnitten – hier darf sie umbrechen.
          whiteSpace: 'normal',
          lineHeight: 1.4,
        }}
      >
        © {copyrightYears} Max Liszok.
        <br />
        Alle Rechte vorbehalten.
      </Typography>
    </Box>
  );

  const tenantSelect = (id: string, fullWidth = false) => (
    <FormControl size="small" fullWidth={fullWidth} sx={fullWidth ? undefined : { minWidth: 170 }}>
      <InputLabel id={`${id}-label`}>Mandant</InputLabel>
      <Select
        labelId={`${id}-label`}
        label="Mandant"
        value={currentId ?? ''}
        onChange={(e) => switchTenant(Number(e.target.value))}
      >
        {tenants.map((t) => (
          <MenuItem key={t.id} value={t.id}>
            {t.name}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );

  const modeButton = (
    <Tooltip title={mode === 'dark' ? 'Light Mode' : 'Dark Mode'}>
      <IconButton
        aria-label={mode === 'dark' ? 'Zu Light Mode wechseln' : 'Zu Dark Mode wechseln'}
        onClick={toggleMode}
      >
        {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
      </IconButton>
    </Tooltip>
  );

  const mobileDrawer = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar sx={{ justifyContent: 'space-between', gap: 1 }}>
        <Typography sx={{ fontWeight: 700, color: 'primary.main' }}>Netzwerkverwaltung</Typography>
        <IconButton aria-label="Menü schließen" onClick={closeMobile}>
          <CloseIcon />
        </IconButton>
      </Toolbar>
      <Box sx={{ px: 2, pb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
          <Avatar sx={{ width: 36, height: 36 }}>{user?.name?.[0]?.toUpperCase()}</Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" noWrap>
              {user?.name}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {roleText}
            </Typography>
          </Box>
        </Box>
        {tenants.length > 0 && tenantSelect('mobile-tenant-switch', true)}
        <Notifications />
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
          {modeButton}
          <Tooltip title="Einstellungen">
            <IconButton aria-label="Einstellungen" onClick={() => goTo('/settings')}>
              <SettingsIcon />
            </IconButton>
          </Tooltip>
          <Tooltip title="Abmelden">
            <IconButton aria-label="Abmelden" onClick={() => requestLeave(() => void logout())}>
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
      <Box sx={{ overflow: 'auto', display: 'flex', flexDirection: 'column', flex: 1 }}>
        {navList}
        <Box sx={{ flexGrow: 1 }} />
        {versionFooter}
      </Box>
    </Box>
  );

  const desktopDrawer = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar />
      <Box sx={{ overflow: 'auto', display: 'flex', flexDirection: 'column', flex: 1 }}>
        {navList}
        <Box sx={{ flexGrow: 1 }} />
        {versionFooter}
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex' }}>
      {/* Druckansicht: Chrome (AppBar, Navigation, seitliche Drawer) ausblenden,
          Inhalt auf volle Breite – Seiten steuern Details über displayPrint.
          Dialoge bleiben sichtbar (der QR-Etikettendruck läuft über einen Dialog). */}
      <GlobalStyles
        styles={{
          '@media print': {
            '@page': { margin: '12mm' },
            '.MuiAppBar-root, .MuiDrawer-root': { display: 'none !important' },
            main: { width: '100% !important', maxWidth: 'none !important', margin: '0 !important', padding: '0 !important', overflow: 'visible !important' },
            'body, #root, main': { background: '#fff !important', color: '#111 !important', height: 'auto !important' },
            '.MuiToolbar-root, .MuiSnackbar-root, .nv-no-print': { display: 'none !important' },
            '.MuiCard-root, .MuiPaper-root': { boxShadow: 'none !important', background: '#fff !important', color: '#111 !important' },
            '.MuiTypography-root, .MuiListItemText-secondary, a': { color: '#111 !important' },
            '.MuiChip-root': { color: '#111 !important', background: '#fff !important', border: '1px solid #777 !important' },
            '.MuiSvgIcon-root': { color: '#333 !important' },
            '.MuiTableContainer-root': { overflow: 'visible !important' },
            '.MuiTable-root': { minWidth: '0 !important', width: '100% !important', tableLayout: 'auto' },
            '.MuiTableCell-root': { minWidth: '0 !important', maxWidth: 'none !important', whiteSpace: 'normal !important', overflowWrap: 'anywhere', color: '#111 !important', fontSize: '9pt', padding: '4px !important' },
            '.MuiTableHead-root': { display: 'table-header-group' },
            '.MuiTableRow-root, .MuiListItemButton-root': { breakInside: 'avoid' },
            'h1, h2, h3, h4, h5, h6': { breakAfter: 'avoid' },
            // Statusfarben (Port-Kacheln, Rack-Einbauten, Chips) mitdrucken.
            body: { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' },
          },
          '.nv-search-target': { outline: '3px solid #1976d2', outlineOffset: '2px' },
        }}
      />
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
            component={RouterLink}
            to="/"
            sx={{
              fontWeight: 700,
              color: 'primary.main',
              flexShrink: 0,
              textDecoration: 'none',
              width: { lg: drawerWidth - 32 },
              display: { xs: 'none', lg: 'block' },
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
            loadingText="Suche…"
            noOptionsText="Keine Treffer"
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
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {o.subtitle}
                  </Typography>
                </Box>
              </Box>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder="Globale Suche: Netzwerkgeräte, Port, VLAN, Datendose, IP, MAC …"
                slotProps={{
                  ...params.slotProps,

                  input: {
                    ...params.slotProps.input,
                    startAdornment: <SearchIcon sx={{ mr: 1, color: 'text.secondary' }} aria-hidden />,
                    endAdornment: (
                      <>
                        {loading ? <CircularProgress size={16} aria-label="Suche läuft" /> : null}
                        {params.slotProps.input.endAdornment}
                      </>
                    ),
                  },

                  htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Globale Suche' },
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
            {tenants.length > 0 && tenantSelect('tenant-switch')}
            <Notifications />
            {modeButton}
            <Tooltip title="Einstellungen">
              <IconButton aria-label="Einstellungen" onClick={() => navigate('/settings')}>
                <SettingsIcon />
              </IconButton>
            </Tooltip>
            <Tooltip
              title={
                user?.role === 'READER'
                  ? 'Rolle „Leser" – Anlegen, Bearbeiten und Löschen sind Technikern und Administratoren vorbehalten'
                  : `Rolle: ${roleText}`
              }
            >
              <Chip
                label={roleText}
                size="small"
                color={user?.role === 'READER' ? 'default' : 'primary'}
                variant="outlined"
              />
            </Tooltip>
            <Tooltip title={user?.name ?? ''}>
              <Avatar sx={{ width: 32, height: 32 }}>{user?.name?.[0]?.toUpperCase()}</Avatar>
            </Tooltip>
            <Tooltip title="Abmelden">
              <IconButton aria-label="Abmelden" onClick={() => requestLeave(() => void logout())}>
                <LogoutIcon />
              </IconButton>
            </Tooltip>
          </Box>
        </Toolbar>
      </AppBar>

      <Box
        component="nav"
        aria-label="Seitennavigation"
        sx={{ width: { lg: drawerWidth }, flexShrink: { lg: 0 }, displayPrint: 'none' }}
      >
        {/* Mobil und Tablet (<1200px): temporaerer Drawer ueber das Hamburger-Menue. */}
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={closeMobile}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: 'block', lg: 'none' },
            [`& .MuiDrawer-paper`]: { width: drawerWidth, boxSizing: 'border-box' },
          }}
        >
          {mobileDrawer}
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
          {desktopDrawer}
        </Drawer>
      </Box>

      <Box
        component="main"
        id="main"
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
        <SessionNotice />
        <NavigationContext />{children}<ContextResources /><ApprovalProposalDialog />
      </Box>
    </Box>
  );
}
