SEEP KING ONLINE — GOOGLE LOGIN + FRIENDS + MULTIPLAYER ROOM FIX

Files: index.html, engine.js, server.js, package.json, README.txt

FIXES IN THIS BUILD
1. Waiting-room heartbeat now runs every 2 seconds. This prevents a valid waiting player from being marked disconnected while waiting for an invitation or for the host to start.
2. Server disconnect detection uses a 10-second heartbeat grace period instead of 3 seconds.
3. Waiting-room seats are retained for up to 3 minutes, allowing a friend time to accept an invitation. Empty rooms are cleaned up after the waiting period.
4. Reconnect-to-match is saved/shown only after a match has actually started. A newly created waiting room no longer creates a reconnect button.
5. Invite acceptance joins the exact room code and exact intended seat. A failed seat join no longer silently places a player on the wrong team/side.
6. In 2v2, the invited teammate is assigned to seat 3 (seat index 2), on the host's team. Other players must take the remaining seats.
7. Invite status is marked accepted only after the invited player has successfully joined the room.
8. Heartbeat requests are guarded against overlapping state polls.

DEPLOY
1. Open GitHub repository: crazyghostgg10-cloud/seep-king-online
2. Replace these five root-level files with the files from this ZIP: index.html, engine.js, server.js, package.json, README.txt.
3. Commit to the main branch. Render should auto-deploy.
4. Wait for Render to show Live, then open https://seep-king-online.onrender.com/ in each player's browser and refresh.
5. Test with 2 devices/accounts: create a private 1v1 room, invite a friend, accept, and confirm both players see the same room code. Then test 2v2 with all four seats.

IMPORTANT
- Keep using the existing Supabase project and its existing tables. Do not create a new Supabase project.
- Google OAuth settings and the existing Supabase publishable key remain as previously configured.
- This Node server currently stores live match rooms in memory. A Render service restart clears active rooms; persistent player accounts/friends remain in Supabase.
- Never put Supabase service_role/secret keys in index.html. Only the publishable/anon key belongs in browser code.
