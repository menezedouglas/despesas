# Verification record

Date: 2026-12-02, user timezone America/Sao_Paulo. Automated tests, screenshots and package fixtures use fictional or synthetic data. The current account/card/bill/period feature was implemented and verified without reading or writing private configuration, the personal database or a live banking API. An earlier user-requested read-only live diagnosis is preserved below as a separate historical check; it did not write to the personal profile or create personal-data artifacts. Nothing was published.

## Executed commands and results

The Windows host used Node.js 24.22.2 and npm 12.2.2. Linux verification used Ubuntu 26.04.1 LTS under WSL2/WSLg, kernel 6.18.58.1-microsoft-standard-WSL2, host Node.js 26.13.0 and npm 12.2.2. Windows commands use `npm.cmd` because PowerShell blocks `npm.ps1`; Linux uses `npm`. Project-local npm 12 install policies and the lockfile are included in the source delivery.

| Command / check | Observed result |
| --- | --- |
| Initial workspace and attachments inventory | Empty workspace; only the specification attachment was supplied |
| `npm.cmd run verify` and Linux `npm run verify` | Passed TypeScript checks, all 192 unit/integration tests and the Vite/Electron build on both hosts; schema 4 |
| `npm.cmd run test:e2e` | Passed eleven desktop/browser acceptance groups, including typed period/account/bill IPC and same-document keyboard navigation |
| `npm.cmd run test:ui` | Passed eight UI acceptance groups; no renderer errors |
| `npm.cmd run test:accounts` | Passed seven synthetic account-picker/discovery/error-message groups; no network requests |
| `npm.cmd run test:sources` | Passed seven synthetic period/source/account/bill/unequal-split groups; no network requests |
| `npm.cmd run package:win` | Generated Windows x64 portable executable and unpacked packaged application |
| `npm.cmd run test:packaged` | Passed seven packaged-runtime groups against `release/win-unpacked/Despesas.exe` with `app.isPackaged === true` |
| `node scripts/bank-configuration-e2e.mjs release/win-unpacked/Despesas.exe` | Passed four configuration/restart groups on the regenerated Windows schema-4 payload |
| `npm.cmd run test:portable` | Launched the actual portable NSIS launcher; native window/form interaction verified, then window closed with exit code 0 |
| Linux `npm run package:linux` | Generated the final Linux x86_64 AppImage |
| Linux `APPIMAGE_EXTRACT_AND_RUN=1 node scripts/packaged-e2e.mjs release/Despesas-1.0.0-Linux-x86_64.AppImage` | Passed all seven groups on the actual AppImage, including sandbox, SQLite persistence, keyboard navigation and crash/reload recovery |
| Linux `APPIMAGE_EXTRACT_AND_RUN=1 node scripts/bank-configuration-e2e.mjs release/Despesas-1.0.0-Linux-x86_64.AppImage` | Passed four configuration/restart groups on the regenerated schema-4 AppImage |
| `npm.cmd run audit:artifacts` and Linux payload audit | Passed with zero findings on both packaged payloads; exact file counts are in `release/artifact-audit.json` and `release/artifact-audit-linux.json` |
| PowerShell `Get-AuthenticodeSignature` on portable executable | `NotSigned`, as expected; no signing certificate was supplied |

Both packaged runtimes reported Electron 38.4.0, embedded Node.js 22.20.0 and Chromium 140.0.7339.240. The SQL.js 1.13.0 JavaScript SQLite driver opened and wrote a database with a valid SQLite file header. A direct query returned SQLite 3.49.1. This driver has no native Node ABI dependency.

## Desktop and offline browser evidence

`test-results/e2e-results.json` records these checks:

1. Electron sandbox, context isolation, disabled renderer Node integration and the contextBridge API.
2. Typed IPC accepts the explicit import period and valid account-responsibility/bill-payment associations.
3. IPC rejects an unrecognized environment argument.
4. Keyboard skip links preserve the current demo document and its IPC access.
5. Two demo windows remain independent after creating people/expenses; reloading a window restores only its fixtures.
6. All six desktop pages captured, including the dark theme.
7. A personal offline expense and partial settlement survive a clean restart.
8. Two browser tabs opened from the standalone HTML remain independent; reload clears local edits.
9. A complete phrase proceeds through compact review and one expense confirmation in the offline HTML.
10. Offline simulated bank import follows explicit period confirmation.
11. Narrow layout, keyboard focus and no browser runtime errors.

`test-results/ui-review-results.json` records eight further UI groups:

