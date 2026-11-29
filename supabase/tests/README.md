# Schema tests

`run.sh` starts a throwaway Postgres 16, loads small stand-ins for Supabase's `auth` and `storage` schemas (`supabase_stubs.sql`), applies `../migrations`, and runs `rls_test.sql` as different users (owner, sales, engineer, crew, client portal, another company).

```
bash supabase/tests/run.sh          # needs postgres 16 binaries; run as a non-root user
```

With the Supabase CLI you can also run `supabase db reset` locally and then `psql -f supabase/tests/rls_test.sql`.
