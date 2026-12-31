# Comps Studio

An independent Pokémon collection tracker for the web and iPhone. The implementation is new. The original handoff supplied product context, the public data URLs and the CSV field definitions. This version does not read the old Supabase account, write to the old deployment or require private keys.

[Live desktop preview](docs/previews/live.png) · [Mobile web preview](docs/previews/mobile-web.png) · [Card details](docs/previews/detail-web.png) · [Native iPhone](docs/previews/iPhone.png) · [Dark appearance](docs/previews/iPhone-dark.png)

## Live deployment

[Open the public price guide](https://nicdeleon00.github.io/comps-studio/) · [Market status](https://nicdeleon00.github.io/comps-studio/feed/status.json) · [Builds](https://github.com/nicdeleon00/comps-studio/actions)

Open a card and choose **Inspect**. Drag to tilt and use the zoom control to check details. The viewer respects reduced motion. On the web, choose **Collection → Binder** to flip through [nine-pocket pages](docs/previews/binder.png) with a swipe, the arrow keys or the page buttons. Select a card for its details or the price to edit your entry.

[Publish market](.github/workflows/market.yml) runs on GitHub at 19:17 UTC daily and after changes to the site or publisher. The scheduler can start late. It requests current prices directly from Open TCG, records a daily observation per priced printing, rebuilds the movers and verifies coverage before publication. Missing quotes retain previous values. Studio reads the previous public market baseline from GitHub Pages. The original site supplied the one-time historical baseline only.

GitHub Pages hosts the website and all market feeds. Supabase runs stock automation and persists account data. The iPhone and browser share the same account API and inventory function. [Market health](.github/workflows/health.yml) checks the published release, movers and product feeds. The GitHub inventory monitor checks stock separately. No publisher secret or other web host is required.

## Collection history

A remote job and visits to holdings record a private daily UTC snapshot of raw, graded and sealed values. Graded holdings use saved values. Snapshots include changes to the inventory and exclude unpriced copies. Guests save on-device, members sync across devices. The trend appears after two observation dates. The price history for each individual product is separate. PSA charts use weeks in which both grades have supported medians, plus dated subsequent checks.

## Collector lab

[Open packs](https://nicdeleon00.github.io/comps-studio/lab/?id=packs) ranks modeled products by gross return, pack price or value per pack. Choose a set to compare formats. The planner minimizes expected spend for zero to 144 packs in mixed formats plus remaining singles. At per-pack probability p, the chance of filling a particular slot in n packs is 1 − (1 − p)ⁿ. Already owned entries and duplicate pulls get no completion credit. Resale comparisons include 124 sets. Of these, 103 have partial models that include only identified slots. Japanese 151 uses 20 packs per box and counts only the Special Art Rare slot. The other 28 modeled Japanese expansions use 30 packs per box and count only the Art Rare slot. Standard ten-card estimates cover five commons and three uncommons. Unknown odds use only singles. TCGplayer Mass Entry uses exact product IDs in groups of 120. Confirm condition, printing and availability before adding them to your cart. Price gaps and excluded rarities are surfaced. This estimates average spend and does not guarantee a particular opening.

[Grade cards](https://nicdeleon00.github.io/comps-studio/lab/?id=grade) uses the current raw card quote. [Prices by PokeInvest](https://www.pokeinvest.io) supply dated PSA 9 and 10 medians (at least three sales each) and PSA gem counts for exact product matches. The 19:17 UTC market workflow rotates up to 220 current-price lookups and 65 weekly-history lookups per day, prioritizing valuable cards, adding coverage and revisiting older quotes. Individual cards can be much older than the daily update. Failed lookups retain the last confirmed observation. The health check alerts after 72 hours without a successful addition or refresh. Users can replace any assumption with comparable sales. The calculator compares after-fee proceeds for the three outcomes against selling raw, including grading and shipping. Population statistics are subject to submission bias.

In Collection, select the card above the chart to search within your current holdings by name, set, collector number, finish, condition or binder. Up to eight results appear at once. Arrow keys and Enter select a result. Escape cancels.

[Prices by PokeInvest](https://www.pokeinvest.io) continue to supply full pairs. [CARDZ Market Cap](https://price.cardz.game/data) supplies additional PSA 10 reference prices and counts, plus daily history on demand. [Pokémon Intel (pokemonintel.ai)](https://pokemonintel.ai/data/) provides the English set benchmarks. Both reference datasets are adapted under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) by matching catalog identities, rounding and filtering. CARDZ coverage uses the first ten pages of the ranked Pokémon index, up to 500 entries per page each day. A set benchmark stays separate from a card's gem rate and never fills the calculator. A reference price and an observed median may differ. Each carries its own date.

The signed-in grade check resolves a catalog ID through the current Pages feed and requests a matched pair and history if supported. It sends no account or collection data to the pricing service. The server checks the bearer token with Supabase Auth, uses a service-only reservation and caps fresh requests at 20 per account and 135 total each UTC day. Cached checks do not cost another request. The rollout uses [the restricted cache](accounts/grade-check.sql) and the grade-check function with [its entry point](hosting/grade-check.js) and [shared validation](hosting/prices.js). A new project needs these deployed separately from GitHub Pages.

Pulls use [TCG Rate](https://tcgrate.com/pokemon/pull-rates/) and [Pokémon Center pack composition](https://support.pokemoncenter.com/hc/en-us/articles/360028979571). Format-level retail figures are reference scenarios. [151 product details](https://www.pokebeach.com/2023/09/scarlet-violet-151-complete-set-guide-card-images-products-demigod-packs-store-giveaways-and-more) include release prices. Most products also support actual market prices. Promotions, shipping, reverse slots and resale of duplicates are excluded from completion estimates.

## Open it on Windows

Open **Comps.html** in Edge or Chrome. The standalone file includes the app, fonts, catalog, a selection of product art, and featured price histories. The **dist** directory is a second build for a normal static web server. Both are included in the release ZIP.

1. Press **Ctrl K** to find a card. Try **Charizard 199/165** or **Umbreon 215**. Filter for English, Japanese or sealed products.
2. Open a product, select its printing, then choose **Add to collection**. Use the same binder name to group entries. Each copy of a graded card can have a manual value.
3. Star an item and enter a target to track it under the bell. Alerts are evaluated on the device when the catalog changes. DG alerts are configured separately.
4. Select a holding in **Collection** to change it or record a sale. Enter a total sale price and total costs. The 13% fee button is an editable estimate. **Sales** lets you undo an entry. A reversal returns the copies as a separate lot to preserve intervening edits.
5. Use **Trade** to compare two sides including cash. Copy a proposal to share it yourself. No message is sent or inventory transferred.

Browser storage belongs to the browser profile and page location. Moving the HTML file, clearing browser data, or switching to the hosted version can result in a different local library. Use **Settings → Back up** before changing locations.

## Bring over a collection

The **web app** accepts the Comps collection CSV described in the handoff. Open **Settings → Choose collection CSV**. The preview checks product IDs, exact set/name/number matches, printings, quantities and costs. Review skipped rows and verify the matches before pressing Import. Existing product, printing, condition and grade combinations are skipped by default. Prices from a CSV are ignored. Source notes and manual raw-card overrides stay in the original CSV. Keep the original export. This importer also reads the new collection CSV and rejects sales spreadsheets.

**Settings → Back up** on the web creates a Comps Studio JSON file. On iPhone choose **Discover → Settings → Restore from file**. The same process works in reverse. A restore replaces the destination library after confirmation. Back up the destination first. These files contain private cost and sale information. The JSON format is specific to Studio and is separate from the old app's internal backup.

## Accounts and friends

[Create an account](https://nicdeleon00.github.io/comps-studio/?join=1) or use Sign in on the website. On iPhone open Settings and choose Account & friends. Registration starts a session immediately during this trial. Use your own email address and save your password. Email ownership is unverified and password reset emails are unavailable. Verify a friend's code directly with them before sharing. A maximum of ten library memberships can be claimed.

Local and signed-in libraries are separate. Copying a local library is optional and offered on an empty account. Holdings, sales, watch targets, pins and appearance sync together. After switching devices allow a refresh cycle of about 30 seconds or refresh manually. On the web keep the tab open until pending changes sync. On iPhone the pending library is protected on disk and credentials use Keychain. For conflicting versions, export both before picking one. The selection replaces the other copy.

Use a friend code to request access. Approved friends can see all binders you explicitly share. This includes card details, finish, grade and binder name. Purchase costs and sales stay private. A proposal can include one copy from each of 1–20 shared holdings per side. Accepting it keeps the trade pending. After the physical handoff, both parties confirm and both libraries update together. Received copies go into Trades with no inherited purchase cost. The Trade desk displays all selections. Older clients cannot accept multi-card trades.

## Run the native app

The native target is **Comps Studio** (`com.comps.studio`, iPhone, iOS 17+). It uses SwiftUI, Swift Charts, AVFoundation and Apple Vision. No third-party Swift packages are required.

- **Mac**. Keep `ios/` and `public/` beside one another. Open [Comps.xcodeproj](ios/Comps.xcodeproj) in Xcode, select the Comps scheme and choose an iPhone simulator. For a real phone select your own signing team, set a unique bundle identifier if necessary, then run the target.
- **Windows with access to GitHub Actions**. The included [workflow](.github/workflows/verify.yml) runs on a remote Mac. Use **Actions → Build Comps → Run workflow**. Its iPhone job builds a simulator app, checks product lookup, OCR matching, money, sales and backup logic, captures a screenshot and packages a device IPA with an ad hoc signature and verifies that a copy can be re-signed. The IPA requires your own signing or sideloading process.
- **Local Mac command**. From the project root, run the following to compile for the simulator.

```sh
xcodebuild -project ios/Comps.xcodeproj -scheme Comps -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath Build CODE_SIGNING_ALLOWED=NO build
```

### Scanning

Open **Scan**. Tap the camera view to focus, or pick a photo. Choose **Single**, **2 × 2**, **3 × 3** or **3 × 4**. For binder photos, align the page upright and fill the frame evenly. The recognizer detects card corners, corrects perspective, compares against bundled artwork, and reads English text with Vision. Binder photos use fixed cells. Misaligned pages, reflective sleeves, unclear text and unnumbered cards can give incorrect or missing results. Set language and slab grades manually. The scanner does not authenticate a card.

**Auto** reads a single card repeatedly and suppresses an immediately repeated match. For identical copies, use separate manual captures. In **Review**, tap any result to replace it or swipe to remove. Review saves the first listed printing with your selected condition. Edit individual copies afterward for alternative finishes and grades. Only product IDs persist in the review tray. The app does not transmit camera images.

### What to check on a device

- Confirm camera permission, focus, zoom, choosing a photo, repeated captures and the four layouts. Try a duplicate and one intentionally unreadable pocket.
- Confirm switching away from Scan stops the camera, and that the tray survives a relaunch.
- Check chart scrubbing, Dynamic Type, VoiceOver, light and dark appearances, price refresh and offline startup.
- Restore a test web backup, edit a holding and export back to the browser.

## Sources and refresh

The bundled feed from **December 27, 2026 UTC** has 28,444 English cards, 28,297 Japanese cards and 2,115 sealed products. The catalog has 58,856 products, including unpriced entries. The bundle includes 69 images and 61 product histories. Additional art and history require a connection. The curated shelves are editorial selections. Movers use the actual first and last available points of the chosen calendar window. Earlier history can reflect a source change on December 18, 2026. Japanese price history accumulates from the first Studio observation. Graded library values are entered manually. Unknown prices are excluded from totals. Gain uses only copies with both cost and value.

- [Studio price data](https://nicdeleon00.github.io/comps-studio/feed/status.json) supplies both clients. Cached observations may be older when a quote is unavailable.
- [Open TCG API](https://openapi.tcgtracking.com/) is used for direct per-set price comparisons. English and Japanese categories are 3 and 85. The low ask is not a completed sale.
- Product images come from TCGplayer's image CDN. All marks and card images belong to their respective owners. See [artwork and generation notes](docs/Artwork.md).

## Rebuild and test

Use Node 24 from the project root.

```sh
npm ci
npm run dev
npm test
npm run portable
node node_modules/playwright-core/cli.js install chromium
node tests/browser.mjs
node tests/browser.mjs --portable
node tests/social.mjs
node tests/search-bench.mjs
node tests/live.mjs
```

**npm run refresh** runs a preview refresh in .work/market without publishing. Rebuild the web and iOS targets to ship a new bundled snapshot. Use **npm run build** for just the static site. The browser tests run against local files with external requests blocked. Set `CHROME_PATH` to use an existing Chromium executable.

The home screen is [web/Discover.tsx](web/Discover.tsx) and [ios/Comps/Discover.swift](ios/Comps/Discover.swift). The data adapters are [web/feed.ts](web/feed.ts) and [ios/Comps/Catalog.swift](ios/Comps/Catalog.swift). Backups encode money as integer cents and dates as Unix milliseconds. Keep the versioned fields in [web/model.ts](web/model.ts) and [ios/Comps/Library.swift](ios/Comps/Library.swift) compatible.

## Verification in this handoff

The local build passed automated tests and Chromium checks against the standalone and static builds. The social test uses two isolated browser contexts, simulated identities and the same SQL procedures in a disposable PostgreSQL instance. The live test requires internet access. It checks the comparison API, history, movers, six viewport widths and saved prices during a simulated outage. The daily health check also compares every mover with its published history.

Remote Xcode runs compile the iPhone and simulator targets and exercise reference images, library operations, and the live feed. A real device is still required to verify camera handling, glare and haptics. The IPA needs a provisioning profile and your own signing identity before installation.

[The verified Xcode run](https://github.com/nicdeleon00/comps-studio/actions/runs/53008044225) reopened 59,348 live products from disk. On bundled reference images the scanner recognized 11 of 12 English cards and 5 of 8 Japanese cards. Four were missed and zero returned the wrong ID. This test does not measure camera accuracy. The artwork matcher only covers bundled card images, and the text fallback reads English. Always check the language, collector number and printing before saving. Unread pockets retain their positions during review.

## Collection and local stock

Settings → Appearance follows the system by default. Pins and appearance are stored in the active library, including backups and signed-in sync. On iPhone swipe right on a set or use its pin in set detail. Progress counts distinct card IDs, excluding sealed products. The daily market publisher rotates Illustration Rare art using the UTC publication date. The bundled offline catalog retains its original artwork until refreshed.

[Local stock](https://nicdeleon00.github.io/comps-studio/stock/) covers seven south Fort Worth Dollar General stores around 76134. Near me searches the national directory on the device. Only store IDs and ZIPs are needed for inventory requests. On iPhone the Stock button opens a native SwiftUI screen with a distance filter and 7- or 30-day restock charts. Supabase Cron checks the seven core stores every 30 minutes and sends a sync request to the gateway. GitHub Actions checks for stale reads. A submitted ZIP searches the USDA FNS SNAP retailer directory for numbered DG stores within 10 or 25 miles of its GeoNames centroid. Refresh the location snapshot with node tools/stores.mjs. Coverage may be partial. Extra stores are tracked for seven days after viewing. A favorite has no expiration and stays in the priority rotation while any account has it starred. The worker checks two recently viewed stores every four minutes in rotation and skips fresh inventory. The product charts retain 14 days of samples and break across outages. No location or personal data is sent to DG. The worker uses DG's web product detail response for each store and UPC. Availability and the endpoint can change. Never sum listings as units on a shelf.

A first observation or long gap establishes a baseline. Two consecutive elevated observations within four hours are required for a likely restock. Levels observed at least six times over at least 48 hours and in at least a quarter of the trailing 14-day window contribute to a conservative floor. A single drop does not reset it. Signals expire after six hours, counts go stale after three hours, and missed observations are never recorded as zero. An unsuccessful batch leaves the previous snapshot in place. Only the publication workflow receives the rolling samples. See tests/stock.test.mjs for examples.

## iPhone testing

The website links to a versioned GitHub prerelease with a replaceable ad hoc signature. Only change ipaURL after verifying the device archive and release checksum. Users must sign the IPA before installation.

In Stock, sign in, star stores and choose Enable restock alerts. No APNs credential or separate app is required for local notifications. Comps requests background app refresh with no minimum delay, requeues at the start of each run and checks on foreground activation and about once a minute while active. iOS controls scheduling and can skip background checks, especially in Low Power Mode or after force-quit. The locked device checks the last synced list of public store IDs. Reopen the app to sync changes from another device. Foreground sign-out clears local alerts. A device alert must be newer than the last delivery or opt-in and still above the floor and pre-rise level. Signals older than three hours are ignored. Test timing and tap-through on a physical iPhone.

## Service setup

The public repository uses standard runners and GitHub Pages. Keep the Pages source set to Actions. On a new Supabase project, install the account SQL, then hosting/storage.sql and hosting/inventory.sql. Bootstrap stock.json from verified observations before scheduling. Build the inventory function with node tools/edge.mjs and deploy .work/inventory.mjs as the inventory function. Public reads are anonymous. The handler itself checks user tokens and validates cron secrets, so the gateway must allow public traffic. The directory data is pinned to a GitHub commit. Update the pin in hosting/edge.js after refreshing the directory. The service role is available only inside the edge function. Never include private tables, keys or subscriptions in the static site.

GitHub Pages project sites share the account origin. Only publish trusted software at this origin. Keep other repositories and dependencies under review. Monitor free-plan usage and scheduled workflow activity.

## Store favorites and notifications

Sign in, open Stock and use the star on a location. Saved stores stay accessible outside the current ZIP or radius. An address links to #stock/STORE and a product links to #stock/STORE/UPC. The service stores favorites under the verified account ID and does not include account data in public feeds. The scheduler polls up to two favorite stores in addition to two recent stores every four minutes, skipping fresh observations. The 14-day product history and 31-day event history remain rolling windows.

Enable alerts in Stock on each browser. On an iPhone install the website using Safari → Share → Add to Home Screen, open it from the Home Screen, sign in and enable alerts. Web Push uses a separate private server key stored in Supabase. Native local alerts use background refresh. Remote APNs delivery still needs developer credentials. A likely restock requires two readings over the learned baseline. A store may still have an empty shelf. Alert delivery ignores events predating a favorite or subscription, and skips expired or reversed increases.

Run node tools/bundle-webpush.mjs after changing the pinned Web Push library. Rebuild and deploy the inventory function after changing its dependencies.