1. A settlement-only September and bank-movement-only October remain reachable through the period selector.
2. An imported debit creates one confirmed expense and keeps its unique source identity after reimport.
3. Existing-expense linking, ignore/restore and refusal of automatic credit conversion.
4. Expense edits, logical cancellation and versioned history through the interface.
5. Escape/focus restoration, individual statement prior/final positions and a dedicated print layout.
6. An empty group gains members while the expense draft is preserved, then saves through the shared use case.
7. Incomplete interpretation focuses the first unresolved field and hides optional fields.
8. Dark theme and a 540px compact menu work offline without horizontal overflow or renderer errors.

The browser demo is a local file; its scripts, styles, Inter font, Lucide icons and SQLite engine are bundled. It never loads the real Pluggy client or uses persistent browser storage.

## Packaged Windows evidence

`test-results/packaged-results.json` records full flows on the actual unpacked packaged executable:

1. `app.isPackaged` is true; SQLite demo schema and fictional fixtures open successfully.
2. An unknown startup environment exits with a diagnostic before creating personal files.
3. The keyboard skip link retains the same document and IPC access.
4. A personal SQLite expense and settlement survive a clean process restart.
5. Forced renderer failure followed by reload restores the persisted personal service.
6. Demo and personal processes coexist without crossing their single-instance locks.
7. Expense cancellation retains the audit and existing settlement and exposes the amount that must be returned.

The delivered portable file is `release/Despesas-1.0.0-Windows-x64.exe`. It was launched as a real native application, its manual expense form was opened, Escape was exercised, and closing its title bar ended the launcher with exit code 0. The launch metadata is in `test-results/portable-launch.json`. That JSON records the launch; native computer-use observation and process exit provide the interaction/closure evidence.

Direct Playwright inspector attachment to the NSIS portable stub was unavailable. The full automated packaged flows therefore target `release/win-unpacked/Despesas.exe`, the packaged application payload generated with the portable launcher; the portable launcher itself has the separate native smoke check above. No signed installer was generated or tested.

## Packaged Linux evidence

Linux work ran in an isolated `/tmp/despesas-linux-*` source copy selected from an explicit whitelist, with npm's cache in that temporary tree. No `.env`, private database, credential or export was copied or read. The existing Windows sources/build/package were left intact while Linux was built. WSL's `/tmp` is transient across distribution shutdown, so one WSL shell stayed open through installation, build and runtime verification.

`npm ci --cache <temporary-build>/npm-cache --no-audit --no-fund`, `npm run verify` and `npm run package:linux` succeeded in Ubuntu. The current build passed all 192 tests, TypeScript checks and browser/Electron compilation. The output is `release/Despesas-1.0.0-Linux-x86_64.AppImage`. The regenerated schema-4 AppImage passed all seven packaged-runtime groups and four configuration/restart groups. The current summary is `test-results/linux-financial-sources-verification.json`; detailed packaged results are in `test-results/packaged-linux-results.json` and `test-results/bank-configuration-linux-results.json`. The earlier `test-results/linux-verification.json` records unchanged environment/library prerequisites; `test-results/linux-packaged-personal.png` is a synthetic-profile capture.

The minimal WSL image lacked these runtime libraries. They were obtained from Ubuntu's package repository with `apt download` and unpacked locally with `dpkg-deb -x`, without global installation:

| Temporary dependency | Verified package version |
| --- | --- |
| `libnspr4` | `2:4.38.2-1ubuntu1` |
| `libnss3` | `2:3.120-1ubuntu2.2` |
| `libasound2t64` | `1.2.15.3-1ubuntu1.2` |

`LD_LIBRARY_PATH` pointed at the extracted `usr/lib/x86_64-linux-gnu`. WSLg supplied `DISPLAY=:0` and `WAYLAND_DISPLAY=wayland-0`; unprivileged user namespaces were available. The Electron renderer sandbox remained enabled throughout. No `--no-sandbox` option, global package installation or OS/security-setting change was used.

The default AppImage launch reported `dlopen(): error loading libfuse.so.2`. The verified invocation uses `APPIMAGE_EXTRACT_AND_RUN=1` to run the actual AppImage without FUSE mounting. This preserves application sandboxing. Normal FUSE mounting and a separate physical/native Linux installation were not verified. A standard Linux host needs the Electron shared-library prerequisites; the AppImage does not bundle NSPR, NSS or ALSA from the temporary verification directory.

The Linux `app.asar` was scanned with the artifact scanner's `--archive` option in a minimal audit root, avoiding legitimate platform-runtime symlinks outside the app payload. `release/artifact-audit-linux.json` reports zero findings and the exact inspected-file count. Only the final AppImage, its audit and synthetic reports/capture were copied back to the Windows delivery directories; temporary Linux library packages and personal test databases were not included.

