import { useMemo, type MouseEvent, type KeyboardEvent } from 'react';
import { Box, useTheme } from '@mui/material';
import type { PlanArea } from './types';
import { roomShape } from './roomShape';

export function RoomPlanOverlay({
  areas,
  names,
  selectedRoomId,
  onSelect,
}: {
  areas: PlanArea[];
  names: Map<number, string>;
  selectedRoomId: number;
  onSelect?: (roomId: number, event: MouseEvent<SVGPathElement> | KeyboardEvent<SVGPathElement>) => void;
}) {
  const theme = useTheme();
  const groups = useMemo(() => {
    const byRoom = new Map<number, PlanArea[]>();
    for (const a of areas) {
      const group = byRoom.get(a.roomId) ?? [];
      group.push(a);
      byRoom.set(a.roomId, group);
    }
    return [...byRoom].map(([roomId, parts]) => ({
      roomId,
      shape: roomShape(parts),
      label: parts.reduce((a, b) => (a.width * a.height >= b.width * b.height ? a : b)),
    }));
  }, [areas]);
  return (
    <>
      <Box
        component="svg"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        aria-label="Zugeordnete Raumflächen"
        sx={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          '& path[role=button]:hover': { fillOpacity: 0.35 },
          '& path[role=button]:focus-visible': { outline: 'none' },
          '& path[role=button]:focus-visible + path': { strokeWidth: 4, strokeOpacity: 1, strokeDasharray: '6 3' },
        }}
      >
        {groups.map((g) => (
          <g key={g.roomId}>
            <path
              d={g.shape.fill}
              fill={theme.palette.primary.main}
              fillOpacity={g.roomId === selectedRoomId ? 0.3 : 0.1}
              pointerEvents={onSelect ? 'visiblePainted' : 'none'}
              role={onSelect ? 'button' : undefined}
              tabIndex={onSelect ? 0 : undefined}
              aria-label={`Raum ${names.get(g.roomId) ?? g.roomId} auswählen`}
              aria-pressed={onSelect ? g.roomId === selectedRoomId : undefined}
              onClick={(e) => onSelect?.(g.roomId, e)}
              onKeyDown={(e) => {
                if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelect(g.roomId, e);
                }
              }}
              style={{ cursor: onSelect ? 'pointer' : undefined }}
            />
            <path
              d={g.shape.outline}
              fill="none"
              stroke={theme.palette.primary.main}
              strokeOpacity={g.roomId === selectedRoomId ? 1 : 0.65}
              strokeWidth={g.roomId === selectedRoomId ? 2.5 : 1.5}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          </g>
        ))}
      </Box>
      {groups.map((g) => (
        <Box
          key={g.roomId}
          sx={{
            position: 'absolute',
            left: `${(g.label.x + g.label.width / 2) * 100}%`,
            top: `${(g.label.y + g.label.height / 2) * 100}%`,
            transform: 'translate(-50%, -50%)',
            bgcolor: 'background.paper',
            color: 'text.primary',
            fontSize: 12,
            lineHeight: 1.4,
            px: 0.5,
            maxWidth: `${g.label.width * 100}%`,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
            pointerEvents: 'none',
          }}
        >
          {names.get(g.roomId)}
        </Box>
      ))}
    </>
  );
}
