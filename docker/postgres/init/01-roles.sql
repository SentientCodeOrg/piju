-- The role the application connects as. Owns every table, so FORCE ROW LEVEL
-- SECURITY applies to it. NOSUPERUSER and NOBYPASSRLS are the load-bearing part.
CREATE ROLE piju_app LOGIN PASSWORD 'piju_app' NOSUPERUSER NOBYPASSRLS NOCREATEROLE;
GRANT ALL ON SCHEMA public TO piju_app;
ALTER SCHEMA public OWNER TO piju_app;

-- The only role permitted to read across tenants: billing rollups, usage
-- reporting, the support console, and the console commands that must see
-- everything. Never used by a web request.
CREATE ROLE piju_reporting LOGIN PASSWORD 'piju_reporting' NOSUPERUSER BYPASSRLS NOCREATEROLE;
GRANT USAGE ON SCHEMA public TO piju_reporting;
ALTER DEFAULT PRIVILEGES FOR ROLE piju_app IN SCHEMA public GRANT SELECT ON TABLES TO piju_reporting;

-- Trigram matching, for the search indexes. See
-- dev-docs/2026-09-07-pijuapp-database-capacity.md.
--
-- ⚠️ CREATED HERE, AS THE SUPERUSER, BECAUSE piju_app CANNOT CREATE IT IN THIS
-- DATABASE. pg_trgm is a TRUSTED extension, so a non-superuser may install it —
-- but only with CREATE on the database, and `piju` is owned by piju_root.
-- (`piju_test` below is a different case: piju_app owns it, so the migration
-- can create the extension there itself, which is why a developer whose test
-- cluster predates this line needs to do nothing.)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Accent folding for note and task search (`piju_fold`), created here for the
-- same reason as pg_trgm. See dev-docs/2026-09-30-notes-improvements.md D6.
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE DATABASE piju_test OWNER piju_app;

-- Signup. Creating a tenant cannot go through the request path: the INSERT
-- policy wants an active tenant that does not exist yet, and INSERT..RETURNING
-- (which is what Eloquent emits on Postgres) additionally applies the SELECT
-- policy to the new row, so the read-back fails even when the write is allowed.
CREATE ROLE piju_provisioning LOGIN PASSWORD 'piju_provisioning' NOSUPERUSER BYPASSRLS NOCREATEROLE;
GRANT USAGE ON SCHEMA public TO piju_provisioning;
