-- 001: data e ndryshimit real të eventit (për <lastmod> në sitemap).
-- E sigurt: vetëm shton një kolonë dhe një trigger; nuk fshin e nuk ndryshon të dhëna ekzistuese
-- (përveç se e mbush kolonën e re me created_at). Mund të ekzekutohet disa herë pa problem.
begin;
alter table events add column if not exists updated_at timestamp with time zone;
update events set updated_at = coalesce(created_at, now()) where updated_at is null;
alter table events alter column updated_at set default now();

-- Ndryshon vetëm kur ndryshon përmbajtja publike; jo kur rriten shikimet/klikimet/"po shkoj".
create or replace function events_touch_updated_at() returns trigger language plpgsql as $$
begin
  if (new.name, new.venue, new.city, new.date, new.time, new.type, new.description, new.price, new.image,
      new.gallery_urls, new.artists, new.address, new.lat, new.lng, new.status, new.instagram, new.phone)
     is distinct from
     (old.name, old.venue, old.city, old.date, old.time, old.type, old.description, old.price, old.image,
      old.gallery_urls, old.artists, old.address, old.lat, old.lng, old.status, old.instagram, old.phone) then
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists events_touch_updated_at on events;
create trigger events_touch_updated_at before update on events for each row execute function events_touch_updated_at();
commit;
-- PostgREST: rifresko skemën që ta njohë kolonën e re.
notify pgrst, 'reload schema';
