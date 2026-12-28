# Comps Studio · December 28, 2026

[Open Studio](https://comps-studio.keenwave262144.chatgpt.site/) · [Production publication](https://github.com/nicdeleon00/comps-studio/actions/runs/52266307255) · [Market health](https://github.com/nicdeleon00/comps-studio/actions/runs/52261005196) · [Xcode build](https://github.com/nicdeleon00/comps-studio/actions/runs/52265220713)

## Try the release

1. Open the featured card and select **Inspect**. Drag to tilt the card and watch the reflection follow your hand. Try Still, 2× and Escape. Returning to a search preserves the query.
2. Add a few cards to a named binder. On the website open **Collection → Binder**. Tap a card for its details and tap its price to edit it. Swipe between pages. The [binder example](previews/binder.png) uses synthetic holdings and bundled prices.
3. On iPhone, use **Scan → Review** to fill missed pockets or swipe them away. Check the language, printing and condition before saving.

[Card detail](previews/detail-web.png) · [Live inspection](previews/inspection.png) · [Native light appearance](previews/iPhone.png) · [Native dark appearance](previews/iPhone-dark.png)

## Results

| Check | Observed result |
| --- | --- |
| Market release 52266307255-1 | 59,282 products across 680 sets. 24 sets had no new quotes. |
| Search computation | Local Node 24, 58,856 bundled products, 50 warm queries. Median 7.7 to 5.2 ms. 95th percentile 82.4 to 11.4 ms. Rendering excluded. |
| Live startup | One Chromium session at 393 × 852. Time from navigation to the featured image element becoming visible was 1,556 ms fresh and 415 ms warm. With the status request held open, saved data appeared at 700 ms and refreshed after release. |
| Scanner | 16/20 reference images, previously 13/20. English 11/12, Japanese 5/8. Zero wrong results, four misses. The same images are in the reference gallery. |
| Web | 16 tests. Both the static site and the portable file passed the browser flows. Live checks covered simulated outage, reduced motion, comparison pricing, 12 movers and six viewport widths. |
| Accounts | Hosted SQL checks ran with rolled-back sample data. A disposable hosted account signed in on the browser, reopened a saved preference and signed out. The account was removed and zero memberships remained. |
| Trading | Two browser contexts with simulated authentication and disposable PostgreSQL exercised shared binders and a confirmed exchange. Database tests covered duplicate confirms, a withdrawn listing, an unauthorized participant, private cost fields, stale saves and the member cap. |
| iPhone | Simulator and unsigned device builds succeeded for commit f38ebbc. The simulator reopened 59,282 live items from disk. |

## What remains

[Registration](https://comps-studio.keenwave262144.chatgpt.site/?join=1) now works without confirmation. A disposable account registered on the live site, opened a private library, signed out and logged back into the same library. All test accounts were removed. Email addresses are unverified during this trial. The [account rollout checklist](../accounts/README.md) covers the remaining work to verify email and activate recovery. Live testing with ten simultaneous network sessions and full web-to-iPhone sync remain outstanding.

The IPA needs Apple signing. Physical camera accuracy, haptics, device frame rate and real-world glare have not been measured. No TestFlight distribution was made.

## Recovery

The previous working website release was 52260023307-1 at publication time. The gateway retains the prior release on each publish, so the ID changes after later updates. An authenticated rollback restores the preceding web files and keeps the current market data. The recovery test used a mock bucket. Live production was never rolled back. Private library data stays in the separate Studio project. Back up both versions before resolving a library conflict.
