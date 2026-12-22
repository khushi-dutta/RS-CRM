# Local isolation and demo restart

The existing S3 client can issue requests with fallback credentials. Application logic was unchanged. No real environment files were present. Process settings removed provider and proxy configuration, disabled Redis and voice, disabled AWS metadata, used offline npm and generated temporary signing secrets. Database traffic targeted only the verified local cluster.

The retained guard4.cjs Node preload denied nonloopback TCP destinations and bound application listeners to 127.0.0.1. The sole blocked TCP entry was a deliberate example.invalid negative control before testing. AWS_ENDPOINT_URL_S3 targeted local4.cjs at 127.0.0.1 port 45994. It discarded bodies and returned HTTP 403. The two synthetic PDF PUT attempts both reached this mock, zero succeeded. No requests to real providers were observed or succeeded. Zero promotional messages and posts. No live payments. This was application-level isolation, not independent packet capture.

The Vite harness removed the external font import and applied a local content security policy restricting browser connections to the frontend, API and local WebSockets. The malformed-response test fixture and loopback screenshot form were temporary. They are unnecessary for restart.

## Retained demo

Use two new disposable PowerShell sessions from slar-crm with Node 20 or 22 under the same Windows account. Review the retained scripts first. Stop if real credentials or environment files are present. Use the existing Phase 4 build. Do not start generic dev:all for isolated runs.

Run this common block in each shell. Exiting restores the parent environment.

~~~powershell
$ErrorActionPreference = 'Stop'
$p = 'C:/Users/Nehal/AppData/Local/RSCRM-PG1B'
if (Get-ChildItem -Force .env*,backend/.env*,frontend/.env* | Where-Object Name -ne '.env.example') { throw 'Check environment files' }
if (!(Test-Path "$p/guard4.cjs") -or !(Test-Path "$p/local4.cjs")) { throw 'Missing isolation scripts' }
Get-ChildItem Env: | Where-Object Name -Match '^(AWS|SENDGRID|META|OPENROUTER|WHATSAPP|AI_|VITE_|MARKETING_|SMTP|TWILIO|GOOGLE|VOICE|AZURE|S3_|REDIS|RAZORPAY|FACEBOOK|INSTAGRAM|.*_PROXY|.*_API_KEY)' | ForEach-Object {Remove-Item -LiteralPath ("Env:"+$_.Name)}
$env:NODE_OPTIONS="--require=$p/guard4.cjs";$env:AWS_EC2_METADATA_DISABLED='true';$env:AWS_ENDPOINT_URL_S3='http://127.0.0.1:45994';$env:AWS_MAX_ATTEMPTS='1';$env:PRISMA_HIDE_UPDATE_MESSAGE='1';$env:npm_config_offline='true';$env:CHECKPOINT_DISABLE='1'
$env:DATABASE_URL = $null
$env:TEST_DATABASE_URL = $null
$env:DISABLE_REDIS = 'true'
$env:AI_VOICE_ENABLED = 'false'
~~~

Shell A starts the retained cluster. Use a unique temporary password for admin@example.invalid. On normal shutdown the helper retires the synthetic login.

~~~powershell
$bin = "$p/pgsql/bin"
if (Get-NetTCPConnection -LocalPort 55439,4000,3005,45994 -State Listen -ErrorAction SilentlyContinue) { throw 'Port occupied' }
& "$bin/pg_ctl.exe" -D "$p/data" -l "$p/postgres.log" -o "-h 127.0.0.1 -p 55439" -w start
if ($LASTEXITCODE) { throw 'Start failed' }
$rotate = 'const p=new(require("@prisma/client").PrismaClient)();(async()=>{if(!process.env.DATABASE_URL.endsWith("@127.0.0.1:55439/rs_crm_phase4_dashboard_test"))throw Error("Wrong DB");const password=await require("bcryptjs").hash(process.env.DEMO_PASS||require("crypto").randomUUID(),10);await p.user.update({where:{email:"admin@example.invalid"},data:{password}})})().finally(()=>p.$disconnect())'
try {
  $pw = [Net.NetworkCredential]::new('',(Get-Content "$p/owner.dpapi" | ConvertTo-SecureString)).Password
  $env:PGPASSWORD = $pw
  $db = 'rs_crm_phase4_dashboard_test'
  $dir = & "$bin/psql.exe" -h 127.0.0.1 -p 55439 -U rsverify -d $db -Atc "select current_setting('data_directory')"
  if ($LASTEXITCODE -or $dir -ne "$p/data") { throw 'Unexpected cluster' }
  $env:PGPASSWORD = $null
  $env:DATABASE_URL = "postgresql://rsverify:$pw@127.0.0.1:55439/$db"
  $env:JWT_SECRET = [guid]::NewGuid().ToString()
  $env:JWT_REFRESH_SECRET = [guid]::NewGuid().ToString()
  $env:FRONTEND_URL = 'http://127.0.0.1:3005'
  $env:PORT = '4000'
  $env:MARKETING_ENABLED = 'true'
  $env:MARKETING_DRY_RUN = 'true'
  $env:MARKETING_EMAIL_ENABLED = 'false'
  $env:MARKETING_SOCIAL_ENABLED = 'false'
  $env:MARKETING_AI_ENABLED = 'false'
  $env:DEMO_PASS = [Net.NetworkCredential]::new('',(Read-Host 'Temporary synthetic password' -AsSecureString)).Password
  if ($env:DEMO_PASS.Length -lt 12) { throw 'Use at least twelve characters' }
  node -e $rotate
  if ($LASTEXITCODE) { throw 'Synthetic user setup failed' }
  $env:DEMO_PASS = $null
  node -r "$p/local4.cjs" backend/dist/index.js
} finally {
  $env:DEMO_PASS = $null
  if ($env:DATABASE_URL) { node -e $rotate }
  & "$bin/pg_ctl.exe" -D "$p/data" -m fast -w stop
}
~~~

Shell B starts the frontend after the common block.

~~~powershell
$env:P4_CSP='1';$env:VITE_API_URL='http://127.0.0.1:4000/api';$env:VITE_SOCKET_URL='http://127.0.0.1:4000';Set-Location frontend; @'
import {createServer} from "vite";
const v=await createServer({server:{host:'127.0.0.1',port:3005,strictPort:true},plugins:[{name:'offline-font',enforce:'pre',transform(s,id){if(id.endsWith('/src/index.css'))return s.replace(/@import url\('https:\/\/fonts.googleapis.com[^;]+(?:;[^']*)?'\);/,'')}}]})
await v.listen();v.printUrls()
'@ | node --input-type=module -
~~~

Visit http://127.0.0.1:3005/admin/marketing and http://127.0.0.1:4000/health. Sign out, stop B then A with Ctrl+C and confirm pg_ctl status. If interrupted before cleanup, retire the test password on the next guarded start. The restart example is company-only. Verification additionally allowlisted the synthetic dealer. These commands assemble the tested components and were not rerun as an additional demo after cleanup.
