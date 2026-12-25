#!/bin/bash
# Executar na raiz do repositório em um Mac com Xcode.
set -euo pipefail
mode=${1:-debug}
case "$mode" in
  debug) ;;
  testflight)
    [[ "${CM_BRANCH:-}" = ios/safari && -z "${CM_PULL_REQUEST_NUMBER:-}" ]]
    [[ "${PROJECT_BUILD_NUMBER:-}" =~ ^[1-9][0-9]*$ ]]
    ;;
  *) echo 'Use debug ou testflight.' >&2; exit 2 ;;
esac
work="$PWD/ios/build"
out="$work/project"
mkdir "$out"
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
# O Xcode 27 normaliza o nome "SEI Pro iOS" em SEI-Pro-iOS no app pai.
# O identificador solicitado para a extensão deve repetir o mesmo prefixo.
xcrun safari-web-extension-packager "$work/extension" \
  --project-location "$out" --app-name "SEI Pro iOS" \
  --bundle-identifier com.twistersilva.SEI-Pro-iOS --ios-only --swift \
  --no-open --no-prompt --copy-resources 2>&1 | tee "$work/packager.log"
proj=$(find "$out" -name '*.xcodeproj' -type d -print -quit)
test -s "$proj/project.pbxproj"
xcodebuild -list -project "$proj" -json > "$work/targets.json"
cat "$work/targets.json"
scheme=$(node -p "require('./ios/build/targets.json').project.schemes.find(s=>!s.toLowerCase().includes('extension')) || ''")
test -n "$scheme"
if [[ "$mode" = testflight ]]; then
  exec bash ios/testflight.sh "$proj" "$scheme"
fi
ditto -c -k --keepParent "$out" "$work/SEI-Pro-iOS-Xcode.zip"

compile() {
  local sdk="$1" dest="$2" app ext
  xcodebuild -project "$proj" -scheme "$scheme" -configuration Debug \
    -sdk "$sdk" -destination "generic/platform=$dest" -derivedDataPath "$work/Derived" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
    build > "$work/$sdk.log" 2>&1 || { tail -100 "$work/$sdk.log"; return 1; }
  grep -E 'warning:|BUILD SUCCEEDED' "$work/$sdk.log" | tail -25 || true
  app=$(find "$work/Derived/Build/Products/Debug-$sdk" -maxdepth 1 -name '*.app' -type d -print -quit)
  test -n "$app"
  ext=$(find "$app/PlugIns" -name '*.appex' -type d -print -quit)
  test -n "$ext"
  local appid extid point
  appid=$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")
  extid=$(plutil -extract CFBundleIdentifier raw "$ext/Info.plist")
  point=$(plutil -extract NSExtension.NSExtensionPointIdentifier raw "$ext/Info.plist")
  echo "App $appid, extensão $extid, serviço $point"
  [[ "$extid" = "$appid".* ]]
  test "$point" = "com.apple.Safari.web-extension"
  file "$app/$(plutil -extract CFBundleExecutable raw "$app/Info.plist")"
  file "$ext/$(plutil -extract CFBundleExecutable raw "$ext/Info.plist")"
  node ios/prepare.mjs --verify "$ext"
  ditto -c -k --keepParent "$app" "$work/SEI-Pro-$sdk-sem-assinatura.zip"
}
compile iphoneos iOS
compile iphonesimulator "iOS Simulator"
