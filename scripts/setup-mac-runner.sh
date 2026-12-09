#!/bin/bash
# Sets up the Mac that builds neely's macOS releases (minitaco) as a GitHub Actions runner for
# this repository, with the label neely-release that .github/workflows/release.yml asks for.
# Run it in Terminal on that Mac, signed in as the user whose keychain holds the Developer ID
# certificate:
#
#   bash scripts/setup-mac-runner.sh
#
# Safe to run again: each step is skipped when it is done already. The first run stops halfway
# for you to fill in the notarization settings; run it again after that to finish.
set -euo pipefail

repo=LonghornTaco/neely
dir="$HOME/actions-runner-neely"

mkdir -p "$dir"
cd "$dir"

# 1. The runner program, in a folder of its own (voicebrain's runner has another).
if [ ! -x ./config.sh ]; then
  echo "Downloading the GitHub Actions runner..."
  gh release download -R actions/runner -p 'actions-runner-osx-arm64-*.tar.gz'
  tar xzf actions-runner-osx-arm64-*.tar.gz
  rm actions-runner-osx-arm64-*.tar.gz
fi

# 2. Registered for this repository. It records this shell's PATH, so Homebrew's node and gh
#    must be on it (they are in a normal Terminal).
if [ ! -f .runner ]; then
  for tool in node npm gh; do
    command -v "$tool" > /dev/null || { echo "PROBLEM: $tool is not on PATH. Run this in a normal Terminal."; exit 1; }
  done
  echo "Registering the runner for $repo..."
  token=$(gh api -X POST "repos/$repo/actions/runners/registration-token" -q .token)
  ./config.sh --unattended --url "https://github.com/$repo" --token "$token" \
    --name minitaco-neely --labels neely-release
fi

# 3. The notarization settings, in .env: the runner reads them when it starts. Readable by
#    this user only, and never sent to GitHub.
touch .env
chmod 600 .env
if [ ! -s .env ]; then
  printf 'APPLE_ID=\nAPPLE_APP_SPECIFIC_PASSWORD=\nAPPLE_TEAM_ID=U5L624X43F\n' > .env
fi
for name in APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID; do
  if ! grep -Eq "^$name=.+" .env; then
    echo
    echo "Next: fill in the notarization settings. TextEdit is opening $dir/.env."
    echo "Put your Apple ID and app-specific password after the = signs (the Team ID is filled"
    echo "in), save, close TextEdit, then run this script again."
    open -e .env
    exit 0
  fi
done
# Apple must accept them: notarization is the last step of a build, so a wrong value would
# otherwise show only after ten minutes. Read in a subshell, as the runner reads the file:
# NAME=value lines, taken literally (quotes would be part of the value).
if grep -Eq "^APPLE_[A-Z_]+=[\"']" .env; then
  echo "PROBLEM: a value in $dir/.env starts with a quote. The runner keeps quotes as part of the"
  echo "value: remove them, save, and run this script again."
  open -e .env
  exit 1
fi
echo "Checking the Apple ID, app-specific password and Team ID with Apple..."
if ! (
  set -a
  # shellcheck disable=SC1091
  . ./.env
  xcrun notarytool history --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" \
    --team-id "$APPLE_TEAM_ID" > /dev/null
); then
  echo
  echo "PROBLEM: Apple did not accept the settings in $dir/.env (see above)."
  echo "APPLE_ID is the Apple Account email of the developer account. APPLE_APP_SPECIFIC_PASSWORD"
  echo "is a password made for this at account.apple.com: Sign-In and Security, App-Specific"
  echo "Passwords (it looks like abcd-efgh-ijkl-mnop). Fix them, save, and run this script again."
  open -e .env
  exit 1
fi
echo "Apple accepts them."

# 4. Running in the background, and again after each sign-in, like voicebrain's runner.
if [ ! -f .service ]; then
  ./svc.sh install
fi
# The runner's service starts it in a security session of its own, where the login keychain is
# locked: codesign then fails with errSecInternalComponent. It runs in this user's own session
# instead, where the keychain is open while the user is signed in.
plist=$(cat .service)
if [ "$(plutil -extract SessionCreate raw "$plist" 2> /dev/null)" != false ]; then
  plutil -replace SessionCreate -bool false "$plist"
fi

# 5. codesign may use the signing keys without asking in a dialog, which a background job could
#    not answer. Asks for this Mac's sign-in password once; it is not kept anywhere.
if [ ! -f .keychain-ready ]; then
  echo
  echo "macOS now asks for your Mac sign-in password once, so the builds can sign without a dialog."
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s "$HOME/Library/Keychains/login.keychain-db" > /dev/null
  touch .keychain-ready
fi

# Restarted, so it reads .env and the service settings again.
./svc.sh stop > /dev/null 2>&1 || true
./svc.sh start

echo
echo "Done. The runner minitaco-neely is running. GitHub shows it under Settings, Actions,"
echo "Runners of $repo. The first build may ask on this screen whether codesign may use the"
echo "Developer ID key: choose Always Allow."
