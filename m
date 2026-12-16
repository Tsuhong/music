#!/bin/sh
CDPATH= cd "$(dirname "$0")" || exit $?
exec node tools/cli/shortcut.mjs "$@"
