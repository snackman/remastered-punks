// Dependency-free Sepolia addresses (no viem), shared by networkEnv.js (validation) and
// netFlag.js (the app shell's footer link).
export const SEPOLIA_REMASTERED_PUNKS = '0x7bfc1458fD8BC7D176b2D3B8020f07C335fe117B'; // merkle root 0x9188c0… (3434), contractURI + syncOwnership
export const SEPOLIA_CRYPTOPUNKS_MOCK = '0x6fCdfA445bF2752D4F38AB67F08c7eEDEfEaAed8'; // Mock

// Explorer base URLs. Checked against viem's chain definitions by netAddresses.test.mjs.
export const MAINNET_EXPLORER = 'https://etherscan.io';
export const SEPOLIA_EXPLORER = 'https://sepolia.etherscan.io';
