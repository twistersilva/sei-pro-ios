#!/bin/bash
# Chamado pelo fluxo manual após a geração do projeto do Safari.
set -euo pipefail
proj="$1"
scheme="$2"
work="$PWD/ios/build"
options="$work/export.plist"
archive="$work/SEIPro.xcarchive"
bundle=com.twistersilva.SEI-Pro-iOS
[[ "$CM_BRANCH" = ios/safari && -z "${CM_PULL_REQUEST_NUMBER:-}" ]]
[[ "$PROJECT_BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]]

# O ícone gerado pelo packager é opaco, mas vem num PNG com canal alfa.
icon=$(find "$work/project" -path '*/AppIcon.appiconset/universal-icon-1024@1x.png' -print -quit)
test -s "$icon"
xcrun swift ios/StoreIcon.swift "$icon"

xcode-project use-profiles --project "$proj" --archive-method app-store \
  --export-options-plist "$options" \
  --custom-export-options='{"testFlightInternalTestingOnly":true,"manageAppVersionAndBuildNumber":false}'
python3 - "$options" "$bundle" <<'PY'
import plistlib, sys
with open(sys.argv[1], 'rb') as f:
    config = plistlib.load(f)
profiles = config.get('provisioningProfiles', {})
if not all(profiles.get(key) for key in (sys.argv[2], sys.argv[2]+'.Extension')):
    sys.exit('O app e a extensão precisam de perfis App Store próprios.')
if config.get('testFlightInternalTestingOnly') is not True:
    sys.exit('A exportação precisa ser exclusiva para testes internos.')
PY

xcodebuild -project "$proj" -scheme "$scheme" -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" \
  CURRENT_PROJECT_VERSION="$PROJECT_BUILD_NUMBER" MARKETING_VERSION=1.0 \
  COMPILER_INDEX_STORE_ENABLE=NO archive > "$work/archive.log" 2>&1 || {
    tail -80 "$work/archive.log"; exit 1;
  }
echo 'Archive Release concluído.'
xcodebuild -exportArchive -archivePath "$archive" -exportOptionsPlist "$options" \
  -exportPath "$work/export"

# Somente o IPA validado chega à pasta de publicação do Codemagic.
shopt -s nullglob
ipas=("$work/export/"*.ipa)
[[ ${#ipas[@]} = 1 ]]
ditto -x -k "${ipas[0]}" "$work/verify"
apps=("$work/verify/Payload/"*.app)
[[ ${#apps[@]} = 1 ]]
app="${apps[0]}"
extensions=("$app/PlugIns/"*.appex)
[[ ${#extensions[@]} = 1 ]]
ext="${extensions[0]}"
codesign --verify --strict "$ext"
codesign --verify --deep --strict "$app"
check_bundle() {
  local path="$1" expected="$2"
  test "$(plutil -extract CFBundleIdentifier raw "$path/Info.plist")" = "$expected"
  test "$(plutil -extract CFBundleVersion raw "$path/Info.plist")" = "$PROJECT_BUILD_NUMBER"
  test "$(plutil -extract CFBundleShortVersionString raw "$path/Info.plist")" = 1.0
  echo "Assinatura conferida em $expected 1.0 ($PROJECT_BUILD_NUMBER)"
}
check_bundle "$app" "$bundle"
check_bundle "$ext" "$bundle.Extension"
test "$(plutil -extract NSExtension.NSExtensionPointIdentifier raw "$ext/Info.plist")" = com.apple.Safari.web-extension
node ios/prepare.mjs --verify "$ext"
mkdir "$work/ipa"
mv "${ipas[0]}" "$work/ipa/SEI-Pro-iOS.ipa"
