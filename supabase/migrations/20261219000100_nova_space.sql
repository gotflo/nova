-- Toutes les fonctions qui s'exécutent avec les droits du propriétaire sont
-- dans nova_private, schéma qui doit rester hors des schémas exposés par PostgREST.
create schema nova_private;
revoke all on schema nova_private from public, anon, authenticated, service_role;
grant usage on schema nova_private to authenticated;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  locale text not null default 'fr-CA' check (locale = 'fr-CA'),
  timezone text not null default 'America/Toronto' check (timezone = 'America/Toronto'),
  currency text not null default 'CAD' check (currency = 'CAD'),
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  is_demo boolean not null,
  created_at timestamptz not null default now(),
  unique (user_id, currency)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 300),
  due_date date,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status text not null default 'pending' check (status in ('pending', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1 check (version > 0)
);
create index tasks_owner on public.tasks (owner_id, status, due_date);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 300),
  body text not null default '' check (length(body) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1 check (version > 0)
);
create index notes_owner on public.notes (owner_id, updated_at desc);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  amount_cents int not null check (amount_cents > 0),
  currency text not null default 'CAD',
  label text not null check (length(btrim(label)) between 1 and 300),
  category text not null default 'Autre' check (length(btrim(category)) between 1 and 100),
  spent_on date not null default (now() at time zone 'America/Toronto')::date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1 check (version > 0),
  foreign key (owner_id, currency) references public.profiles(user_id, currency) on delete cascade
);
create index expenses_owner on public.expenses (owner_id, spent_on);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 300),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'America/Toronto' check (timezone = 'America/Toronto'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1 check (version > 0),
  check (ends_at > starts_at)
);
create index events_owner on public.events (owner_id, starts_at);

-- Une identité Supabase ne peut voir qu'un profil attribué à sa création.
-- Une session supprimée est bloquée même si son jeton n'a pas encore expiré.
create function nova_private.current_owner() returns uuid
  language sql stable security definer set search_path = '' as $$
    select p.user_id
    from public.profiles p
    join auth.users u on u.id = p.user_id
    join auth.sessions s on s.user_id = p.user_id
    where p.user_id = auth.uid()
      and s.id::text = auth.jwt() ->> 'session_id'
      and p.is_demo = u.is_anonymous
      and p.is_demo = (auth.jwt() ->> 'is_anonymous')::boolean
      and (not p.is_demo or p.created_at > statement_timestamp() - interval '24 hours');
  $$;
revoke all on function nova_private.current_owner() from public, anon, authenticated, service_role;
grant execute on function nova_private.current_owner() to authenticated;

-- L'attribution du profil ne dépend d'aucune métadonnée modifiable par le client.
create function nova_private.new_user() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, is_demo, created_at)
  values (new.id, new.is_anonymous, coalesce(new.created_at, now()));
  if new.is_anonymous then
    insert into public.tasks (owner_id, title)
      values (new.id, 'Préparer la présentation'), (new.id, 'Faire les courses');
    insert into public.notes (owner_id, title, body) values
      (new.id, 'Idée de voyage', 'Découvrir le parc de la Jacques-Cartier en automne.'),
      (new.id, 'Liste de courses', 'Pommes, pain, lait et café.');
  end if;
  return new;
end
$$;
revoke all on function nova_private.new_user() from public, anon, authenticated, service_role;
create trigger nova_create_profile after insert on auth.users
  for each row execute function nova_private.new_user();
insert into public.profiles (user_id, is_demo, created_at)
  select id, is_anonymous, coalesce(created_at, now()) from auth.users
  on conflict (user_id) do nothing;

create function nova_private.bump_version() returns trigger
  language plpgsql security invoker set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := statement_timestamp();
  return new;
end
$$;
revoke all on function nova_private.bump_version() from public, anon, authenticated, service_role;

-- Supabase peut accorder par défaut des droits larges sur le schéma public.
-- Les grants par colonne protègent aussi les identifiants, dates et versions.
revoke all on public.profiles, public.tasks, public.notes, public.expenses, public.events
  from public, anon, authenticated, service_role;
grant select on public.profiles, public.tasks, public.notes, public.expenses, public.events to authenticated;
alter table public.profiles enable row level security;
create policy read_profile on public.profiles for select to authenticated
  using (user_id = (select nova_private.current_owner()));
grant update (theme) on public.profiles to authenticated;
create policy edit_theme on public.profiles for update to authenticated
  using (user_id = (select nova_private.current_owner()))
  with check (user_id = (select nova_private.current_owner()));

do $$
declare
  relation text;
begin
  foreach relation in array array['tasks','notes','expenses','events'] loop
    execute format('create trigger set_version before update on public.%I
      for each row execute function nova_private.bump_version()', relation);
    execute format('alter table public.%I enable row level security', relation);
    execute format('create policy read_own on public.%I for select to authenticated
      using (owner_id = (select nova_private.current_owner()))', relation);
    -- La démo publique consulte des exemples préparés côté serveur.
    execute format('create policy insert_own on public.%I for insert to authenticated
      with check (owner_id = (select nova_private.current_owner())
        and (select auth.jwt() ->> ''is_anonymous'') = ''false'')', relation);
    execute format('create policy update_own on public.%I for update to authenticated
      using (owner_id = (select nova_private.current_owner())
        and (select auth.jwt() ->> ''is_anonymous'') = ''false'')
      with check (owner_id = (select nova_private.current_owner())
        and (select auth.jwt() ->> ''is_anonymous'') = ''false'')', relation);
  end loop;
end
$$;
grant insert (title, due_date, priority, status), update (title, due_date, priority, status)
  on public.tasks to authenticated;
grant insert (title, body), update (title, body) on public.notes to authenticated;
grant insert (amount_cents, currency, label, category, spent_on), update (amount_cents, label, category, spent_on)
  on public.expenses to authenticated;
grant insert (title, starts_at, ends_at), update (title, starts_at, ends_at)
  on public.events to authenticated;

-- Les deux requêtes s'exécutent avec les droits de l'appelant et ses politiques RLS.
create function public.nova_space() returns jsonb
  language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object(
      'profile', to_jsonb(p),
      'tasks', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at,t.id)
                          from public.tasks t where t.owner_id = p.user_id), '[]'::jsonb),
      'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.updated_at desc,n.id)
                          from public.notes n where n.owner_id = p.user_id), '[]'::jsonb)
    )
    from public.profiles p where p.user_id = auth.uid();
  $$;
create function public.nova_total_cents(p_from date, p_until date) returns bigint
  language sql stable security invoker set search_path = '' as $$
    select coalesce(sum(amount_cents), 0)
    from public.expenses
    where owner_id = auth.uid() and spent_on >= p_from and spent_on < p_until;
  $$;
revoke all on function public.nova_space(), public.nova_total_cents(date,date)
  from public, anon, authenticated, service_role;
grant execute on function public.nova_space(), public.nova_total_cents(date,date) to authenticated;
