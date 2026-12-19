#!/usr/bin/env bash
# Installs or uninstalls the standalone `diskscope` SEA binary and optional `ds` symlink.
#
# Usage:
#   bash scripts/install.sh              # Install to ~/.local/bin (no sudo)
#   bash scripts/install.sh --system     # Install to /usr/local/bin
#   bash scripts/install.sh --no-alias   # Install only `diskscope` (skip `ds`)
#   bash scripts/install.sh --force      # Overwrite an existing unrelated `ds`
#   bash scripts/install.sh --uninstall  # Remove `diskscope` (and `ds` if it points to it)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

INSTALL_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
CREATE_ALIAS=1
FORCE=0
UNINSTALL=0

for arg in "$@"; do
  case "$arg" in
    --local)
      INSTALL_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
      ;;
    --system)
      INSTALL_DIR="/usr/local/bin"
      ;;
    --no-alias)
      CREATE_ALIAS=0
      ;;
    --force)
      FORCE=1
      ;;
    --uninstall)
      UNINSTALL=1
      ;;
    -h|--help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "diskscope install: unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

TARGET_BIN="$INSTALL_DIR/diskscope"
ALIAS_BIN="$INSTALL_DIR/ds"

if [ "$UNINSTALL" -eq 1 ]; then
  if [ -e "$TARGET_BIN" ] || [ -L "$TARGET_BIN" ]; then
    rm -f "$TARGET_BIN"
    echo "Removed $TARGET_BIN"
  else
    echo "Not installed: $TARGET_BIN"
  fi

  if [ -L "$ALIAS_BIN" ]; then
    LINK_TARGET="$(readlink "$ALIAS_BIN")"
    if [ "$LINK_TARGET" = "$TARGET_BIN" ] || [ "$LINK_TARGET" = "diskscope" ]; then
      rm -f "$ALIAS_BIN"
      echo "Removed alias $ALIAS_BIN"
    else
      echo "Skipped $ALIAS_BIN (points to unrelated target: $LINK_TARGET)"
    fi
  fi
  exit 0
fi

OS_RAW="$(uname -s)"
ARCH_RAW="$(uname -m)"

case "$OS_RAW" in
  Linux) OS_NAME="linux" ;;
  Darwin) OS_NAME="darwin" ;;
  *)
    echo "diskscope install: unsupported OS: $OS_RAW" >&2
    exit 1
    ;;
esac

case "$ARCH_RAW" in
  x86_64|amd64) ARCH_NAME="x64" ;;
  arm64|aarch64) ARCH_NAME="arm64" ;;
  *)
    echo "diskscope install: unsupported architecture: $ARCH_RAW" >&2
    exit 1
    ;;
esac

SRC_BIN="$ROOT_DIR/dist/diskscope-${OS_NAME}-${ARCH_NAME}"
if [ ! -f "$SRC_BIN" ]; then
  echo "diskscope install: binary not found: $SRC_BIN" >&2
  echo "Build it first with: npm run build:sea" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
cp "$SRC_BIN" "$TARGET_BIN"
chmod 755 "$TARGET_BIN"
echo "Installed $TARGET_BIN"

if [ "$CREATE_ALIAS" -eq 1 ]; then
  if [ -e "$ALIAS_BIN" ] || [ -L "$ALIAS_BIN" ]; then
    EXISTING_TARGET=""
    if [ -L "$ALIAS_BIN" ]; then
      EXISTING_TARGET="$(readlink "$ALIAS_BIN")"
    fi
    if [ "$EXISTING_TARGET" = "$TARGET_BIN" ] || [ "$EXISTING_TARGET" = "diskscope" ] || [ "$FORCE" -eq 1 ]; then
      ln -sf "diskscope" "$ALIAS_BIN"
      echo "Linked alias $ALIAS_BIN -> diskscope"
    else
      echo "Warning: $ALIAS_BIN already exists and is unrelated; skipping alias (pass --force to overwrite)." >&2
    fi
  else
    ln -s "diskscope" "$ALIAS_BIN"
    echo "Linked alias $ALIAS_BIN -> diskscope"
  fi
fi

case ":$PATH:" in
  *":$INSTALL_DIR:"*) ;;
  *)
    echo ""
    echo "Note: $INSTALL_DIR is not currently on your PATH."
    echo "Add this line to your shell profile (~/.bashrc or ~/.zshrc):"
    echo "  export PATH=\"$INSTALL_DIR:\$PATH\""
    ;;
esac
