#!/usr/bin/env bash
# Real pg_dump + age + pg_restore against two disposable local databases only.
set -euo pipefail
umask 077
root=$(mktemp -d)
trap 'pg_ctl -D "$root/pg" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGPASSFILE PGPASSWORD PGOPTIONS PGSSLROOTCERT
export PGHOST=127.0.0.1 PGPORT=55437 PGUSER="$(id -un)" PGDATABASE=postgres PGSSLMODE=disable
initdb -D "$root/pg" --auth-local=trust --auth-host=trust >/dev/null
pg_ctl -D "$root/pg" -l "$root/server.log" -o "-h 127.0.0.1 -p 55437 -k $root" -w start >/dev/null
psql -X -v ON_ERROR_STOP=1 -q <<'SQL'
create role anon;
create role gembay_backup login bypassrls;
create database gembay_backup_fixture;
create database gembay_restore_fixture;
SQL
PGDATABASE=gembay_backup_fixture psql -X -v ON_ERROR_STOP=1 -q <<'SQL'
create table public.ledger(id int primary key, nano bigint not null check(nano>=0), tx text unique);
insert into public.ledger values(1,123456789,'fixture-unique');
alter table public.ledger enable row level security;
revoke all on public.ledger from public,anon;
grant usage on schema public to gembay_backup;
grant select on public.ledger to gembay_backup;
SQL
age-keygen -o "$root/key" 2>/dev/null
export BACKUP_AGE_RECIPIENT="$(age-keygen -y "$root/key")"
export GEMBAY_BACKUP_MODE=fixture PGDATABASE=gembay_backup_fixture PGUSER=gembay_backup
bash scripts/backup/encrypted-dump.sh "$root/ledger.dump.age"
if bash scripts/backup/encrypted-dump.sh "$root/ledger.dump.age"; then echo "Overwrite protection failed"; exit 1; fi
if BACKUP_AGE_RECIPIENT=invalid bash scripts/backup/encrypted-dump.sh "$root/bad.dump.age"; then echo "Invalid key accepted"; exit 1; fi
test ! -e "$root/bad.dump.age"
if GEMBAY_BACKUP_MODE=production bash scripts/backup/encrypted-dump.sh "$root/wrong.dump.age"; then echo "Wrong environment accepted"; exit 1; fi
test ! -e "$root/wrong.dump.age"
age-keygen -o "$root/wrongkey" 2>/dev/null
if age --decrypt -i "$root/wrongkey" "$root/ledger.dump.age" >/dev/null 2>&1; then echo "Wrong key decrypted archive"; exit 1; fi
# The source and target are isolated fixture DBs; no production URL is accepted here.
age --decrypt -i "$root/key" "$root/ledger.dump.age" > "$root/fixture.dump"
export PGUSER="$(id -un)" PGDATABASE=gembay_restore_fixture
pg_restore --exit-on-error --clean --if-exists --no-owner --dbname=gembay_restore_fixture "$root/fixture.dump"
psql -X -v ON_ERROR_STOP=1 -q <<'SQL'
do $check$ begin
 if (select nano from public.ledger where id=1) is distinct from 123456789::bigint then raise exception 'Restore balance mismatch'; end if;
 if not (select relrowsecurity from pg_class where oid='public.ledger'::regclass) then raise exception 'RLS missing'; end if;
 if has_table_privilege('anon','public.ledger','SELECT') then raise exception 'Anonymous access'; end if;
 begin
 insert into public.ledger values(2,0,'fixture-unique');
 raise exception 'Duplicate accepted';
 exception when unique_violation then null; end;
end $check$;
SQL
echo "Encrypted PostgreSQL backup and isolated restore verified."
