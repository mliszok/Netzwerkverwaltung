import { vi } from 'vitest';
import { assertPortAssignment } from './port-assignment';
import type { Prisma } from '@prisma/client';
describe('final port allocation inside the transaction', () => {
  const db = (state: object | null) => ({ port: { findFirst: vi.fn().mockResolvedValue(state) } }) as unknown as Pick<Prisma.TransactionClient, 'port'>;
  const free = { name: 'Gi1', patchPanelPortId: null, device: null, linkedPortId: null, linkedFrom: null };
  it.each(['DEVICE', 'PATCH', 'UPLINK'] as const)('accepts a free port for %s', async kind => { await expect(assertPortAssignment(db(free), 1, 4, kind)).resolves.toBeUndefined(); });
  it.each([{ device: { id: 5 } }, { patchPanelPortId: 6 }, { linkedPortId: 7 }, { linkedFrom: { id: 8 } }])('rejects another owner in either direction: %j', async owner => { await expect(assertPortAssignment(db({ ...free, ...owner }), 1, 4, 'DEVICE', 99)).rejects.toThrow(); });
  it('allows an unchanged owner and rejects a cross-tenant missing port', async () => { await expect(assertPortAssignment(db({ ...free, device: { id: 5 } }), 1, 4, 'DEVICE', 5)).resolves.toBeUndefined(); await expect(assertPortAssignment(db(null), 1, 4, 'DEVICE')).rejects.toThrow(); });
});
