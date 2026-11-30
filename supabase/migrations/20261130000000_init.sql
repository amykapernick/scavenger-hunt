-- Scavenger hunt schema. Organisers own all content; players only ever see their own team.

create table public.organisers (
	user_id uuid primary key references auth.users on delete cascade,
	email text not null,
	role text not null default 'organiser' check (role in ('owner', 'organiser')),
	created_at timestamptz not null default now()
);
create table public.organiser_invites (
	email text primary key check (email = lower(email)),
	created_at timestamptz not null default now()
);

create table public.locations (
	id uuid primary key default gen_random_uuid(),
	name text not null,
	address text not null default '',
	notes text not null default '',
	lat double precision,
	lng double precision,
	tags text[] not null default '{}',
	created_at timestamptz not null default now()
);

create table public.routes (
	id uuid primary key default gen_random_uuid(),
	name text not null,
	draft jsonb not null,
	archived_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

-- Published snapshots never change, so old hunts keep the exact route they were played on.
create table public.route_versions (
	id uuid primary key default gen_random_uuid(),
	route_id uuid not null references public.routes,
	version int not null,
	source jsonb not null,
	created_at timestamptz not null default now(),
	unique (route_id, version)
);
-- Separate table so players can read this without being able to read the answers in source.
create table public.route_packages (
	version_id uuid primary key references public.route_versions,
	content jsonb not null
);

create table public.hunts (
	id uuid primary key default gen_random_uuid(),
	name text not null,
	route_id uuid not null references public.routes,
	version_id uuid not null references public.route_versions,
	-- One playing of a route. Teams, players and progress belong here, never to the route.
	starts_on date,
	ends_on date,
	settings jsonb not null default '{}',
	status text not null default 'draft' check (status in ('draft', 'live', 'ended')),
	started_at timestamptz,
	ended_at timestamptz,
	results jsonb,
	archived_at timestamptz,
	created_at timestamptz not null default now()
);
create table public.teams (
	id uuid primary key default gen_random_uuid(),
	hunt_id uuid not null references public.hunts,
	name text not null,
	join_code text not null unique,
	start_offset int not null default 0,
	created_at timestamptz not null default now(),
	unique (id, hunt_id)
);
create table public.players (
	id uuid primary key default gen_random_uuid(),
	team_id uuid not null references public.teams on delete cascade,
	user_id uuid not null references auth.users on delete cascade,
	name text not null check (char_length(name) between 1 and 40),
	last_seen timestamptz not null default now(),
	unique (team_id, user_id)
);
create table public.events (
	id uuid primary key,
	seq bigint generated always as identity,
	hunt_id uuid not null,
	team_id uuid not null,
	player_id uuid references public.players on delete set null,
	type text not null check (type in ('start','answer','hint','photo','skip','leave','org_complete','org_skip_stop','org_score','org_review','org_hint')),
	stop_id text,
	challenge_id text,
	payload jsonb not null default '{}' check (pg_column_size(payload) < 4000),
	at timestamptz not null,
	received_at timestamptz not null default now(),
	foreign key (team_id, hunt_id) references public.teams (id, hunt_id) on delete cascade
);
create index events_team_seq on public.events (team_id, seq);
create index events_hunt_seq on public.events (hunt_id, seq);
create table public.messages (
	id uuid primary key default gen_random_uuid(),
	hunt_id uuid not null references public.hunts on delete cascade,
	team_id uuid references public.teams on delete cascade,
	body text not null check (char_length(body) between 1 and 1000),
	created_at timestamptz not null default now()
);
create index messages_hunt on public.messages (hunt_id, created_at);
create table public.team_locations (
	player_id uuid primary key references public.players on delete cascade,
	team_id uuid not null references public.teams on delete cascade,
	lat double precision not null,
	lng double precision not null,
	accuracy double precision,
	at timestamptz not null default now()
);

-- Helpers ------------------------------------------------------------------
create function public.is_organiser() returns boolean language sql stable security definer set search_path = '' as $$
	select exists (select 1 from public.organisers where user_id = (select auth.uid()))
$$;
create function public.is_owner() returns boolean language sql stable security definer set search_path = '' as $$
	select exists (select 1 from public.organisers where user_id = (select auth.uid()) and role = 'owner')
$$;
create function public.my_team_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
	select team_id from public.players where user_id = (select auth.uid())
$$;
create function public.my_hunt_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
	select t.hunt_id from public.players p join public.teams t on t.id = p.team_id where p.user_id = (select auth.uid())
$$;
create function public.my_version_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
	select r.version_id from public.players p join public.teams t on t.id = p.team_id join public.hunts r on r.id = t.hunt_id
	where p.user_id = (select auth.uid()) and r.status <> 'draft'
$$;
create function public.server_now() returns timestamptz language sql volatile set search_path = '' as $$ select clock_timestamp() $$;

-- First account to sign up on a fresh install becomes the owner; after that, invited emails only.
create function public.claim_organiser() returns text language plpgsql security definer set search_path = '' as $$
declare
	u auth.users%rowtype;
	r text;
begin
	select * into u from auth.users where id = auth.uid();
	if u.id is null or u.email is null or u.email_confirmed_at is null or coalesce(u.is_anonymous, false) then
		return null;
	end if;
	select role into r from public.organisers where user_id = u.id;
	if r is not null then return r; end if;
	lock table public.organisers in exclusive mode;
	if not exists (select 1 from public.organisers) then
		insert into public.organisers (user_id, email, role) values (u.id, lower(u.email), 'owner');
		return 'owner:new';
	end if;
	delete from public.organiser_invites where email = lower(u.email);
	if found then
		insert into public.organisers (user_id, email) values (u.id, lower(u.email));
		return 'organiser';
	end if;
	return null;
end $$;

create function public.join_team(code text, player_name text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
	t public.teams%rowtype;
	p public.players%rowtype;
begin
	if auth.uid() is null then raise exception 'Not signed in'; end if;
	select te.* into t from public.teams te join public.hunts r on r.id = te.hunt_id
		where te.join_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g')) and r.archived_at is null;
	if t.id is null then raise exception 'No team has that code'; end if;
	insert into public.players (team_id, user_id, name) values (t.id, auth.uid(), left(trim(player_name), 40))
		on conflict (team_id, user_id) do update set name = excluded.name, last_seen = now()
		returning * into p;
	return jsonb_build_object('player_id', p.id, 'team_id', t.id, 'hunt_id', t.hunt_id);
end $$;

create function public.touch_player(pid uuid) returns void language sql security definer set search_path = '' as $$
	update public.players set last_seen = now() where id = pid and user_id = auth.uid()
$$;

-- A fast phone clock can't record the future. Organiser events always use server time.
create function public.stamp_event() returns trigger language plpgsql set search_path = '' as $$
begin
	new.received_at := now();
	if new.type like 'org\_%' then new.at := clock_timestamp(); else new.at := least(new.at, clock_timestamp()); end if;
	return new;
end $$;
create trigger stamp_event before insert on public.events for each row execute function public.stamp_event();

create function public.touch_route() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger touch_route before update on public.routes for each row execute function public.touch_route();

-- Publish atomically so version numbers never clash.
create function public.publish_route(rid uuid, src jsonb, pkg jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
	if not public.is_organiser() then raise exception 'Organisers only'; end if;
	perform 1 from public.routes where id = rid for update;
	insert into public.route_versions (route_id, version, source)
		select rid, coalesce(max(version), 0) + 1, src from public.route_versions where route_id = rid returning id into v;
	insert into public.route_packages (version_id, content) values (v, pkg);
	return v;
end $$;

-- Row level security -------------------------------------------------------
alter table public.organisers enable row level security;
alter table public.organiser_invites enable row level security;
alter table public.locations enable row level security;
alter table public.routes enable row level security;
alter table public.route_versions enable row level security;
alter table public.route_packages enable row level security;
alter table public.hunts enable row level security;
alter table public.teams enable row level security;
alter table public.players enable row level security;
alter table public.events enable row level security;
alter table public.messages enable row level security;
alter table public.team_locations enable row level security;

create policy "organisers see organisers" on public.organisers for select to authenticated using ((select public.is_organiser()));
create policy "owner removes organisers" on public.organisers for delete to authenticated using ((select public.is_owner()) and role <> 'owner');
create policy "owner manages invites" on public.organiser_invites for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));

create policy "organisers manage locations" on public.locations for all to authenticated using ((select public.is_organiser())) with check ((select public.is_organiser()));
create policy "organisers manage routes" on public.routes for all to authenticated using ((select public.is_organiser())) with check ((select public.is_organiser()));
create policy "organisers read versions" on public.route_versions for select to authenticated using ((select public.is_organiser()));
create policy "read packages" on public.route_packages for select to authenticated using ((select public.is_organiser()) or version_id in (select public.my_version_ids()));

create policy "organisers manage hunts" on public.hunts for all to authenticated using ((select public.is_organiser())) with check ((select public.is_organiser()));
create policy "players read their hunt" on public.hunts for select to authenticated using (id in (select public.my_hunt_ids()));
create policy "organisers manage teams" on public.teams for all to authenticated using ((select public.is_organiser())) with check ((select public.is_organiser()));
create policy "players read their team" on public.teams for select to authenticated using (id in (select public.my_team_ids()));
create policy "organisers manage players" on public.players for all to authenticated using ((select public.is_organiser())) with check ((select public.is_organiser()));
create policy "players read teammates" on public.players for select to authenticated using (team_id in (select public.my_team_ids()));

create policy "read events" on public.events for select to authenticated using ((select public.is_organiser()) or team_id in (select public.my_team_ids()));
create policy "organisers add events" on public.events for insert to authenticated with check ((select public.is_organiser()) and type like 'org\_%' and player_id is null);
create policy "players add events" on public.events for insert to authenticated with check (
	type not like 'org\_%'
	and exists (select 1 from public.players p where p.id = player_id and p.user_id = (select auth.uid()) and p.team_id = events.team_id)
	and exists (select 1 from public.hunts r where r.id = hunt_id and r.status <> 'draft')
);

create policy "organisers manage messages" on public.messages for all to authenticated using ((select public.is_organiser())) with check ((select public.is_organiser()));
create policy "players read messages" on public.messages for select to authenticated using (
	hunt_id in (select public.my_hunt_ids()) and (team_id is null or team_id in (select public.my_team_ids()))
);
create policy "organisers read locations" on public.team_locations for select to authenticated using ((select public.is_organiser()));
create policy "players manage own location" on public.team_locations for all to authenticated
	using (player_id in (select id from public.players where user_id = (select auth.uid())))
	with check (exists (select 1 from public.players p where p.id = player_id and p.user_id = (select auth.uid()) and p.team_id = team_locations.team_id));

-- Access: nothing for signed-out visitors.
revoke all on all tables in schema public from anon, authenticated;
grant select, delete on public.organisers to authenticated;
grant select, insert, delete on public.organiser_invites to authenticated;
grant select, insert, update, delete on public.locations, public.messages, public.team_locations to authenticated;
grant select, insert, update on public.routes, public.hunts to authenticated;
grant select, insert, update, delete on public.teams to authenticated;
grant select, delete on public.players to authenticated;
grant select on public.route_versions, public.route_packages to authenticated;
grant select, insert on public.events to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- Live updates
alter publication supabase_realtime add table public.events, public.messages, public.hunts, public.team_locations;

-- Storage ------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
	('photos', 'photos', false, 10485760, array['image/jpeg']),
	('assets', 'assets', true, 10485760, array['image/jpeg','image/png','image/webp','image/gif']),
	('shares', 'shares', true, 26214400, array['application/json']);

create policy "organisers manage assets" on storage.objects for all to authenticated
	using (bucket_id in ('assets', 'shares') and (select public.is_organiser())) with check (bucket_id in ('assets', 'shares') and (select public.is_organiser()));
create policy "read team photos" on storage.objects for select to authenticated
	using (bucket_id = 'photos' and ((select public.is_organiser()) or (storage.foldername(name))[2] in (select t::text from public.my_team_ids() t)));
create policy "players upload photos" on storage.objects for insert to authenticated
	with check (bucket_id = 'photos' and (storage.foldername(name))[1] in (select r::text from public.my_hunt_ids() r) and (storage.foldername(name))[2] in (select t::text from public.my_team_ids() t));
