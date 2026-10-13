import BatteryChargingFullIcon from '@mui/icons-material/BatteryChargingFull';
import ElectricalServicesIcon from '@mui/icons-material/ElectricalServices';
import KeyboardIcon from '@mui/icons-material/Keyboard';
import RouterIcon from '@mui/icons-material/Router';
import SecurityIcon from '@mui/icons-material/Security';
import StorageIcon from '@mui/icons-material/Storage';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import SensorsIcon from '@mui/icons-material/Sensors';
import PhoneIcon from '@mui/icons-material/Phone';
export function EquipmentIcon({ icon, color }: { icon: string; color?: string }) {
  const Icon = /ups|battery/.test(icon)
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
                  : SettingsEthernetIcon;
  return <Icon sx={{ color }} />;
}
