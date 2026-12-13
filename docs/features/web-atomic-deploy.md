# Web Atomic Zero-Downtime Deployment

## Problem

`.github/workflows/deploy.yml` currently deletes the live directory before uploading new build files:

1. `ssh-action` executes `rm -rf /var/www/picsew/*`, removing `/var/www/picsew/build` while Nginx is serving it.
2. `scp-action` uploads `build/*` (~11.8 MB including the OpenCV bundle) into `/var/www/picsew`.

This creates three failure modes:

- **Downtime window on every release**: Visitors receive 404 responses during the SCP transfer.
- **Broken production on failed upload**: Any transient network failure during `scp-action` leaves `/var/www/picsew/build` missing or incomplete.
- **No fast rollback**: Previous release artifacts are deleted before the new release is verified.

## Scope

- Update `.github/workflows/deploy.yml` deployment steps only (keep test, build, runner, and GitHub secrets unchanged).
- Keep Nginx `root /var/www/picsew/build;` unchanged and compatible with the current live server directory layout.
- Keep Cloudflare caching as-is (hashed static assets cached by default; `index.html` revalidated on origin so deployments take effect immediately without requiring Cloudflare purge tokens).

## Design Choice

Use a staging upload plus atomic symlink swap inside `/var/www/picsew`:

1. **Prepare staging**: On the server, recreate `/var/www/picsew/.staging` without touching `/var/www/picsew/build`.
2. **Upload to staging**: Upload `build/*` via `scp-action` into `/var/www/picsew/.staging` (producing `/var/www/picsew/.staging/build`).
3. **Validate & atomically promote**:
   - Require `index.html` and `assets/` to exist in the uploaded staging build before switching.
   - Move the uploaded build to `/var/www/picsew/releases/<github.sha>-<run_id>`, ensure world-readable permissions (`chmod -R a+rX`) for Nginx (`www-data`), and create a temporary symlink pointing to the new release.
   - If `/var/www/picsew/build` is still a plain directory (first rollout migration), move it to `/var/www/picsew/releases/legacy-pre-atomic` and immediately place the new symlink at `/var/www/picsew/build`. On subsequent deploys, atomically replace the `/var/www/picsew/build` symlink via `mv -Tf`.
   - Retain the 3 most recent releases under `/var/www/picsew/releases/` (pruning older directories) for fast rollback and clean up `/var/www/picsew/.staging`.
4. **Post-deploy smoke check**: Verify `https://picsew.ibotcloud.top/` returns HTTP 200 containing the root mount element and that the primary hashed `/assets/*.js` entry referenced by `index.html` also returns HTTP 200.

## Acceptance Criteria

- `.github/workflows/deploy.yml` never deletes `/var/www/picsew/build` before uploading and validating the new build.
- Uploading fails safely without affecting the currently served site.
- Switching `/var/www/picsew/build` validates `index.html` and `assets/`, preserves recent releases for rollback, and swaps via an atomic symlink replacement.
- A post-deploy smoke test verifies `https://picsew.ibotcloud.top/` and its primary JS bundle after promotion.
- Existing GitHub secrets (`SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY`) are sufficient with no new secrets required.

## Planned Tests

- Add a unit test (`src/lib/deploy-workflow.test.ts`, run by `npm run test:unit`) that verifies `.github/workflows/deploy.yml` enforces staging upload, build validation, atomic symlink promotion, release retention, and post-deploy smoke verification, and contains no pre-upload destructive `rm -rf /var/www/picsew/*`.
- Run `npm run lint`, `npm run typecheck`, `npm run test:unit`, and `npm run build` locally before handoff.
