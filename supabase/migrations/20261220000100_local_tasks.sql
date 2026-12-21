-- La journée est civile à Toronto, y compris lorsqu'elle dure 23 ou 25 heures.
-- Conserver la sécurité de l'appelant et la forme des tâches et des notes.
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
          'id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at
        ) order by e.starts_at,e.id)
        from public.events e
        where e.owner_id = p.user_id
          and e.starts_at >= (d::timestamp at time zone p.timezone)
          and e.starts_at < ((d + 1)::timestamp at time zone p.timezone)
      ), '[]'::jsonb),
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'label', x.label, 'amount_cents', x.amount_cents, 'spent_on', x.spent_on
        ) order by x.created_at,x.id)
        from public.expenses x where x.owner_id = p.user_id and x.spent_on = d
      ), '[]'::jsonb),
      'day', jsonb_build_object('date', d, 'total_cents', public.nova_total_cents(d, d + 1))
    )
    from public.profiles p cross join today where p.user_id = auth.uid();
  $$;

-- Unicité commune avec les aperçus de phase 2. Ni texte de commande, ni
-- sortie du modèle, ni jeton de confirmation en clair dans le registre.
alter table public.commands
  drop constraint commands_status_check,
  drop constraint commands_result_refs_check,
  add column kind text not null default 'preview' check (kind in ('preview','local','manual')),
  add column task_id uuid,
  add column plan_hash bytea,
  add column confirmation_hash bytea,
  add column confirm_until timestamptz,
  add check (status in ('pending','completed','cancelled')),
  add check (kind <> 'preview' or (status = 'completed' and cardinality(result_refs) = 1)),
  add check (cardinality(result_refs) <= 1 and
    result_refs <@ array['today','tasks','events','notes','expenses']),
  add check ((confirmation_hash is null) = (confirm_until is null));

-- L'appelant authentifié n'a aucun droit d'exécution sur cet auxiliaire.
-- Seule la RPC contrôlée ci-dessous lui fournit l'identité et l'autorisation
-- d'effacer. Toute exception interrompt le lot entier, même à la 3e action.
create function nova_private.apply_actions(
  p_owner uuid, p_actions jsonb, p_confirmed boolean, out task_id uuid, out target text
) language plpgsql security invoker set search_path = '' as $$
declare
  a jsonb;
  op text;
  count_actions int := jsonb_array_length(p_actions);
