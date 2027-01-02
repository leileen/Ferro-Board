# Build script for Ferro Board Mobile Rust bridge (`ferro_mobile_bridge`)
# Produces size-optimized native libraries for Android (`jniLibs/`) and documents iOS xcframework build.

$ErrorActionPreference = "Stop"
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
if (-not $env:ANDROID_NDK_HOME) {
  $env:ANDROID_NDK_HOME = "C:\Android\Sdk\ndk\28.2.13676358"
}
$env:ANDROID_HOME = "C:\Android\Sdk"

$mobileRoot = Split-Path -Parent $PSScriptRoot
Set-Location $mobileRoot

Write-Output "Building Android ABIs: arm64-v8a, armeabi-v7a, x86_64"
cargo ndk -t arm64-v8a -t armeabi-v7a -t x86_64 -o android/app/src/main/jniLibs build --release --manifest-path rust/Cargo.toml
if ($LASTEXITCODE -ne 0) { throw "Android Rust bridge build failed" }

# On macOS host for iOS / iPadOS:
#   rustup target add aarch64-apple-ios aarch64-apple-ios-sim
#   cargo build --release --target aarch64-apple-ios --manifest-path rust/Cargo.toml
#   flutter build ios --no-codesign
Get-ChildItem -Recurse android/app/src/main/jniLibs -Filter "*.so" | Select-Object FullName, @{N="MB";E={[math]::Round($_.Length/1MB,2)}}
