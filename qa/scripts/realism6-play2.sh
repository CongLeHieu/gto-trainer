#!/bin/bash
# One click on the open page, then the table as a player sees it (player-watch.cjs without the setup noise).
export TABLE_PORT=${TABLE_PORT:-9342}; cd "$(dirname "$0")/../.."
for a in "$@"; do node qa/scripts/player-watch.cjs "$a" | grep -v '^$' | tail -45; echo ======; done
