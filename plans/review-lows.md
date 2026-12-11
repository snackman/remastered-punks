# review-lows: low-severity leftovers from the #6 and #9 reviews

Branch base: `prototype/base-ear-shift` (prod deploys from it; ignore `main`). App: `preview/remaster`
(Vite 7, React 19, wagmi 2.19.5 / @wagmi/core 2.22.1, RainbowKit 2.2.10, viem 2.45.0).
All paths below are relative to `preview/remaster/` unless they start with `/`.

## Goal

Fix six small issues left over from the code reviews of PR #6 (mint-errors-ownership) and PR #9
(perf-caching-startup). Each fix stays local. The shell stays free of wagmi, viem, RainbowKit and
react-query. Pure logic gets node tests (`npm test` = `node --test src/lib/*.test.mjs`; it runs 31
tests and all pass today).

## Triage: do the issues still exist?

| # | Issue | Still there? | Evidence |
|---|-------|--------------|----------|
| 1 | Failed proof fetch is sticky | **Yes** | `src/lib/merkle.js:30-41`: the effect only depends on `[id, eligible]`, so an `'error'` result stays until the card remounts. The loader already drops failed promises (`src/lib/merkleLoader.js:21-24`), but nothing calls it again. Looking up the same id again does not help: `ManualLookup.jsx:12` + `:27` batch `setPunk(null)` and `setPunk(found)`, and `PunkCard key={punk.id}` (`:70`) keeps the same key, so the card does not remount. The user sees "Proof unavailable" (`PunkCard.jsx:194`) on a disabled button (`:186-187`) with no way out except a page reload. |
| 2 | punks.png failure is silent | **Yes** | `src/App.jsx:250` only does `.catch((e) => console.warn(...))`. `src/lib/sprites.js:34-38` has no error state, so `useOriginalsReady` stays `false` forever and the original canvases stay blank (Home `Home.jsx:144`, PunkCard `PunkCard.jsx:119`). The Retry button only exists for critical-path failures (`App.jsx:162-166`). |
| 3 | Placeholder can open the connect modal during a reconnect | **Yes, in one case** | `src/wallet/WalletHeader.jsx:8-18` (`AutoOpenConnect`) opens as soon as `openConnectModal` is defined. RainbowKit defines it whenever `useAccount().isConnected` is false (`node_modules/@rainbow-me/rainbowkit/dist/index.js:118-123, 6279`). With `ssr: false`, wagmi's `<Hydrate>` calls `reconnect()` during render (`node_modules/wagmi/dist/esm/hydrate.js:11-12`), and `reconnect()` sets status to `'reconnecting'` if a connection was saved, otherwise `'connecting'` (`@wagmi/core/dist/esm/actions/reconnect.js:9-11`). **Saved connection** (`wagmi.store` has `current`): `getAccount` reports `isConnected: !!address` = true while reconnecting (`getAccount.js:23-35`), so the modal stays shut. That path is already fine. **No saved connection, but the wallet has already authorized the site** (wagmi storage cleared, or a new browser profile with the same extension): status is `'connecting'` and `isConnected` is false, so the modal opens. The EIP-6963 connector's `isAuthorized()` then succeeds (`injected.js:234-248`), the user is connected, and RainbowKit closes the modal again (`rainbowkit index.js:6261-6264`). The result is a modal that flashes open and shut, prompting someone who is about to be connected. The same thing happens if a saved connection's reconnect is slow and `address` is missing. |
| 4 | netFlag.js duplicates constants | **Yes** | `src/lib/netFlag.js:10` `TARGET_CHAIN_ID` hard-codes `1 : 11155111`, and **nothing imports it** (grep shows no users in `src`, `scripts` or `api`). `netFlag.js:11` `TARGET_EXPLORER` hard-codes the explorer URLs that viem's chains already carry. `PunkCard.jsx:205` hard-codes the same URLs a third time. `netFlag.js:13-15` `TARGET_CONTRACT` repeats the selection logic of `contracts.js:9-20,102-107`. Both read the same sources (`netAddresses.js` + `VITE_REMASTERED_PUNKS_MAINNET`), so drift there is only possible if someone edits one side and not the other. |
| 5 | "Minted!" shows on an enabled button | **Yes** | `PunkCard.jsx:186-187`: after the receipt lands, `isActivated` is still the stale `false` until the invalidated read refetches (`:103-110`). `canMint` therefore stays true and `buttonDisabled` is false while `buttonText` is "Minted!" (`:200`). Clicking it runs `handleMint` again, and the simulate step fails with "Already minted". When the refetch lands, the enabled green button changes into the "Minted" badge (`:283-284`). |
| 6 | A replaced tx can read as success | **Yes** | `PunkCard.jsx:88-90` passes no `onReplaced`. When viem detects a replacement, it **resolves with the replacement's receipt** and only reports the reason through `onReplaced` (`viem/_esm/actions/public/waitForTransactionReceipt.js:171-188`). A cancel (a 0-value self-send) has `status: 'success'`, so `isSuccess` turns true and the card says "Minted!" even though nothing was minted. A 'repriced' replacement is a real mint, but the "View tx" link (`:209-212`) points at the dropped hash. wagmi passes `onReplaced` through from the hook parameters (`@wagmi/core/dist/esm/query/waitForTransactionReceipt.js:11`) and keeps it out of the query key (`:19`). |

