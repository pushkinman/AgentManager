#!/bin/sh
# Replaces the app bundle after the app has exited, then reopens it.
# Usage: am-update.sh PID TARGET.app STAGED.app PREVIOUS_DIR LOG
# The old bundle is moved aside, not deleted: the background service may still be
# running from it, and it is what gets restored if anything goes wrong.
pid=$1; target=$2; staged=$3; prev=$4; log=$5
exec >>"$log" 2>&1
echo "$(date) update $target"
reopen() {
  if [ -n "$AM_HOME" ]; then /usr/bin/open -n --env "AM_HOME=$AM_HOME" --env "HOME=$HOME" --env "SHELL=$SHELL" "$target"
  else /usr/bin/open "$target"; fi
}
i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i + 1)); [ $i -gt 300 ] && { echo "app did not quit"; exit 1; }
  sleep 0.1
done
new="$(dirname "$target")/.AgentManager-update.$$"
rm -rf "$new"
if ! /usr/bin/ditto "$staged" "$new" || ! /usr/bin/codesign --verify --deep --strict "$new"; then
  echo "copy failed"; rm -rf "$new"; reopen; exit 1
fi
old="$prev/AgentManager-$(date +%s).app"
mkdir -p "$prev"
if ! mv "$target" "$old"; then echo "could not move the old version"; rm -rf "$new"; reopen; exit 1; fi
if ! mv "$new" "$target"; then echo "could not place the new version; restoring"; mv "$old" "$target"; rm -rf "$new"; reopen; exit 1; fi
rm -rf "$(dirname "$staged")"
# Keep the newest two previous versions.
ls -1d "$prev"/AgentManager-*.app 2>/dev/null | sort -r | tail -n +3 | while read -r x; do rm -rf "$x"; done
reopen
echo "done"
