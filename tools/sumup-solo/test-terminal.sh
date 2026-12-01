#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  start)
    printf 'Echte Testzahlung über 1,00 EUR vorbereiten (JA eingeben): '
    read -r approval
    [[ "$approval" == JA ]] || exit 1
    ;;
  status) ;;
  *) echo 'Aufruf: bash tools/sumup-solo/test-terminal.sh start|status'; exit 2 ;;
esac
read -rsp 'SumUp API-Schlüssel: ' api_key
printf '\n'
read -rsp 'SumUp Affiliate Key: ' affiliate_key
printf '\n'
printf '%s\n%s\n' "$api_key" "$affiliate_key" |
  node "$(dirname "$0")/test-terminal.mjs" "$1"