All six still apply. None is dropped.

## Files to change

| File | Items |
|------|-------|
| `src/lib/merkle.js` | 1 |
| `src/components/PunkCard.jsx` | 1, 4, 5, 6 |
| `src/lib/sprites.js` | 2 |
| `src/lib/useOriginalsReady.js` | 2 |
| `src/App.jsx` | 2 |
| `src/App.css` | 2 (small notice style), 5 (remove the dead `.mint-button.success` rule) |
| `src/wallet/WalletHeader.jsx` | 3 (+ optionally 4: Sepolia explorer URL at `:52`) |
| `src/lib/netAddresses.js` | 4 |
| `src/lib/netFlag.js` | 4 |
| `src/lib/contracts.js` | 4 (DEV-only consistency check) |
| `src/lib/netAddresses.test.mjs` (new) | 4 |
| `src/lib/mintErrors.js` | 5, 6 |
| `src/lib/mintErrors.test.mjs` | 5, 6 |

No new dependencies. Nothing in `src/wallet/*` or the wagmi/viem imports moves into the shell.

## Implementation steps

### 1. Retry a failed proof without remounting

`src/lib/merkle.js`:
- Add `const [attempt, setAttempt] = useState(0)` and `const retry = useCallback(() => setAttempt((n) => n + 1), [])`.
- Key the stored result by `${id}:${attempt}` instead of `id`. Add `attempt` to the effect deps and store `key` in `setResult`.
- Return `{ proof, status, retry }`. If `result.key !== key`, return `'loading'` so the button shows "Loading proof…" during the retry. Keep returning `{ status: 'ready' }` for ineligible ids.
- `merkleLoader.js` does not change: `createProofLoader` already evicts rejected promises, so the next `loadProof(id)` fetches again. That is covered by the existing test "HTTP error rejects (-> status "error") and is retried next time".

`src/components/PunkCard.jsx`:
- Destructure `retry: retryProof` from `useMerkleProof`.
- In the button-text chain, the `proofMissing` branch becomes `'Proof unavailable · Retry'` and marks the button as a retry action. For example, `let onClick = handleMint; let forceEnabled = false;` with `onClick = retryProof; forceEnabled = true;` set in that branch. Then `disabled={forceEnabled ? false : buttonDisabled}` and `onClick={onClick}`. The branch is only reached after the network, contract and `isActivated` checks, so the retry never shows on a wrong network or an already-minted card.
- No auto-retry. The ask allows "retry, or offer a retry", and a manual retry is the smallest change. A 404 will not fix itself, so retrying automatically would only add requests.

Alternative considered: automatic retry with backoff inside `proofFetcher`. Rejected for now because it adds timers and test surface for a rare failure. It can be added later as a pure `withRetries` wrapper in `merkleLoader.js` if needed.

### 2. Show a punks.png failure

`src/lib/sprites.js`:
- Add a module-level `let compositeStatus = 'idle'` (`'idle' | 'loading' | 'ready' | 'error'`) and `let compositePromise = null`.
- Rewrite `loadPunksComposite(path)`:
  - Return the cached image if one is already loaded, or the in-flight promise if a load is running. This prevents duplicate loads from App's init plus a Retry click.
  - Otherwise set the status to `'loading'` and notify listeners, then start `loadImage(path)`.
  - On success, set `punksComposite`, set the status to `'ready'` and notify.
  - On failure, clear `compositePromise`, set the status to `'error'`, notify and rethrow.
