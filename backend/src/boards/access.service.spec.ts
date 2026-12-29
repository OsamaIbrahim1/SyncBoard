import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccessService, hasRole } from './access.service';

describe('hasRole', () => {
  it('ranks OWNER > EDITOR > VIEWER', () => {
    expect(hasRole('OWNER', 'EDITOR')).toBe(true);
    expect(hasRole('EDITOR', 'EDITOR')).toBe(true);
    expect(hasRole('VIEWER', 'EDITOR')).toBe(false);
    expect(hasRole('EDITOR', 'OWNER')).toBe(false);
  });
});

describe('AccessService.assert', () => {
  const make = (role: string | null) =>
    new AccessService({ boardMember: { findUnique: jest.fn().mockResolvedValue(role ? { role } : null) } } as never);

  it('hides boards from non-members with 404', async () => {
    await expect(make(null).assert('b', 'u', 'VIEWER')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('rejects a viewer who tries to edit with 403', async () => {
    await expect(make('VIEWER').assert('b', 'u', 'EDITOR')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('lets an editor edit', async () => {
    await expect(make('EDITOR').assert('b', 'u', 'EDITOR')).resolves.toBe('EDITOR');
  });
});
