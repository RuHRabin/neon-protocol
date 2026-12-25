# Publishing

The game is published with GitHub Pages at **https://neon.ruhrbin.site**. Every push to `main` runs `.github/workflows/deploy.yml`: type check, lint, unit
tests, build, publish. If a test fails, the old version stays online.

## Set it up once

1. **Create the repository** `neon-protocol` on GitHub, without a README, and push this folder:

   ```bash
   git init -b main
   git add .
   git commit -m "NEON PROTOCOL 0.0.18"
   git remote add origin https://github.com/ruhrabin/neon-protocol.git
   git push -u origin main
   ```

2. **Settings → Pages → Build and deployment → Source: GitHub Actions.** If the first run failed because Pages was still off, open
   **Actions**, choose the run and press **Re-run all jobs**.
3. **At the domain's DNS provider,** add one record:

   | Type | Name | Value |
   | --- | --- | --- |
   | CNAME | `neon` | `ruhrabin.github.io` |

   No repository name in the value.
4. **Settings → Pages → Custom domain:** `neon.ruhrbin.site`, then **Save**.
5. When the check has passed, tick **Enforce HTTPS**. The certificate can take a while.

## Open it to contributors

- **Settings → General → Features:** Issues on. Discussions if you like a place for questions.
- **Settings → Rules → Rulesets:** a rule for `main` that requires a pull request and the status check `check`. That check
  (`.github/workflows/check.yml`) lints, tests and builds every pull request. It can only be chosen after it has run once.
- **Actions → General → Fork pull request workflows:** keep the approval for first-time contributors.
- Labels the issue forms use: `bug` and `enhancement` exist already; create `neonos`.

## Search engines

Title, description, link preview and structured data are in `index.html`; `public/about/index.html` is the page with text. `robots.txt` and `sitemap.xml` are in
`public/`. They all name `neon.ruhrbin.site`: change them if the address changes.

## Notes on the domain

A `CNAME` file is not needed: with a workflow, GitHub uses the domain from the settings.

## Another address

The build uses relative paths, so it runs under any address without changes, including
`https://ruhrabin.github.io/neon-protocol/`. For another domain, change the CNAME record, the setting, and the links in `README.md`, `package.json`
and this file.

## Saves and addresses

Players' saves belong to the address they play at. If the address changes, saves don't move along: export them first
(pause menu → Save & load).
