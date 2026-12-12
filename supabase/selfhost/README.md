# Self-host Supabase on the VPS

Server: Ubuntu 24.04, 4 cores, 4 GB RAM, 60 GB disk. This is the server you own.
Do not use the free 12 GB server for real orders: the host can stop it at any time.

## What you do (3 steps)

1. In your DNS panel, add an **A record**: `supabase.shegagebeya.com` → your server IP.
2. Log in to the server and run:

```bash
curl -fsSL https://raw.githubusercontent.com/legendroba25-ui/Shega-gebeya/main/supabase/selfhost/setup-vps.sh -o setup-vps.sh
bash setup-vps.sh supabase.shegagebeya.com https://shegagebeya.com
```

3. Paste the last 40 lines of output here. I will read the health of each container and fix what fails.

## Then (I guide you)

- Create the tables: restore `supabase/schema.sql` and the migrations into the new database.
- Copy the rows from the old project with `pg_dump`.
- Put your keys in `.env` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- Test on a preview deploy first. Keep the free project online until the test passes.

## Notes

- Disk is 38 GB. Images stay on R2, so the database has plenty of room.
- RAM is 4 GB, plus 2 GB swap from the script. The full stack idles around 1.5 GB. That is enough for a database of a few hundred MB.
- The server is in Los Angeles. Users in Ethiopia will see about 250 ms per request. A closer region is better if your host allows it.
- Backups are not automatic. After the stack runs, add a nightly `pg_dump`.
