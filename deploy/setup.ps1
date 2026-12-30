# Creates deploy\prod.env (once) with strong random secrets already filled in.
#   .\deploy\setup.ps1 -Domain dineflow.lk
param([Parameter(Mandatory = $true)][string]$Domain)
$ErrorActionPreference = 'Stop'
if ($Domain -notmatch '^[a-z0-9-]+(\.[a-z0-9-]+)+$') { throw "Type only the domain, for example dineflow.lk (no https://, no www)" }

$target = Join-Path $PSScriptRoot 'prod.env'
if (Test-Path $target) { throw "deploy\prod.env already exists. Edit it in Notepad; it is never overwritten, because new secrets would sign everyone out." }

function New-Secret {
  $bytes = New-Object byte[] 48
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  return [Convert]::ToBase64String($bytes).Replace('+', '-').Replace('/', '_')
}

$values = @{
  API_URL                       = "https://api.$Domain"
  WEBSITE_URL                   = "https://$Domain"
  OAUTH_CALLBACK_BASE_URL       = "https://api.$Domain"
  ALLOWED_ORIGINS               = "https://$Domain,https://app.$Domain"
  EMAIL_FROM                    = "no-reply@$Domain"
  DB_PORT                       = '<database port>'
  REDIS_HOST                    = 'redis'
  REDIS_PASSWORD                = New-Secret
  JWT_ACCESS_SECRET             = New-Secret
  JWT_REFRESH_SECRET            = New-Secret
  JWT_EMAIL_VERIFICATION_SECRET = New-Secret
  JWT_PASSWORD_RESET_SECRET     = New-Secret
  SHA_SECRET                    = New-Secret
  # Cloudflare R2 (photos and nightly backups)
  AWS_ENDPOINT                  = 'https://<account id>.r2.cloudflarestorage.com'
  AWS_REGION                    = 'auto'
  AWS_BUCKET_NAME               = 'dineflow'
  # Switched off until you have the accounts. The API starts without them.
  GOOGLE_CLIENT_ID = ''; GOOGLE_CLIENT_SECRET = ''
  FACEBOOK_CLIENT_ID = ''; FACEBOOK_CLIENT_SECRET = ''
  GITHUB_CLIENT_ID = ''; GITHUB_CLIENT_SECRET = ''
  CAPTCHA_ENABLED = 'false'; CAPTCHA_SITE_KEY = ''; CAPTCHA_SECRET_KEY = ''
}

$template = Join-Path $PSScriptRoot '..\apps\api\example.prod.env'
$lines = [IO.File]::ReadAllLines((Resolve-Path $template)) | ForEach-Object {
  if ($_ -match '^([A-Z_]+)=' -and $values.ContainsKey($Matches[1])) { "$($Matches[1])=$($values[$Matches[1]])" } else { $_ }
}
[IO.File]::WriteAllText($target, (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))

Write-Host "Created deploy\prod.env. Still to fill in:" -ForegroundColor Green
$lines | Where-Object { $_ -match '^[A-Z_]+=.*<' } | ForEach-Object { Write-Host "  $_" }
Write-Host "Open it with:  notepad deploy\prod.env"
Write-Host "Keep a copy in a password manager. Never commit or send it."
