import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReactFlow, Background, Controls, MiniMap, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Box, Typography, useTheme } from '@mui/material';
import { contrastText } from '../theme';
import type { TopologyGraph } from '../types';

/**
 * Grafische Switch<->Switch-Topologie. Knoten = Switche, Kanten = bestätigte
 * Uplinks (aus `/topology/links`). Layout: einfacher Kreis, da i.d.R. wenige
 * Netzwerkknoten – der Graph erlaubt anschließend freies Verschieben/Zoomen.
 * Farben kommen aus dem Theme; Controls/MiniMap werden per CSS-Override an den
 * Dark-Mode angepasst.
 */
export function TopologyGraphView({ graph }: { graph: TopologyGraph }) {
  const navigate = useNavigate();
  const theme = useTheme();
  const dark = theme.palette.mode === 'dark';
  const colors = theme.palette.status.graph;

  const { nodes, edges } = useMemo(() => {
    const n = graph.nodes.length;
    // Knoten gleichmäßig auf einem Kreis verteilen (Radius wächst mit Anzahl).
    const radius = Math.max(180, n * 45);
    const cx = radius + 80;
    const cy = radius + 40;
    const nodes: Node[] = graph.nodes.map((s, i) => {
      const angle = n > 1 ? (2 * Math.PI * i) / n - Math.PI / 2 : 0;
      return {
        id: String(s.id),
        position: n > 1 ? { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) } : { x: cx, y: cy },
        data: { label: s.hostname, model: s.model, switchId: s.id },
        type: 'default',
        style: {
          padding: 8,
          borderRadius: 8,
          border: `1px solid ${colors.node}`,
          background: colors.node,
          color: contrastText(colors.node),
          fontSize: 12,
          fontWeight: 600,
          width: 150,
        },
      };
    });

    const edges: Edge[] = graph.edges.map((e, i) => ({
      id: `e${i}`,
      source: String(e.aSwitchId),
      target: String(e.bSwitchId),
      label: `${e.aPort} ↔ ${e.bPort}`,
      labelStyle: { fontSize: 10, fill: theme.palette.text.secondary },
      labelBgStyle: { fill: theme.palette.background.paper },
      style: { stroke: e.source === 'LLDP' ? colors.lldp : colors.manual, strokeWidth: 2 },
      animated: e.source === 'LLDP',
    }));
    return { nodes, edges };
  }, [graph, colors, theme.palette.text.secondary, theme.palette.background.paper]);

  if (graph.nodes.length === 0) {
    return (
      <Typography
        sx={{
          color: 'text.secondary',
        }}
      >
        Keine Netzwerkknoten vorhanden.
      </Typography>
    );
  }

  return (
    <Box
      role="figure"
      aria-label="Topologie-Graph der Netzwerkknoten"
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
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
        onNodeClick={(_, node) => {
          const id = (node.data as { switchId?: number }).switchId;
          if (id != null) navigate(`/switches/${id}`);
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background color={dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.18)'} />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={colors.node}
          maskColor={dark ? 'rgba(0,0,0,0.55)' : 'rgba(240,240,240,0.6)'}
        />
      </ReactFlow>
    </Box>
  );
}
