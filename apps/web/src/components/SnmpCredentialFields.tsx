/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useId } from 'react';
import { FormControl, InputLabel, MenuItem, Select, Stack, TextField } from '@mui/material';
import type { SnmpStatus } from '../types';

// Wiederverwendbare Eingabefelder für SNMP-Zugangsdaten. Genutzt vom
// Switch-Override und vom Mandanten-Standard. Secrets werden nie vorausgefüllt
// (Placeholder „unverändert lassen", wenn bereits ein Wert hinterlegt ist).

export const AUTH_PROTOS = ['SHA', 'SHA256', 'SHA224', 'SHA384', 'SHA512', 'MD5'] as const;
export const PRIV_PROTOS = ['AES', 'AES256', 'AES256B', 'DES'] as const;
export type AuthProto = (typeof AUTH_PROTOS)[number];
export type PrivProto = (typeof PRIV_PROTOS)[number];

export const PRIV_LABEL: Record<PrivProto, string> = {
  AES: 'AES (128)',
  AES256: 'AES-256 (Reeder)',
  AES256B: 'AES-256 (Blumenthal)',
  DES: 'DES',
};

export interface SnmpCredForm {
  version: 'v2c' | 'v3';
  port: string;
  community: string;
  securityName: string;
  authProto: AuthProto;
  authKey: string;
  privProto: PrivProto;
  privKey: string;
}

export const EMPTY_CRED: SnmpCredForm = {
  version: 'v3',
  port: '161',
  community: '',
  securityName: '',
  authProto: 'SHA',
  authKey: '',
  privProto: 'AES',
  privKey: '',
};

/** Vorbelegung aus einem Status (ohne Secrets). */
export function credFromStatus(s?: SnmpStatus | null): SnmpCredForm {
  return {
    version: s?.version ?? 'v3',
    port: String(s?.port ?? 161),
    community: '',
    securityName: s?.securityName ?? '',
    authProto: (AUTH_PROTOS.includes(s?.authProto as AuthProto) ? s!.authProto : 'SHA') as AuthProto,
    authKey: '',
    privProto: (PRIV_PROTOS.includes(s?.privProto as PrivProto) ? s!.privProto : 'AES') as PrivProto,
    privKey: '',
  };
}

/** Request-Body aus dem Formular (leere Secret-Felder werden weggelassen). */
export function snmpBody(form: SnmpCredForm): Record<string, unknown> {
  const body: Record<string, unknown> = { version: form.version, port: Number(form.port) || 161 };
  if (form.version === 'v2c') {
    if (form.community) body.community = form.community;
  } else {
    body.securityName = form.securityName;
    body.authProto = form.authProto;
    body.privProto = form.privProto;
    if (form.authKey) body.authKey = form.authKey;
    if (form.privKey) body.privKey = form.privKey;
  }
  return body;
}

interface Props {
  form: SnmpCredForm;
  setForm: (updater: (f: SnmpCredForm) => SnmpCredForm) => void;
  status?: SnmpStatus | null;
}

export function SnmpCredentialFields({ form, setForm, status }: Props) {
  const idPrefix = useId();
  // v2c ohne Community – weder neu eingegeben noch bereits hinterlegt – gilt serverseitig als nicht konfiguriert.
  const communityMissing = form.version === 'v2c' && !form.community && !status?.hasCommunity;
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2}>
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id={`${idPrefix}-version`}>Version</InputLabel>
          <Select
            labelId={`${idPrefix}-version`}
            label="Version"
            value={form.version}
            onChange={(e) => setForm((f) => ({ ...f, version: e.target.value as 'v2c' | 'v3' }))}
          >
            <MenuItem value="v3">SNMPv3 (empfohlen)</MenuItem>
            <MenuItem value="v2c">SNMPv2c</MenuItem>
          </Select>
        </FormControl>
        <TextField
          size="small"
          label="Port"
          value={form.port}
          sx={{ width: 100 }}
          onChange={(e) => setForm((f) => ({ ...f, port: e.target.value }))}
          slotProps={{
            htmlInput: { inputMode: 'numeric', min: 1, max: 65535 },
          }}
        />
      </Stack>

      {form.version === 'v2c' ? (
        <TextField
          size="small"
          label="Read-Community"
          type="password"
          fullWidth
          placeholder={status?.hasCommunity ? '•••••• (unverändert lassen)' : ''}
          value={form.community}
          autoComplete="off"
          helperText={
            communityMissing
              ? 'Ohne Community gilt SNMPv2c als nicht konfiguriert – bitte die Read-Community eingeben.'
              : 'Nur lesender Zugriff nötig (Read-Community).'
          }
          onChange={(e) => setForm((f) => ({ ...f, community: e.target.value }))}
          slotProps={{
            formHelperText: { sx: communityMissing ? { color: 'warning.main' } : undefined },
          }}
        />
      ) : (
        <>
          <TextField
            size="small"
            label="Benutzername (SecurityName)"
            fullWidth
            value={form.securityName}
            autoComplete="off"
            onChange={(e) => setForm((f) => ({ ...f, securityName: e.target.value }))}
          />
          <Stack direction="row" spacing={2}>
            <FormControl size="small" sx={{ minWidth: 130 }}>
              <InputLabel id={`${idPrefix}-auth`}>Auth</InputLabel>
              <Select
                labelId={`${idPrefix}-auth`}
                label="Auth"
                value={form.authProto}
                onChange={(e) => setForm((f) => ({ ...f, authProto: e.target.value as AuthProto }))}
              >
                {AUTH_PROTOS.map((p) => (
                  <MenuItem key={p} value={p}>
                    {p === 'SHA' ? 'SHA (1)' : p}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              size="small"
              label="Auth-Passwort"
              type="password"
              fullWidth
              placeholder={status?.hasAuthKey ? '•••••• (unverändert lassen)' : ''}
              value={form.authKey}
              autoComplete="new-password"
              onChange={(e) => setForm((f) => ({ ...f, authKey: e.target.value }))}
            />
          </Stack>
          <Stack direction="row" spacing={2}>
            <FormControl size="small" sx={{ minWidth: 130 }}>
              <InputLabel id={`${idPrefix}-priv`}>Priv</InputLabel>
              <Select
                labelId={`${idPrefix}-priv`}
                label="Priv"
                value={form.privProto}
                onChange={(e) => setForm((f) => ({ ...f, privProto: e.target.value as PrivProto }))}
              >
                {PRIV_PROTOS.map((p) => (
                  <MenuItem key={p} value={p}>
                    {PRIV_LABEL[p]}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              size="small"
              label="Priv-Passwort"
              type="password"
              fullWidth
              placeholder={status?.hasPrivKey ? '•••••• (unverändert lassen)' : ''}
              value={form.privKey}
              autoComplete="new-password"
              onChange={(e) => setForm((f) => ({ ...f, privKey: e.target.value }))}
            />
          </Stack>
        </>
      )}
    </Stack>
  );
}
