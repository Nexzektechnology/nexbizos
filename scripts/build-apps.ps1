param([string]$AndroidSdk = (Join-Path $env:LOCALAPPDATA 'Android\Sdk'), [string]$JdkHome = $env:JAVA_HOME)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$outputPath = Join-Path $projectRoot 'output\apps'
$buildPath = Join-Path $projectRoot ('.data\app-builds\' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $outputPath,$buildPath | Out-Null
function Invoke-Native([string]$command, [string[]]$nativeArguments) {
    & $command @nativeArguments
    if ($LASTEXITCODE -ne 0) { throw "Build command failed with exit code $LASTEXITCODE." }
}

# Build the Windows launcher and include the official installed Node runtime.
$windowsPath = Join-Path $buildPath 'NEXBIZOS-Windows'
New-Item -ItemType Directory -Path $windowsPath,(Join-Path $windowsPath 'runtime') | Out-Null
foreach ($sourcePath in @('server.js','billing.mjs','package.json','web','brand','scripts')) {
    Copy-Item -LiteralPath (Join-Path $projectRoot $sourcePath) -Destination $windowsPath -Recurse
}
$nodePath = & node -p 'process.execPath'
$nodeVersion = & node --version
Copy-Item -LiteralPath $nodePath -Destination (Join-Path $windowsPath 'runtime\node.exe')
Invoke-WebRequest -Uri ("https://raw.githubusercontent.com/nodejs/node/" + $nodeVersion + '/LICENSE') -OutFile (Join-Path $windowsPath 'runtime\NODE-LICENSE.txt')
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
Invoke-Native $compiler @('/nologo','/target:winexe',('/out:' + (Join-Path $windowsPath 'NEXBIZOS.exe')),('/win32icon:' + (Join-Path $projectRoot 'brand\assets\favicon.ico')),'/reference:System.Windows.Forms.dll',(Join-Path $projectRoot 'native\windows\Launcher.cs'))
Copy-Item -LiteralPath (Join-Path $projectRoot 'docs\pos-apps.md') -Destination (Join-Path $windowsPath 'READ-ME.md')
Compress-Archive -Path $windowsPath -DestinationPath (Join-Path $outputPath 'NEXBIZOS-Windows-x64.zip') -CompressionLevel Optimal -Force

# Build an Android client with a persistent local development signing identity.
if (!$JdkHome) {
    $jdkRoot = Join-Path $env:ProgramFiles 'Android\openjdk'
    $JdkHome = (Get-ChildItem -LiteralPath $jdkRoot -Directory -Filter 'jdk-*' | Sort-Object Name -Descending | Select-Object -First 1).FullName
}
if (!(Test-Path -LiteralPath (Join-Path $JdkHome 'bin\javac.exe'))) { throw 'Set JdkHome to an installed JDK.' }
$env:JAVA_HOME = $JdkHome
$tools = (Get-ChildItem -LiteralPath (Join-Path $AndroidSdk 'build-tools') -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
$platform = (Get-ChildItem -LiteralPath (Join-Path $AndroidSdk 'platforms') -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
$androidJar = Join-Path $platform 'android.jar'
$classes = Join-Path $buildPath 'classes'
$dex = Join-Path $buildPath 'dex'
$resources = Join-Path $buildPath 'res\drawable'
New-Item -ItemType Directory -Path $classes,$dex,$resources | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'brand\assets\app-icon-512.png') -Destination (Join-Path $resources 'icon.png')
Invoke-Native (Join-Path $JdkHome 'bin\javac.exe') @('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',((Join-Path $tools 'core-lambda-stubs.jar') + ';' + $androidJar),'-d',$classes,(Join-Path $projectRoot 'native\android\MainActivity.java'))
$classFiles = @(Get-ChildItem -LiteralPath $classes -Filter '*.class' -Recurse | ForEach-Object FullName)
Invoke-Native (Join-Path $tools 'd8.bat') (@('--lib',$androidJar,'--min-api','26','--output',$dex) + $classFiles)
$unsigned = Join-Path $buildPath 'unsigned.apk'
Invoke-Native (Join-Path $tools 'aapt.exe') @('package','-f','-M',(Join-Path $projectRoot 'native\android\AndroidManifest.xml'),'-S',(Join-Path $buildPath 'res'),'-I',$androidJar,'-F',$unsigned)
Push-Location $dex
try { Invoke-Native (Join-Path $tools 'aapt.exe') @('add',$unsigned,'classes.dex') } finally { Pop-Location }
$aligned = Join-Path $buildPath 'aligned.apk'
Invoke-Native (Join-Path $tools 'zipalign.exe') @('-f','4',$unsigned,$aligned)
$signing = Join-Path $projectRoot '.data\android-signing'
New-Item -ItemType Directory -Path $signing -Force | Out-Null
$passwordPath = Join-Path $signing 'password.txt'
if (!(Test-Path -LiteralPath $passwordPath)) {
    $secretBytes = New-Object byte[] 32
    $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
    $generator.GetBytes($secretBytes)
    $generator.Dispose()
    [IO.File]::WriteAllText($passwordPath,[Convert]::ToBase64String($secretBytes))
}
$env:NEXBIZOS_SIGNING_PASSWORD = [IO.File]::ReadAllText($passwordPath)
$keyStore = Join-Path $signing 'development.p12'
if (!(Test-Path -LiteralPath $keyStore)) {
    Invoke-Native (Join-Path $JdkHome 'bin\keytool.exe') @('-genkeypair','-keystore',$keyStore,'-storetype','PKCS12','-alias','nexbizos-development','-keyalg','RSA','-keysize','3072','-validity','3650','-storepass:env','NEXBIZOS_SIGNING_PASSWORD','-keypass:env','NEXBIZOS_SIGNING_PASSWORD','-dname','CN=NEXBIZOS Development, O=Nexzek Technology')
}
$apk = Join-Path $outputPath 'NEXBIZOS-Android-development.apk'
Invoke-Native (Join-Path $tools 'apksigner.bat') @('sign','--ks',$keyStore,'--ks-key-alias','nexbizos-development','--ks-pass','env:NEXBIZOS_SIGNING_PASSWORD','--key-pass','env:NEXBIZOS_SIGNING_PASSWORD','--out',$apk,$aligned)
Invoke-Native (Join-Path $tools 'apksigner.bat') @('verify','--verbose',$apk)
Remove-Item Env:NEXBIZOS_SIGNING_PASSWORD
$hashes = Get-FileHash -Algorithm SHA256 -LiteralPath $apk,(Join-Path $outputPath 'NEXBIZOS-Windows-x64.zip') | ForEach-Object { $_.Hash.ToLower() + '  ' + [IO.Path]::GetFileName($_.Path) }
[IO.File]::WriteAllLines((Join-Path $outputPath 'SHA256SUMS.txt'),$hashes)
Write-Output 'Windows package and signed Android development APK created in output/apps.'
