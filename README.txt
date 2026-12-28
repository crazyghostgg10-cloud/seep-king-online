SEEP KING ONLINE - Voice Chat + Matchmaking Fix Build

Files
- index.html: game UI, microphone controls, WebRTC voice chat, account/friends UI.
- engine.js: card game rules and scoring engine.
- server.js: multiplayer rooms, matchmaking, reconnect, signalling, TURN config, and Supabase room snapshots.
- package.json: Node.js start configuration.

Deploy
1. Replace these five files in the root of the existing GitHub repository (main branch).
2. Keep the existing Render environment variables. Do not delete the Supabase variables.
3. Keep TURN_URLS, TURN_USERNAME, and TURN_CREDENTIAL set in Render. They are read server-side and injected into the page's ICE configuration.
4. Render should deploy automatically. Wait for the deployment status to become Live.
5. Open the game on two separate phones, join the same room, grant microphone permission on both phones, and turn the mic on.

Fixes included in this build
- Reuses an existing player's room seat by stable Google UID or browser guest PID, including across a second device/tab.
- Prevents the same identity from taking a second seat through Quick Match in another mode.
- Makes repeated private-room join requests idempotent: an already-seated identity receives its existing token/seat instead of occupying another seat.
- Quick Match fills the most-populated compatible waiting lobby first.
- Adds periodic Supabase snapshots for active rooms so timer/disconnect state changes are not only kept in process memory.
- Adds microphone controls and WebRTC peer audio/signalling; server injects Metered TURN ICE settings from Render environment variables.

Validation performed
- Node syntax checks passed for server.js and engine.js.
- Local HTTP smoke tests passed for 2v2 lobby fill (four unique seats), repeated same-UID Quick Match, same UID on another device, cross-mode duplicate prevention, private-room repeated join, microphone UI presence, and TURN configuration injection.

Important test limitation
Voice audio still requires a real two-phone test on the deployed HTTPS site. A successful Render deploy or local signalling smoke test alone does not prove that every mobile carrier/NAT path can relay audio. Keep the existing Metered TURN credential private; rotate it later because it was pasted into chat.
