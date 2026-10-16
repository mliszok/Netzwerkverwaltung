import { assessDevice, assessPanel, assessPort, deviceSwitchPorts, summarizeConnections } from './connection-status';
import { PortMode, PortStatus } from '@prisma/client';
import { derivePortStatus } from './port-status.service';

describe('documented connections (independent of lifecycle and observed link)', () => {
  it('keeps the legacy occupancy cache independent from defect warnings, including recovery after bulk edits', () => {
    const port: Parameters<typeof derivePortStatus>[0] = {
      id: 1, mode: PortMode.ACCESS, status: PortStatus.ACTIVE, linkedPortId: null, linkedFrom: null, device: null, equipmentEndpoint: null,
      patchPanelPort: { foreignUse: false, switchPort: { id: 1 }, outlet: { defective: true, _count: { devices: 1 } }, linkedPanelPort: null, linkedFromPanelPort: null },
    };
    expect(derivePortStatus(port)).toBe(PortStatus.ACTIVE);
    expect(assessPort(port).state).toBe('ERROR');
    port.patchPanelPort!.outlet!.defective = false;
    expect(derivePortStatus(port)).toBe(PortStatus.ACTIVE);
    expect(assessPort(port).state).toBe('CONNECTED');
    port.patchPanelPort!.outlet!._count.devices = 0;
    port.patchPanelPort!.outlet!.defective = true;
    expect(derivePortStatus(port)).toBe(PortStatus.PATCHED);
    expect(assessPort(port).state).toBe('ERROR');
  });
  it('separates a free port, an incomplete panel route and an unused outlet', () => {
    expect(assessPort({}).state).toBe('FREE');
    expect(assessPort({ patchPanelPort: {} }).state).toBe('INCOMPLETE');
    expect(assessPort({ patchPanelPort: { outlet: { _count: { devices: 0 } } } }).state).toBe('PATCHED');
  });
  it('accepts direct devices without any outlet and shared outlets', () => {
    expect(assessPort({ device: { id: 1 } }).state).toBe('CONNECTED');
    expect(assessPort({ patchPanelPort: { outlet: { _count: { devices: 2 } } } }).state).toBe('CONNECTED');
  });
  it.each(['linkedPanelPort', 'linkedFromPanelPort'] as const)(
    'follows %s, including defective outlets and switch-to-switch routes',
    (direction) => {
      expect(assessPort({ patchPanelPort: { [direction]: { outlet: { devices: [{}] } } } }).state).toBe('CONNECTED');
      expect(
        assessPort({ patchPanelPort: { [direction]: { outlet: { defective: true, devices: [{}] } } } }).state,
      ).toBe('ERROR');
      expect(assessPort({ patchPanelPort: { [direction]: { switchPort: { id: 3 } } } }).state).toBe('UPLINK');
      const device = { outlet: { patchPanelPort: { [direction]: { switchPort: { id: 3 } } } } };
      expect(assessDevice(device).state).toBe('CONNECTED');
      expect(deviceSwitchPorts(device).map((port) => port.id)).toEqual([3]);
    },
  );
  it('keeps uplinks and intentional foreign use out of incomplete warnings', () => {
    for (const port of [{ mode: 'TRUNK' }, { linkedPortId: 1 }, { linkedFrom: { id: 2 } }])
      expect(assessPort(port).state).toBe('UPLINK');
    expect(assessPort({ patchPanelPort: { foreignUse: true } }).state).toBe('EXTERNAL');
    expect(assessPort({ device: {}, patchPanelPort: {} }).state).toBe('ERROR');
    expect(assessPort({ equipmentEndpoint: { connectionsA: [{}], connectionsB: [] } }).state).toBe('CONNECTED');
  });
  it('does not invent a complete device connection from the outlet alone', () => {
    expect(assessDevice({}).state).toBe('FREE');
    expect(assessDevice({ outlet: {} }).state).toBe('INCOMPLETE');
    expect(assessDevice({ outlet: { patchPanelPort: {} } }).state).toBe('INCOMPLETE');
    expect(assessDevice({ port: { id: 3, linkActive: false } }).state).toBe('CONNECTED');
    expect(assessDevice({ port: { id: 3 }, outlet: {} }).state).toBe('ERROR');
  });
  it('makes an explicit exception for wireless and virtual endpoints without erasing actual connections', () => {
    expect(assessDevice({ wiredConnectionExpected: false }).state).toBe('NOT_REQUIRED');
    expect(assessDevice({ equipmentProfile: { values: { mountMode: 'Virtuell' } } }).state).toBe('NOT_REQUIRED');
    expect(assessDevice({ wiredConnectionExpected: false, port: { id: 1 } }).state).toBe('CONNECTED');
    expect(assessDevice({ wiredConnectionExpected: false, outlet: { defective: true } }).state).toBe('ERROR');
  });
  it('summarizes per port, never per endpoint on a shared outlet', () => {
    expect(
      summarizeConnections([
        {},
        { device: {} },
        { patchPanelPort: { outlet: { devices: [{}, {}] } } },
        { patchPanelPort: {} },
      ]),
    ).toEqual({ FREE: 1, CONNECTED: 2, INCOMPLETE: 1 });
  });
  it('evaluates the same patchfield route from either end without inventing an uplink', () => {
    const emptyOutlet = { devices: [] },
      endpointOutlet = { devices: [{}] };
    expect(assessPanel({ switchPort: { id: 1 }, linkedPanelPort: { outlet: emptyOutlet } }).state).toBe('PATCHED');
    expect(assessPanel({ outlet: emptyOutlet, linkedFromPanelPort: { switchPort: { id: 1 } } }).state).toBe('PATCHED');
    expect(assessPanel({ outlet: endpointOutlet, linkedPanelPort: { switchPort: { id: 1 } } }).state).toBe('CONNECTED');
    expect(assessPanel({ outlet: endpointOutlet }).state).toBe('INCOMPLETE');
    expect(assessPanel({ outlet: { defective: true } }).state).toBe('ERROR');
  });
});
