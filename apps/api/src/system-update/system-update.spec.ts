import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import type { PrismaService } from '../prisma/prisma.service';
import { AUDIT_OBJECT_KEY, type AuditObjectMeta } from '../common/decorators/audit-object.decorator';
import { SystemUpdateController, UpdaterClient } from './system-update.module';

describe('System update audit versions', () => {
  let fetchMock: jest.SpiedFunction<typeof fetch>;
  const passwordHash = bcrypt.hashSync('Test password', 4);
  const makeClient = () =>
    new UpdaterClient(
      new ConfigService({
        APP_VERSION: '1.60.1',
        UPDATER_ENABLED: 'true',
        UPDATER_URL: 'http://updater.test',
        UPDATER_SHARED_SECRET: 'test-only',
      }),
      { user: { findUnique: jest.fn().mockResolvedValue({ passwordHash }) } } as unknown as PrismaService,
    );
  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => {
    fetchMock.mockRestore();
  });
  it('uses the accepted job versions and keeps password data out of the audit payload', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ job: { id: 'job-1', fromVersion: '1.60.0', toVersion: '1.61.0', state: 'queued' } }),
        { status: 202 },
      ),
    );
    const result = await makeClient().apply(1, { version: '1.61.0', currentPassword: 'Test password' });
    expect(result).toMatchObject({ id: 'job-1', fromVersion: '1.60.0', toVersion: '1.61.0' });
    const meta = new Reflector().get<AuditObjectMeta>(AUDIT_OBJECT_KEY, SystemUpdateController.prototype.apply);
    expect(
      meta.options.newValueFrom!({ result, req: { body: { currentPassword: 'Test password', version: '1.61.0' } } }),
    ).toEqual({ fromVersion: '1.60.0', toVersion: '1.61.0' });
  });
  it('falls back to the running API version when the updater omits versions', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ job: { id: 'job-2', state: 'queued' } }), { status: 202 }),
    );
    expect(await makeClient().apply(1, { version: '1.61.0', currentPassword: 'Test password' })).toMatchObject({
      fromVersion: '1.60.1',
      toVersion: '1.61.0',
    });
  });
  it('does not submit an update after an incorrect password', async () => {
    await expect(makeClient().apply(1, { version: '1.61.0', currentPassword: 'wrong' })).rejects.toThrow(
      UnauthorizedException,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
