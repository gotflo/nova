-- Les résultats de cette phase décrivent uniquement un aperçu de navigation.
-- Une commande ne contient ni texte de saisie, ni son, ni réponse libre du modèle.
create table public.commands (
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  request_id uuid not null,
  session_id uuid not null,
  signature text not null check (signature ~ '^[a-f0-9]{64}$'),
  status text not null check (status = 'completed'),
  result_refs text[] not null check (
    cardinality(result_refs) = 1 and
    result_refs <@ array['today','tasks','events','notes','expenses']
  ),
  created_at timestamptz not null default now(),
  primary key (owner_id, request_id)
);
create index commands_per_session on public.commands (owner_id, session_id, created_at);
revoke all on public.commands from public, anon, authenticated, service_role;
grant select (owner_id, request_id, status, result_refs, created_at) on public.commands to authenticated;
alter table public.commands enable row level security;
create policy read_own on public.commands for select to authenticated
  using (owner_id = (select nova_private.current_owner()));

create table nova_private.traces (
  operation text not null check (operation = 'preview'),
  duration_ms int not null check (duration_ms >= 0),
  result text not null check (result = 'completed'),
  created_at timestamptz not null default now()
);
create index traces_created on nova_private.traces (created_at);
revoke all on nova_private.traces from public, anon, authenticated, service_role;
alter table nova_private.traces enable row level security;

create function public.nova_command(p_request_id uuid) returns jsonb
  language sql security invoker stable set search_path = '' as $$
    select jsonb_build_object(
      'status', status, 'request_id', request_id, 'target', result_refs[1]
    )
    from public.commands where request_id = p_request_id and owner_id = auth.uid();
  $$;

-- Seule cette opération interne peut modifier le registre. Elle dérive le
-- propriétaire et la session du JWT, même en cas d'appel direct de la RPC.
create function nova_private.record_preview(p_request_id uuid, p_signature text, p_target text)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  started timestamptz := clock_timestamp();
  owner uuid := nova_private.current_owner();
  demo boolean;
  sid uuid;
  previous public.commands%rowtype;
begin
  if owner is null then
    return jsonb_build_object('status', 'unauthorized');
  end if;
  if p_request_id is null or p_signature is null or p_signature !~ '^[a-f0-9]{64}$'
     or p_target is null or p_target not in ('today','tasks','events','notes','expenses') then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- Le verrou est partagé par toutes les requêtes de ce compte jusqu'au commit.
  -- Deux demandes concurrentes ne peuvent pas consommer la même place de quota.
  select is_demo into demo from public.profiles where user_id = owner for update;
  if not found then
    return jsonb_build_object('status', 'unauthorized');
  end if;
  sid := (auth.jwt() ->> 'session_id')::uuid;
  select * into previous from public.commands where owner_id = owner and request_id = p_request_id;
  if found then
    if previous.signature <> p_signature or previous.result_refs[1] <> p_target then
      return jsonb_build_object('status', 'conflict');
    end if;
    return jsonb_build_object('status', previous.status, 'request_id', p_request_id,
                              'target', p_target, 'replayed', true);
  end if;

  if demo and (select count(*) from public.commands where owner_id = owner) >= 10 then
    return jsonb_build_object('status', 'quota_exceeded');
  end if;
  if (select count(*) from public.commands
      where owner_id = owner and session_id = sid
        and created_at > statement_timestamp() - interval '1 minute') >= 5 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.commands (owner_id, request_id, session_id, signature, status, result_refs)
    values (owner, p_request_id, sid, p_signature, 'completed', array[p_target]);
  insert into nova_private.traces (operation, duration_ms, result)
    values ('preview', greatest(0, extract(epoch from (clock_timestamp() - started)) * 1000)::int, 'completed');
  return jsonb_build_object('status', 'completed', 'request_id', p_request_id,
                            'target', p_target, 'replayed', false);
end
$$;

create function public.nova_preview(p_request_id uuid, p_signature text, p_target text)
  returns jsonb language sql security invoker set search_path = '' as $$
    select nova_private.record_preview(p_request_id, p_signature, p_target);
  $$;

revoke all on function public.nova_command(uuid), public.nova_preview(uuid,text,text),
  nova_private.record_preview(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.nova_command(uuid), public.nova_preview(uuid,text,text),
  nova_private.record_preview(uuid,text,text) to authenticated;

-- La RLS coupe les lectures dès l'échéance. Cette maintenance enlève ensuite
-- les comptes anonymes, sessions, profils et données par suppression en cascade.
create function nova_private.purge_expired() returns void
  language plpgsql security invoker set search_path = '' as $$
begin
  delete from auth.users u using public.profiles p
    where p.user_id = u.id and u.is_anonymous and p.is_demo
      and p.created_at <= statement_timestamp() - interval '24 hours';
  -- Un compte dont l'identité a changé ne conserve jamais les données d'une démo.
  delete from public.profiles
    where is_demo and created_at <= statement_timestamp() - interval '24 hours';
  delete from nova_private.traces where created_at <= statement_timestamp() - interval '7 days';
end
$$;
revoke all on function nova_private.purge_expired() from public, anon, authenticated, service_role;

-- Activer pg_cron avant les migrations sur Supabase. En local sans extension,
-- l'hôte privé appelle la même fonction de maintenance avec le rôle d'installation.
do $$
begin
  if exists (select from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('nova-cleanup', '*/5 * * * *', 'select nova_private.purge_expired()');
  end if;
end
$$;