## Banking and integrity evidence

The current 192-test suite covers the real Pluggy client with its HTTP transport replaced, startup/DTO boundaries, document navigation, the pure domain/parser and real SQLite services. Banking cases include credential reuse, one retry after API Key expiry, distinct network/rate-limit/credential errors, account discovery before selection, configured-item-only reading, cursor query handling, refusal of foreign-account/external-origin cursors, second-page failure/replay, stable identities, signed credit-card purchases/refunds, provider calendar days, conservative transfer/invoice/refund classification and expired consent even with an `UPDATED` item. Current tests additionally enforce explicit period boundaries and safe bill-product handling without reverting the transaction-query protocol correction.

SQLite tests use real databases, including temporary personal files, synthetic schema upgrades, atomic rollback, idempotent confirmations, settlement limits and audit/history preservation. Schema 3 backfills the provider type from version-2 `nature`; schema 4 backfills an imported expense's source account from its existing movement link and adds local account/card/bill associations. The upgrade preserves values, dates, stored shares, settlements, audit and idempotency history, and creates no guessed bill/person/payment-account mapping. Financial fixtures, parser clock and participants are fixed where determinism is required.

The demo bank adapter is a separate module. Real-account synchronization remains for the owner in their own personal installation with their own authorized connections. These checks demonstrate the implementation against fictional transport responses, not a successful import from a real bank.

## Isolation and artifact inspection

The verification launchers remove inherited `PLUGGY_*` variables and `ELECTRON_RUN_AS_NODE` and create synthetic temporary profiles. `DESPESAS_TEST_USER_DATA` is accepted by packaged and unpackaged Electron only for a child profile below an OS-temporary `despesas-e2e-*` or `despesas-packaged-*` directory. Test configuration comes from that profile's `config.env`.

Demo mode uses a separate `demo-runtime` single-instance lock root and a nonpersistent Chromium partition. Each financial demo session remains per window/document. A demo launch cannot raise an already running personal process through the process lock. Personal file access, credential-vault access and real banking-client initialization remain in the personal main-process startup path.

`release/artifact-audit.json` reports the artifact scan. The scanner traverses actual `app.asar` file entries, permits legitimate bundled dependencies/licenses/fictional fixtures, and checks for private configuration, database filenames and headers, protected-secret files, logs/exports, private-key material, recognizable client-secret patterns and a synthetic private sentinel. HTML checks reject external runtime assets, persistent browser storage references and the personal banking API client. This inspection found no credentials or personal SQLite files in the delivered application assets. The portable executable is inspected through its generated unpacked `app.asar` payload, rather than by attempting to treat the compressed launcher as a plain archive.

Windows icon/product/version metadata is applied by `scripts/customize-windows.cjs` using the pinned electron-winstaller `rcedit` tool. The default sign/edit extraction route is disabled because symbolic-link creation is unavailable on the build host. Icon sources in `assets/` contain no private data. The Windows binaries are unsigned.

## Artifacts and platform limits

| Platform / artifact | Delivery and observed scope |
| --- | --- |
| Windows x64 portable | `release/Despesas-1.0.0-Windows-x64.exe`; built and native launch/form/close smoke verified |
| Windows x64 unpacked | `release/win-unpacked/Despesas.exe`; full packaged persistence, recovery and isolation checks passed |
| Offline browser | `dist/Despesas.html`, with `dist/THIRD_PARTY_NOTICES.md`; also bundled as `release/Despesas-1.0.0-Offline-demo.zip`; two-tab offline flows passed in Chromium |
| Linux x86_64 | `release/Despesas-1.0.0-Linux-x86_64.AppImage`; built in Ubuntu/WSL2 and all seven final packaged groups passed through WSLg with `APPIMAGE_EXTRACT_AND_RUN=1` |
| Source | Editable Vue/TypeScript/CSS, Electron, SQLite migrations, fixtures, tests, scripts, lockfile and bilingual READMEs |
| Reports and captures | `test-results/*.json`, `test-results/*.png`, `release/artifact-audit.json`, `release/artifact-audit-linux.json` |

The approved original ZIP/source and receipt illustration were not supplied, so comparison against the original six-screen package remains pending. The documented palette and requested layout were used, with desktop/narrow/dark/print captures of the delivered implementation. Real-account Pluggy synchronization, code signing, normal FUSE mounting, a separate physical/native Linux installation and public portfolio deployment were not performed. Publishing, purchasing services and connecting real accounts remain outside this local delivery.

## Final native observation

