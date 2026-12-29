# Despesas

Offline shared expenses for one local owner, with a disposable public demo. The interface is in Brazilian Portuguese, uses BRL integer cents, and starts in `America/Sao_Paulo`.

[Português brasileiro](README.pt-BR.md) · [Verification evidence](docs/verification.md) · [Initial inventory](docs/inventory.md)

The workspace initially contained no source project, `Despesas_Design_Electron.zip`, or `despesas-ui/`. This implementation uses the supplied palette and interaction requirements. Comparison with the approved six-screen package remains pending until that package is available. No deployment or real bank connection is part of this delivery.

## Run from source

Use Node.js 24 LTS and npm 12. The development environment is Windows x64 with Node 24.22.2. A first dependency installation needs network access; the built app and demo run offline. On Windows PowerShell, use `npm.cmd` if the execution policy blocks `npm.ps1`; do not change the system policy.

```powershell
npm.cmd ci
npm.cmd run verify
npm.cmd run dev
```

On Linux, use the same commands with `npm` instead of `npm.cmd`. Electron needs a working graphical session and its distribution's Chromium system libraries. Linux builds and packaged execution were checked in Ubuntu 26.04.1 under WSL2/WSLg, using host Node 26.13.0 and npm 12.2.2. The Linux instructions below record the exact library/FUSE limits of that environment.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Build packaged resources and open the desktop app; no localhost server |
| `npm run build` | Build the standalone browser demo and Electron main/preload bundles |
| `npm run typecheck` | Check renderer, shared contracts, domain, infrastructure, tests and Electron TypeScript |
| `npm test` | Unit and integration tests with synthetic data |
| `npm run test:watch` | Watch tests during development |
| `npm run test:e2e` | Browser and desktop checks defined in `scripts/e2e.mjs` |
| `npm run test:packaged` | Verify a packaged binary with isolated synthetic profiles; pass its path after `--` for Linux |
| `npm run test:bank-config` | Verify four comma-separated item IDs, startup precedence and preference fallback in Electron without banking credentials |
| `npm run test:config` | Verify file-based startup mode, `.env`/legacy precedence and isolated profiles; pass a packaged executable after `--` to check it |
| `npm run test:accounts` | Verify discovered-account selection, partial discoveries and import messages with an offline synthetic personal UI |
| `npm run test:sources` | Verify period confirmation, checking/card separation, account and bill links, unequal responsibility and currency-safe source views |
| `npm run test:ui` | Exercise bank review, edits, dialogs, statements, themes and narrow layouts |
| `npm run test:installer` | Verify the Windows installer through a guarded temporary installation, synthetic-profile launch and uninstall |
| `npm run package:dir` | Produce an unpacked desktop application |
| `npm run package:win` | Build the Windows x64 assisted NSIS installer at `release/Despesas-Setup-1.0.0-Windows-x64.exe` |
| `npm run package:linux` | Produce a Linux x64 AppImage; tested in Ubuntu/WSLg |
| `npm run audit:artifacts` | Inspect distributable artifacts for excluded private files |
| `npm run verify` | Typecheck, tests and build |

The development launcher clears inherited `ELECTRON_RUN_AS_NODE` before starting Electron. This matters in development environments that use Electron as a Node host; leaving that variable set would bypass the desktop runtime.

`package-lock.json` pins the resolved dependency graph. Key versions are Electron 38.4.0, Vue 3.5.22, TypeScript 5.9.3, Vite 7.1.12, Tailwind 4.1.16, SQL.js 1.13.0 and electron-builder 26.0.12. Electron's embedded Node is separate from the host Node; the packaged smoke-test output in the verification record is the compatibility evidence.

This repository includes npm 12 installation policy configuration. `.npmrc` sets `allow-git=all` because electron-builder's rebuild tooling resolves the official `electron/node-gyp` Git dependency at the exact commit pinned by the lockfile. `package.json` explicitly allows installation scripts for the pinned Electron, esbuild and electron-winstaller versions. Keep these files together with the lockfile when reproducing the installation. They are project-local settings; no global npm policy or PowerShell execution policy change is required.

