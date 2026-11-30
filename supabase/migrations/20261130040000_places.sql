-- A stop can be an idea, or one of several places, and each hunt settles where.
alter table public.locations add column choose boolean not null default false, add column options jsonb not null default '[]';

-- Separate from hunts, which players can read before the hunt opens.
create table public.hunt_places (
	hunt_id uuid primary key references public.hunts on delete cascade,
	area jsonb,
	places jsonb not null default '{}'
);
alter table public.hunt_places enable row level security;
create policy "organisers manage places" on public.hunt_places for all to authenticated using ((select public.is_organiser())) with check ((select public.is_organiser()));
create policy "players read places once open" on public.hunt_places for select to authenticated
	using (hunt_id in (select public.my_hunt_ids()) and exists (select 1 from public.hunts h where h.id = hunt_id and h.status <> 'draft'));
revoke all on public.hunt_places from anon, authenticated;
grant select, insert, update on public.hunt_places to authenticated;
alter publication supabase_realtime add table public.hunt_places;

create or replace function public.hunt_options(hid uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
		-- Only worth asking about driving if it would change anything
		'travel', jsonb_typeof(s -> 'maxKm') = 'number' and (s -> 'driveKm') is distinct from (s -> 'maxKm')
			and (select count(*) > 1 from jsonb_array_elements(coalesce(c -> 'stops', '[]')) x
			where (jsonb_typeof(x -> 'location' -> 'lat') = 'number' and jsonb_typeof(x -> 'location' -> 'lng') = 'number') or coalesce((x ->> 'choose')::boolean, false)));
end $$;
