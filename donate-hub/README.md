# ProofStake

ProofStake is a peer-verified accountability arena. Players join group or duel challenges, lock demo Stakes, submit image receipts, and review one another's proof.

## Authentication and data security

- Passwords are hashed server-side with bcrypt (cost 12).
- A signed, 24-hour JWT is stored only in an HttpOnly, SameSite=Lax cookie; production cookies are Secure.
- Authenticated data operations run through Vercel API functions using a server-only Supabase service key. Browser code must never receive this key.
- Login and sign-up attempts are rate-limited in Supabase to 8 per 15-minute window per IP/action.
- The SQL setup revokes direct anonymous/authenticated table writes and only allows public proof-image reads. Image writes use short-lived signed upload URLs.
- Stakes are demo points, not money. Do not use this app for real funds without an independent financial and security review.

## Supabase setup

1. Run `supabase_setup.sql` in the Supabase SQL Editor. It creates the auth tables and restricted server RPCs, and removes the previous open table and storage write policies.
2. Set the required environment variables described below in local `.env` and in Vercel Project Settings. Never commit `.env` or expose `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY` in a `VITE_` variable.
3. Use a Supabase publishable key in `VITE_SUPABASE_PUBLISHABLE_KEY` for the scoped signed image upload only. `SUPABASE_URL` and `VITE_SUPABASE_URL` use the same project URL.

The old username-only sessions cannot be securely migrated because they have no email or password. Players must create a new account with a username that is not already claimed by a legacy profile. Do not allow unauthenticated users to claim old profiles.

## Local development

1. Install locked dependencies with `npm ci` using Node.js 22.
2. Copy `.env.example` to `.env`, set the Supabase values, and generate `JWT_SECRET` with at least 32 cryptographically random bytes. For example, with Node:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

3. Set `APP_ORIGIN=http://localhost:3000` when using Vercel's local dev server.
4. Run `npx vercel dev` to serve both the SPA and API functions locally. `npm run dev` alone serves only the Vite frontend and does not provide API routes.

## Vercel environment variables

Add these in **Project Settings → Environment Variables**:

| Variable | Scope | Value |
| --- | --- | --- |
| `SUPABASE_URL` | Server | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Supabase service-role key or secret key; never prefix with `VITE_` |
| `JWT_SECRET` | Server only | Random secret of at least 32 bytes; keep consistent across deployments |
| `APP_ORIGIN` | Server | Exact deployed origin, e.g. `https://your-project.vercel.app` |
| `VITE_SUPABASE_URL` | Build/client | Same Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Build/client | Supabase publishable key (public; used for signed image uploads) |

Set the server variables for Production, Preview, and Development as appropriate. For a stable production site, `APP_ORIGIN` should be the exact production domain. Localhost origins are already allowlisted for local development.

## Deploy

After applying the SQL and configuring all environment variables, authenticate the Vercel CLI and deploy:

```powershell
npx vercel link
npx vercel --prod
```

The Vercel config serves the React SPA for client-side routes while leaving `/api/*` to the serverless functions.
