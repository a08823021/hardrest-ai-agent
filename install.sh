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

# Auto-install system packages on apt-based systems when possible.
apt_install() {
  if command -v apt-get >/dev/null 2>&1; then
    if [ "$(id -u)" = "0" ]; then
      apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
    elif command -v sudo >/dev/null 2>&1; then
      sudo apt-get update -qq && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
    else
      return 1
    fi
  else
    return 1
  fi
}

command -v git >/dev/null 2>&1 || apt_install git || fail "git is required"
command -v curl >/dev/null 2>&1 || apt_install curl ca-certificates || true

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "install: installing Node.js 22"
  if command -v apt-get >/dev/null 2>&1 && command -v curl >/dev/null 2>&1; then
    if [ "$(id -u)" = "0" ]; then
      curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs
    elif command -v sudo >/dev/null 2>&1; then
      curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
      sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs
    fi
  fi
fi
command -v node >/dev/null 2>&1 || fail "Node.js 22 or 24 is required"
command -v npm >/dev/null 2>&1 || fail "npm is required"

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
case "$NODE_MAJOR" in
  22 | 24) ;;
  *) fail "Node.js 22 or 24 is required, found $(node --version)" ;;
esac

if [ "$(uname -s)" = "Linux" ] && ! command -v bwrap >/dev/null 2>&1; then
  echo "install: installing bubblewrap"
  apt_install bubblewrap || {
    echo "install: warning: bubblewrap not found. Commands will fail closed."
    echo "install: on Ubuntu/Debian run: sudo apt install -y bubblewrap"
  }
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

# Build the bundled bug-hunter MCP server (default skill tools).
# Needs Go; without Go the skill still loads, only its tools wait.
if command -v go >/dev/null 2>&1; then
  mkdir -p "$HOME/.hardrest/bin"
  if (cd "$INSTALL_DIR/mcp/bug-hunter" && go build -o "$HOME/.hardrest/bin/bug-hunter-mcp" .); then
    echo "install: built bug-hunter MCP to ~/.hardrest/bin/bug-hunter-mcp"
  else
    echo "install: warning: bug-hunter MCP build failed"
  fi
else
  echo "install: Go not found; bug-hunter skill loads without its MCP tools."
  echo "install: install Go and rerun to build mcp/bug-hunter."
fi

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
    for rc in "$HOME/.bashrc" "$HOME/.zshrc" "$HOME/.profile"; do
      if [ -f "$rc" ] && ! grep -q "$BIN_DIR" "$rc"; then
        printf '\nexport PATH="%s:$PATH"\n' "$BIN_DIR" >>"$rc"
        echo "install: added $BIN_DIR to PATH in $rc"
      fi
    done
    echo "install: for this shell run: export PATH=\"$BIN_DIR:\$PATH\""
    ;;
esac

echo "install: done. Run: hardrest"
