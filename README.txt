SEEP KING ONLINE — GOOGLE LOGIN + FRIENDS BUILD

Included: index.html, engine.js, server.js, package.json, README.txt

IMPORTANT: Google OAuth needs one-time configuration in Supabase and Google Cloud.
The app code is ready to call Supabase Google OAuth, but login will not work until these settings are completed.

1) Google Cloud Console
- Open https://console.cloud.google.com/
- Create/select a project.
- Configure OAuth consent screen (External for public users; complete app name and support email).
- Create Credentials > OAuth client ID > Web application.
- Authorized redirect URI must be:
  https://uslelslzthyjfbaykzjx.supabase.co/auth/v1/callback
- Copy the Google Client ID and Client Secret.

2) Supabase
- Authentication > Sign In / Providers > Google: Enable.
- Paste Google Client ID and Client Secret, then Save.
- Authentication > URL Configuration:
  Site URL: https://seep-king-online.onrender.com
  Add Redirect URL: https://seep-king-online.onrender.com
  (also add your local/dev URL only if you actually use one).

3) Deploy
- Replace the five root-level files in the existing GitHub repository with these files.
- Commit to main. Render should deploy automatically.
- Keep existing Supabase project and its data; do not create a new project.

How it works:
- Google sign-in authenticates the player through Supabase Auth.
- Supabase auth user UUID is the permanent identity; profile and Player ID are tied to that UUID.
- Friend requests and accepted friendships remain in Supabase and reappear after the same Google account signs in again.
- Guest play does not provide permanent friends. Guest/local profile is only local to that browser/device.
- Do not put a Supabase service_role/secret key in this website. The publishable key in the client is intended for browser use.

After enabling Google provider and deploying, test with two separate Google accounts.
