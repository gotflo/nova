-- PGlite uniquement. La pile Supabase fournit déjà ces rôles et ce schéma.
do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  is_anonymous boolean not null default false,
  created_at timestamptz not null default now(),
  email text unique
);
create table if not exists auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Les tests et le serveur local positionnent ces valeurs dans une transaction.
-- La signature et l'expiration du jeton sont l'affaire de la couche d'authentification.
create or replace function auth.jwt() returns jsonb
  language sql stable set search_path = '' as $$
    select nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  $$;
create or replace function auth.uid() returns uuid
  language sql stable set search_path = '' as $$
    select (auth.jwt() ->> 'sub')::uuid;
  $$;
grant usage on schema auth, public to authenticated, anon;