The final Windows payload passed all seven packaged checks. A final portable launch was recorded in test-results/portable-launch.json; the user stopped Computer Use with the physical Escape key during this last visual inspection, so no further UI actions were performed. The earlier native form/Escape/clean-close smoke remains recorded above. SHA-256 checksums of both desktop artifacts, the offline ZIP and HTML are in release/SHA256SUMS.txt.

## Earlier multiple-item configuration update

The configuration inspected during that earlier update contained four distinct item IDs (only counts and identifier validity were inspected). Comma-separated lists are trimmed and deduplicated. Explicit startup lists override stale saved preferences; absent variables restore saved selections, while current-session preferences remain editable. That update did not change the private `.env` or include it in test data/artifacts.

Windows and Linux verify runs passed all 155 tests, types and build. Four new Electron restart scenarios passed from source, the Windows packaged executable and the actual Linux AppImage: all four synthetic item IDs appear despite stale preferences; session edits take effect; explicit file configuration is reapplied at restart; removing the variable restores saved preferences. Tests of the real bank client replace only HTTP transport and confirm discovery across four items with transactions limited to selected accounts. No real banking request was performed.

Commands: npm.cmd run test:bank-config; node scripts/bank-configuration-e2e.mjs release/win-unpacked/Despesas.exe; on Linux, APPIMAGE_EXTRACT_AND_RUN=1 node scripts/bank-configuration-e2e.mjs release/Despesas-1.0.0-Linux-x86_64.AppImage. Current reports: test-results/bank-configuration-results.json, test-results/bank-configuration-linux-results.json and test-results/linux-bank-configuration-verification.json. Both desktop packages and the offline ZIP were regenerated; this targeted configuration run supplements the earlier broad acceptance record above.

## Earlier discovered-account selection update

The reported selected-account error was traced to an example value in the optional PLUGGY_ACCOUNT_IDS field. Only that placeholder was cleared in the local private .env; credentials and configured item IDs were preserved, and no real bank request was performed. Distributed examples now leave optional account IDs blank. Blank or absent account configuration uses saved preferences, preserving checkbox choices across restarts; a nonempty explicit account list still overrides saved choices.

Preferences now lists accounts by name/type/currency for currently configured items, with explicit checkboxes and no automatic selection. Unknown selected IDs are retained with review guidance and an explicit removal action. The bank screen always exposes account selection. Account-only discovery shows the actual selection-required message, and a failed import refreshes preserved partial discoveries without showing a success notice. The missing-account diagnostic remains an error and now explains how to review the selection.

Those Windows and Linux verify runs passed 155 unit/integration tests, typecheck and build. Seven synthetic offline account-selection groups passed via npm.cmd run test:accounts; the eight previous UI groups passed via npm.cmd run test:ui. The source Electron, packaged Windows binary and actual Linux AppImage passed the updated four-restart configuration test, including persistence with blank optional account IDs. Evidence: test-results/account-selection-e2e-results.json and the bank-configuration results. Both desktop artifacts and the offline ZIP were regenerated and audited. No account was selected or bank statement imported on behalf of the owner during verification.

## Earlier cursor-query protocol correction and live diagnosis

The generic remote error was traced to pageSize=500 on the initial /v2/transactions request. Official documentation lists no page/pageSize for that endpoint and records strict unknown-query rejection as HTTP 400 INVALID_PARAMETERS. A minimal user-requested read-only comparison confirmed authentication HTTP 200, the former query HTTP 400 INVALID_PARAMETERS, and the corrected accountId-only query HTTP 200. The successful comparison response body was cancelled because its contents were unnecessary.

A subsequent read-only diagnostic used the corrected real client with the existing authorized selections, following all returned cursors and validating the DTOs. It completed successfully with HTTP 200 throughout. No repository writes, completion-marker updates, transaction records, account identifiers, credentials, raw response bodies or personal-data artifacts were produced. These live protocol checks are distinct from the automated synthetic tests and do not constitute a saved statement import into the owner profile.

