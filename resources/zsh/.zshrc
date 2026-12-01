# macOS's /etc/zshrc derived these from our directory; point them back at yours.
[[ $HISTFILE == $AM_SHELL_DIR/* ]] && HISTFILE=$AM_USER_ZDOTDIR/.zsh_history
ZDOTDIR=$AM_USER_ZDOTDIR
[[ -f $ZDOTDIR/.zshrc ]] && . "$ZDOTDIR/.zshrc"
AM_USER_ZDOTDIR=$ZDOTDIR
# Leave your own claude function alone if you have one.
if (( ! $+functions[claude] )) && [[ -n $AM_CLAUDE_SETTINGS ]]; then
  function claude {
    local a
    case "${1-}" in
      agents|attach|auth|auto-mode|doctor|gateway|import|install|logs|mcp|plugin|plugins|purge|respawn|rm|setup-token|stop|kill|ultrareview|update|upgrade|config|migrate-installer) command claude "$@"; return ;;
    esac
    for a in "$@"; do
      case $a in
        --) break ;;
        --settings|--settings=*|-p|--print|--bare|-v|--version|-h|--help|--bg|--background) command claude "$@"; return ;;
      esac
    done
    if [[ -f $AM_CLAUDE_SETTINGS ]]; then command claude --settings "$AM_CLAUDE_SETTINGS" "$@"; else command claude "$@"; fi
  }
fi
if [[ -o login ]]; then ZDOTDIR=$AM_SHELL_DIR
elif (( _am_had )); then ZDOTDIR=$AM_USER_ZDOTDIR; else unset ZDOTDIR; fi