- Export `originalsStatus = () => compositeStatus`. Keep `originalsLoaded` and `subscribeOriginals` unchanged. `loadAssets` (`zero.js`) keeps working.

`src/lib/useOriginalsReady.js`: add `useOriginalsStatus()` = `useSyncExternalStore(subscribeOriginals, originalsStatus)`. The snapshot is a string, so it is stable.

`src/App.jsx` (`AppContent`):
- `const originalsStatus = useOriginalsStatus();`
- When `assetsLoaded && !loadError && originalsStatus === 'error' && activeTab !== 'gallery'`, render a non-blocking notice at the top of `<main>`, above the tab content: `<div className="load-notice" role="alert">Couldn't load the original punk images. <button className="link-button" onClick={retryOriginals}>Retry</button></div>`. The gallery only draws remasters, so the notice is skipped there.
- `retryOriginals = () => loadPunksComposite(dataUrl('punks.png')).catch((e) => console.warn('punks.png not loaded:', e))`.
- Keep `App.jsx:250` as is. The existing critical-path Retry (`init()` re-run) still retries punks.png when `!originalsLoaded()`, and the dedupe means only one request runs at a time.
- Success needs no redraw wiring: `useOriginalsReady` already flips to true and Home and PunkCard redraw.

`src/App.css`: add a small `.load-notice` style (a compact inline box, e.g. the `.mint-error` colors with `margin: 12px auto; max-width: 560px; text-align: center`). Do not reuse `.error`: that is the 48px-padded full-page block.

Alternative considered: send punks.png through the existing full-page `loadError` path. Rejected because #9 deliberately took punks.png off the critical path, and blocking the whole app (including the gallery, which never uses it) for a cosmetic asset would be a regression.

No node test: `loadImage` needs the DOM `Image`. Making it injectable only for a test is more churn than the fix, so Playwright covers this item.

### 3. Don't prompt a user who is about to be reconnected

`src/wallet/WalletHeader.jsx`, `AutoOpenConnect`:
```js
function AutoOpenConnect() {
  const { openConnectModal } = useConnectModal();
  const { status } = useAccount();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    if (status === 'connected') { done.current = true; return; }       // reconnected: no prompt
    if (status === 'disconnected' && openConnectModal) {               // settled, nobody to restore
      done.current = true;
      openConnectModal();
    }
    // 'connecting' / 'reconnecting': wait for wagmi's reconnect() to settle
  }, [status, openConnectModal]);
  return null;
}
```
- This works because wagmi sets `'connecting'`/`'reconnecting'` synchronously during the provider's first render (`ssr: false`), before any child effect runs. So the first effect run already sees the in-progress state.
- `reconnect()` always ends in `'connected'` or `'disconnected'` (`reconnect.js:83-95`), so the wait cannot hang. It does await each connector's `getProvider()`, so a first-time visitor's modal may open a little later than it does now. Measure that in the Playwright check below. If it is over about 1.5 s, cap the wait with a 1500 ms timer that opens the modal only if `status !== 'connected'`, and note the cap in the PR.
- Optional: the decision could be a pure `autoConnectAction(status, hasOpen)` with a test. Not proposed, because three lines are not worth a new module. Playwright covers it.

### 4. Guard netFlag.js against drift (keep the lazy split)

- `src/lib/netAddresses.js` (already dependency-free): add `export const MAINNET_EXPLORER = 'https://etherscan.io';` and `export const SEPOLIA_EXPLORER = 'https://sepolia.etherscan.io';`. Optionally also add `MAINNET_CHAIN_ID = 1` and `SEPOLIA_CHAIN_ID = 11155111` if anything still needs them (nothing does after the next step).
- `src/lib/netFlag.js`:
  - **Delete `TARGET_CHAIN_ID`** because nothing uses it.
  - Set `TARGET_EXPLORER = IS_MAINNET ? MAINNET_EXPLORER : SEPOLIA_EXPLORER`, keeping the direct `import.meta.env` comparison so the bundler can still drop Sepolia-only code.
  - Update the comment to say the literals live in netAddresses.js and are checked against viem by `netAddresses.test.mjs`.
