-- Several points within one place, e.g. a lookout and a war memorial in the same park.
alter table public.locations add column points jsonb not null default '[]';
