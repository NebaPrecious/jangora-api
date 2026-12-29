# Database backups

The workflow `.github/workflows/db-backup.yml` dumps the production database (Neon) every day at
02:00 UTC, encrypts the dump with a passphrase and stores it as a GitHub Actions artifact for 90 days.

## One-time setup

In the GitHub repository: **Settings → Secrets and variables → Actions → New repository secret**

| Secret | Value |
| --- | --- |
| `DATABASE_URL` | The Neon connection string (Neon console → your project → **Connect**), e.g. `postgresql://user:password@ep-xxx.region.aws.neon.tech/neondb?sslmode=require` |
| `BACKUP_PASSPHRASE` | A long random passphrase (e.g. `openssl rand -base64 32`). **Keep a copy somewhere safe (password manager)** — without it the backups cannot be opened. |

The workflow reads the server's Postgres version and uses the matching official `postgres:<major>-alpine`
image for `pg_dump`, so it keeps working after a Neon major-version upgrade.

The artifact retention can be capped lower by the repository/organization setting
(**Settings → Actions → General → Artifact and log retention**); check it is at least 90 days.

## Run a backup manually

GitHub → **Actions → Database backup → Run workflow**. Or with the GitHub CLI:

```bash
gh workflow run db-backup.yml
gh run watch
```

A run fails (red) when a secret is missing, the database cannot be reached, or the dump is empty.

## Download a backup

GitHub → **Actions → Database backup →** pick a run → **Artifacts → jangora-db-YYYY-MM-DD**. It downloads
as a zip containing `jangora-YYYY-MM-DD.dump.gpg`. With the GitHub CLI:

```bash
gh run list --workflow db-backup.yml
gh run download <run-id> --dir backup
```

## Decrypt

```bash
unzip jangora-db-YYYY-MM-DD.zip          # not needed with gh run download
gpg --output jangora-YYYY-MM-DD.dump --decrypt jangora-YYYY-MM-DD.dump.gpg
# gpg asks for BACKUP_PASSPHRASE
```

## Restore

Use `pg_restore` from the same Postgres major version as the dump or newer (`pg_restore --version`;
the run log says which version was used). Docker works if it is not installed locally:
`docker run --rm -it -v "$PWD:/b" -w /b postgres:18-alpine pg_restore ...`.

Inspect what is inside:

```bash
pg_restore --list jangora-YYYY-MM-DD.dump
```

**Safest: restore into a new Neon branch or database first**, check it, then point the backend at it.
In the Neon console create a branch (or an empty database), copy its connection string, then:

```bash
pg_restore --no-owner --no-privileges --dbname "postgresql://user:password@ep-new-branch.region.aws.neon.tech/neondb?sslmode=require" jangora-YYYY-MM-DD.dump
```

To overwrite the existing database instead (destroys its current data — stop the backend on Railway first):

```bash
pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction \
  --dbname "$DATABASE_URL" jangora-YYYY-MM-DD.dump
```

Then start the backend again (it runs TypeORM synchronize on start, as usual). If you restored into a new
branch/database, update `DATABASE_URL` on Railway to its connection string.

Neon also keeps its own point-in-time history (restore window depends on the plan), which is often the
quickest way back from a recent mistake; these artifacts are the off-site copy.
