# Deploying BBC Log

BBC Log deploys to GitHub Pages on a custom subdomain. Every push to `master` runs `.github/workflows/deploy.yml`, which runs the checks, builds in Firebase mode with `BASE_PATH=/`, and publishes `dist/`. Local development keeps the `/bbc-log/` base.

All steps below are done by the user. Agents never push, deploy, or change GitHub, DNS, Firebase, or Google Cloud settings.

Replace `bbc.example.com` with your subdomain and `USERNAME` with your GitHub username.

## 1. Create the GitHub repo (don't push yet)

Free GitHub Pages needs a public repo. The private fixture and `.env.local` are gitignored and have never been committed.

```sh
gh repo create bbc-log --public --source . --remote origin
```

## 2. Set the repository variables

These are build-time values. They end up in the public bundle anyway, so they're **variables**, not secrets. Data is protected by the Firestore rules. Copy the values from `.env.local`.

Settings → Secrets and variables → Actions → **Variables** tab, or:

```sh
gh variable set VITE_FIREBASE_API_KEY --body "..."
gh variable set VITE_FIREBASE_AUTH_DOMAIN --body "..."
gh variable set VITE_FIREBASE_PROJECT_ID --body "..."
gh variable set VITE_FIREBASE_APP_ID --body "..."
gh variable set VITE_FIREBASE_STORAGE_BUCKET --body "..."
gh variable set VITE_FIREBASE_MESSAGING_SENDER_ID --body "..."
# Optional, only if App Check is set up:
gh variable set VITE_APPCHECK_SITE_KEY --body "..."
```

Never set `VITE_APPCHECK_DEBUG_TOKEN` or `VITE_USE_EMULATOR` for production.

## 3. Turn on Pages

Repo Settings → Pages → Build and deployment → Source: **GitHub Actions**.

## 4. Point the subdomain at GitHub (at your registrar)

Add one DNS record:

| Type | Host / Name | Value |
|---|---|---|
| CNAME | `bbc` | `USERNAME.github.io` |

The value has no repo name in it. Remove any other record on the same host. DNS can take from minutes to a few hours.

## 5. Verify the domain and set it on the repo

1. **Verify the domain** (prevents someone else's repo from claiming your subdomain): GitHub profile Settings → Pages → Add a domain → `example.com`. Add the TXT record GitHub shows at your registrar, then click Verify.
2. **Set the custom domain**: repo Settings → Pages → Custom domain → `bbc.example.com` → Save. Wait for the DNS check to pass, then tick **Enforce HTTPS** (the certificate can take up to an hour).

The workflow deploys an artifact, so no `CNAME` file is needed in the repo.

## 6. Firebase and Google Cloud

1. **Authorized domain**: Firebase console → Authentication → Settings → Authorized domains → add `bbc.example.com`. Sign-in fails from domains that aren't listed.
2. **Restrict the API key**: Google Cloud console → APIs & Services → Credentials → the Browser key (auto-created by Firebase) → Application restrictions: **Websites**, and add:
   - `https://bbc.example.com/*`
   - `https://PROJECT_ID.firebaseapp.com/*` (password-reset links)
   - `http://localhost:5180/*` (local development)
3. **Publish rules and indexes** before any real data goes in:

   ```sh
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --project PROJECT_ID
   ```

   The composite index can take a few minutes to build. Until then the partner's Shared orders query fails.

## 7. Push

```sh
git push -u origin master
```

Watch the Deploy run under the repo's Actions tab. It fails early with a clear message if a required variable is missing.

## 8. First-run check in production

Use a second test account as the partner before inviting a real one.

1. Sign up as the owner, add a person, and save one or two orders that include them.
2. In a private window, sign up as the partner and claim an invite code from the owner.
3. As the owner, approve it. The prompt labels the email as unverified.
4. **Check 1:** as the partner, Shared orders loads and shows only those orders.
5. As the owner, revoke access. The partner's Shared orders empties.
6. **Check 2, larger approvals:** once you have many orders (about 50) shared with someone, approve a fresh invite for them. If it fails with "Missing or insufficient permissions", report it. The rules may be too heavy for one large batch.
7. Install the app from the browser and open it offline once.

## Updates

Each push to `master` redeploys. An installed app picks up a new version after all its windows are closed and it's reopened.