SQL.js runs actual SQLite compiled to JavaScript (the `sql-asm.js` distribution; `SELECT sqlite_version()` returned 3.49.1). It has no native Node ABI binding to rebuild. The same engine, migrations and queries run in Electron and the self-contained browser demo. This deliberate choice favors simple offline distribution over large-database performance.

Windows packaging sets `signAndEditExecutable: false` and applies icon/version metadata in the local `afterPack` hook through the `rcedit` binary supplied by the pinned electron-winstaller dependency. This avoids the host's unavailable symbolic-link creation during the default metadata-tool extraction. The resulting application is unsigned; no signing certificate or signing credentials are included. `assets/` contains the editable local icon source and its generated desktop formats.

To build the Windows installer, run:

```powershell
npm.cmd run package:win
```

Open `release/Despesas-Setup-1.0.0-Windows-x64.exe` and follow the Brazilian Portuguese installation wizard. It installs for the current user by default, normally below `%LOCALAPPDATA%/Programs/Despesas`, and lets you choose the installation folder. Installation creates Desktop and Start menu shortcuts and a Windows Apps uninstall entry. Remove the installed app through **Settings > Apps > Installed apps > Despesas > Uninstall** or its generated uninstaller. Standard uninstallation preserves the personal profile under `%APPDATA%/Despesas`, including the database and private `.env`/legacy `config.env`; keep the backup procedure below when updating or reinstalling.

The installer contains the application resources and Electron runtime. The source checkout's `.env` is development configuration and contains private credentials, so it is not included in Setup. Personal configuration belongs in the persistent user profile, preferably `%APPDATA%/Despesas/.env` on Windows; an existing `%APPDATA%/Despesas/config.env` remains supported. The installed app does not search the source checkout or the working directory used by a shortcut. See the selection order below. The first NSIS setup passed a real temporary install/uninstall cycle and all seven runtime groups using synthetic profiles; [verification.md](docs/verification.md) distinguishes that earlier installer record from the later configuration correction.

The Linux artifact is `release/Despesas-1.0.0-Linux-x86_64.AppImage`. It passed the packaged flows with Chromium sandboxing enabled in WSLg, using AppImage's extraction mode:

```sh
chmod +x release/Despesas-1.0.0-Linux-x86_64.AppImage
APPIMAGE_EXTRACT_AND_RUN=1 ./release/Despesas-1.0.0-Linux-x86_64.AppImage
# Automated packaged verification from the source checkout:
APPIMAGE_EXTRACT_AND_RUN=1 npm run test:packaged -- release/Despesas-1.0.0-Linux-x86_64.AppImage
```

Direct FUSE mounting was unavailable because `libfuse.so.2` was missing; extraction mode avoids that launcher dependency and retains the application sandbox. This minimal Ubuntu image also lacked NSPR, NSS and ALSA libraries. Verification downloaded `libnspr4`, `libnss3` and `libasound2t64` packages with `apt download`, extracted them under the temporary build directory with `dpkg-deb -x`, and pointed `LD_LIBRARY_PATH` at the extracted `usr/lib/x86_64-linux-gnu`. It made no global package installation or OS/security change. A normal Linux installation needs those shared-library prerequisites; their verified versions and the remaining FUSE limitation are in `test-results/linux-verification.json`.

## Select the environment

The main process selects one configuration file before interpreting `APP_ENV`. At this stage it extracts only `APP_ENV`; banking credentials are interpreted and passed to the banking client only in `personal`. An unknown `APP_ENV` stops startup with a clear diagnostic before personal storage is opened. Without an `APP_ENV` in the selected file or process environment, the default remains `demo`. Neither URL parameters, renderer code nor IPC can switch the app to `personal`.