- `src/components/PunkCard.jsx:205`: replace the inline ternary with `TARGET_EXPLORER` from `../lib/netFlag`. PunkCard is in the wallet chunk, and importing the dependency-free module from there is fine.
- Optional: `src/wallet/WalletHeader.jsx:52`: `blockExplorerUrls: [SEPOLIA_EXPLORER]`.
- New `src/lib/netAddresses.test.mjs`:
  1. `import { mainnet, sepolia } from 'viem/chains'`. Assert `MAINNET_EXPLORER === mainnet.blockExplorers.default.url` and `SEPOLIA_EXPLORER === sepolia.blockExplorers.default.url`. Both values were checked locally and match today. Also assert that the Sepolia addresses are checksummed (`getAddress(x) === x`).
  2. A static guard read from the source text, in the same way `mintErrors.test.mjs` reads `contracts.js`. Assert that the only import in `netFlag.js` is `./netAddresses` and that `netAddresses.js` has no imports. This protects the "shell stays free of wagmi/viem/RainbowKit" rule. Also assert that `netFlag.js` contains no `etherscan.io`, `11155111` or `0x…` literals, so new constants have to go through netAddresses.js.
- `src/lib/contracts.js` (wallet chunk, DEV only): at the bottom, add `if (import.meta.env.DEV) { ... }`. Inside it, `console.error` if `getContractAddress(TARGET_CHAIN.id) !== TARGET_CONTRACT` or `TARGET_EXPLORER !== TARGET_CHAIN.blockExplorers?.default.url`. Import `TARGET_CHAIN` from `./network` and the two flags from `./netFlag`. This covers the `import.meta.env`-dependent values that node cannot evaluate, and it is stripped from prod builds. Mainnet mode with an empty env var gives `undefined` vs `null`, so compare with `(a ?? null) !== (b ?? null)`.

Alternative considered: make netFlag.js derive from network.js/contracts.js. Rejected because that pulls viem/wagmi into the shell, which the task rules out. Turning netFlag into a pure `netFlags(env)` function so node can call it was also rejected, because it risks losing the bundler's constant-folding of `import.meta.env.VITE_NETWORK === 'mainnet'`.

### 5 + 6. Mint outcome: replacements and the "Minted!" flash

`src/lib/mintErrors.js` (pure, already node-tested):
```js
export const TX_CANCELLED = { kind: 'cancelled', message: 'Transaction cancelled in your wallet. Not minted.' };
export const TX_REPLACED  = { kind: 'replaced',  message: 'Transaction was replaced in your wallet. Not minted.' };

// replacement: { hash, reason, newHash } recorded from useWaitForTransactionReceipt's onReplaced.
// Returns { state: 'idle'|'pending'|'success'|'reverted'|'cancelled'|'replaced', txHash }.
export function mintOutcome({ hash, isSuccess, isError, replacement }) {
  if (!hash) return { state: 'idle', txHash: undefined };
  const r = replacement?.hash === hash ? replacement : null;   // ignore a stale record from an earlier tx
  const txHash = r?.newHash ?? hash;                              // 'repriced' → follow the new tx
  if (isError) return { state: 'reverted', txHash };
  if (!isSuccess) return { state: 'pending', txHash };
  if (!r || r.reason === 'repriced') return { state: 'success', txHash };
  return { state: r.reason === 'cancelled' ? 'cancelled' : 'replaced', txHash };
}
```
viem's reasons are `'repriced'` (same to/value/input, which is a real mint), `'cancelled'` (a 0-value self-send) and `'replaced'` (some other tx took the nonce). Only `'repriced'` counts as minted.

`src/components/PunkCard.jsx`:
- Add `const [replacement, setReplacement] = useState(null);`.
- Add `onReplaced: (r) => setReplacement({ hash: r.replacedTransaction.hash, reason: r.reason, newHash: r.transaction.hash })` to the mint `useWaitForTransactionReceipt` call. viem calls `onReplaced` synchronously just before it resolves, and react-query notifies asynchronously, so `replacement` is set no later than `isSuccess`.
- `const outcome = mintOutcome({ hash, isSuccess, isError: receiptFailed, replacement });` and `const minted = outcome.state === 'success';`.
- **Item 5:** render the badge on `isActivated || minted` (`:283`). Delete the `else if (isSuccess) buttonText = 'Minted!'` branch and the `isSuccess ? 'success' : ''` class. The card then goes straight from "Minting..." to the "Minted" badge with no enabled button in between, and stays that way if the refetched `activated` read lags (`minted` holds while `hash` holds, and `hash` is only reset by `handleMint`). Remove the now-unused `.mint-button.success` CSS rule (`App.css:862-865`). Leave `.claim-button.success` alone.
- **Item 6:** `shownError = txError ?? writeError… ?? (outcome.state === 'reverted' ? REVERTED : outcome.state === 'cancelled' ? TX_CANCELLED : outcome.state === 'replaced' ? TX_REPLACED : null)`. Call `errorBox(shownError, outcome.txHash)` so "View tx" links the transaction that actually mined. In `errorBox`, style `kind === 'replaced'` like `'cancelled'` (`mint-note`).
- `handleMint`: also `setReplacement(null)`. This is hygiene only: the record is keyed by hash, so a stale record is ignored anyway.
- The invalidation effect (`:103-110`) stays as it is. A cancelled or replaced tx still has `isSuccess` true, so reads refresh and the button returns to "Mint Remaster".
- Sync tx: leave it alone. A cancelled sync already self-corrects (the refetched `announcedOwner` keeps `needsSync` true and the button comes back), and there is no success UI to get wrong.

