import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  encodeErrorResult, decodeErrorResult,
  ContractFunctionRevertedError, ContractFunctionExecutionError, UserRejectedRequestError, BaseError,
} from 'viem';
import { describeTxError } from './mintErrors.js';

// contracts.js reads import.meta.env (Vite), so pull its error entries out of the source text.
const src = readFileSync(new URL('./contracts.js', import.meta.url), 'utf8');
const names = [...src.matchAll(/type: 'error', name: '(\w+)'/g)].map((m) => m[1]);
const abi = names.map((name) => ({ type: 'error', name, inputs: [] }));

test('all six contract errors present and round-trip', () => {
  assert.deepEqual([...names].sort(), ['AlreadyActivated', 'AlreadySynced', 'NotActivated', 'NotEligible', 'NotPunkOwner', 'TransferDisabled']);
  for (const errorName of names) {
    const data = encodeErrorResult({ abi, errorName });
    assert.equal(decodeErrorResult({ abi, data }).errorName, errorName);
  }
});

const wrap = (errorName) => {
  const data = encodeErrorResult({ abi, errorName });
  const reverted = new ContractFunctionRevertedError({ abi, data, functionName: 'activate' });
  return new ContractFunctionExecutionError(reverted, { abi, functionName: 'activate' });
};

test('revert maps to readable message', () => {
  assert.deepEqual(describeTxError(wrap('NotPunkOwner')), { kind: 'revert', errorName: 'NotPunkOwner', message: "You don't own this punk" });
  assert.equal(describeTxError(wrap('AlreadyActivated')).message, 'Already minted');
  assert.equal(describeTxError(wrap('NotEligible')).message, 'This punk is not eligible');
  assert.equal(describeTxError(wrap('AlreadySynced')).message, 'Already in sync');
});

test('user rejection maps to cancelled', () => {
  const rej = new UserRejectedRequestError(new Error('no'));
  assert.equal(describeTxError(rej).kind, 'cancelled');
  assert.equal(describeTxError(new ContractFunctionExecutionError(rej, { abi, functionName: 'activate' })).kind, 'cancelled');
  assert.equal(describeTxError({ code: 4001 }).kind, 'cancelled');
});

test('unknown errors are generic', () => {
  assert.equal(describeTxError(new BaseError('boom')).kind, 'other');
  assert.equal(describeTxError(new Error('multi\nline')).message, 'Something went wrong');
});

test('wrapped and plain-text wallet rejections map to cancelled', () => {
  assert.equal(describeTxError({ code: -32603, data: { originalError: { code: 4001 } } }).kind, 'cancelled');
  assert.equal(describeTxError(new Error('User rejected methods.')).kind, 'cancelled');
  assert.equal(describeTxError(new BaseError('x', { cause: new Error('User denied transaction signature') })).kind, 'cancelled');
});

test('other errors show only the first line', () => {
  const e = new BaseError('boom');
  e.shortMessage = 'first line\nsecond line';
  assert.equal(describeTxError(e).message, 'first line');
});

import { mintOutcome } from './mintErrors.js';

test('mintOutcome: success vs cancelled/replaced/reverted', () => {
  const H = '0xaaa';
  const N = '0xbbb';
  const rep = (reason, hash = H) => ({ hash, reason, newHash: N });
  assert.deepEqual(mintOutcome({}), { state: 'idle', txHash: undefined });
  assert.deepEqual(mintOutcome({ hash: H }), { state: 'pending', txHash: H });
  assert.deepEqual(mintOutcome({ hash: H, isSuccess: true }), { state: 'success', txHash: H });
  assert.deepEqual(mintOutcome({ hash: H, isError: true }), { state: 'reverted', txHash: H });
  assert.deepEqual(mintOutcome({ hash: H, isSuccess: true, replacement: rep('repriced') }), { state: 'success', txHash: N });
  assert.deepEqual(mintOutcome({ hash: H, isSuccess: true, replacement: rep('cancelled') }), { state: 'cancelled', txHash: N });
  assert.deepEqual(mintOutcome({ hash: H, isSuccess: true, replacement: rep('replaced') }), { state: 'replaced', txHash: N });
  assert.deepEqual(mintOutcome({ hash: H, isSuccess: true, replacement: rep('cancelled', '0xold') }), { state: 'success', txHash: H });
  assert.deepEqual(mintOutcome({ hash: H, isError: true, replacement: rep('repriced') }), { state: 'reverted', txHash: N });
});
