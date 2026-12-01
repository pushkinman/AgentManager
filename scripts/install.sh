#!/bin/bash
# Installs the latest AgentManager on an Apple Silicon Mac.
set -euo pipefail
repo=pushkinman/AgentManager
[ "$(uname -s)/$(uname -m)" = Darwin/arm64 ] || { echo "AgentManager needs an Apple Silicon Mac."; exit 1; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
base="https://github.com/$repo/releases/latest/download"
curl -fsSL --proto '=https' "$base/latest.json" -o "$tmp/latest.json"
field() { /usr/bin/plutil -extract "$1" raw -o - "$2"; }
field payload "$tmp/latest.json" | base64 -D > "$tmp/m.json"
version=$(field version "$tmp/m.json"); file=$(field file "$tmp/m.json"); sum=$(field sha256 "$tmp/m.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $file = "AgentManager-$version-arm64.zip" ]] || { echo "Unexpected release details."; exit 1; }
echo "Downloading AgentManager $version…"
curl -fL --progress-bar --proto '=https' "https://github.com/$repo/releases/download/v$version/$file" -o "$tmp/app.zip"
echo "$sum  $tmp/app.zip" | shasum -a 256 -c - >/dev/null || { echo "Checksum does not match; not installing."; exit 1; }
/usr/bin/ditto -xk "$tmp/app.zip" "$tmp/x"
/usr/bin/codesign --verify --deep --strict "$tmp/x/AgentManager.app"
dest="${AM_INSTALL_DIR:-/Applications}/AgentManager.app"
if [ -e "$dest" ]; then
  pgrep -f "$dest/Contents/MacOS/AgentManager$" >/dev/null && { echo "Quit AgentManager first (agents keep running), then run this again."; exit 1; }
  mkdir -p "$HOME/Library/Application Support/AgentManager/updates/previous"
  mv "$dest" "$HOME/Library/Application Support/AgentManager/updates/previous/AgentManager-$(date +%s).app"
fi
/usr/bin/ditto "$tmp/x/AgentManager.app" "$dest"
echo "Installed $dest. It updates itself from now on."
