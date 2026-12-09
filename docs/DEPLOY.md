# Deploying BBC Log

BBC Log deploys to GitHub Pages on a custom subdomain. Every push to `master` runs `.github/workflows/deploy.yml`, which runs the checks, builds in Firebase mode with `BASE_PATH=/`, and publishes `dist/`. Local development keeps the `/bbc-log/` base.

All steps below are done by the user. Agents never push, deploy, or change GitHub, DNS, Firebase, or Google Cloud settings.

Replace `bbc.example.com` with your subdomain and `USERNAME` with your GitHub username.

## 1. Create the GitHub repo on github.com (don't push yet)

Free GitHub Pages needs a public repo. The private fixture and `.env.local` are gitignored and have never been committed.

1. On github.com, click **+** (top right) → **New repository**.
2. Repository name: `bbc-log`. Visibility: **Public**.
3. Leave **Add a README**, **.gitignore**, and **license** all off. The repo must start empty, or the first push is rejected.
4. Click **Create repository**.
5. Link the local repo to it. The empty repo's page shows this URL under "Quick setup":

   ```sh
   git remote add origin https://github.com/USERNAME/bbc-log.git
   ```

## 2. Set the repository variables

These are build-time values. They end up in the public bundle anyway, so they're **variables**, not secrets. Data is protected by the Firestore rules. Copy the values from `.env.local`.

In the repo: **Settings** → **Secrets and variables** → **Actions** → **Variables** tab → **New repository variable**. Add one per row, using the name exactly as shown:

| Name | Required |
|---|---|
| `VITE_FIREBASE_API_KEY` | Yes |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes |
| `VITE_FIREBASE_PROJECT_ID` | Yes |
| `VITE_FIREBASE_APP_ID` | Yes |
| `VITE_FIREBASE_STORAGE_BUCKET` | Recommended |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Recommended |
| `VITE_APPCHECK_SITE_KEY` | Only if App Check is set up |

Use the **Variables** tab, not **Secrets**: the workflow reads `vars.*`, so values saved as secrets are ignored. Never add `VITE_APPCHECK_DEBUG_TOKEN` or `VITE_USE_EMULATOR`.

## 3. Turn on Pages

1. Repo Settings → Pages → Build and deployment → Source: **GitHub Actions**. Ignore the suggested starter workflows; the repo already has `deploy.yml`.
2. Enabling Pages creates a `github-pages` environment that only deploys from the default branch. On an empty repo that is `main`, which this repo doesn't use. Go to Settings → Environments → **github-pages** → Deployment branches and tags, remove `main` if it's listed, and add a rule for `master`.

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

- If git asks for a password, GitHub won't accept your account password. Sign in through the browser window if one opens, or paste a personal access token (github.com → Settings → Developer settings → Personal access tokens) with access to this repo's contents and workflows.
- After the push, check Settings → General → Default branch says `master`. If it says `main`, switch it to `master`.

Watch the **Deploy** run in the repo's **Actions** tab. It fails early with a clear message if a required variable is missing. To retry after fixing a setting, open the failed run and click **Re-run all jobs**, or use **Run workflow** on the Deploy workflow.

## 8. First-run check in production

Use a second test account as the partner before inviting a real one.

1. Sign up as the owner, add a person, and save one or two orders that include them.
2. In a private window, sign up as the partner and claim an invite code from the owner.
3. As the owner, approve it. The prompt labels the email as unverified.
4. **Check 1:** as the partner, Shared orders loads and shows only those orders.
5. As the owner, revoke access. The partner's Shared orders empties.
6. **Check 2, larger approvals:** once you have many orders (about 50) shared with someone, approve a fresh invite for them. If it fails with "Missing or insufficient permissions", report it. The rules may be too heavy for one large batch.
7. Install the app from the browser and open it offline once.

## Troubleshooting

- **`Branch "master" is not allowed to deploy to github-pages due to environment protection rules`**: the environment rule from step 3 still points at `main`. Fix it there (and the default branch in Settings → General), then click **Re-run all jobs** on the failed run.

## Updates

Each push to `master` redeploys. An installed app picks up a new version after all its windows are closed and it's reopened.