`src/lib/mintErrors.test.mjs`: add `mintOutcome` cases:
- no hash → idle
- pending
- plain success
- isError → reverted with the original hash
- repriced → success with `txHash = newHash`
- cancelled → cancelled
- replaced → replaced
- a replacement record for a different hash is ignored (→ success)
- `isError` with a repriced replacement → reverted with `newHash`

## Risks

- **Item 3 latency:** waiting for `reconnect()` to settle delays the modal for first-time visitors by however long `getProvider()` takes for all connectors (WalletConnect/Coinbase SDK init). Mitigation: measure it with Playwright and fall back to the 1.5 s cap.
- **Item 3 RainbowKit internals:** the analysis relies on RainbowKit 2.2.10 gating `openConnectModal` on `isConnected` and on wagmi `ssr: false` calling `reconnect()` during render. A RainbowKit or wagmi upgrade could change this. The Playwright check is the regression test.
- **Item 6 detection depends on viem's heuristic:** if a wallet's "cancel" is not a 0-value self-send, viem reports `'replaced'`. That is still correctly "not minted".
- **Item 6 edge case:** a 'repriced' replacement that reverts makes wagmi throw, giving `isError` → reverted. The "View tx" link uses `newHash`, which is correct.
- **Item 5:** trusting a successful receipt over a lagging `activated` read is correct, because an `activate` receipt with status success means the punk is activated.
- **Item 2:** module-level status is shared by all consumers, which is intended. `zero.js` calls `loadAssets` and is unaffected.
- **Item 4:** the static text guard is deliberately strict. If someone legitimately adds an import to netFlag.js later, the test tells them why it is forbidden.

## Verification

### Automated (run in `preview/remaster`)
- [ ] `npm test`: all existing tests plus the new `mintOutcome` and `netAddresses` tests pass.
- [ ] `npm run lint`
- [ ] `npm run build` (also runs `check-ui-eligibility`). Then `node ../../scripts/build-public-data.mjs dist/data` so `dist/data/proofs/*.json` and punks.png exist for a local `npx vite preview --port 4173` run.
- [ ] Shell stays clean: in `dist/assets`, the entry chunk (`index-*.js`) contains no `wagmi`, `rainbowkit` or `viem` strings (`grep -l` over the non-Wallet chunks), and its size is still about the 65 KB from #9.
- [ ] Optional: `npm run dev`, open the app and check the console for no DEV consistency error from contracts.js (item 4).

### Playwright (no real wallet)
Scripts go in the session scratchpad and import `chromium` from `/Users/samweinrott/Code/snax/snatch/node_modules/playwright/index.mjs`. Use `page.goto(url, { waitUntil: 'load' })`. Run them against the local `vite preview` build first, then the Vercel preview from `/ship` (`vercel-deploy`). Prod builds fetch `/data/proofs/<id>.json?v=…`, so route patterns need a trailing `*`.

