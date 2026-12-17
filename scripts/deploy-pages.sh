#!/usr/bin/env bash
# Builds the site and publishes web/dist to the gh-pages branch.
# GitHub Pages serves that branch at https://roboht.github.io/redline-loop/.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run report
npm run build
touch web/dist/.nojekyll

remote="$(git remote get-url origin)"
sha="$(git rev-parse --short HEAD)"
tmp="$(mktemp -d)"
cp -r web/dist/. "$tmp/"
git -C "$tmp" init -q -b gh-pages
git -C "$tmp" add -A
git -C "$tmp" -c user.name="$(git config user.name)" -c user.email="$(git config user.email)" commit -q -m "Deploy ${sha}"
git -C "$tmp" push -q -f "$remote" gh-pages
echo "Published ${sha} to gh-pages"
