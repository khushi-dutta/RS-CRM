# Reusing the Phase 1B local environment

PostgreSQL 16.16 is retained outside the checkout at C:/Users/Nehal/AppData/Local/RSCRM-PG1B. No Windows service, registry or persistent PATH change. The cluster owner rsverify is dedicated to this disposable cluster. It has administrative rights inside this cluster. Never use these credentials elsewhere. Keep the directory, local logs and user-bound DPAPI credential private.

## Provenance and one-time setup

No local PostgreSQL, Docker, Docker Compose, working WSL or Redis was found. The user authorized portable PostgreSQL. Used the [EDB binary distribution](https://www.enterprisedb.com/download-postgresql-binaries) linked by [PostgreSQL for Windows](https://www.postgresql.org/download/windows/). After interrupted HTTPS downloads, assembled byte ranges from postgresql-16.16-4-windows-x64-binaries.zip into portable.zip. Verified all 378074150 bytes against the [EDB SHA-256 file](https://get.enterprisedb.com/postgresql/postgresql-16.16-4-windows-x64-binaries.zip.sha256) before extraction. Expected digest 0e826c1a89861d42ebd2cbbb39a98a6ee500e5a4777851b28649351813a9dd96.

One-time commands from the portable directory, recorded for provenance only. Do not initialize again. The password was randomly generated and saved using ConvertFrom-SecureString with Windows user protection. The temporary plaintext input was removed immediately. This build requires a filename for --pwfile.

    Get-FileHash portable.zip -Algorithm SHA256
    tar.exe -xf portable.zip pgsql/bin pgsql/lib pgsql/share
    ./pgsql/bin/initdb.exe -D "$p/data" -U rsverify --pwfile=$($temp.FullName) -A scram-sha-256 -E UTF8 --locale=C

After starting as below, created each database with createdb.exe -h 127.0.0.1 -p 55439 -U rsverify followed by its name. Verified empty public schemas, cluster path, host and port before applying existing migrations to each using Node and node_modules/prisma/build/index.js migrate deploy --schema=backend/prisma/schema.prisma from slar-crm. No resets. Do not reapply future migrations without review.

## Start and verify

Use a fresh disposable PowerShell process under the same Windows account from slar-crm with installed workspace dependencies and supported Node 20 or 22. Check for inherited provider credentials and environment files first. Stop if unrelated configuration is present. Never print the connection strings.

    $p = 'C:/Users/Nehal/AppData/Local/RSCRM-PG1B'
    $bin = "$p/pgsql/bin"
    if (Get-NetTCPConnection -LocalPort 55439 -State Listen -ErrorAction SilentlyContinue) { throw 'Port occupied' }
    & "$bin/pg_ctl.exe" -D "$p/data" -l "$p/postgres.log" -o "-h 127.0.0.1 -p 55439" -w start
    if ($LASTEXITCODE) { throw 'Start failed' }
    $pw = [Net.NetworkCredential]::new('',(Get-Content "$p/owner.dpapi" | ConvertTo-SecureString)).Password
    $env:PGPASSWORD = $pw
    $base = "postgresql://rsverify:$pw@127.0.0.1:55439/rs_crm_"
    foreach ($n in 'marketing_test','dashboard_test') {
      & "$bin/psql.exe" -h 127.0.0.1 -p 55439 -U rsverify -d "rs_crm_$n" -Atc "select current_database(),inet_server_addr(),inet_server_port(),current_setting('data_directory')"
    }

Confirm the exact names, loopback, 55439 and the retained data directory. Abort on any discrepancy. Only rs_crm_marketing_test may receive Jest cleanup writes. Never point Jest at rs_crm_dashboard_test.

    $env:DISABLE_REDIS = 'true'
    $env:AI_VOICE_ENABLED = 'false'
    $env:JWT_SECRET = [guid]::NewGuid().ToString()
    $env:JWT_REFRESH_SECRET = [guid]::NewGuid().ToString()
    $env:TEST_DATABASE_URL = $base + 'marketing_test'
    $env:DATABASE_URL = $env:TEST_DATABASE_URL
    npm.cmd test --workspace=backend -- --runInBand --forceExit

For dashboard verification use the second database after tests end. Temporary login passwords were retired. Generate fresh test-only passwords for synthetic accounts using an authorized local fixture procedure. Never commit them. Existing Vite settings bind all interfaces, so run on an isolated network.

    Remove-Item Env:TEST_DATABASE_URL
    $env:DATABASE_URL = $base + 'dashboard_test'
    $env:PORT = '4000'
    $env:FRONTEND_URL = 'http://127.0.0.1:3005'
    $env:VITE_API_URL = 'http://127.0.0.1:4000/api'
    npm.cmd run dev:all

Stop the application with Ctrl+C. Then stop only this cluster and exit the disposable shell.

    & "$bin/pg_ctl.exe" -D "$p/data" -m fast -w stop
    & "$bin/pg_ctl.exe" -D "$p/data" status

No Redis instance was created. Keep DISABLE_REDIS=true until a separate disposable Redis instance is available. Never use a shared queue service. Leave all outbound credentials unset and delivery workers inactive.