- [ ] **Item 2, failure:** `page.route('**/data/punks.png*', r => r.abort())`, load `/`. Expect the `.load-notice[role=alert]` text "Couldn't load the original punk images" on Home. The remastered canvas still draws, and there is no full-page `.error`.
- [ ] **Item 2, Retry:** `unroute`, click Retry. The notice disappears, and the Home original canvas has non-transparent pixels (`getImageData` via `page.evaluate`). Count `punks.png` requests to confirm a single request per attempt.
- [ ] **Item 2, gallery:** with the abort route on `/#gallery`, there is no notice.
- [ ] **Item 2, no regression:** with no routes, load `/`. There is no notice, and the original canvas draws.
- [ ] **Item 3, first-time visitor (no injected wallet):** delay the wallet chunk (`page.route('**/assets/WalletIslands-*.js', r => setTimeout(() => r.continue(), 1000))`), load `/`, and click `.wallet-fallback` straight away. The RainbowKit connect modal (`[role=dialog]`) opens. Log the time from click to dialog. This is the latency risk; it should be about 1.5 s or less after the chunk arrives.
- [ ] **Item 3, about-to-be-reconnected visitor (mock wallet):** an `addInitScript` defines a minimal EIP-1193 provider and announces it over EIP-6963 (`eip6963:announceProvider` on load and on every `eip6963:requestProvider`; `info: { uuid, name: 'Mock', icon: 'data:image/svg+xml,…', rdns: 'test.mock' }`). The provider answers:
  - `eth_chainId` → `'0xaa36a7'`
  - `eth_accounts` / `eth_requestAccounts` → `[<some address>]`
  - `net_version` → `'11155111'`
  - `wallet_*` → `null`
  - `on`/`removeListener` → no-ops

  Leave localStorage empty, delay the wallet chunk as above, and click the placeholder. Poll for about 3 s: `[role=dialog]` must **never** become visible, and the header ends up showing the connected account (RainbowKit's account button). Run this script on the current branch before the fix too; it should catch the modal flashing open there. That gives a red/green check.
- [ ] **Item 1 (mock wallet from above, connected on Sepolia):** first connect via the modal (pick "Mock"), or reuse the reconnect flow. Then `page.route('**/data/proofs/*', r => r.fulfill({ status: 503 }))`, open `/#lookup` and look up an eligible punk that is not yet minted on Sepolia (try another id if it shows "Already Minted"). Expect an enabled button reading "Proof unavailable · Retry". `unroute`, click it. The button passes through "Loading proof…" and then settles on an ownership state ("Not Your Punk" for the mock address). There is no remount: the input value is unchanged and the card is the same DOM node (keep an element handle and check it is still attached).
- [ ] **Item 1, while disconnected:** with the proof route failing and no wallet, the card still shows "Connect wallet to mint" (unchanged behaviour). Proof state is only visible to connected users by design.
- [ ] **Item 4:** the footer link `href` is `https://sepolia.etherscan.io/address/0x7bfc…117B` on the sepolia-mode preview (and `https://etherscan.io/address/<mainnet>` on a mainnet build, if one is checked).
- [ ] General: no console errors on `/`, `/#gallery`, `/#lookup`, `/#wallet` at 1280px and 390px.

### Needs a real wallet (Snax, on the Sepolia preview)
- **Item 5:** mint an eligible punk you own on Sepolia (claim one on the mock CryptoPunks first if needed). The button goes "Confirm in Wallet..." → "Minting..." → **the "Minted" badge**, with no enabled green "Minted!" button in between.
- **Item 6 (cancel):** start a mint, then use MetaMask's "Cancel" on the pending tx before it mines (tip: set a very low priority fee so it stays pending). Expect the "Transaction cancelled in your wallet. Not minted." note, no badge, and the button back to "Mint Remaster".
- **Item 6 (speed up):** start a mint and use "Speed up". Expect the "Minted" badge, and any "View tx" link points at the new hash.
- These can't be verified in Playwright without mocking the whole JSON-RPC transport (blocks with replacement txs), which is out of scope. The `mintOutcome` node tests cover the decision logic.
- **Item 3 with a real extension (nice to have):** in a fresh browser profile where MetaMask already authorized the site, clear site storage and click "Connect Wallet" before the chunk loads. No modal should appear, and you should be connected.

## Commit / ship notes

- One PR from a `task/review-lows` branch off `prototype/base-ear-shift`, targeting `prototype/base-ear-shift` (not `main`).
- Run the full `npm test` once before merging. There is no vitest in this package.

## Open questions for Snax

1. Item 1: is a manual "Proof unavailable · Retry" button enough, or do you also want one silent automatic retry before the button appears?
2. Item 2: is a small inline notice with Retry on Home/My Punks/Lookup the right visible state, rather than putting the full-page "Couldn't load punk data" error back for punks.png?
3. Item 6: are you OK doing the cancel and speed-up checks on Sepolia with MetaMask? They are the only way to see those paths for real.

## Decisions (Snax, 2026-12-11, relayed via orchestrator)
- Proof failure: Retry button only, no silent auto-retry.
- Sprite (punks.png) failure: small inline notice with Retry, not the full-page error.
