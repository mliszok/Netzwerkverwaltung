import { ConflictException } from '@nestjs/common';
import { equipmentTransactionError } from './transaction-conflict';
describe('Equipment transaction conflicts', () => {
  it('maps adapter commit conflicts without turning unrelated failures into conflicts', () => {
    for (const cause of [{ kind: 'TransactionWriteConflict' }, { originalCode: '40001' }, { originalCode: '40P01' }])
      expect(() => equipmentTransactionError(Object.assign(new Error('adapter'), { cause }))).toThrow(
        ConflictException,
      );
    const error = new Error('Connection lost');
    expect(() => equipmentTransactionError(error)).toThrow(error);
  });
});
