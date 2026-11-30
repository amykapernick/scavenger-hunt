-- Hunts have a start time (nothing shows before it) and a finish time (when to be back; it doesn't cut anyone off).
alter table public.hunts add column starts_at timestamptz, add column ends_at timestamptz;
update public.hunts set starts_at = starts_on::timestamptz, ends_at = ends_on::timestamptz;
alter table public.hunts drop column starts_on, drop column ends_on;

-- Once a hunt is over: remove locations and messages. Photos are deleted through the storage API.
-- Player names, teams, progress and results stay.
create function public.clean_hunt(hid uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
	if not public.is_organiser() then raise exception 'Organisers only'; end if;
	if not exists (select 1 from public.hunts where id = hid and status = 'ended') then raise exception 'End the hunt first'; end if;
	delete from public.messages where hunt_id = hid;
	delete from public.team_locations where team_id in (select id from public.teams where hunt_id = hid);
end $$;
revoke execute on function public.clean_hunt(uuid) from public, anon;
grant execute on function public.clean_hunt(uuid) to authenticated;

create policy "organisers delete photos" on storage.objects for delete to authenticated
	using (bucket_id = 'photos' and (select public.is_organiser()));
