import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getAddress } from 'viem';
import { mainnet, sepolia } from 'viem/chains';
import {
  MAINNET_EXPLORER, SEPOLIA_EXPLORER, SEPOLIA_REMASTERED_PUNKS, SEPOLIA_CRYPTOPUNKS_MOCK,
} from './netAddresses.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('explorer URLs match viem chain definitions', () => {
  assert.equal(MAINNET_EXPLORER, mainnet.blockExplorers.default.url);
  assert.equal(SEPOLIA_EXPLORER, sepolia.blockExplorers.default.url);
});

test('Sepolia addresses are checksummed', () => {
  for (const a of [SEPOLIA_REMASTERED_PUNKS, SEPOLIA_CRYPTOPUNKS_MOCK]) assert.equal(getAddress(a), a);
});

test('shell flag modules stay dependency-free and literal-free', () => {
  const flag = read('./netFlag.js');
  const imports = [...flag.matchAll(/\bimport\b(?!\.)[^'"]*?['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(imports, ['./netAddresses']);
  assert.doesNotMatch(read('./netAddresses.js'), /\bimport\b(?!\.)/);
  // Strip line comments only (not the // inside a URL literal).
  const code = flag.replace(/(^|\s)\/\/.*$/gm, '$1');
  assert.doesNotMatch(code, /etherscan\.io|11155111|0x[0-9a-fA-F]{6,}/);
});
