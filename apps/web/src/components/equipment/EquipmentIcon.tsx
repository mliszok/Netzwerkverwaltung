import BatteryChargingFullIcon from '@mui/icons-material/BatteryChargingFull';
import ElectricalServicesIcon from '@mui/icons-material/ElectricalServices';
import KeyboardIcon from '@mui/icons-material/Keyboard';
import RouterIcon from '@mui/icons-material/Router';
import SecurityIcon from '@mui/icons-material/Security';
import StorageIcon from '@mui/icons-material/Storage';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import SensorsIcon from '@mui/icons-material/Sensors';
import PhoneIcon from '@mui/icons-material/Phone';
import DesktopWindowsIcon from '@mui/icons-material/DesktopWindows';
import LaptopIcon from '@mui/icons-material/Laptop';
import PrintIcon from '@mui/icons-material/Print';
import CameraAltIcon from '@mui/icons-material/CameraAlt';
import ViewAgendaIcon from '@mui/icons-material/ViewAgenda';
import DevicesOtherIcon from '@mui/icons-material/DevicesOther';
export function EquipmentIcon({ icon, color }: { icon: string; color?: string }) {
  const endpoints: Record<string, typeof DesktopWindowsIcon> = {
    pc: DesktopWindowsIcon,
    notebook: LaptopIcon,
    printer: PrintIcon,
    camera: CameraAltIcon,
    phone: PhoneIcon,
    iot: SensorsIcon,
    endpoint: DevicesOtherIcon,
    shelf: ViewAgendaIcon,
    'blank-panel': ViewAgendaIcon,
    'cable-management': SettingsEthernetIcon,
    'lacing-panel': ViewAgendaIcon,
  };
  const Icon =
    endpoints[icon] ??
    (/ups|battery/.test(icon)
      ? BatteryChargingFullIcon
      : /pdu|ats/.test(icon)
        ? ElectricalServicesIcon
        : /kvm/.test(icon)
          ? KeyboardIcon
          : /firewall/.test(icon)
            ? SecurityIcon
            : /server|storage/.test(icon)
              ? StorageIcon
              : /sensor/.test(icon)
                ? SensorsIcon
                : /pbx|voip/.test(icon)
                  ? PhoneIcon
                  : /switch|router|modem|access-point|controller|red/.test(icon)
                    ? RouterIcon
                    : SettingsEthernetIcon);
  return <Icon sx={{ color }} />;
}
