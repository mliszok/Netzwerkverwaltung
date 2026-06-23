import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactFlow, { Background, Controls, MiniMap, type Edge, type Node } from 'reactflow';
import 'reactflow/dist/style.css';
import { Box, Typography } from '@mui/material';
import type { TopologyGraph } from '../types';

/**
 * Grafische Switch<->Switch-Topologie. Knoten = Switche, Kanten = bestätigte
 * Uplinks (aus `/topology/links`). Layout: einfacher Kreis, da i.d.R. wenige
 * Netzwerkknoten – reactflow erlaubt anschließend freies Verschieben/Zoomen.
 */
export function TopologyGraphView({ graph }: { graph: TopologyGraph }) {
  const navigate = useNavigate();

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
        position: n > 1
          ? { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) }
          : { x: cx, y: cy },
        data: { label: s.hostname, model: s.model, switchId: s.id },
        type: 'default',
        style: {
          padding: 8, borderRadius: 8, border: '1px solid #1976d2',
          background: '#1976d2', color: '#fff', fontSize: 12, fontWeight: 600, width: 150,
        },
      };
    });

    const edges: Edge[] = graph.edges.map((e, i) => ({
      id: `e${i}`,
      source: String(e.aSwitchId),
      target: String(e.bSwitchId),
      label: `${e.aPort} ↔ ${e.bPort}`,
      labelStyle: { fontSize: 10, fill: '#bbb' },
      labelBgStyle: { fill: '#1b1f27' },
      style: { stroke: e.source === 'LLDP' ? '#29b6f6' : '#9e9e9e', strokeWidth: 2 },
      animated: e.source === 'LLDP',
    }));
    return { nodes, edges };
  }, [graph]);

  if (graph.nodes.length === 0) {
    return <Typography color="text.secondary">Keine Netzwerkknoten vorhanden.</Typography>;
  }

  return (
    <Box sx={{ height: 560, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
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
        <Background />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeColor="#1976d2" />
      </ReactFlow>
    </Box>
  );
}
