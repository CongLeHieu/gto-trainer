#!/bin/sh
# Vercel ignoreCommand: exit 0 = skip the build, exit 1 = build.
# Skip only when nothing outside docs/qa/.claude/*.md/bench changed since the commit of the previous deploy.
# The previous commit may be missing from Vercel's shallow clone (e.g. after a force-push): then build.
prev="$VERCEL_GIT_PREVIOUS_SHA"
[ -n "$prev" ] || exit 1
git cat-file -e "$prev^{commit}" 2>/dev/null || exit 1
git diff --quiet "$prev" HEAD -- . ':(exclude)docs' ':(exclude)qa' ':(exclude).claude' ':(exclude)*.md' ':(exclude)bench' || exit 1
exit 0
