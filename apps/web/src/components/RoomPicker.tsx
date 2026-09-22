import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Link, MenuItem, Stack, TextField } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { api } from '../api/client';
import { queryKeys, useSites } from '../api/queries';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';
import { FormDialog } from './FormDialog';
import type { Building, Floor, Room, Site } from '../types';

/**
 * Kaskadierende Raumauswahl: Standort → Gebäude → Etage → Raum.
 * Die Optionen werden aus der übergebenen Raumliste abgeleitet (jeder Raum
 * trägt seine Standort-Kette über `floor.building.site`). Nach außen wird nur
 * die gewählte `roomId` (als String, '' = keiner) gemeldet.
 *
 * - Leere Raumliste: Hinweis mit Link zu den Standorten statt vier leerer Selects.
 * - `allowCreate`: Schaltfläche „+ Raum anlegen" öffnet einen kleinen Dialog
 *   (Standort/Gebäude/Etage wählen oder neu anlegen → POST /rooms); der neue
 *   Raum wird sofort ausgewählt und über `onCreated` gemeldet.
 *
 * Hinweis: Die oberen Ebenen werden beim Mounten aus dem aktuellen Raum
 * vorbelegt – der FormDialog hängt seinen Inhalt beim Schließen aus, daher
 * mountet die Komponente bei jedem Öffnen neu (Bearbeiten = Kette vorausgefüllt).
 */
