# Studio account rollout

The dedicated Studio project already has [the schema](studio.sql). Keep all privileged keys outside Git, both clients and browser storage. The publishable project key identifies the service. Every private operation also requires a verified user's access token.

## Temporary signup

The Studio project accepts immediate email/password signup. An automatic confirmation timestamp gives the user access to their own library. It does not prove email ownership. Never authorize trades or transfer data on the basis of an email address. Before enabling recovery, verify who owns each trial account and require fresh email verification. Protect against an unverified address being claimed by another person.

## Before enabling email delivery

1. Set up a verified sending domain and [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) in [the Studio email settings](https://supabase.com/dashboard/project/fnjndkycbkfbzosqqswa/auth/smtp). Re-enable confirmation for new registrations when delivery is working. Set the Auth site URL to the Studio website and restrict allowed redirects to the intended callback paths.
2. Test the staged studio/email-recovery branch with a real inbox and an email template containing {{ .Token }}. Use the provider's recovery session, clear secrets from navigation history and require a new password. Do not send real test mail without the intended recipient's permission.
3. Confirm delivery and recovery for an authorized test address outside the project team. Check expired links, rate limits, sign-out, lost connectivity and user separation on web and iPhone. Test using two real devices before allowing users to depend on automatic sync.
4. Only after those checks pass, integrate the staged reset form and enable it in the public web build. Rebuild both clients. Keep the provider's own Auth settings under review. Client flags only hide signup controls. The server enforces a maximum of ten verified library memberships on first use. Authentication identities and seats are separate.
5. Close access if unexpected membership or data issues appear. Preserve existing libraries and exports. Never reset the live database to run a test.

## Tests and boundaries

Run `npm test` to create an isolated PostgreSQL instance with synthetic users. [check.sql](check.sql) assumes an empty member table and runs inside a rolled-back transaction. Use a disposable database for future tests. The fixture suite submits two concurrent claims to a single local PostgreSQL engine, which serializes queries. It does not establish live network throughput.

The member schema denies direct access. The authenticated function checks identity, membership, friendship, selected binders, library versions and both trade confirmations. The security advisor flags this function because it executes with owner rights. Review the function and its grants after any schema change. Keep the private schema out of exposed API schemas.

The client uses whole-library revision checks. Keep each write below 4 MB. A new empty account can copy local records with confirmation. When another device has changed the same library, export both versions and resolve the conflict before continuing. Clearing browser session storage can discard pending writes. A user's device may retain backups they have exported.

The public price workflow never receives passwords, personal libraries or trade records. Restoring the website changes the UI release pointer while retaining market observations and private data.


## Bundle and valuation release

For databases installed before this release, apply upgrade-bundles.sql once. New installations already include it in studio.sql. The migration preserves single-card offers, hides multi-card offers from legacy clients and checks ownership and visibility again before transferring any copies. Snapshots are private. Clients send the current library revision and amounts in cents, and the database assigns the UTC date.

Install daily.sql once after the condition-price shards are live and pg_net and pg_cron are enabled. Both UTC attempts update the same private daily value. No member identifiers are sent to GitHub.
