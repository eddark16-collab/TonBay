#!/usr/bin/env bash
# Application-schema logical snapshot, encrypted in a stream; no plaintext dump.
set +x
set -euo pipefail
umask 077
die(){ printf '%s\n' "$*" >&2; exit 1; }
mode=${GEMBAY_BACKUP_MODE:-production}
[[ $# == 1 && "$1" == *.dump.age ]] || die "Supply an output .dump.age path."
[[ ! -e "$1" ]] || die "Refusing to overwrite an existing archive."
[[ ${BACKUP_AGE_RECIPIENT:-} =~ ^age1[a-z0-9]{58}$ ]] || die "Configure the owner-held age public recipient."
[[ -z ${PGSERVICE:-} && -z ${PGSERVICEFILE:-} && -z ${PGHOSTADDR:-} && -z ${PGPASSFILE:-} ]] || die "Unexpected PostgreSQL connection overrides."
if [[ "$mode" == production ]]; then
  [[ ${GITHUB_ACTIONS:-} == true && ${GEMBAY_PRIVATE_REPOSITORY:-} == true && ${GITHUB_REF:-} == refs/heads/main ]] || die "Production backups require the approved private repository main workflow."
  [[ ${PGHOST:-} =~ ^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$ && ${PGPORT:-} == 5432 && ${PGDATABASE:-} == postgres && ${PGUSER:-} == gembay_backup.mjdalmcebyupiygesibv && -n ${PGPASSWORD:-} ]] || die "Configure the production session pooler and dedicated read-only backup role."
  export PGSSLMODE=verify-full PGSSLROOTCERT=system
elif [[ "$mode" == fixture ]]; then
  [[ ${PGHOST:-} == 127.0.0.1 && ${PGPORT:-} == 55437 && ${PGDATABASE:-} == gembay_backup_fixture && ${PGUSER:-} == gembay_backup ]] || die "Invalid isolated test database."
  export PGSSLMODE=disable
else
  die "Unknown backup mode."
fi
export PGCONNECT_TIMEOUT=10 PGOPTIONS='-c default_transaction_read_only=on'
command -v pg_dump >/dev/null && command -v age >/dev/null || die "Postgres client and age required."
version=$(pg_dump --version | grep -oE '[0-9]+' | head -1)
[[ "$version" -ge 17 ]] || die "PostgreSQL 17 or newer client required."
dir=$(dirname -- "$1")
[[ -d "$dir" ]] || die "Output directory must already exist."
tmp=$(mktemp "$dir/.gembay-encrypted.XXXXXXXX")
err=$(mktemp "$dir/.gembay-error.XXXXXXXX")
trap 'rm -f -- "$tmp" "$err"' EXIT
# Pipefail is intentional: partial dumps or failed encryption are never published.
if ! { timeout 480 pg_dump --no-password --format=custom --schema=public --lock-wait-timeout=5s | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" >"$tmp"; } 2>"$err"; then
  die "Backup failed; no archive published. Review role, TLS and database availability securely."
fi
[[ -s "$tmp" ]] || die "Empty encrypted archive."
[[ $(head -n 1 "$tmp") == 'age-encryption.org/v1' ]] || die "Encrypted archive header missing."
# No-clobber publication, including concurrent runs.
ln -- "$tmp" "$1" || die "Archive already exists."
printf '%s\n' "Encrypted application backup created."