export function RoomPicker({
  rooms,
  value,
  onChange,
  allowCreate = false,
  onCreated,
  disabled = false,
  required = false,
}: {
  rooms: Room[];
  value: string;
  onChange: (roomId: string) => void;
  /** „+ Raum anlegen" anbieten (nur für Rollen mit Schreibrecht sinnvoll). */
  allowCreate?: boolean;
  /** Wird nach erfolgreicher Inline-Anlage mit dem neuen Raum aufgerufen. */
  onCreated?: (room: Room) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  // Inline angelegte Räume, bis die Raumliste des Aufrufers neu geladen ist.
  const [extraRooms, setExtraRooms] = useState<Room[]>([]);
  const allRooms = useMemo(() => {
    if (extraRooms.length === 0) return rooms;
    const ids = new Set(rooms.map((r) => r.id));
    return [...rooms, ...extraRooms.filter((r) => !ids.has(r.id))];
  }, [rooms, extraRooms]);

  const current = allRooms.find((r) => String(r.id) === value);
  const [siteId, setSiteId] = useState(current?.floor?.building?.site ? String(current.floor.building.site.id) : '');
  const [buildingId, setBuildingId] = useState(current?.floor?.building ? String(current.floor.building.id) : '');
  const [floorId, setFloorId] = useState(current?.floor ? String(current.floor.id) : '');
  const [createOpen, setCreateOpen] = useState(false);

  // Wert von außen gesetzt (z. B. ?roomId= aus der URL) oder Raumliste erst nach dem
  // Mounten geladen: Kaskade an den gewählten Raum angleichen.
  const currentId = current?.id;
  useEffect(() => {
    if (!current) return;
    const s = current.floor?.building?.site ? String(current.floor.building.site.id) : '';
    const b = current.floor?.building ? String(current.floor.building.id) : '';
    const f = current.floor ? String(current.floor.id) : '';
    if (s !== siteId || b !== buildingId || f !== floorId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Kaskade an einen extern gesetzten Wert bzw. die nachgeladene Raumliste angleichen
      setSiteId(s);
      setBuildingId(b);
      setFloorId(f);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, allRooms.length]);

  const sites = useMemo(() => {
    const m = new Map<number, { name: string; sortOrder: number }>();
    for (const r of allRooms) {
      const s = r.floor?.building?.site;
      if (s) m.set(s.id, { name: s.name, sortOrder: s.sortOrder ?? 0 });
    }
    // Wie auf der Standorte-Seite: manuelle Reihenfolge (sortOrder), dann Name.
    return [...m]
      .map(([id, v]) => ({ id, name: v.name, sortOrder: v.sortOrder }))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }, [allRooms]);

  const buildings = useMemo(() => {
    if (!siteId) return [];
    const m = new Map<number, string>();
    for (const r of allRooms) {
      const b = r.floor?.building;
      if (b && String(b.siteId) === siteId) m.set(b.id, b.name);
    }
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [allRooms, siteId]);

  const floors = useMemo(() => {
    if (!buildingId) return [];
    const m = new Map<number, { name: string; level: number | null }>();
    for (const r of allRooms) {
      const f = r.floor;
      if (f && String(f.buildingId) === buildingId) m.set(f.id, { name: f.name, level: f.level ?? null });
    }
    // Reihenfolge wie im Standort-Baum: nach Ebene (level), dann Name.
    return [...m]
      .map(([id, v]) => ({ id, name: v.name, level: v.level }))
      .sort((a, b) => {
        if (a.level == null && b.level == null) return a.name.localeCompare(b.name);
        if (a.level == null) return 1;
        if (b.level == null) return -1;
        return a.level - b.level || a.name.localeCompare(b.name);
      });
  }, [allRooms, buildingId]);

  const floorRooms = useMemo(() => {
    if (!floorId) return [];
    return allRooms.filter((r) => String(r.floorId) === floorId).sort((a, b) => a.name.localeCompare(b.name));
  }, [allRooms, floorId]);

  const handleCreated = (room: Room) => {
    setExtraRooms((prev) => [...prev, room]);
    setSiteId(room.floor?.building?.site ? String(room.floor.building.site.id) : '');
    setBuildingId(room.floor?.building ? String(room.floor.building.id) : '');
    setFloorId(room.floor ? String(room.floor.id) : '');
    onChange(String(room.id));
    onCreated?.(room);
    setCreateOpen(false);
  };

  const createButton = allowCreate && (
    <Button
      size="small"
      startIcon={<AddIcon />}
      onClick={() => setCreateOpen(true)}
      disabled={disabled}
      sx={{ alignSelf: 'flex-start' }}
    >
      Raum anlegen
    </Button>
  );

  if (allRooms.length === 0) {
    return (
      <Stack spacing={1}>
        <Alert severity="info">
          Es sind noch keine Räume vorhanden. Zuerst unter{' '}
          <Link component={RouterLink} to="/sites">
            Standorte
          </Link>{' '}
          einen Raum anlegen
          {allowCreate ? ' – oder direkt hier:' : '.'}
        </Alert>
        {createButton}
        {allowCreate && (
          <RoomCreateDialog open={createOpen} onClose={() => setCreateOpen(false)} onCreated={handleCreated} />
        )}
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          select
          label="Standort"
          value={siteId}
          fullWidth
          disabled={disabled}
          required={required}
          onChange={(e) => {
            setSiteId(e.target.value);
            setBuildingId('');
            setFloorId('');
            onChange('');
          }}
        >
          <MenuItem value="">— keiner —</MenuItem>
          {sites.map((s) => (
            <MenuItem key={s.id} value={String(s.id)}>
              {s.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label="Gebäude"
          value={buildingId}
          fullWidth
          disabled={disabled || !siteId}
          required={required}
          onChange={(e) => {
            setBuildingId(e.target.value);
            setFloorId('');
            onChange('');
          }}
        >
          <MenuItem value="">— keines —</MenuItem>
          {buildings.map((b) => (
            <MenuItem key={b.id} value={String(b.id)}>
              {b.name}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          select
          label="Etage"
          value={floorId}
          fullWidth
          disabled={disabled || !buildingId}
          required={required}
          onChange={(e) => {
            setFloorId(e.target.value);
            onChange('');
          }}
        >
          <MenuItem value="">— keine —</MenuItem>
          {floors.map((f) => (
            <MenuItem key={f.id} value={String(f.id)}>
              {f.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label="Raum"
          value={value}
          fullWidth
          disabled={disabled || !floorId}
          required={required}
          onChange={(e) => onChange(e.target.value)}
        >
          <MenuItem value="">— keiner —</MenuItem>
          {floorRooms.map((r) => (
            <MenuItem key={r.id} value={String(r.id)}>
              {r.name}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      {createButton}
      {allowCreate && (
        <RoomCreateDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={handleCreated}
          presetSiteId={siteId}
          presetBuildingId={buildingId}
          presetFloorId={floorId}
        />
      )}
    </Stack>
  );
}

const NEW = '__new__';

/**
 * Kleiner Dialog „Raum anlegen": Standort/Gebäude/Etage aus den vorhandenen wählen
 * oder jeweils neu anlegen; legt die fehlenden Ebenen nacheinander per POST an
 * (/sites → /buildings → /floors → /rooms) und liefert den neuen Raum inkl.
 * Standort-Kette zurück.
 */
export function RoomCreateDialog({
  open,
  onClose,
  onCreated,
  presetSiteId = '',
  presetBuildingId = '',
  presetFloorId = '',
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (room: Room) => void;
  presetSiteId?: string;
  presetBuildingId?: string;
  presetFloorId?: string;
}) {
  const qc = useQueryClient();
  const { data: sites } = useSites({ enabled: open });
  const [siteId, setSiteId] = useState(presetSiteId);
  const [siteName, setSiteName] = useState('');
  const [buildingId, setBuildingId] = useState(presetBuildingId);
  const [buildingName, setBuildingName] = useState('');
  const [floorId, setFloorId] = useState(presetFloorId);
  const [floorName, setFloorName] = useState('');
  const [floorLevel, setFloorLevel] = useState('');
  const [roomName, setRoomName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  // Gebäude/Etagen des gewählten Standorts bzw. Gebäudes (nur bei bestehender Auswahl laden).
  const { data: buildings } = useQuery({
    queryKey: [...queryKeys.buildings.all, { siteId }],
    queryFn: async () => (await api.get<Building[]>('/buildings', { params: { siteId } })).data,
    enabled: open && !!siteId && siteId !== NEW,
  });
  const { data: floors } = useQuery({
    queryKey: [...queryKeys.floors.all, { buildingId }],
    queryFn: async () => (await api.get<Floor[]>('/floors', { params: { buildingId } })).data,
    enabled: open && !!buildingId && buildingId !== NEW,
  });

  const reset = () => {
    setSiteId(presetSiteId);
    setSiteName('');
    setBuildingId(presetBuildingId);
    setBuildingName('');
    setFloorId(presetFloorId);
    setFloorName('');
    setFloorLevel('');
    setRoomName('');
    setDescription('');
    setError(undefined);
  };
  const close = () => {
    reset();
    onClose();
  };

  const submit = async () => {
    setError(undefined);
    if (!siteId) {
      setError('Bitte einen Standort wählen oder neu anlegen.');
      return;
    }
    if (siteId === NEW && !siteName.trim()) {
      setError('Name des neuen Standorts fehlt.');
      return;
    }
    if (!buildingId) {
      setError('Bitte ein Gebäude wählen oder neu anlegen.');
      return;
    }
    if (buildingId === NEW && !buildingName.trim()) {
      setError('Name des neuen Gebäudes fehlt.');
      return;
    }
    if (!floorId) {
      setError('Bitte eine Etage wählen oder neu anlegen.');
      return;
    }
    if (floorId === NEW && !floorName.trim()) {
      setError('Name der neuen Etage fehlt.');
      return;
    }
    if (floorId === NEW && floorLevel.trim() !== '' && !Number.isInteger(Number(floorLevel))) {
      setError('Ebene muss eine ganze Zahl sein.');
      return;
    }
    if (!roomName.trim()) {
      setError('Raumname ist erforderlich.');
      return;
    }

    setSaving(true);
    try {
      let site: Site | undefined = sites?.find((s) => String(s.id) === siteId);
      if (siteId === NEW) site = (await api.post<Site>('/sites', { name: siteName.trim() })).data;
      let building: Building | undefined = buildings?.find((b) => String(b.id) === buildingId);
      if (buildingId === NEW) {
        building = (await api.post<Building>('/buildings', { name: buildingName.trim(), siteId: site!.id })).data;
      }
      let floor: Floor | undefined = floors?.find((f) => String(f.id) === floorId);
      if (floorId === NEW) {
        floor = (
          await api.post<Floor>('/floors', {
            name: floorName.trim(),
            buildingId: building!.id,
            level: floorLevel.trim() === '' ? null : Number(floorLevel),
          })
        ).data;
      }
      const room = (
        await api.post<Room>('/rooms', {
          name: roomName.trim(),
          floorId: floor!.id,
          description: description.trim() || null,
        })
      ).data;
      // Kette lokal ergänzen, damit der RoomPicker den Raum sofort einordnen kann.
      const withChain: Room = {
        ...room,
        floor: { ...(floor as Floor), building: { ...(building as Building), site } },
      };
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.rooms.all }),
        qc.invalidateQueries({ queryKey: queryKeys.floors.all }),
        qc.invalidateQueries({ queryKey: queryKeys.buildings.all }),
        qc.invalidateQueries({ queryKey: queryKeys.sites.all }),
        qc.invalidateQueries({ queryKey: queryKeys.sites.details }),
        qc.invalidateQueries({ queryKey: queryKeys.buildings.details }),
        qc.invalidateQueries({ queryKey: queryKeys.floors.details }),
      ]);
      toast.success(`Raum „${room.name}" angelegt.`);
      reset();
      onCreated(withChain);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      title="Raum anlegen"
      onSubmit={submit}
      onCancel={close}
      loading={saving}
      error={error}
      submitLabel="Anlegen"
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            label="Standort"
            value={siteId}
            fullWidth
            required
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            onChange={(e) => {
              setSiteId(e.target.value);
              setBuildingId('');
              setFloorId('');
            }}
          >
            <MenuItem value="">— wählen —</MenuItem>
            {sites?.map((s) => (
              <MenuItem key={s.id} value={String(s.id)}>
                {s.name}
              </MenuItem>
            ))}
            <MenuItem value={NEW}>
              <em>+ Neuer Standort</em>
            </MenuItem>
          </TextField>
          {siteId === NEW && (
            <TextField
              label="Name des Standorts"
              value={siteName}
              fullWidth
              required
              onChange={(e) => setSiteName(e.target.value)}
            />
          )}
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            label="Gebäude"
            value={buildingId}
            fullWidth
            required
            disabled={!siteId}
            onChange={(e) => {
              setBuildingId(e.target.value);
              setFloorId('');
            }}
          >
            <MenuItem value="">— wählen —</MenuItem>
            {siteId !== NEW &&
              buildings?.map((b) => (
                <MenuItem key={b.id} value={String(b.id)}>
                  {b.name}
                </MenuItem>
              ))}
            <MenuItem value={NEW}>
              <em>+ Neues Gebäude</em>
            </MenuItem>
          </TextField>
          {buildingId === NEW && (
            <TextField
              label="Name des Gebäudes"
              value={buildingName}
              fullWidth
              required
              onChange={(e) => setBuildingName(e.target.value)}
            />
          )}
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            label="Etage"
            value={floorId}
            fullWidth
            required
            disabled={!buildingId}
            onChange={(e) => setFloorId(e.target.value)}
          >
            <MenuItem value="">— wählen —</MenuItem>
            {buildingId !== NEW &&
              floors?.map((f) => (
                <MenuItem key={f.id} value={String(f.id)}>
                  {f.name}
                </MenuItem>
              ))}
            <MenuItem value={NEW}>
              <em>+ Neue Etage</em>
            </MenuItem>
          </TextField>
          {floorId === NEW && (
            <>
              <TextField
                label="Name der Etage"
                value={floorName}
                fullWidth
                required
                placeholder="z. B. 1. OG"
                onChange={(e) => setFloorName(e.target.value)}
              />
              <TextField
                label="Ebene (Zahl)"
                type="number"
                value={floorLevel}
                sx={{ minWidth: 100 }}
                helperText="0 = EG"
                onChange={(e) => setFloorLevel(e.target.value)}
              />
            </>
          )}
        </Stack>
        <TextField
          label="Raumname"
          value={roomName}
          fullWidth
          required
          placeholder="z. B. 214"
          onChange={(e) => setRoomName(e.target.value)}
        />
        <TextField
          label="Beschreibung"
          value={description}
          fullWidth
          multiline
          minRows={2}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Box>
          <Alert severity="info" variant="outlined" sx={{ py: 0 }}>
            Fehlende Ebenen (Standort, Gebäude, Etage) werden zusammen mit dem Raum angelegt.
          </Alert>
        </Box>
      </Stack>
    </FormDialog>
  );
}
