#!/bin/sh
# hardrest installer: clone, build, and link the hardrest command.
# Usage: curl -fsSL https://raw.githubusercontent.com/a08823021/hardrest-ai-agent/main/install.sh | sh
set -eu

REPO="https://github.com/a08823021/hardrest-ai-agent.git"
INSTALL_DIR="${HARDREST_INSTALL_DIR:-$HOME/.hardrest/app}"
BIN_DIR="${HARDREST_BIN_DIR:-$HOME/.local/bin}"

fail() {
  echo "install: $1" >&2
  exit 1
}

command -v git >/dev/null 2>&1 || fail "git is required"
command -v node >/dev/null 2>&1 || fail "Node.js 22 or 24 is required"
command -v npm >/dev/null 2>&1 || fail "npm is required"

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
case "$NODE_MAJOR" in
  22 | 24) ;;
  *) fail "Node.js 22 or 24 is required, found $(node --version)" ;;
esac

if ! command -v bwrap >/dev/null 2>&1; then
  echo "install: warning: bubblewrap not found. Commands will fail closed."
  echo "install: on Ubuntu/Debian run: sudo apt install -y bubblewrap"
fi

if [ -d "$INSTALL_DIR/.git" ]; then
  echo "install: updating $INSTALL_DIR"
  git -C "$INSTALL_DIR" pull --ff-only
else
  echo "install: cloning to $INSTALL_DIR"
  mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone "$REPO" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
npm install --no-audit --no-fund
npm run build

mkdir -p "$BIN_DIR"
ln -sf "$INSTALL_DIR/dist/index.js" "$BIN_DIR/hardrest"
chmod +x "$INSTALL_DIR/dist/index.js"

mkdir -p "$HOME/.hardrest"
if [ ! -f "$HOME/.hardrest/.env" ]; then
  if [ -n "${HARDREST_API_KEY:-}" ]; then
    printf 'HARDREST_API_KEY=%s\n' "$HARDREST_API_KEY" >"$HOME/.hardrest/.env"
    chmod 600 "$HOME/.hardrest/.env"
    echo "install: wrote ~/.hardrest/.env from HARDREST_API_KEY"
  else
    echo "install: set your key: echo \"HARDREST_API_KEY=your-key\" > ~/.hardrest/.env"
  fi
fi

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *)
    echo "install: add $BIN_DIR to PATH:"
    echo "  export PATH=\"$BIN_DIR:\$PATH\""
    ;;
esac

echo "install: done. Run: hardrest"
