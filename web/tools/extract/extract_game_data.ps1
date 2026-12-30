# Rebuilds web/data/levels.bin.gz, mastery.bin.gz, semantic_bare.bin.gz, and mystery_defs.json from an installed copy
# of Towers of Babble. Windows only (uses the .NET Framework compiler that ships with Windows).
# The game folder is only read. Run after a game update, from the repository root:
# -Only check compares a sample of the mastery goals with the game's own code and writes nothing.
#   powershell -ExecutionPolicy Bypass -File web\tools\extract\extract_game_data.ps1
param(
  [string]$Game = "${env:ProgramFiles(x86)}\Steam\steamapps\common\Towers of Babble",
  [ValidateSet('all','levels','semantic','mastery','check')][string]$Only = 'all'
)
$ErrorActionPreference = 'Stop'
$data = Join-Path $Game 'TowersOfBabble_Data'
$out = (Resolve-Path (Join-Path $PSScriptRoot '..\..\data')).Path
$tmp = Join-Path ([IO.Path]::GetTempPath()) 'tob_extract'
New-Item -ItemType Directory -Force $tmp | Out-Null
Copy-Item "$data\Managed\*.dll" $tmp -Force
# These come from Windows' own .NET; the game's copies only work inside Unity.
Get-ChildItem $tmp -Filter *.dll | Where-Object { $_.Name -match '^(mscorlib|System.*|Microsoft.*|Mono.*)\.dll$' } | Remove-Item
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
# Takes the place of a library the extractor doesn't need (see UnityShim.cs).
& $csc /nologo /optimize+ /target:library "/out:$tmp\com.lachee.discordrpc.runtime.dll" (Join-Path $PSScriptRoot 'UnityShim.cs')
if ($LASTEXITCODE) { throw 'Compile failed' }
$exe = Join-Path $tmp 'ExtractLevels.exe'
& $csc /nologo /optimize+ /platform:x64 /r:System.Web.Extensions.dll "/out:$exe" (Join-Path $PSScriptRoot 'ExtractLevels.cs') (Join-Path $PSScriptRoot 'MapSupply.cs') (Join-Path $PSScriptRoot 'MasteryGoals.cs')
if ($LASTEXITCODE) { throw 'Compile failed' }
& $exe $tmp $data $out $Only
if ($LASTEXITCODE) { throw 'Extraction failed' }
