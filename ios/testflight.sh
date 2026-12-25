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

# O serializador do utilitário de assinatura pode descartar dstSubfolder do Xcode 27.
# Guarde o projeto para preservar o destino PlugIns definido pelo empacotador.
cp "$proj/project.pbxproj" "$work/packager.pbxproj"
xcode-project use-profiles --project "$proj" --archive-method app-store \
  --export-options-plist "$options" \
  --custom-export-options='{"testFlightInternalTestingOnly":true,"manageAppVersionAndBuildNumber":false}'
python3 - "$options" "$bundle" "$work/packager.pbxproj" "$proj/project.pbxproj" <<'PY'
import pathlib, plistlib, re, sys

# Restaure só a fase de cópia da extensão. Os perfis da CLI ficam nos targets.
source, target = map(pathlib.Path, sys.argv[3:5])
original = source.read_text()
signed = target.read_text()
phase = re.compile(r'/\* Begin PBXCopyFilesBuildPhase section \*/.*?/\* End PBXCopyFilesBuildPhase section \*/', re.S)
before, = phase.findall(original)
after, = phase.findall(signed)
if 'dstSubfolder = PlugIns;' not in before or 'Extension.appex' not in before:
    sys.exit('O empacotador mudou a fase de incorporação da extensão.')
for ref in re.findall(r'\b[A-F0-9]{24}\b', before):
    if ref not in after or signed.count(ref) < 2:
        sys.exit('Referências do projeto divergiram na aplicação dos perfis.')
print('Destino PlugIns após aplicação dos perfis:', 'dstSubfolder = PlugIns;' in after)
target.write_text(signed.replace(after, before))
print('Fase de incorporação original preservada, com destino PlugIns.')
with open(sys.argv[1], 'rb') as f:
    config = plistlib.load(f)
profiles = config.get('provisioningProfiles', {})
if not all(profiles.get(key) for key in (sys.argv[2], sys.argv[2]+'.Extension')):
    sys.exit('O app e a extensão precisam de perfis App Store próprios.')
if config.get('testFlightInternalTestingOnly') is not True:
    sys.exit('A exportação precisa ser exclusiva para testes internos.')
# A CLI escolhe os perfis por "app-store". O Xcode recebe o método atual.
config.update(method='app-store-connect', destination='export', distributionBundleIdentifier=sys.argv[2])
with open(sys.argv[1], 'wb') as f:
    plistlib.dump(config, f)
print('Exportação app-store-connect para TestFlight interno.')
PY

xcodebuild -project "$proj" -scheme "$scheme" -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -archivePath "$archive" \
  CURRENT_PROJECT_VERSION="$PROJECT_BUILD_NUMBER" MARKETING_VERSION=1.0 \
  COMPILER_INDEX_STORE_ENABLE=NO archive > "$work/archive.log" 2>&1 || {
    tail -80 "$work/archive.log"; exit 1;
  }
echo 'Archive Release concluído.'
# O Xcode só permite exportar archives com exatamente um app principal.
python3 - "$archive" "$bundle" <<'PY'
import pathlib, plistlib, sys
root = pathlib.Path(sys.argv[1])
with (root/'Info.plist').open('rb') as f:
    info = plistlib.load(f).get('ApplicationProperties', {})
products = root/'Products'
apps = list((products/'Applications').glob('*.app'))
print('Produtos do archive:', [p.name for p in products.iterdir()], [p.name for p in apps])
print('Aplicativo do archive:', info.get('ApplicationPath'), info.get('CFBundleIdentifier'))
if len(apps) != 1:
    sys.exit('Esperava um único app na pasta Applications.')
with (apps[0]/'Info.plist').open('rb') as f:
    if plistlib.load(f).get('CFBundleIdentifier') != sys.argv[2]:
        sys.exit('O archive contém um app diferente do SEI Pro iOS.')
extensions = list((apps[0]/'PlugIns').glob('*.appex'))
if len(extensions) != 1:
    sys.exit('A extensão não foi incorporada na pasta PlugIns do app.')
print('Extensão incorporada:', extensions[0].name)
PY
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
