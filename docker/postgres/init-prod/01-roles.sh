#!/bin/bash
# PiJu — production role creation.
#
# ⚠️ THIS RUNS ONCE, ON AN EMPTY DATA DIRECTORY, AND NEVER AGAIN. Postgres's
# entrypoint skips /docker-entrypoint-initdb.d entirely when the volume already
# holds a cluster. Changing a password here after the first boot changes
# nothing; do that with ALTER ROLE against the running server.
#
# ⚠️ THE THREE PASSWORDS COME FROM THE ENVIRONMENT AND HAVE NO DEFAULTS. A role
# created with an empty password is a role anything on the internal network can
# authenticate as, and nothing would report it.
set -euo pipefail

for required in PIJU_APP_PASSWORD PIJU_REPORTING_PASSWORD PIJU_PROVISIONING_PASSWORD; do
    if [ -z "${!required:-}" ]; then
        echo "FATAL: $required is not set; refusing to create a role without a password." >&2
        exit 1
    fi
done

psql -v ON_ERROR_STOP=1 \
     --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
     -v app_pw="$PIJU_APP_PASSWORD" \
     -v reporting_pw="$PIJU_REPORTING_PASSWORD" \
     -v provisioning_pw="$PIJU_PROVISIONING_PASSWORD" <<'SQL'

-- The role the application connects as. It OWNS every table, which is why
-- Rls::protect() always emits FORCE ROW LEVEL SECURITY as well as ENABLE: the
-- owner bypasses its own policies otherwise, silently and with no warning.
--
-- ⚠️ NOSUPERUSER NOBYPASSRLS IS THE WHOLE ISOLATION GUARANTEE. A superuser
-- ignores row-level security unconditionally, FORCE included. SchemaGuardTest
-- asserts both attributes precisely because granting either would leave every
-- policy in place, every test passing, and every tenant readable.
CREATE ROLE piju_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOBYPASSRLS NOCREATEROLE;
GRANT ALL ON SCHEMA public TO piju_app;
ALTER SCHEMA public OWNER TO piju_app;

-- The only role permitted to read across tenants: billing rollups, usage
-- reporting, the support console. Never used to serve a request, and never
-- used to write.
CREATE ROLE piju_reporting LOGIN PASSWORD :'reporting_pw' NOSUPERUSER BYPASSRLS NOCREATEROLE;
GRANT USAGE ON SCHEMA public TO piju_reporting;
ALTER DEFAULT PRIVILEGES FOR ROLE piju_app IN SCHEMA public GRANT SELECT ON TABLES TO piju_reporting;

-- Signup only. Creating a tenant cannot go through the request connection: the
-- INSERT policy wants an active tenant that does not exist yet, and
-- INSERT..RETURNING — which is what Eloquent emits on Postgres — additionally
-- applies the SELECT policy to the new row, so the write succeeds and the
-- read-back fails, reported as a policy violation naming the new row.
CREATE ROLE piju_provisioning LOGIN PASSWORD :'provisioning_pw' NOSUPERUSER BYPASSRLS NOCREATEROLE;
GRANT USAGE ON SCHEMA public TO piju_provisioning;

-- Trigram matching, for the search indexes. See
-- dev-docs/2026-09-07-pijuapp-database-capacity.md.
--
-- ⚠️ CREATED HERE, AS THE SUPERUSER, AND NOT BY THE MIGRATION THAT NEEDS IT.
-- pg_trgm is a TRUSTED extension, so a non-superuser may install it — but only
-- with CREATE on the database, and this database is owned by piju_root, not by
-- piju_app. Without this line the search-index migration dies on a fresh host
-- with `permission denied to create extension "pg_trgm"`, after the checkout
-- and the asset build, exactly like the missing DB_REPORTING_* credentials
-- described in dev-docs/deployment.md.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Accent folding for note and task search (`piju_fold`), created here for the
-- same reason as pg_trgm. See dev-docs/2026-09-30-notes-improvements.md D6.
CREATE EXTENSION IF NOT EXISTS unaccent;

SQL

echo "[init] piju_app, piju_reporting and piju_provisioning created."
