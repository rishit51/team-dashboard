#!/usr/bin/env bash
set -euo pipefail

URL="https://nodejs.org/dist/v26.9.0/node-v26.9.0-linux-x64.tar.xz"
INSTALL_DIR="$HOME/node"
ARCHIVE="/tmp/$(basename "$URL")"
BASHRC="$HOME/.bashrc"

# Download
echo "Downloading $URL ..."
curl -fL -o "$ARCHIVE" "$URL"

# Extract (strip the top-level folder so bin/ sits directly in $INSTALL_DIR)
echo "Extracting to $INSTALL_DIR ..."
mkdir -p "$INSTALL_DIR"
tar -xJf "$ARCHIVE" -C "$INSTALL_DIR" --strip-components=1

# Add bin folder to PATH in .bashrc (only once)
LINE="export PATH=\"$INSTALL_DIR/bin:\$PATH\""
if ! grep -qxF "$LINE" "$BASHRC"; then
    echo "" >> "$BASHRC"
    echo "# Node.js" >> "$BASHRC"
    echo "$LINE" >> "$BASHRC"
    echo "Added Node.js to PATH in $BASHRC"
else
    echo "PATH entry already exists in $BASHRC"
fi

# Cleanup
rm -f "$ARCHIVE"

echo "Done. Run: source ~/.bashrc"
echo "Then verify with: node -v"