begin
  if count_actions not between 1 and 3 then
    raise sqlstate '22023';
  end if;
  for a in select * from jsonb_array_elements(p_actions) loop
    op := a ->> 'name';
    if jsonb_typeof(a) <> 'object' or op is null then
      raise sqlstate '22023';
    end if;

    if op in ('update_task','delete_task') and (
      jsonb_typeof(a->'id') is distinct from 'string' or
      jsonb_typeof(a->'version') is distinct from 'number' or
      (a->>'version') !~ '^[1-9][0-9]*$'
    ) then
      raise sqlstate '22023';
    end if;
    if (a ? 'title' and (jsonb_typeof(a->'title') <> 'string' or (a->>'title') !~ '[^[:space:]]'))
       or (a ? 'priority' and jsonb_typeof(a->'priority') <> 'string')
       or (a ? 'status' and jsonb_typeof(a->'status') <> 'string')
       or (a ? 'due_date' and a->'due_date' <> 'null'::jsonb and
           (a->>'due_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
      raise sqlstate '22023';
    end if;

    case op
      when 'create_task' then
        if a - array['name','title','priority','due_date'] <> '{}'::jsonb then
          raise sqlstate '22023';
        end if;
        insert into public.tasks(owner_id,title,priority,due_date)
          values (p_owner, a->>'title', coalesce(a->>'priority','normal'), (a->>'due_date')::date)
          returning id into task_id;
      when 'update_task' then
        if a - array['name','id','version','title','priority','due_date','status'] <> '{}'::jsonb
           or not (a ?| array['title','priority','due_date','status']) then
          raise sqlstate '22023';
        end if;
        update public.tasks set
          title = coalesce(a->>'title', title),
          priority = coalesce(a->>'priority', priority),
          due_date = case when a ? 'due_date' then (a->>'due_date')::date else due_date end,
          status = coalesce(a->>'status', status)
          where owner_id = p_owner and id = (a->>'id')::uuid and version = (a->>'version')::int
          returning id into task_id;
        if not found then raise sqlstate 'N0001'; end if;
      when 'delete_task' then
        if not p_confirmed or count_actions <> 1 or
           a - array['name','id','version'] <> '{}'::jsonb then
          raise sqlstate '22023';
        end if;
        delete from public.tasks
          where owner_id = p_owner and id = (a->>'id')::uuid and version = (a->>'version')::int;
        if not found then raise sqlstate 'N0001'; end if;
      when 'create_note' then
        if count_actions < 2 or a - array['name','title','body'] <> '{}'::jsonb
           or jsonb_typeof(a->'body') is distinct from 'string' then
          raise sqlstate '22023';
        end if;
        insert into public.notes(owner_id,title,body) values (p_owner, a->>'title', a->>'body');
      when 'set_theme' then
        if a - array['name','theme'] <> '{}'::jsonb
           or coalesce(a->>'theme','') not in ('light','dark') then
          raise sqlstate '22023';
        end if;
        update public.profiles set theme = a->>'theme' where user_id = p_owner;
      when 'navigate' then
        if a - array['name','target'] <> '{}'::jsonb or
           coalesce(a->>'target','') not in ('today','tasks','events','expenses','notes') then
          raise sqlstate '22023';
        end if;
        target := a->>'target';
      when 'list_tasks', 'get_day' then
        if a - 'name' <> '{}'::jsonb then raise sqlstate '22023'; end if;
        target := case op when 'get_day' then 'today' else 'tasks' end;
      else
        raise sqlstate '22023';
    end case;
  end loop;
end
$$;
revoke all on function nova_private.apply_actions(uuid,jsonb,boolean)
  from public, anon, authenticated, service_role;

-- Une réservation d'IA reste visible après un appel lent, un refus ou une
-- réponse perdue. Ne jamais maintenir de transaction ouverte pendant Ollama.
create function nova_private.local_command(p_op text, p_payload jsonb)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := nova_private.current_owner();
  sid uuid;
  rid uuid;
  sig text := p_payload->>'signature';
  manual boolean := false;
  previous public.commands%rowtype;
  actions jsonb := p_payload->'actions';
  plan bytea;
  approval bytea;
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
    when 'apply' then array['request_id','signature','manual','actions','confirmation_id']
    when 'prepare_delete' then array['request_id','signature','manual','id','version','confirmation_id']
    else array['request_id','signature'] end) <> '{}'::jsonb then
    return '{"status":"invalid"}'::jsonb;
  end if;

  if p_op in ('apply','prepare_delete') then
    if jsonb_typeof(p_payload->'manual') is distinct from 'boolean' then
      return '{"status":"invalid"}'::jsonb;
    end if;
    manual := (p_payload->>'manual')::boolean;
    if p_payload ? 'confirmation_id' then
      if jsonb_typeof(p_payload->'confirmation_id') <> 'string' then
        return '{"status":"invalid"}'::jsonb;
      end if;
      approval := sha256(uuid_send((p_payload->>'confirmation_id')::uuid));
    end if;
    if p_op = 'prepare_delete' then
      if approval is null or jsonb_typeof(p_payload->'id') is distinct from 'string'
        or jsonb_typeof(p_payload->'version') is distinct from 'number' then
        return '{"status":"invalid"}'::jsonb;
      end if;
      actions := jsonb_build_array(jsonb_build_object(
        'name','delete_task','id',p_payload->'id','version',p_payload->'version'));
    elsif jsonb_typeof(actions) is distinct from 'array' then
      return '{"status":"invalid"}'::jsonb;
    end if;
    plan := sha256(convert_to(actions::text, 'UTF8'));
  end if;

  select * into previous from public.commands where owner_id = owner and request_id = rid;
  if found then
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
      select id into last_task from public.tasks where owner_id = owner
        and id = (p_payload->>'id')::uuid and version = (p_payload->>'version')::int;
      if not found then raise sqlstate 'N0001'; end if;
      update public.commands set confirmation_hash = approval, plan_hash = plan,
        confirm_until = clock_timestamp() + interval '60 seconds'
        where owner_id = owner and request_id = rid;
      return jsonb_build_object('status','reserved','task_id',last_task);
    elsif p_op = 'apply' then
      if previous.confirmation_hash is distinct from approval
         or (approval is not null and (previous.confirm_until <= clock_timestamp()
             or previous.plan_hash is distinct from plan)) then
        raise sqlstate 'N0001';
      end if;
      select * into last_task,destination from
        nova_private.apply_actions(owner, actions, approval is not null);
    end if;
    outcome := case when p_op = 'cancel' then 'cancelled' else 'completed' end;
  exception
    when sqlstate 'N0001' then outcome := 'conflict';
    when data_exception or integrity_constraint_violation then outcome := 'invalid';
  end;
  if outcome <> 'completed' then
    last_task := null;
    destination := null;
  end if;
  update public.commands set
    status = case when outcome = 'completed' then 'completed' else 'cancelled' end,
    task_id = last_task, plan_hash = plan, confirmation_hash = null, confirm_until = null,
    result_refs = case when destination is null then '{}'::text[] else array[destination] end
    where owner_id = owner and request_id = rid;
  return jsonb_strip_nulls(jsonb_build_object(
    'status',outcome,'task_id',last_task,'target',destination,'replayed',false
  ));
exception
  when data_exception then return '{"status":"invalid"}'::jsonb;
end
$$;

create function public.nova_local(p_op text, p_payload jsonb) returns jsonb
  language sql security invoker set search_path = '' as $$
    select nova_private.local_command(p_op, p_payload);
  $$;
revoke all on function public.nova_local(text,jsonb), nova_private.local_command(text,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.nova_local(text,jsonb), nova_private.local_command(text,jsonb)
  to authenticated;
