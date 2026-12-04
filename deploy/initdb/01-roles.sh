#!/bin/bash
# Rolet si në Supabase: anon (publiku, vetëm lexim), service_role (serveri), authenticator (PostgREST).
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v pw="$AUTHENTICATOR_PASSWORD" <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS PASSWORD :'pw';
GRANT anon, authenticated, service_role TO authenticator;

-- auth.role() si në Supabase (e përdor trigger-i force_pending_on_insert)
CREATE SCHEMA auth;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'role',
                  nullif(current_setting('request.jwt.claim.role', true), ''))
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
SQL
