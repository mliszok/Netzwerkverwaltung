import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ReactFlow, Background, Controls, MiniMap, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Box, Button, MenuItem, Stack, TextField, Typography, useTheme } from '@mui/material';
import { contrastText } from '../theme';
import type { TopologyGraph } from '../types';
import { usePersistentState } from '../lib/usePersistentState';
import { discoveryLabel, isDiscovered } from '../lib/discovery';
const EMPTY_POSITIONS: Record<string, { x: number; y: number }> = {};

/**
 * Grafische Switch<->Switch-Topologie. Knoten = Switche, Kanten = bestätigte
 * Uplinks (aus `/topology/links`). Layout: einfacher Kreis, da i.d.R. wenige
 * Netzwerkgeräte – der Graph erlaubt anschließend freies Verschieben/Zoomen.
 * Farben kommen aus dem Theme; Controls/MiniMap werden per CSS-Override an den
 * Dark-Mode angepasst.
 */
export function TopologyGraphView({ graph }: { graph: TopologyGraph }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedFocus = params.get('focus') ?? '';
  const focus = graph.nodes.some(node => String(node.id) === requestedFocus) ? requestedFocus : '';
  const setFocus = (value: string) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value) next.set('focus', value); else next.delete('focus');
    return next;
  });
  const [positions, setPositions] = usePersistentState('nv_topology_positions', EMPTY_POSITIONS);
  const theme = useTheme();
  const dark = theme.palette.mode === 'dark';
  const colors = theme.palette.status.graph;

  const { nodes, edges } = useMemo(() => {
    const neighbors = new Set(focus ? [focus, ...graph.edges.flatMap(e => String(e.aSwitchId) === focus ? [String(e.bSwitchId)] : String(e.bSwitchId) === focus ? [String(e.aSwitchId)] : [])] : graph.nodes.map(s => String(s.id)));
    const shown = graph.nodes.filter(s => neighbors.has(String(s.id)));
    const groups = [...new Set(shown.map(s => String(s.rack?.id ?? 'none')))];
    const n = shown.length;
    // Knoten gleichmäßig auf einem Kreis verteilen (Radius wächst mit Anzahl).
    const radius = Math.max(180, n * 45);
    const cx = radius + 80;
    const cy = radius + 40;
    const nodes: Node[] = shown.map((s, i) => {
      const angle = n > 1 ? (2 * Math.PI * i) / n - Math.PI / 2 : 0;
      return {
        id: String(s.id),
        position: positions[String(s.id)] ?? (s.rack ? { x: groups.indexOf(String(s.rack.id)) * 260, y: shown.slice(0, i).filter(other => other.rack?.id === s.rack?.id).length * 110 } : n > 1 ? { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) } : { x: cx, y: cy }),
        data: { label: s.hostname + (s.rack ? '\n' + [s.rack.room?.floor.building.site.name, s.rack.room?.floor.building.name, s.rack.name].filter(Boolean).join(' / ') : ''), model: s.model, switchId: s.id },
        type: 'default',
        style: {
          padding: 8,
          borderRadius: 8,
          border: String(s.id) === focus ? `3px solid ${theme.palette.warning.main}` : `1px solid ${colors.node}`,
          background: colors.node,
          color: contrastText(colors.node),
          fontSize: 12,
          fontWeight: 600,
          width: 200,
          whiteSpace: 'pre-wrap',
        },
      };
    });

    const edges: Edge[] = graph.edges.filter(e => neighbors.has(String(e.aSwitchId)) && neighbors.has(String(e.bSwitchId))).map((e, i) => ({
      id: `e${i}`,
      source: String(e.aSwitchId),
      target: String(e.bSwitchId),
      label: `${e.aPort} ↔ ${e.bPort} · ${discoveryLabel(e.source)}`,
      labelStyle: { fontSize: 10, fill: theme.palette.text.secondary },
      labelBgStyle: { fill: theme.palette.background.paper },
      style: { stroke: isDiscovered(e.source) ? colors.lldp : colors.manual, strokeWidth: 2 },
      animated: isDiscovered(e.source),
    }));
    return { nodes, edges };
  }, [graph, colors, theme.palette.text.secondary, theme.palette.background.paper, theme.palette.warning.main, focus, positions]);

  if (graph.nodes.length === 0) {
    return (
      <Typography
        sx={{
          color: 'text.secondary',
        }}
      >
        Keine Netzwerkgeräte vorhanden.
      </Typography>
    );
  }

  return (
    <><Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', mb: 1, displayPrint: 'none' }}><TextField select size="small" label="Knoten und direkte Nachbarn fokussieren" slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }} value={focus} onChange={e => setFocus(e.target.value)} sx={{ minWidth: 230, maxWidth: '100%' }}><MenuItem value="">Gesamte Topologie</MenuItem>{graph.nodes.map(s => <MenuItem key={s.id} value={String(s.id)}>{s.hostname}</MenuItem>)}</TextField><Button disabled={!focus} onClick={() => navigate('/switches/' + focus + '?returnTo=' + encodeURIComponent('/topology?view=graph&focus=' + focus))}>Knoten öffnen</Button><Button onClick={() => setPositions({})}>Anordnung zurücksetzen</Button></Stack><Typography variant="caption" sx={{ displayPrint: 'none' }}>Knoten ziehen, Ansicht zoomen. Doppelklick öffnet das Netzwerkgerät. Positionen bleiben in dieser Sitzung erhalten.</Typography><Box
      role="figure"
      aria-label="Topologie-Graph der Netzwerkgeräte"
      sx={{
        height: 560,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        // Die Controls und die MiniMap sind standardmäßig hell – an das Theme anpassen.
        '& .react-flow__controls': { boxShadow: 2, borderRadius: 1, overflow: 'hidden' },
        '& .react-flow__controls-button': {
          bgcolor: 'background.paper',
          color: 'text.primary',
          borderBottom: '1px solid',
          borderColor: 'divider',
          '& svg': { fill: 'currentColor' },
          '&:hover': { bgcolor: 'action.hover' },
        },
        '& .react-flow__minimap': { bgcolor: 'background.paper', borderRadius: 1 },
        '& .react-flow__node-default': { boxShadow: 1 },
        '& .react-flow__handle': { bgcolor: 'text.primary', borderColor: 'background.paper' },
        '& .react-flow__node:focus-visible': { outline: `3px solid ${theme.palette.warning.main}`, outlineOffset: 3 },
        '& .react-flow__edge:focus-visible .react-flow__edge-path': { stroke: theme.palette.warning.main, strokeWidth: 4 },
        '@media print': { height: '150mm', breakInside: 'avoid', '& .react-flow__controls, & .react-flow__minimap': { display: 'none' } },
      }}
    >
      <ReactFlow
        colorMode={dark ? 'dark' : 'light'}
        key={focus}
        nodes={nodes}
        edges={edges}
        fitView
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
        onNodesChange={changes => {
          const moved = changes.filter(change => change.type === 'position' && change.position && (positions[change.id]?.x !== change.position.x || positions[change.id]?.y !== change.position.y));
          if (!moved.length) return;
          const next = { ...positions };
          for (const change of moved) if (change.type === 'position' && change.position) next[change.id] = change.position;
          setPositions(next);
        }}
        onNodeDoubleClick={(_, node) => {
          const id = (node.data as { switchId?: number }).switchId;
          if (id != null) navigate(`/switches/${id}`);
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background color={dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.18)'} />
        <Controls showInteractive={false} />
        <MiniMap
          bgColor={theme.palette.background.paper}
          pannable
          zoomable
          nodeColor={colors.node}
          maskColor={dark ? 'rgba(0,0,0,0.55)' : 'rgba(240,240,240,0.6)'}
        />
      </ReactFlow>
    </Box></>
  );
}
