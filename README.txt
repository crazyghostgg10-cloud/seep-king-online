SEEP KING ONLINE

Files
- index.html: game UI, Supabase account/friends, and WebRTC voice UI.
- engine.js: card rules and scoring.
- server.js: HTTP game API, matchmaking, room seats, reconnect, signalling, and Supabase room snapshots.
- package.json: Node.js start configuration.

Deploy
1. Replace the files in the root of the existing GitHub repository with these files.
2. Keep the Render environment variables: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, and any configured TURN variables.
3. Wait for Render to report Live, then test on separate devices.

Code-level changes in this package
- Quick Match reuses a player's existing seat instead of allocating another seat for the same stable identity.
- Quick Match now blocks the same identity from opening another public room in a different mode while its earlier room/match is still active.
- Quick Match fills the most-populated compatible waiting public lobby first.
- Private-room join requests are idempotent for an identity already seated in that room; auto-seat chooses the next available non-host seat.
- Signed-in account identity is verified server-side against Supabase Auth using the supplied access token; a client-claimed UID alone is not trusted.
- Room state snapshots are stored in Supabase and restored on server startup; active games pause while players reconnect after a process restart.
- House snapshots expose value/team/card count only, not the house's underlying cards.

Validation performed for this package
- Node syntax checks passed for server.js and engine.js.
- Local HTTP test: four unique Quick Match identities received seats 0, 1, 2, 3 in one 2v2 lobby.
- Local HTTP test: repeat Quick Match for the same identity reused its original seat.
- Local HTTP test: the same identity was blocked from opening a different public mode while the earlier room was active.
- Local HTTP test: private-room auto-seat assigned seats 1, 2, 3 without duplicating a seat.
- Engine checks: 52-card deck and 100 total deck points.

Not yet proven by local tests
- Google OAuth must be tested with real Supabase/Google sessions on the deployed site.
- Supabase persistence/restart recovery requires testing against the configured Render database and an actual Render restart.
- Four real phones/players, reconnect edge cases, mobile browser behaviour, voice relay/NAT paths, and long-session lag need live tests.
- This package cannot honestly be described as having every possible bug eliminated until those end-to-end tests pass.
