#!/bin/sh
# Forwards a Claude Code hook payload to AgentManager.
# Prints nothing and always exits 0, so it can never block or steer Claude.
if [ -z "$AM_TERMINAL_ID" ] || [ ! -S "$AM_SOCKET" ]; then cat >/dev/null; exit 0; fi
case "$AM_TERMINAL_ID" in *[!A-Za-z0-9]*) cat >/dev/null; exit 0;; esac
{ printf '{"hook":"%s","p":' "$AM_TERMINAL_ID"; tr -d '\n\r'; printf '}\n'; } | /usr/bin/nc -U -w 1 "$AM_SOCKET" >/dev/null 2>&1
exit 0
