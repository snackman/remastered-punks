import { IS_MAINNET, SUPPORTED_CHAIN_IDS, TARGET_CHAIN } from './network';
import { TARGET_CONTRACT, TARGET_EXPLORER } from './netFlag';
import { CRYPTOPUNKS_ABI, ERC721_OWNER_OF_ABI, PUNK_WRAPPERS } from './ownedPunks';
import { SEPOLIA_REMASTERED_PUNKS, SEPOLIA_CRYPTOPUNKS_MOCK } from './networkEnv';

// Contract addresses
export const CONTRACTS = {
  // Sepolia testnet
  // Nulled in mainnet mode so the Sepolia addresses are tree-shaken out of mainnet bundles.
  sepolia: IS_MAINNET
    ? { remasteredPunks: null, cryptoPunks: null }
    : {
        remasteredPunks: SEPOLIA_REMASTERED_PUNKS,
        cryptoPunks: SEPOLIA_CRYPTOPUNKS_MOCK, // Mock
      },
  // Mainnet: address comes from VITE_REMASTERED_PUNKS_MAINNET (validated at build time),
  // and only in mainnet mode. In sepolia mode it stays null ("Minting Soon").
  mainnet: {
    remasteredPunks: IS_MAINNET ? import.meta.env.VITE_REMASTERED_PUNKS_MAINNET : null,
    cryptoPunks: '0xb47e3cd837dDF8e4c57F05d70Ab865de6e193BBB',
  },
};

// RemasteredPunks ABI (only the functions we need)
export const REMASTERED_PUNKS_ABI = [
  {
    name: 'activate',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'punkId', type: 'uint256' },
      { name: 'merkleProof', type: 'bytes32[]' },
    ],
    outputs: [],
  },
  {
    name: 'deactivate',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'punkId', type: 'uint256' }],
    outputs: [],
  },
  {
    name: 'activated',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    name: 'ownerOf',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    name: 'totalSupply',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    name: 'syncOwnership',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [],
  },
  {
    name: 'announcedOwner',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: '', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
  },
  // Custom errors (contracts/src/RemasteredPunks.sol) so viem can decode reverts by name.
  { type: 'error', name: 'NotEligible', inputs: [] },
  { type: 'error', name: 'NotPunkOwner', inputs: [] },
  { type: 'error', name: 'AlreadyActivated', inputs: [] },
  { type: 'error', name: 'TransferDisabled', inputs: [] },
  { type: 'error', name: 'NotActivated', inputs: [] },
  { type: 'error', name: 'AlreadySynced', inputs: [] },
];

// CryptoPunks ABI lives in the pure ownedPunks module (scripts import it from node).
export { CRYPTOPUNKS_ABI, ERC721_OWNER_OF_ABI, PUNK_WRAPPERS };

// Mock CryptoPunks ABI (testnet only - for claiming punks)
export const MOCK_CRYPTOPUNKS_ABI = [
  {
    name: 'claimPunk',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'punkId', type: 'uint256' }],
    outputs: [],
  },
  ...CRYPTOPUNKS_ABI,
];

// Get contract address for a chain. Only chains this build supports return an address.
export function getContractAddress(chainId) {
  if (!SUPPORTED_CHAIN_IDS.includes(chainId)) return null;
  if (chainId === 11155111) return CONTRACTS.sepolia.remasteredPunks;
  if (chainId === 1) return CONTRACTS.mainnet.remasteredPunks;
  return null;
}

// Get CryptoPunks address: the mock on Sepolia (sepolia mode only), the real contract on mainnet.
export function getCryptoPunksAddress(chainId) {
  if (!SUPPORTED_CHAIN_IDS.includes(chainId)) return null;
  if (chainId === 11155111) return CONTRACTS.sepolia.cryptoPunks;
  if (chainId === 1) return CONTRACTS.mainnet.cryptoPunks;
  return null;
}

// DEV-only drift check: the dependency-free flags in netFlag.js (used by the shell) must
// agree with the viem-derived values here. Stripped from production builds.
if (import.meta.env.DEV) {
  if ((getContractAddress(TARGET_CHAIN.id) ?? null) !== (TARGET_CONTRACT ?? null)) {
    console.error('netFlag.js TARGET_CONTRACT disagrees with contracts.js getContractAddress');
  }
  if (TARGET_EXPLORER !== TARGET_CHAIN.blockExplorers?.default.url) {
    console.error('netFlag.js TARGET_EXPLORER disagrees with the viem chain explorer');
  }
}