Windows PowerShell:

```powershell
$env:APP_ENV = 'personal'
npm.cmd run dev
```

Linux:

```sh
APP_ENV=personal npm run dev
```

For development, copy `.env.example` to a private `.env` in the working directory and set `APP_ENV=personal`. For an installed Windows app, close its windows, put the personal configuration in `%APPDATA%/Despesas/.env`, including `APP_ENV=personal`, and reopen it through the installed shortcut. You can keep an existing `config.env` in that profile if there is no higher-priority `.env`.

For a real launch, a nonblank `DESPESAS_CONFIG_FILE` takes precedence over automatic file discovery, in development or after installation. It must name an absolute path to an existing file. An invalid explicit path stops startup; a blank value uses the normal discovery rules. Otherwise an installed app chooses the first existing file in this order:

1. `<userData>/.env` — normally `%APPDATA%/Despesas/.env` on Windows.
2. `<userData>/config.env` — the compatible legacy location.
3. `.env` in the folder containing the installed `Despesas.exe`.

Only that file is used; contents from other candidate files are not merged. Process environment variables override values in the selected file, including `APP_ENV`. Development without an explicit path uses the working directory's `.env`. An installed app never searches an arbitrary working directory or discovers the project checkout automatically. With no configuration file and no process `APP_ENV`, it opens the demo.

Keep the profile's `.env` as the persistent location. The executable-adjacent fallback is inside the installation folder and can be removed during uninstall; private files must never be committed or embedded in Setup. Restart the main application process after changing the file or process environment.

| Behavior | `personal` | `demo` |
| --- | --- | --- |
| Initial state | One profile and the owner “Você”, created atomically | Reproducible fictional examples |
| Clock | Current day in the saved timezone | Controlled demo date |
| Database | `<userData>/personal/finance.sqlite` | Separate in-memory SQLite database per window/document or browser tab |
| Reload / close | Confirmed records survive | Changes disappear and fixtures return |
| Banking | Optional owner-requested read-only Pluggy import | Separate fictional adapter; no banking credentials or client |

The browser artifact is always the demo. Open `dist/Despesas.html` directly with a browser, including without network access. It embeds the application, SQLite, fonts and icons. Each tab has its own memory; there is no localStorage, IndexedDB or personal-profile transport. Distribute `THIRD_PARTY_NOTICES.md` with the HTML.

Electron demo processes use a separate `<userData>/demo-runtime` lock directory and a nonpersistent Chromium session partition. Opening a demo therefore cannot focus or communicate with an existing personal-profile process through the single-instance lock, and Chromium session storage is separate. Each demo window/document still owns its own SQLite database; the Chromium partition does not identify the financial session.

In **Preferências > Aparência e região**, **Escuro** uses black and neutral grays with black primary buttons and readable light text. The desktop window uses an app-styled titlebar with a draggable area and minimize, maximize/restore and close controls. It follows the theme and remains usable with modal forms open; there is no horizontal **Despesas / Exibir** menu. **Acompanhar o sistema** uses the operating system theme. Personal profiles restore their saved theme after restarting. Keyboard shortcuts remain available: `Ctrl+R` reloads, `Ctrl+Shift+R` forces a reload, `Ctrl++`, `Ctrl+-` and `Ctrl+0` adjust zoom and `F11` toggles fullscreen. In demo mode, `Ctrl+Shift+N` opens another window.

## Personal data and backups

Electron's `app.getPath('userData')` determines the profile root, normally `%APPDATA%/Despesas` on Windows and `$XDG_CONFIG_HOME/Despesas` (or `~/.config/Despesas`) on Linux. The application database is the `personal/finance.sqlite` file below that root. Use the actual installed app's user-data path if the operating system overrides the base location.

The SQLite database is not encrypted. It stores financial descriptions, aliases, original parser phrases, audit entries and imported bank movements. OS credential protection applies only to an explicitly remembered banking secret, not to the database.

