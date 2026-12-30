# Builds DineFlow on this PC and puts it on the server. Run it again for every update.
#   .\deploy\deploy.ps1 -Domain dineflow.lk -Server 203.0.113.10
param(
  [Parameter(Mandatory = $true)][string]$Domain,
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$User = 'root'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $root

function Step([string]$Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }
function Check([string]$What) { if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE). Nothing after this step ran." } }

Step 'Checking settings'
$envFile = Join-Path $PSScriptRoot 'prod.env'
$caFile = Join-Path $PSScriptRoot 'db-ca.crt'
if (-not (Test-Path $envFile)) { throw 'deploy\prod.env is missing. Run .\deploy\setup.ps1 first.' }
if (-not (Test-Path $caFile)) { throw 'deploy\db-ca.crt is missing. Download "CA certificate" from the database page and save it there.' }
$settings = @{}
foreach ($line in [IO.File]::ReadAllLines($envFile)) {
  if ($line -match '^([A-Z_]+)=(.*)$') { $settings[$Matches[1]] = $Matches[2].Trim() }
}
$unfilled = @($settings.Keys | Where-Object { $settings[$_] -match '<' })
if ($unfilled.Count) { throw "Fill these in first in deploy\prod.env: $($unfilled -join ', ')" }
if ($settings['API_URL'] -ne "https://api.$Domain") { throw "prod.env is for $($settings['API_URL']), not https://api.$Domain" }
$tag = (git rev-parse --short HEAD); Check 'git'
if (git status --porcelain) { throw 'There are uncommitted changes. Commit them first, so you always know which version is live.' }

Step "Building the API ($tag)"
docker build --platform linux/amd64 -f apps/api/Dockerfile -t "dineflow-api:$tag" .; Check 'API build'

Step 'Building the websites'
$env:VITE_BACKEND_API_URL = "https://api.$Domain"
$env:VITE_PORTAL_URL = "https://app.$Domain"
$env:VITE_WEBSITE_URL = "https://$Domain"
$env:VITE_PRODUCT_NAME = 'DineFlow'
$env:VITE_DEV_MODE = 'false'
$env:VITE_CAPTCHA_SITE_KEY = ''
foreach ($name in 'COMPANY_NAME', 'COMPANY_REGISTRATION', 'COMPANY_ADDRESS', 'COMPANY_PHONE', 'COMPANY_EMAIL') {
  Set-Item "env:VITE_$name" ([string]$settings[$name])
}
if ($settings['CAPTCHA_ENABLED'] -eq 'true') { $env:VITE_CAPTCHA_SITE_KEY = $settings['CAPTCHA_SITE_KEY'] }
pnpm install --frozen-lockfile; Check 'pnpm install'
pnpm exec turbo run build '--filter=@dineflow/web'; Check 'Shared packages build'
pnpm --filter '@dineflow/web' build-portal; Check 'Portal build'
pnpm --filter '@dineflow/web' build-website; Check 'Website build'

Step 'Packing'
$out = Join-Path ([IO.Path]::GetTempPath()) "dineflow-$tag"
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $out 'sites') | Out-Null
Copy-Item apps/web/dist-portal (Join-Path $out 'sites/portal') -Recurse
Copy-Item apps/web/dist-website (Join-Path $out 'sites/website') -Recurse
Copy-Item deploy/compose.yml, deploy/Caddyfile, $envFile, $caFile $out
[IO.File]::WriteAllText((Join-Path $out '.env'), "DOMAIN=$Domain`nTAG=$tag`n", (New-Object Text.UTF8Encoding $false))
docker save -o (Join-Path $out 'api.tar') "dineflow-api:$tag"; Check 'docker save'

try {
  Step "Copying to $Server (this can take several minutes)"
  $dest = "$User@$Server"
  ssh $dest 'mkdir -p /opt/dineflow/incoming && rm -rf /opt/dineflow/incoming/* && chmod 700 /opt/dineflow'; Check 'ssh'
  scp -r "$out/sites" "$out/compose.yml" "$out/Caddyfile" "$out/prod.env" "$out/db-ca.crt" "$out/.env" "$out/api.tar" "${dest}:/opt/dineflow/incoming/"; Check 'scp'

  Step 'Starting the new version (database changes run by themselves)'
  $remote = @(
    'set -e', 'cd /opt/dineflow',
    'docker load -q -i incoming/api.tar', 'rm incoming/api.tar',
    'rm -rf sites', 'cp -a incoming/. .', 'rm -rf incoming',
    'mkdir -p downloads', 'chmod 600 prod.env', 'chmod 644 db-ca.crt',
    'docker compose up -d --remove-orphans',
    # The websites and Caddyfile are mounted from files that were just replaced.
    'docker compose up -d --force-recreate --no-deps caddy'
  ) -join ' && '
  ssh $dest $remote; Check 'Starting on the server'
}
finally { Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue }

Step 'Waiting for the API'
for ($i = 1; $i -le 36; $i++) {
  Start-Sleep -Seconds 5
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 "https://api.$Domain/health"
    if ($r.StatusCode -eq 200) {
      Write-Host "`nLive: https://app.$Domain  (version $tag)" -ForegroundColor Green
      exit 0
    }
  } catch { Write-Host '.' -NoNewline }
}
Write-Host "`nThe API is not healthy yet. The reason is in its log:" -ForegroundColor Yellow
ssh "$User@$Server" 'cd /opt/dineflow && docker compose ps && docker compose logs --tail 60 api'
exit 1
