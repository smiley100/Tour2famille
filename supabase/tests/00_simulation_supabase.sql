-- Simule le minimum de Supabase (schéma auth, rôles) dans un PostgreSQL local, pour tester la migration.
-- psql -f supabase/tests/00_simulation_supabase.sql && psql -d tdf -f supabase/migrations/001_schema.sql && psql -d tdf -f supabase/tests/01_droits.sql
drop database if exists tdf; create database tdf;
\c tdf
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create publication supabase_realtime;
grant usage on schema public to authenticated, anon;
alter default privileges in schema public grant all on tables to authenticated, anon;
alter default privileges in schema public grant all on sequences to authenticated, anon;