One main process owns the personal profile. Writes are short SQLite transactions with foreign keys enabled; completed snapshots are written to a temporary file and atomically replace the profile database. SQL.js does not use a live on-disk WAL in this implementation. Do not open the profile with a second writer or replace the file while the app is running.

For a consistent backup, close all Despesas windows and wait for the process to exit, then copy `personal/finance.sqlite` to private backup storage. Before reinstalling, upgrading or migrating to another computer, preserve this backup and the private configuration separately. To restore, close the app, retain the current file as a fallback, copy the backup to the same database path, and reopen. Schema migrations run in order and keep their history; a database from a newer unsupported schema is rejected. Tests use synthetic upgrade databases. Never distribute a live personal database, temporary database copies, exports or logs.

The current schema is version 4: version 1 creates the profile/financial/audit tables, version 2 adds banking and local import settings, version 3 preserves the provider's original `source_type`, and version 4 adds account subtypes, local responsibility/payment-account associations, card bills and expense account references. Existing imported expenses receive their account from the established movement link. The upgrade preserves transaction amounts/dates, stored shares, settlements, audit entries and existing links; it does not invent a person, payment account or bill for an old record. Take the consistent backup above before upgrading.

## Record and settle expenses

Create another person or a group first. The automatically created owner alone does not unlock expense entry; an empty group does, but a payer and at least one eligible responsible person still need to be selected before saving.

Start with a Portuguese phrase or choose **Preencher manualmente**. Local parsing produces an editable draft with evidence and field states. Complete phrases receive a compact review; incomplete phrases retain what was understood and focus the first required field. Category and note are optional. **Registrar despesa** saves exactly one expense, final shares, bank link when present and audit entry in one transaction.

Equal splitting distributes remaining cents by sorted stable person IDs; R$100 split three ways becomes R$33.34, R$33.33 and R$33.33. Individual splits must sum exactly to the total. Imported drafts open with **Valores individuais**: for a R$120 purchase, Ana can be responsible for R$80 and Bruno for R$40. A single responsible person receives the full amount automatically, and **Dividir igualmente** remains available. A payer may pay for other people without bearing a share.

Pending amounts accumulate across months and net only within the same pair and group/direct context. Net zero can coexist with a payable to one person and a receivable from another. Settlements record payments made outside the app, cannot exceed the current pair/context debt, and never increase expenses. Expense edits or cancellations preserve settlement history and can create a refund due. Settlement corrections use cancellation plus a new record. Archive people/groups to preserve history; ending group membership only changes eligibility for new expenses.

## Local parser rules

The deterministic parser has no hosted model or network dependency. It recognizes common Portuguese number words, BRL decimals, informal currency words, full names and local aliases, explicit payer clauses, the owner, relative dates and complete calendar dates. A missing date is visibly suggested from the injected clock. Yearless dates are presented for review; incomplete or conflicting dates require a choice.

Names resolve only among eligible people in the current profile/context. Ambiguous roles, duplicate names, misspellings, change/discount uncertainty, malformed decimals and missing splits require business questions. A unit price is not added again to an explicit total. Multiple expenses or payers require one expense at a time. Hypothetical payments stay outside confirmed expenses. Refund/settlement phrases and unexplained Pix transfers require classification. Original text and parser version are retained when an interpreted draft is confirmed. This is a conservative grammar, not unrestricted natural-language understanding; always review the resulting fields.

## Configure Meu Pluggy

Banking is optional. Manual records, settlements and imported history work offline. The app reads only the owner's existing authorized bank connections and never initiates payments or transfers.

