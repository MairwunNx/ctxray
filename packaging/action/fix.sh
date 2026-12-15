#!/usr/bin/env bash
# ctxray fix in GitHub Actions. A pull request gets the fixes as suggestions in a review, or as a commit to its
# branch with fix-commit. A push to the default branch gets a pull request from ctxray/fix: nothing ever goes
# to the default branch itself. When the token can't write, the patch stays as an artifact.
set -uo pipefail

out="$RUNNER_TEMP/ctxray-fix"
mkdir -p "$out"
patch="$out/ctxray-fix.patch"
bot=(-c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com")

keep_patch() {
  echo "patch=$out" >>"$GITHUB_OUTPUT"
  echo "$1" >&2
}

# With fix-ai, a harness fixes what needs the meaning of the text too.
ai=()
[ "${FIX_AI:-false}" = true ] && ai=(--ai)
# More arguments, split on spaces.
read -r -a extra <<<"${FIX_ARGS:-}"

# A pull request's checkout is the merge commit: its first parent is the base the review compares with.
base=()
if [ "$EVENT" = pull_request ] && [ "$FIX_COMMIT" != true ]; then
  git fetch -q --no-tags --depth=2 origin "$GITHUB_SHA" || true
  base=(--base HEAD^1)
fi

# One run: the fixes go into the working tree, and the JSON says what they are, as suggestions too. A model runs
# once, however the result goes out. ${a[@]+"${a[@]}"} keeps an empty array from failing set -u in macOS's bash 3.2.
ctxray fix --json ${base[@]+"${base[@]}"} ${ai[@]+"${ai[@]}"} ${extra[@]+"${extra[@]}"} >"$out/fix.json"

if [ ${#base[@]} -gt 0 ]; then
  if [ "$(jq '(.suggestions | length) + (.changed | length)' "$out/fix.json")" -gt 0 ]; then
    # A suggestion already on the line isn't posted again.
    gh api --paginate "repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER/comments" --jq '.[] | {path, line, body}' |
      jq -s . >"$out/posted.json" 2>/dev/null || echo '[]' >"$out/posted.json"
    jq --arg sha "$PR_HEAD_SHA" --slurpfile posted "$out/posted.json" '{
      commit_id: $sha,
      event: "COMMENT",
      body: .summary,
      comments: [.suggestions[] | {path, line, side: "RIGHT", body: ("```suggestion\n" + .replacement + "```")}
        + (if .startLine < .line then {start_line: .startLine, start_side: "RIGHT"} else {} end)
        | select(. as $one | $posted[0] | any(.[]; .path == $one.path and .line == $one.line and .body == $one.body) | not)]
    }' "$out/fix.json" >"$out/review.json"
    [ "$(jq '.comments | length' "$out/review.json")" -gt 0 ] && gh api -X POST "repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER/reviews" --input "$out/review.json" >/dev/null ||
      echo "ctxray fix: the token can't review this pull request, the patch artifact has the fixes" >&2
  fi
fi

jq -r '.summary // empty' "$out/fix.json" >"$out/summary.md"
cat "$out/summary.md" >>"$GITHUB_STEP_SUMMARY"
# The files the fixes changed, the new ones a model wrote included, and nothing else of the checkout.
git add -u
jq -r '.changed[]?' "$out/fix.json" | while read -r file; do [ -e "$file" ] && git add -- "$file"; done
git diff --cached --binary -M >"$patch"
[ -s "$patch" ] || exit 0

if [ "$EVENT" = pull_request ]; then
  if [ "$FIX_COMMIT" != true ]; then
    keep_patch "ctxray fix: the patch is in the ctxray-fix artifact"
  elif [ "$PR_HEAD_REPO" != "$GITHUB_REPOSITORY" ] || [ "$(git rev-parse HEAD)" != "$PR_HEAD_SHA" ]; then
    keep_patch "ctxray fix: fix-commit needs the pull request's own branch checked out (ref: \${{ github.head_ref }}), the patch is in the artifact"
  elif ! { git "${bot[@]}" commit -qm "fix: what ctxray fix found" && git push -q origin "HEAD:$HEAD_REF"; }; then
    keep_patch "ctxray fix: the token can't push to $HEAD_REF, the patch is in the artifact"
  fi
elif [ "$REF_NAME" = "$DEFAULT_BRANCH" ]; then
  git switch -qC ctxray/fix
  if git "${bot[@]}" commit -qm "fix: what ctxray fix found on $DEFAULT_BRANCH" && git push -qf origin ctxray/fix; then
    open="$(gh pr list --head ctxray/fix --state open --json number --jq '.[0].number // empty')"
    if [ -n "$open" ]; then
      gh pr edit "$open" --body-file "$out/summary.md" >/dev/null
    else
      gh pr create --base "$DEFAULT_BRANCH" --head ctxray/fix --title "ctxray fix" --body-file "$out/summary.md" >/dev/null ||
        keep_patch "ctxray fix: the token can't open a pull request, the patch is in the artifact"
    fi
  else
    keep_patch "ctxray fix: the token can't push ctxray/fix, the patch is in the artifact"
  fi
else
  keep_patch "ctxray fix: the patch is in the ctxray-fix artifact"
fi
exit 0