At that correction, the initial transaction query contained only `accountId`; the current period feature adds the confirmed `dateFrom` and `dateTo` filters. Returned `next` queries remain verbatim and constrained to the same endpoint/account. The separate accounts-list pagination is unchanged. A strict synthetic transport regression reproduced the rejected old request before the fix; additional tests verified safe HTTP 400 diagnostics, redaction and refusal of pageSize in cursors. That Windows/Linux verification run passed 155 tests, types and build. Sources: [transaction reference](https://docs.pluggy.ai/pt/reference/transaction/transactions-list-by-cursor), [error reference](https://docs.pluggy.ai/pt/reference/error-codes).

## Current period, financial-source and invoice feature

This feature was implemented and verified with synthetic accounts, people, transactions, bills and temporary SQLite profiles only. No private `.env`, personal database, live API response or actual account assignment was accessed or changed during this work. The historical read-only diagnosis above is not a current-feature test or a saved bank import.

`importStatement({dateFrom,dateTo})` now requires a strict, inclusive calendar interval at the service/IPC boundary. The UI asks before every query; cancellation makes no API call. Periods pass to the cursor endpoint through supported `dateFrom`/`dateTo` parameters, while source rows outside that interval are filtered locally too. Last-completed interval/import markers advance only after required pages finish. Earlier months and local review/source links survive a later import or interrupted page. Demo startup seeds its fictional records internally with an explicit synthetic interval.

The source type/subtype separates checking/bank-account movements from credit-card purchases. Expenses keep their source account, with filters independent from shared group context. Account totals stay separated by currency. **Organizar conta** saves an explicitly chosen default responsible person and, for a card, its default payment bank account. Responsibility is only a suggestion for a draft; the actual payer stays editable and is not replaced by that person. Imported drafts expose **Valores individuais**, including the tested R$120 split of Ana R$80 and Bruno R$40; a single participant receives the full total.

Provider bill headers remain separate from expenses. Scoped `creditCardMetadata.billId` links purchases to bills when supplied; absent source metadata remains explicitly unassigned rather than becoming a fabricated monthly bill. Header due dates can fall after the purchase period, so relevant future-due bills remain visible. Each bill can override the card's default payment account. Bills and bill-payment movements do not add another shared expense or initiate payments. Optional bill HTTP 403/404 failures produce a warning while preserving transaction import; other failures retain their diagnostics/pages. No automatic person inference or payment reconciliation is performed.

The new service/migration coverage includes 17 real-SQLite acceptance cases in `tests/account-billing-service.test.ts`, `tests/import-period-service.test.ts` and `tests/bank-schema-upgrade.test.ts`. They verify mapping and audit atomicity, strict new DTOs, active people/valid bank targets, reimport preservation, explicit bill overrides, source-account derivation/conflict rejection, unequal shares, unchanged payer, interval boundaries, interrupted completion markers and schema-3-to-4 backfill/reopen with foreign keys and retained history.

`npm.cmd run test:sources` passed all seven groups in `test-results/financial-sources-e2e-results.json`:

1. Custom inclusive dates are confirmed before import; cancellation makes no query.
2. Checking/card separation and relevant future-due bills do not count another expense.
3. Account responsibility and default card-payment links save explicitly without importing or confirming expenses.
4. An imported card purchase retains its source/payer and confirms an unequal 80/40 split.
5. Confirmed expenses retain account and can be filtered by type and account.
6. A bill can override its payment account; source records without a bill remain explicit and never create a duplicate expense.
7. Bill-only months stay reachable; narrow source/bill views work offline without overflow or runtime errors.

The account-picker regression (`npm.cmd run test:accounts`, seven groups), previous UI review (`npm.cmd run test:ui`, eight groups) and desktop/browser E2E (`npm.cmd run test:e2e`, eleven groups) passed. The desktop E2E includes actual typed preload/main-process period, account-responsibility and bill-payment commands. Windows and Ubuntu verify runs passed all 192 tests, types and build. The regenerated Windows payload and actual Linux AppImage each passed the seven packaged-runtime and four configuration/restart groups. Linux current context/results are in `test-results/linux-financial-sources-verification.json`; Windows reports are `test-results/packaged-results.json` and `test-results/bank-configuration-results.json`.

Commands used for the feature verification:

```powershell
npm.cmd run verify
npm.cmd run test:sources
npm.cmd run test:accounts
npm.cmd run test:ui
npm.cmd run test:e2e
npm.cmd run package:win
npm.cmd run test:packaged
node scripts/bank-configuration-e2e.mjs release/win-unpacked/Despesas.exe
```

```sh
npm run verify
npm run package:linux
APPIMAGE_EXTRACT_AND_RUN=1 node scripts/packaged-e2e.mjs release/Despesas-1.0.0-Linux-x86_64.AppImage
APPIMAGE_EXTRACT_AND_RUN=1 node scripts/bank-configuration-e2e.mjs release/Despesas-1.0.0-Linux-x86_64.AppImage
```

Linux still requires the shared libraries and extraction-mode setup recorded above; FUSE mounting, another physical Linux host and Windows code signing remain unverified/unavailable. Original visual-reference comparison remains pending because the design package was not supplied. Read-only bill headers and local assignment are included; credit-limit management, installment scheduling, automatic payment matching and payment initiation remain outside scope. Artifact audit counts and final hashes are recorded in their generated release reports.
