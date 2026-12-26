#!/bin/sh
# The jobs of .github/workflows/macos.yml on this Mac, from a fresh clone of
# COMMIT and a fresh install. Needs git, Node 22 and pnpm.
#
#   sh scripts/check-macos.sh COMMIT
#
# Runs every step, and exits with 1 when one fails. The logs stay in the
# folder it names.
set -u
commit=${1:?give the commit to check}
work=$(mktemp -d "${TMPDIR:-/tmp}/live-markdown-macos.XXXXXX")
export CI=true

git clone --quiet https://github.com/getlatentic/live-markdown.git "$work/repo" || exit 1
cd "$work/repo" || exit 1
git checkout --quiet --detach "$commit" || exit 1
echo "$(git rev-parse HEAD) on macOS $(sw_vers -productVersion) $(uname -m), node $(node -v)"
echo "logs: $work"

failed=0
step() {
  name=$1
  shift
  if "$@" > "$work/$name.log" 2>&1 < /dev/null; then echo "pass $name"; else echo "FAIL $name"; failed=1; fi
}

step install pnpm install --frozen-lockfile
[ "$failed" -eq 0 ] || exit 1
step forks pnpm check:forks
step typecheck pnpm typecheck
step build pnpm build
step api pnpm check:api
step test pnpm -r --no-bail test
step webkit pnpm --filter @latentic/live-markdown-core exec playwright install webkit
step browser pnpm test:browser

[ "$failed" -eq 0 ] && rm -rf "$work/repo"
exit "$failed"
