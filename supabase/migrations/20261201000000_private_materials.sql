-- Private storage foundation only. No file formats, size policy, score formula,
-- or authentication schema are fixed by this infrastructure migration.
begin;
insert into storage.buckets (id, name, public)
values ('study-materials', 'study-materials', false)
on conflict (id) do nothing;

do $$
begin
  if exists (select 1 from storage.buckets where id = 'study-materials' and public) then
    raise exception 'study-materials must be private; inspect the existing bucket before continuing';
  end if;
end $$;
-- No browser access policy is added. A future authenticated server must verify
-- ownership before issuing signed upload/download URLs (Better Auth planned).
commit;
