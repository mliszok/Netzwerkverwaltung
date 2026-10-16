import type { Outlet, PatchPanelPort, Port } from '../types';

/** Die Dose kann am nahen Port oder am fernen Ende einer Patchfeld-Strecke liegen. */
export function outletAtPanelPort(port?: PatchPanelPort | null): Outlet | undefined {
  return port?.outlet ?? port?.linkedPanelPort?.outlet ?? port?.linkedFromPanelPort?.outlet ?? undefined;
}

export function outletAtSwitchPort(port: Port): Outlet | undefined {
  return outletAtPanelPort(port.patchPanelPort);
}
