-- Phase 4. Les notes, les dépenses et les rendez-vous suivent les règles des tâches :
-- propriétaire déduit de la session, version vérifiée et lot entièrement annulé au
-- moindre échec. Migration additive, aucune donnée existante n'est modifiée.

-- Deux créneaux contigus sont permis, jamais deux créneaux qui se chevauchent.
create function nova_private.keep_slot_free() returns trigger
  language plpgsql security invoker set search_path = '' as $$
begin
  -- Deux écritures simultanées du même compte passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('nova-agenda:' || new.owner_id::text, 0));
  if exists (
    select 1 from public.events e
    where e.owner_id = new.owner_id and e.id <> new.id
      and e.starts_at < new.ends_at and e.ends_at > new.starts_at
  ) then
    raise sqlstate 'N0002';
  end if;
  return new;
end
$$;
revoke all on function nova_private.keep_slot_free() from public, anon, authenticated, service_role;
create trigger keep_slot_free before insert or update of starts_at, ends_at on public.events
  for each row execute function nova_private.keep_slot_free();

-- Même forme qu'avant, avec la version et la catégorie utiles aux formulaires.
create or replace function public.nova_space() returns jsonb
  language sql stable security invoker set search_path = '' as $$
    with today as (
      select (statement_timestamp() at time zone 'America/Toronto')::date as d
    )
    select jsonb_build_object(
      'profile', to_jsonb(p),
      'tasks', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at,t.id)
                          from public.tasks t where t.owner_id = p.user_id), '[]'::jsonb),
      'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.updated_at desc,n.id)
                          from public.notes n where n.owner_id = p.user_id), '[]'::jsonb),
      'events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
          'version', e.version
        ) order by e.starts_at,e.id)
        from public.events e
        where e.owner_id = p.user_id
          and e.starts_at >= (d::timestamp at time zone p.timezone)
          and e.starts_at < ((d + 1)::timestamp at time zone p.timezone)
      ), '[]'::jsonb),
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'label', x.label, 'amount_cents', x.amount_cents, 'spent_on', x.spent_on,
          'category', x.category, 'version', x.version
        ) order by x.created_at,x.id)
        from public.expenses x where x.owner_id = p.user_id and x.spent_on = d
      ), '[]'::jsonb),
      'day', jsonb_build_object('date', d, 'total_cents', public.nova_total_cents(d, d + 1))
    )
    from public.profiles p cross join today where p.user_id = auth.uid();
  $$;

-- Agenda et dépenses d'une période civile à Toronto, borne de fin exclue.
-- Le total vient de la base, jamais d'une addition faite à l'écran.
create function public.nova_period(p_from date, p_until date) returns jsonb
  language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object(
      'from', p_from,
      'until', p_until,
      'events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
          'version', e.version
        ) order by e.starts_at,e.id)
        from public.events e
        where e.owner_id = p.user_id
          and e.starts_at >= (p_from::timestamp at time zone p.timezone)
          and e.starts_at < (p_until::timestamp at time zone p.timezone)
      ), '[]'::jsonb),
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'label', x.label, 'amount_cents', x.amount_cents, 'spent_on', x.spent_on,
          'category', x.category, 'version', x.version
        ) order by x.spent_on desc,x.created_at desc,x.id)
        from public.expenses x
        where x.owner_id = p.user_id and x.spent_on >= p_from and x.spent_on < p_until
      ), '[]'::jsonb),
      'total_cents', public.nova_total_cents(p_from, p_until)
    )
    from public.profiles p
    where p.user_id = auth.uid() and p_until > p_from and p_until - p_from <= 800;
  $$;
revoke all on function public.nova_period(date,date) from public, anon, authenticated, service_role;
grant execute on function public.nova_period(date,date) to authenticated;

-- Une ligne par son identifiant, aussi ancienne soit-elle : la confirmer, l'annuler
-- ou reprendre une fiche refusée demande son état actuel.
create function public.nova_item(p_kind text, p_id uuid) returns jsonb
  language sql stable security invoker set search_path = '' as $$
    select case p_kind
      when 'task' then (
        select to_jsonb(t) from public.tasks t where t.owner_id = p.user_id and t.id = p_id)
      when 'note' then (
        select to_jsonb(n) from public.notes n where n.owner_id = p.user_id and n.id = p_id)
      when 'event' then (
        select jsonb_build_object(
          'id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
          'version', e.version
        ) from public.events e where e.owner_id = p.user_id and e.id = p_id)
      when 'expense' then (
        select jsonb_build_object(
          'id', x.id, 'label', x.label, 'amount_cents', x.amount_cents, 'spent_on', x.spent_on,
          'category', x.category, 'version', x.version
        ) from public.expenses x where x.owner_id = p.user_id and x.id = p_id)
    end
    from public.profiles p where p.user_id = auth.uid();
  $$;
