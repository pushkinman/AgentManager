#!/bin/sh
# Sends status-line data (cost, context, limits) to AgentManager, then runs the
# user's own status line if they have one, so theirs still shows.
input=$(cat)
case "$AM_TERMINAL_ID" in
  ''|*[!A-Za-z0-9]*) ;;
  *) if [ -S "$AM_SOCKET" ]; then
       { printf '{"meter":"%s","p":' "$AM_TERMINAL_ID"; printf '%s' "$input" | tr -d '\n\r'; printf '}\n'; } | /usr/bin/nc -U -w 1 "$AM_SOCKET" >/dev/null 2>&1
     fi ;;
esac
user="$(dirname "$0")/user-statusline.sh"
[ -f "$user" ] && printf '%s' "$input" | /bin/sh "$user"
exit 0
