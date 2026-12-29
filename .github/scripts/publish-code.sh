#!/usr/bin/env bash
# Adds the current code as one commit to the Public Copy (see docs/adr/0019).
#
#   publish-code.sh <url or path of the public repository>
#   publish-code.sh --check      only check that the code may be public
#
# Run it in a checkout of main. It never sends the history here, never forces, and stops
# rather than publish a file it doesn't expect or overwrite a commit it didn't make.
set -euo pipefail

# Everything that may be public at the top of the repository. A new file or folder there has
# to be added here on purpose, so that the Player's data can't be published by accident.
PUBLIC_PATHS=(
  .github .gitignore .python-version CLAUDE.md CONTEXT.md LICENSE README.md THIRD_PARTY.md
  cloudflare demo docs package.json pyproject.toml src tests uv.lock
)
# Files that belong to the Player's own website, wherever they are.
PRIVATE_NAMES='(^|/)(login\.json|wrangler\.jsonc?|\.env[^/]*|\.dev\.vars)$'

# The README may have one block that is only for the private repository, between these two lines.
PRIVATE_START='<!-- private -->'
PRIVATE_END='<!-- /private -->'

BOT_NAME='Chess Opening Lab copy'
BOT_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'

stop() {
  echo "Not published: $1" >&2
  exit 1
}

check() {
  local path
  while IFS= read -r path; do
    [[ " ${PUBLIC_PATHS[*]} " == *" $path "* ]] ||
      stop "$path isn't on the list of public paths in .github/scripts/publish-code.sh"
  done < <(git ls-tree --name-only HEAD)
  path=$(git ls-tree -r --name-only HEAD | grep -E "$PRIVATE_NAMES" | head -n 1 || true)
  [[ -z "$path" ]] || stop "$path belongs to the Player's own website"
  # Anything that looks like a marker counts, so that a mistyped one can't let the block through.
  path=$(git show HEAD:README.md | grep -iE '<!--[[:space:]]*/?[[:space:]]*private' || true)
  [[ -z "$path" || "$path" == "$PRIVATE_START"$'\n'"$PRIVATE_END" ]] ||
    stop "the private block in README.md has to be between one $PRIVATE_START and one $PRIVATE_END"
}

# The files of HEAD, with the private block taken out of the README.
public_tree() {
  # $(…) turns this off, and a failed step here could leave the block in.
  set -e
  local index readme
  index=$(mktemp -d)
  readme=$(git show HEAD:README.md | sed "\\|^$PRIVATE_START\$|,\\|^$PRIVATE_END\$|d" | cat -s |
    git hash-object -w --stdin)
  GIT_INDEX_FILE=$index/index git read-tree HEAD
  GIT_INDEX_FILE=$index/index git update-index --cacheinfo "100644,$readme,README.md"
  GIT_INDEX_FILE=$index/index git write-tree
  rm -r "$index"
}

# The subject without the pull request's number, which means nothing in the other repository.
# The rest of the message stays here, except that Claude is still named as co-author.
message() {
  git log -1 --format=%s | sed -E 's/ \(#[0-9]+\)$//'
  if git log -1 --format=%b | grep -qiE '^co-authored-by: claude'; then
    printf '\nCo-authored-by: Claude <noreply@anthropic.com>\n'
  fi
}

check
[[ "${1:?give the public repository, or --check}" != --check ]] || exit 0
target=$1

tree=$(public_tree)
parent=()
text=$(message)
# Exit code 2 means that the repository answered and has no main yet.
found=0
git ls-remote --exit-code --heads "$target" refs/heads/main >/dev/null || found=$?
if [[ $found -eq 0 ]]; then
  git fetch --quiet --depth=1 "$target" refs/heads/main
  tip=$(git rev-parse FETCH_HEAD)
  [[ "$(git log -1 --format=%cn "$tip")" == "$BOT_NAME" ]] ||
    stop "the public repository has a commit that wasn't made here. Bring it over first"
  if [[ "$(git rev-parse "$tip^{tree}")" == "$tree" ]]; then
    echo "The public repository already has this code."
    exit 0
  fi
  parent=(-p "$tip")
elif [[ $found -eq 2 ]]; then
  text='First public version'
else
  stop "the public repository can't be read"
fi

GIT_AUTHOR_NAME=$(git log -1 --format=%an)
GIT_AUTHOR_EMAIL=$(git log -1 --format=%ae)
GIT_AUTHOR_DATE=$(git log -1 --format=%aI)
if [[ "$GIT_AUTHOR_EMAIL" != *@users.noreply.github.com ]]; then
  # Never publish a private address.
  GIT_AUTHOR_NAME=$BOT_NAME
  GIT_AUTHOR_EMAIL=$BOT_EMAIL
fi
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_AUTHOR_DATE
export GIT_COMMITTER_NAME=$BOT_NAME GIT_COMMITTER_EMAIL=$BOT_EMAIL

commit=$(git commit-tree "$tree" "${parent[@]}" <<<"$text")
git push --quiet "$target" "$commit:refs/heads/main"
echo "Published: $(git log -1 --format=%s "$commit")"