revoke all on function public.nova_item(text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.nova_item(text,uuid) to authenticated;

-- Le registre des demandes ne sert qu'à reprendre une réponse perdue.
create or replace function nova_private.purge_expired() returns void
  language plpgsql security invoker set search_path = '' as $$
begin
  delete from auth.users u using public.profiles p
    where p.user_id = u.id and u.is_anonymous and p.is_demo
      and p.created_at <= statement_timestamp() - interval '24 hours';
  delete from public.profiles
    where is_demo and created_at <= statement_timestamp() - interval '24 hours';
  delete from nova_private.traces where created_at <= statement_timestamp() - interval '7 days';
  delete from public.commands where created_at <= statement_timestamp() - interval '30 days';
end
$$;

-- Seule la fonction local_command appelle cet auxiliaire, avec l'identité vérifiée.
-- p_mode : 'normal' sans suppression, 'confirmed' pour une suppression approuvée,
-- 'undo' pour défaire le dernier lot, limité à ce qui vient d'être créé.
drop function nova_private.apply_actions(uuid,jsonb,boolean);
create function nova_private.apply_actions(
  p_owner uuid, p_actions jsonb, p_mode text, out items jsonb, out target text
) language plpgsql security invoker set search_path = '' as $$
declare
  a jsonb;
  op text;
  kind text;
  item uuid;
  fields text[];
  needed text[];
  count_actions int := jsonb_array_length(p_actions);
begin
  items := '[]'::jsonb;
  if count_actions not between 1 and 3 then
    raise sqlstate '22023';
  end if;
  for a in select * from jsonb_array_elements(p_actions) loop
    if jsonb_typeof(a) <> 'object' then
      raise sqlstate '22023';
    end if;
    op := a ->> 'name';
    item := null;

    -- Liste fermée des champs, puis des champs dont un au moins est exigé.
    needed := null;
    case op
      when 'create_task' then fields := array['title','priority','due_date','status'];
      when 'update_task' then
        needed := array['title','priority','due_date','status'];
        fields := array['id','version'] || needed;
      when 'create_note' then fields := array['title','body'];
      when 'update_note' then
        needed := array['title','body','append'];
        fields := array['id','version'] || needed;
      when 'add_expense' then fields := array['label','amount_cents','spent_on','category'];
      when 'update_expense' then
        needed := array['label','amount_cents','spent_on','category'];
        fields := array['id','version'] || needed;
      when 'create_event' then fields := array['title','starts_at','ends_at'];
      when 'update_event' then
        needed := array['title','starts_at','ends_at'];
        fields := array['id','version'] || needed;
      when 'delete_task','delete_note','delete_expense','delete_event' then
        fields := array['id','version'];
      when 'set_theme' then fields := array['theme'];
      when 'navigate' then fields := array['target'];
      when 'list_tasks','list_events','find_notes','sum_expenses','get_day' then
        fields := '{}';
      else raise sqlstate '22023';
    end case;
    if a - 'name' - fields <> '{}'::jsonb or (needed is not null and not (a ?| needed)) then
      raise sqlstate '22023';
    end if;

    if 'id' = any(fields) and (
      jsonb_typeof(a->'id') is distinct from 'string' or
      jsonb_typeof(a->'version') is distinct from 'number' or
      (a->>'version') !~ '^[1-9][0-9]*$'
    ) then
      raise sqlstate '22023';
    end if;
    if (a ? 'title' and (jsonb_typeof(a->'title') <> 'string' or (a->>'title') !~ '[^[:space:]]'))
       or (a ? 'label' and (jsonb_typeof(a->'label') <> 'string' or (a->>'label') !~ '[^[:space:]]'))
       or (a ? 'body' and jsonb_typeof(a->'body') <> 'string')
       or (a ? 'append' and (jsonb_typeof(a->'append') <> 'string' or a ? 'body'))
       or (a ? 'category' and jsonb_typeof(a->'category') <> 'string')
       or (a ? 'priority' and jsonb_typeof(a->'priority') <> 'string')
       or (a ? 'status' and jsonb_typeof(a->'status') <> 'string')
       or (a ? 'amount_cents' and (jsonb_typeof(a->'amount_cents') <> 'number'
           or (a->>'amount_cents') !~ '^[1-9][0-9]{0,8}$'))
       or (a ? 'due_date' and a->'due_date' <> 'null'::jsonb and
           (a->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       or (a ? 'spent_on' and
           coalesce(a->>'spent_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       or (a ? 'starts_at') <> (a ? 'ends_at')
       or (a ? 'starts_at' and (coalesce(a->>'starts_at','') || ' ' || coalesce(a->>'ends_at',''))
           !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?Z ?){2}$') then
      raise sqlstate '22023';
    end if;

    case op
      when 'create_task' then
        kind := 'task';
        insert into public.tasks(owner_id,title,priority,due_date,status)
          values (p_owner, a->>'title', coalesce(a->>'priority','normal'), (a->>'due_date')::date,
                  coalesce(a->>'status','pending'))
          returning id into item;
      when 'update_task' then
        kind := 'task';
        update public.tasks set
          title = coalesce(a->>'title', title),
          priority = coalesce(a->>'priority', priority),
          due_date = case when a ? 'due_date' then (a->>'due_date')::date else due_date end,
          status = coalesce(a->>'status', status)
          where owner_id = p_owner and id = (a->>'id')::uuid and version = (a->>'version')::int
          returning id into item;
      when 'create_note' then
        kind := 'note';
        insert into public.notes(owner_id,title,body)
          values (p_owner, a->>'title', coalesce(a->>'body',''))
          returning id into item;
      when 'update_note' then
        kind := 'note';
        update public.notes set
          title = coalesce(a->>'title', title),
          body = case
            when a ? 'append' then concat_ws(E'\n', nullif(body,''), a->>'append')
            else coalesce(a->>'body', body) end
          where owner_id = p_owner and id = (a->>'id')::uuid and version = (a->>'version')::int
          returning id into item;
      when 'add_expense' then
        kind := 'expense';
        insert into public.expenses(owner_id,label,amount_cents,spent_on,category)
          values (p_owner, a->>'label', (a->>'amount_cents')::int,
                  coalesce((a->>'spent_on')::date, (now() at time zone 'America/Toronto')::date),
                  coalesce(a->>'category','Autre'))
          returning id into item;
      when 'update_expense' then
        kind := 'expense';
        update public.expenses set
          label = coalesce(a->>'label', label),
          amount_cents = coalesce((a->>'amount_cents')::int, amount_cents),
          spent_on = coalesce((a->>'spent_on')::date, spent_on),
          category = coalesce(a->>'category', category)
          where owner_id = p_owner and id = (a->>'id')::uuid and version = (a->>'version')::int
          returning id into item;
      when 'create_event' then
        kind := 'event';
        insert into public.events(owner_id,title,starts_at,ends_at)
          values (p_owner, a->>'title', (a->>'starts_at')::timestamptz, (a->>'ends_at')::timestamptz)
          returning id into item;
      when 'update_event' then
        kind := 'event';
        update public.events set
          title = coalesce(a->>'title', title),
          starts_at = coalesce((a->>'starts_at')::timestamptz, starts_at),
          ends_at = coalesce((a->>'ends_at')::timestamptz, ends_at)
          where owner_id = p_owner and id = (a->>'id')::uuid and version = (a->>'version')::int
          returning id into item;
      when 'delete_task','delete_note','delete_expense','delete_event' then
        if p_mode = 'normal' or (p_mode = 'confirmed' and count_actions <> 1) then
          raise sqlstate '22023';
        end if;
        kind := split_part(op, '_', 2);
        execute format('delete from public.%I where owner_id = $1 and id = $2 and version = $3
          and ($4 or (version = 1 and created_at > statement_timestamp() - interval ''10 minutes''))
          returning id', kind || 's')
          into item
          using p_owner, (a->>'id')::uuid, (a->>'version')::int, p_mode = 'confirmed';
      when 'set_theme' then
        -- « Système » n'est rendu que par l'annulation.
        if coalesce(a->>'theme','') not in ('light','dark')
           and not (p_mode = 'undo' and a->>'theme' = 'system') then
          raise sqlstate '22023';
        end if;
        update public.profiles set theme = a->>'theme' where user_id = p_owner;
        continue;
      when 'navigate' then
        if coalesce(a->>'target','') not in ('today','tasks','events','expenses','notes') then
          raise sqlstate '22023';
        end if;
        target := a->>'target';
        continue;
      else
        target := case op
          when 'list_tasks' then 'tasks'
          when 'list_events' then 'events'
          when 'find_notes' then 'notes'
          when 'sum_expenses' then 'expenses'
          else 'today' end;
        continue;
    end case;
    -- La ligne a changé, n'existe plus ou n'appartient pas à cette personne.
    if item is null then raise sqlstate 'N0001'; end if;
    items := items || jsonb_build_object('name', op, 'kind', kind, 'id', item);
  end loop;
end
$$;
revoke all on function nova_private.apply_actions(uuid,jsonb,text)
  from public, anon, authenticated, service_role;

-- Le protocole de la phase 3 ne change pas : réservation, limite de débit, reprise
-- sans doublon. S'y ajoutent la nature de l'élément à supprimer, l'annulation du
-- dernier lot et l'issue « overlap » pour un créneau déjà pris.
create or replace function nova_private.local_command(p_op text, p_payload jsonb)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := nova_private.current_owner();
  sid uuid;
  rid uuid;
  sig text := p_payload->>'signature';
  manual boolean := false;
  undo boolean := false;
  previous public.commands%rowtype;
  actions jsonb := p_payload->'actions';
  plan bytea;
  approval bytea;
  relation text;
  found_id uuid;
  done jsonb;
  last_task uuid;
  destination text;
  outcome text;
begin
  -- Le même verrou que pour les aperçus protège la clé et la limite de débit.
  perform 1 from public.profiles where user_id = owner and not is_demo for update;
  if not found then return '{"status":"unauthorized"}'::jsonb; end if;
  sid := (auth.jwt()->>'session_id')::uuid;

  if jsonb_typeof(p_payload) is distinct from 'object'
     or jsonb_typeof(p_payload->'request_id') is distinct from 'string'
     or p_op is null or p_op not in ('status','reserve','cancel','finish','prepare_delete','apply') then
    return '{"status":"invalid"}'::jsonb;
  end if;
  rid := (p_payload->>'request_id')::uuid;
  if p_op <> 'status' and (jsonb_typeof(p_payload->'signature') is distinct from 'string'
    or sig !~ '^[0-9a-f]{64}$') then
    return '{"status":"invalid"}'::jsonb;
  end if;
  if p_payload - (case p_op
    when 'status' then array['request_id']
    when 'apply' then array['request_id','signature','manual','actions','confirmation_id','undo']
    when 'prepare_delete' then
      array['request_id','signature','manual','kind','id','version','confirmation_id']
    else array['request_id','signature'] end) <> '{}'::jsonb then
    return '{"status":"invalid"}'::jsonb;
  end if;

  if p_op in ('apply','prepare_delete') then
    if jsonb_typeof(p_payload->'manual') is distinct from 'boolean'
       or (p_payload ? 'undo' and jsonb_typeof(p_payload->'undo') <> 'boolean') then
      return '{"status":"invalid"}'::jsonb;
    end if;
    manual := (p_payload->>'manual')::boolean;
    undo := coalesce((p_payload->>'undo')::boolean, false);
    if undo and (not manual or p_payload ? 'confirmation_id') then
      return '{"status":"invalid"}'::jsonb;
    end if;
    if p_payload ? 'confirmation_id' then
      if jsonb_typeof(p_payload->'confirmation_id') <> 'string' then
        return '{"status":"invalid"}'::jsonb;
      end if;
      approval := sha256(uuid_send((p_payload->>'confirmation_id')::uuid));
    end if;
    if p_op = 'prepare_delete' then
      relation := case coalesce(p_payload->>'kind','task')
        when 'task' then 'tasks' when 'note' then 'notes'
        when 'expense' then 'expenses' when 'event' then 'events' end;
      if approval is null or relation is null
        or jsonb_typeof(p_payload->'id') is distinct from 'string'
        or jsonb_typeof(p_payload->'version') is distinct from 'number' then
        return '{"status":"invalid"}'::jsonb;
      end if;
      actions := jsonb_build_array(jsonb_build_object(
        'name','delete_' || coalesce(p_payload->>'kind','task'),
        'id',p_payload->'id','version',p_payload->'version'));
    elsif jsonb_typeof(actions) is distinct from 'array' then
      return '{"status":"invalid"}'::jsonb;
    end if;
    plan := sha256(convert_to(actions::text, 'UTF8'));
  end if;

  select * into previous from public.commands where owner_id = owner and request_id = rid;
  if found then
    -- Une demande dont la réponse s'est perdue ne reste pas « en cours » pour toujours :
    -- l'écriture aurait déjà clos la ligne dans la même transaction.
    if previous.status = 'pending' and previous.kind <> 'preview'
       and coalesce(previous.confirm_until, previous.created_at + interval '2 minutes')
           <= clock_timestamp() then
      update public.commands set status = 'cancelled', confirmation_hash = null, confirm_until = null
        where owner_id = owner and request_id = rid;
      previous.status := 'cancelled';
    end if;
    if previous.kind = 'preview' or previous.session_id <> sid then
      return jsonb_build_object('status',case when p_op = 'status' then 'not_found' else 'conflict' end);
    end if;
    if (p_op <> 'status' and previous.signature <> sig)
       or (p_op not in ('status','cancel') and (previous.kind = 'manual') <> manual)
       or (p_op = 'apply' and previous.status = 'completed' and previous.plan_hash is distinct from plan)
       or (p_op = 'finish' and previous.plan_hash is not null) then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if p_op in ('status','reserve') or previous.status <> 'pending' then
      return jsonb_strip_nulls(jsonb_build_object(
        'status', previous.status, 'task_id', previous.task_id, 'target', previous.result_refs[1],
        'replayed', case when p_op <> 'status' then true end
      ));
    end if;
  else
    if p_op = 'status' then return '{"status":"not_found"}'::jsonb; end if;
    if p_op <> 'reserve' and not manual then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if not manual and (select count(*) from public.commands
        where owner_id = owner and session_id = sid and kind = 'local'
          and created_at > statement_timestamp() - interval '1 minute') >= 5 then
      return '{"status":"rate_limited"}'::jsonb;
    end if;
    insert into public.commands(owner_id,request_id,session_id,signature,status,kind,result_refs)
      values(owner,rid,sid,sig,'pending',case when manual then 'manual' else 'local' end,'{}');
    if p_op = 'reserve' then
      return '{"status":"reserved","replayed":false}'::jsonb;
    end if;
  end if;

  -- Les données métier forment un sous-bloc atomique. Même si la deuxième
  -- écriture échoue, le registre peut encore clore la réservation.
  begin
    if p_op = 'prepare_delete' then
      if previous.confirmation_hash is not null then
        return '{"status":"conflict"}'::jsonb;
      end if;
      execute format('select id from public.%I where owner_id = $1 and id = $2 and version = $3', relation)
        into found_id using owner, (p_payload->>'id')::uuid, (p_payload->>'version')::int;
      if found_id is null then raise sqlstate 'N0001'; end if;
      update public.commands set confirmation_hash = approval, plan_hash = plan,
        confirm_until = clock_timestamp() + interval '60 seconds'
        where owner_id = owner and request_id = rid;
      return jsonb_strip_nulls(jsonb_build_object('status','reserved',
        'task_id',case when relation = 'tasks' then found_id end));
    elsif p_op = 'apply' then
      if previous.confirmation_hash is distinct from approval
         or (approval is not null and (previous.confirm_until <= clock_timestamp()
             or previous.plan_hash is distinct from plan)) then
        raise sqlstate 'N0001';
      end if;
      select * into done,destination from nova_private.apply_actions(owner, actions,
        case when undo then 'undo' when approval is not null then 'confirmed' else 'normal' end);
      select (x.value->>'id')::uuid into last_task
        from jsonb_array_elements(done) with ordinality x(value,position)
        where x.value->>'kind' = 'task' and x.value->>'name' <> 'delete_task'
        order by x.position desc limit 1;
    end if;
    outcome := case when p_op = 'cancel' then 'cancelled' else 'completed' end;
  exception
    when sqlstate 'N0001' then outcome := 'conflict';
    when sqlstate 'N0002' then outcome := 'overlap';
    when data_exception or integrity_constraint_violation then outcome := 'invalid';
  end;
  if outcome <> 'completed' then
    done := null;
    last_task := null;
    destination := null;
  end if;
  update public.commands set
    status = case when outcome = 'completed' then 'completed' else 'cancelled' end,
    task_id = last_task, plan_hash = plan, confirmation_hash = null, confirm_until = null,
    result_refs = case when destination is null then '{}'::text[] else array[destination] end
    where owner_id = owner and request_id = rid;
  return jsonb_strip_nulls(jsonb_build_object(
    'status',outcome,'task_id',last_task,'target',destination,'items',done,'replayed',false
  ));
exception
  when data_exception then return '{"status":"invalid"}'::jsonb;
end
$$;