1. Connect each own bank in [Meu Pluggy](https://meu.pluggy.ai). In the [Pluggy Dashboard](https://dashboard.pluggy.ai), sign in with the same account and connect **MeuPluggy** to your application through its Demo screen. Each bank needs its own authorization. Personal use supports up to five connections under the provider's terms. See the [official personal-use guide](https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use).
2. Copy the application `clientId`, `clientSecret` and each authorized `itemId`. General `GET /v2/items` listing is unavailable for this personal workflow. Configure only identifiers you own.
3. Supply durable credentials only to the main process through local environment variables or private configuration:

```dotenv
APP_ENV=personal
PLUGGY_CLIENT_ID=YOUR_CLIENT_ID
PLUGGY_CLIENT_SECRET=YOUR_CLIENT_SECRET
PLUGGY_ITEM_IDS=YOUR_FIRST_ITEM_ID,YOUR_SECOND_ITEM_ID
PLUGGY_ACCOUNT_IDS=
PLUGGY_REMEMBER_SECRET=false
```

4. Run **Importar extrato**, choose **Data inicial** and **Data final**, then confirm **Importar período**. No banking request begins before this confirmation; cancelling makes no request. With no saved or selected accounts, this discovers accounts without importing transactions. Open **Preferências > Meu Pluggy**, check the accounts by name, save the selection and import the desired period again. Leave `PLUGGY_ACCOUNT_IDS` blank or absent to retain that choice across restarts. To discover accounts again, clear the account selection in preferences, save and import. Enter provider IDs (`externalId`) only when the advanced manual configuration is needed. If an account is missing, review the discovered list and remove example/outdated IDs from `PLUGGY_ACCOUNT_IDS`; the app reports the mismatch rather than silently dropping a selection. Replacing an item after reconnection preserves old movements and confirmed expenses; review links before converting new records.
5. The main process obtains a temporary API Key through `POST /auth`, reuses it in memory and renews it when needed. It sends `X-API-KEY` only to `https://api.pluggy.ai`, reads `/accounts?itemId=...`, then `/v2/transactions?accountId=...&dateFrom=...&dateTo=...`, following each complete `next` query at the same endpoint. Both selected calendar dates are inclusive. A Connect Token is for the provider's widget and is neither the application's client secret nor its read API Key. See [authentication](https://docs.pluggy.ai/pt/reference/authentication) and [cursor pagination](https://docs.pluggy.ai/pt/reference/transaction/transactions-list-by-cursor).

`PLUGGY_ITEM_IDS` accepts up to five distinct IDs separated by commas; spaces, empty entries and duplicates are removed. Every configured item is queried for accounts. Optional `PLUGGY_ACCOUNT_IDS` accepts the same comma-separated format and selects which accounts have their transactions imported. A blank or absent value uses the saved account selection; when no selection exists, the app discovers accounts. Do not fill it with an example placeholder. Prefer selecting discovered accounts by name in the interface. Restart the main application process after changing the configuration file.

At startup, nonempty configured item/account lists take precedence over saved preferences, so an old saved selection cannot hide new IDs from the file. For `PLUGGY_ITEM_IDS`, an absent variable restores saved items and an explicitly empty value clears the item selection. For optional `PLUGGY_ACCOUNT_IDS`, both blank and absent values preserve saved account choices. Clear accounts through preferences when you want discovery again. Changes saved in preferences apply immediately; a nonempty file/environment value takes precedence again on the next start. Omit the variables to manage persistent selections entirely through preferences; the optional account variable may also remain blank. File discovery follows **Select the environment** above, and process environment variables override the one selected file.

The app does not embed a connection widget. It reads data already available at Pluggy; personal items normally follow Meu Pluggy's approximately daily update. Import completion and the latest known source update are separate timestamps. Each imported page is reexecutable and upserted by provider identity; completion advances only after the selected import finishes. Repeating a failed import cannot erase manual changes or manufacture duplicate movements for the same identity.

Network errors, rate limits, rejected/expired credentials, temporary key expiry and disconnected/expired authorizations have separate diagnostics. Consent expiry is checked from item metadata even if an empty list still accompanies an `UPDATED` item. Renew authorization in the Dashboard and verify the resulting item IDs; a new item must not be assumed identical to the old one.

`PLUGGY_REMEMBER_SECRET=true` requests OS-protected storage through Electron `safeStorage`. It is used only when protection is available and Linux's backend is not `basic_text`. Otherwise the secret stays in the process session; no plaintext fallback is saved. `clientId` and `clientSecret` never travel over the renderer API. Do not include private configuration or protected-secret files in packages or screenshots.

An imported movement is only a source record until the owner chooses **Usar como despesa**, confirms the payer, people/context and split, and saves through the same expense service. Alternatively, link an existing expense or ignore it. Credits/refunds are not turned into expenses by taking an absolute value. Currency, sign, account type, nature and the provider's calendar date are preserved. Similar purchases with different external IDs remain separate for review. Relevant source changes to linked movements are flagged; confirmed expenses are not rewritten automatically.

## Accounts, people, cards and bills

**Extrato bancário** separates bank-account movements from credit-card purchases using the provider's account type/subtype. Source cards and filters let you inspect each account, person or card bill. Confirmed expenses retain their source account and have independent account/type filters; the shared group/direct context continues to control debts. Foreign-currency movements retain their source currency, and totals are separated by currency. The app does not add BRL and USD amounts or silently convert a foreign purchase into a BRL expense.

In **Preferências > Meu Pluggy > Pessoas, contas e cartões**, choose **Organizar conta** to associate an active local person as the suggested responsible person. This is a suggestion for a new expense draft. It neither changes the actual payer nor rewrites confirmed shares. The owner remains the initial payer suggestion for imported purchases and can edit it before confirming. Each purchase can be delegated to different people with different individual amounts; saving account settings alone does not confirm expenses or create people.

For a card, **Organizar conta** also chooses its default payment bank account. On a source bill, **Vincular conta** can override that default for that particular bill. These local links organize the intended payment account. They do not initiate a payment or prove that a bill has been paid. A card purchase remains attached to its source card; its bill's payment-account link does not move the purchase to the bank account.

Card bill headers are read through `/bills?accountId=...`, separately from transactions. `creditCardMetadata.billId`, when supplied by the provider, connects a purchase to its card's bill; local identities are scoped to the card account. This metadata is available only for supported connections, including Open Finance. Missing bill data is shown explicitly as **Sem fatura informada** rather than grouping purchases into an invented calendar-month bill. Bill headers can have a due date after the selected purchase period, so relevant future-due bills remain available for that period's purchases. The provider's bill endpoint does not accept the transaction date filters; bill headers are read separately and related locally.

An unsupported/forbidden bill product reported as HTTP 403 or 404 produces an explicit warning while allowing the selected transactions to import. Other authorization, network and server failures keep their diagnostics and completed pages. A bill header is not another expense, and a bill-payment movement is not offered for direct conversion as a shared expense: confirming the underlying purchases must not count their total twice. Bills use the source total/currency; they are not reconstructed from a partial set of imported purchases. See the [bill reference](https://docs.pluggy.ai/pt/reference/bill/bills-list) and [transaction metadata](https://docs.pluggy.ai/pt/docs/products/transactions).

Every import asks for a period, including account discovery. Changing the period never deletes earlier imported records, confirmed expenses or local review/association choices. Rows outside the confirmed interval are not imported; completion and the last completed interval are updated only after the required pages finish. The selected interval remains visible during review and after a failure; use the month selector to return to a single-month view. Initial demo fixtures are seeded internally with an explicit synthetic interval and do not prompt during startup.

The original provider debit/credit type is retained in `sourceType`. Clear refund, card-bill-payment and own-account-transfer metadata/descriptions are conservatively classified as `REFUND`, `INVOICE` or `TRANSFER`, which blocks direct conversion/linking as an expense. If such a movement actually represents a paid shared purchase, review it separately and use manual entry with the correct business meaning. Ordinary merchant Pix purchases are not blanket-classified as transfers. A source `DEBIT` alone does not prove a purchase: the owner must review every movement; uncertain descriptions and missing provider metadata cannot be resolved reliably by this small local classifier.

## Architecture and delivery limits

`src/domain` contains pure calculations/parser/calendar helpers. `src/shared` contains typed DTOs and runtime boundary validation. `src/application` coordinates business operations and transactions. `src/infrastructure` owns SQLite migrations and repositories. `src/bank` separates the fictional adapter from the personal HTTP client. `electron` owns profile files, application lifecycle, the sandboxed preload and restricted IPC. Renderer code collects forms and displays DTOs; no SQL, filesystem paths, arbitrary IPC channel or secret is exposed to it.

The Electron renderer uses context isolation and sandboxing with Node integration disabled. Main validates the invoking top-level document and every command payload. The main process derives demo-session identity from the document/window; the browser demo cannot ask for a personal environment.

Windows x64 delivery uses the assisted installer `release/Despesas-Setup-1.0.0-Windows-x64.exe`; `release/win-unpacked/Despesas.exe` is its packaged application payload. Linux delivery includes `release/Despesas-1.0.0-Linux-x86_64.AppImage`, verified under WSLg in extraction mode. The offline demo is `dist/Despesas.html`, also distributed with notices as `release/Despesas-1.0.0-Offline-demo.zip`. The current configuration correction passed typecheck/build and 206 unit/integration tests on Windows and Ubuntu/WSLg. Eight startup-configuration groups passed from Windows source, the rebuilt Windows packaged app and the actual Linux AppImage; the rebuilt Windows app also passed seven runtime groups. Automated checks use synthetic profiles. The authorized private local configuration repair is recorded separately. Earlier application/UI checks and the first NSIS setup's seven lifecycle groups plus seven installed-runtime groups remain in the verification history; installation over the owner's existing app was not repeated for this correction. Artifacts are unsigned.

See [verification.md](docs/verification.md) for executed commands, reports and precise limits. Banking tests replace only the transport with fictional responses; no real bank synchronization occurred. The original approved design and a real-account import by the owner remain separate acceptance steps. All artifacts are local; publishing, purchasing services and connecting real accounts require separate instructions.

Card support covers read-only source classification, provider bill headers and local responsibility/payment-account links. Credit-limit management, installment scheduling, automatic payment matching and payment initiation are outside this scope. People/account ownership links are chosen explicitly; no person is inferred from a card number, merchant or bank name. This feature's implementation and verification did not access private configuration, personal records or live banking; the earlier read-only protocol diagnosis is recorded separately.

The E2E harness can set `DESPESAS_TEST_USER_DATA` for either packaged or unpackaged Electron, only to a child profile below an OS-temporary `despesas-e2e-*` or `despesas-packaged-*` directory. Paths outside that restricted pattern are rejected. Test file discovery is restricted to that synthetic profile's `.env`, then legacy `config.env`; it ignores `DESPESAS_CONFIG_FILE`, the working directory and executable-adjacent files. The harness also removes inherited `PLUGGY_*` variables before launching. This is a synthetic verification facility, never a way to redirect the app to an arbitrary personal database.

## Transaction query diagnostics

The cursor endpoint `/v2/transactions` accepts `accountId`, `dateFrom` and `dateTo` for the confirmed initial interval and the complete returned `next` query on later requests. It does not accept `page` or `pageSize`; its page size is managed by Pluggy. The separate `/accounts` and `/bills` endpoints retain their documented page/pageSize pagination. HTTP failures show the operation, HTTP status and exact allowlisted provider code, without returning raw provider messages, identifiers or response bodies. References: [transactions](https://docs.pluggy.ai/pt/docs/products/transactions), [error codes](https://docs.pluggy.ai/pt/reference/error-codes).
