#!/bin/bash
cd /home/claude/film
for take in "$@"; do
  echo "=== $take"; python3 film.py "$take" "specs/$take.json" 2>&1 | grep --line-buffered -v "^frame" ; 
done
echo ALL DONE
