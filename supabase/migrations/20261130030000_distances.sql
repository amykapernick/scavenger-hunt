-- Stops are kept together by real distance rather than named regions.
-- locations.region stays as a label for the area a place is in.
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
		'travel', jsonb_typeof(s -> 'maxKm') = 'number' and (select count(*) > 1 from jsonb_array_elements(coalesce(c -> 'stops', '[]')) x
			where jsonb_typeof(x -> 'location' -> 'lat') = 'number' and jsonb_typeof(x -> 'location' -> 'lng') = 'number'));
end $$;
