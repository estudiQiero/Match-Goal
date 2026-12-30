#!/bin/sh
# Construye «Editor de sprites.app» en la carpeta del proyecto. Uso: sh tools/editor-sprites/mac/construir.sh
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"; EDITOR="$(dirname "$AQUI")"; DESTINO="${1:-$(cd "$EDITOR/../../.." && pwd)}/Editor de sprites.app"
NODO=/usr/local/bin/node; [ -x "$NODO" ] || NODO="$(command -v node)"
T="$(mktemp -d)"; A="$T/Editor de sprites.app"; mkdir -p "$A/Contents/MacOS" "$A/Contents/Resources"
swiftc -O -swift-version 5 -o "$A/Contents/MacOS/editor" "$AQUI/main.swift"
cp "$EDITOR/icono.icns" "$A/Contents/Resources/icono.icns"
P="$A/Contents/Info.plist"; plutil -create xml1 "$P"
pon() { plutil -insert "$1" -string "$2" "$P"; }
pon CFBundleName "Editor de sprites"; pon CFBundleDisplayName "Editor de sprites"; pon CFBundleIdentifier local.matchgoal.editor-sprites
pon CFBundleExecutable editor; pon CFBundleIconFile icono; pon CFBundlePackageType APPL; pon CFBundleShortVersionString 1.0; pon CFBundleVersion 1
pon LSMinimumSystemVersion 13.0; pon CFBundleDevelopmentRegion es; pon EditorPath "$EDITOR"; pon NodePath "$NODO"
pon NSRemovableVolumesUsageDescription "El editor y los dibujos del juego están en este disco."
plutil -insert NSHighResolutionCapable -bool true "$P"
plutil -insert NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' "$P"
codesign --force --sign - "$A"
rm -rf "$DESTINO"; ditto "$A" "$DESTINO"; rm -rf "$T"
echo "Listo: $DESTINO"
