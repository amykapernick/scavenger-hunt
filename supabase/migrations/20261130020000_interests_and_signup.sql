-- Interests, needs and each team's own list of stops, plus teams signing themselves up.

alter table public.locations add column region text not null default '', add column duration_min int;
-- Set by the organiser. Otherwise a team's list is fixed by its first 'start' event.
alter table public.teams add column plan jsonb;
alter table public.hunts add column signup_code text unique;

alter table public.events drop constraint events_type_check, drop constraint events_payload_check;
alter table public.events
	add constraint events_type_check check (type in ('start','answer','hint','photo','skip','leave','opt','org_complete','org_skip_stop','org_score','org_review','org_hint')),
	add constraint events_payload_check check (pg_column_size(payload) < 24000);

-- Needs can be personal, so teammates only ever get the team's combined choices.
create table public.player_choices (
	player_id uuid primary key references public.players on delete cascade,
	team_id uuid not null references public.teams on delete cascade,
	interests text[] not null default '{}' check (cardinality(interests) <= 40),
	needs text[] not null default '{}' check (cardinality(needs) <= 40),
	driving boolean not null default false
);
alter table public.player_choices enable row level security;
create policy "organisers read choices" on public.player_choices for select to authenticated using ((select public.is_organiser()));
create policy "players manage own choices" on public.player_choices for all to authenticated
	using (player_id in (select id from public.players where user_id = (select auth.uid())))
	with check (exists (select 1 from public.players p where p.id = player_id and p.user_id = (select auth.uid()) and p.team_id = player_choices.team_id));
revoke all on public.player_choices from anon, authenticated;
grant select, insert, update, delete on public.player_choices to authenticated;

-- { interests: { name: how many players }, needs: [...], driving: everyone is happy to }
create function public.team_choices(tid uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
	if not (public.is_organiser() or tid in (select public.my_team_ids())) then raise exception 'Not your team'; end if;
	return jsonb_build_object(
		'interests', (select coalesce(jsonb_object_agg(i, n), '{}') from (select i, count(*) n from public.player_choices c, unnest(c.interests) i where c.team_id = tid group by i) x),
		'needs', (select coalesce(jsonb_agg(distinct n), '[]') from public.player_choices c, unnest(c.needs) n where c.team_id = tid),
		'driving', (select coalesce(bool_and(coalesce(c.driving, false)), false) from public.players p left join public.player_choices c on c.player_id = p.id where p.team_id = tid));
end $$;

-- What players can choose from, available before the hunt opens. Nothing about the stops themselves.
create function public.hunt_options(hid uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
	c jsonb;
	s jsonb;
begin
	if not (public.is_organiser() or hid in (select public.my_hunt_ids())) then raise exception 'Not your hunt'; end if;
	select k.content, coalesce(k.content -> 'settings', '{}') || h.settings into c, s
		from public.hunts h join public.route_packages k on k.version_id = h.version_id where h.id = hid;
	return jsonb_build_object(
		'personalise', case when s ->> 'flow' = 'branching' then 'off' else coalesce(s ->> 'personalise', 'off') end,
		'interests', coalesce(c -> 'interests', '[]'), 'needs', coalesce(c -> 'needs', '[]'),
		'regions', (select count(distinct x ->> 'region') > 1 from jsonb_array_elements(coalesce(c -> 'stops', '[]')) x where coalesce(x ->> 'region', '') <> ''));
end $$;

-- Create a team with the hunt's sign-up code, and join it.
create function public.register_team(code text, team_name text, player_name text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
	h public.hunts%rowtype;
	n int;
	jc text;
	tname text := left(trim(regexp_replace(team_name, '\s+', ' ', 'g')), 40);
begin
	if auth.uid() is null then raise exception 'Not signed in'; end if;
	if tname = '' then raise exception 'Give your team a name'; end if;
	select * into h from public.hunts where signup_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g')) and archived_at is null and status <> 'ended' for update;
	if h.id is null then raise exception 'No hunt has that sign-up code'; end if;
	if h.id in (select public.my_hunt_ids()) then raise exception 'You’re already on a team in this hunt'; end if;
	if exists (select 1 from public.teams where hunt_id = h.id and lower(name) = lower(tname)) then raise exception 'There’s already a team with that name'; end if;
	select count(*) into n from public.teams where hunt_id = h.id;
	if n >= 100 then raise exception 'This hunt is full'; end if;
	jc := translate(upper(left(replace(gen_random_uuid()::text, '-', ''), 10)), '01', 'GH');
	insert into public.teams (hunt_id, name, join_code, start_offset) values (h.id, tname, jc, n);
	return public.join_team(jc, player_name);
end $$;

-- Cleaning up also removes choices.
create or replace function public.clean_hunt(hid uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
	if not public.is_organiser() then raise exception 'Organisers only'; end if;
	if not exists (select 1 from public.hunts where id = hid and status = 'ended') then raise exception 'End the hunt first'; end if;
	delete from public.messages where hunt_id = hid;
	delete from public.team_locations where team_id in (select id from public.teams where hunt_id = hid);
	delete from public.player_choices where team_id in (select id from public.teams where hunt_id = hid);
end $$;

revoke execute on function public.team_choices(uuid), public.hunt_options(uuid), public.register_team(text, text, text) from public, anon;
grant execute on function public.team_choices(uuid), public.hunt_options(uuid), public.register_team(text, text, text) to authenticated;
alter publication supabase_realtime add table public.teams;
