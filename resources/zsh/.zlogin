ZDOTDIR=$AM_USER_ZDOTDIR
[[ -f $ZDOTDIR/.zlogin ]] && . "$ZDOTDIR/.zlogin"
if (( _am_had )); then ZDOTDIR=$AM_USER_ZDOTDIR; else unset ZDOTDIR; fi
unset _am_had
