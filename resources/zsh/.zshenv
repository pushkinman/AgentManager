# AgentManager shell integration. Loads your own zsh files from their usual place,
# then adds one function so a typed `claude` reports to AgentManager.
export AM_SHELL_DIR=$ZDOTDIR
if [[ -n $AM_USER_ZDOTDIR ]]; then _am_had=1; else _am_had=0; AM_USER_ZDOTDIR=$HOME; fi
ZDOTDIR=$AM_USER_ZDOTDIR
[[ -f $ZDOTDIR/.zshenv ]] && . "$ZDOTDIR/.zshenv"
AM_USER_ZDOTDIR=$ZDOTDIR
ZDOTDIR=$AM_SHELL_DIR
