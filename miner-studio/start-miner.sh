#!/usr/bin/env bash
set -e
echo "=========================================================="
echo " YOR DePIN AI Miner Studio - Starting miner node (:9483)"
echo "=========================================================="
exec node "$(dirname "$0")/yor-miner.js"
