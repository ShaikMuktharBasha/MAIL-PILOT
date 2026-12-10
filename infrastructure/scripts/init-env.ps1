$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$environment = Join-Path $project '.env'
if (Test-Path -LiteralPath $environment) { exit 0 }

$bytes = New-Object byte[] 32
$generator = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
$secret = [Convert]::ToBase64String($bytes)
$template = [IO.File]::ReadAllText((Join-Path $project '.env.example'))
$template = $template -replace '(?m)^SECRET_KEY=\r?$', ('SECRET_KEY=' + $secret)
[IO.File]::WriteAllText($environment, $template, [Text.UTF8Encoding]::new($false))
