#!/bin/bash
set -euo pipefail

# Ensure the script is run with sudo or root privileges
if [ "$EUID" -ne 0 ]; then
  SUDO="sudo"
else
  SUDO=""
fi

echo "Updating package index and installing prerequisites..."
$SUDO apt-get update
$SUDO apt-get install -y ca-certificates curl gnupg

echo "Adding Docker's official GPG key..."
$SUDO install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | $SUDO gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
$SUDO chmod a+r /etc/apt/keyrings/docker.gpg

echo "Setting up Docker repository..."
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | \
  $SUDO tee /etc/apt/sources.list.d/docker.list > /dev/null

echo "Updating package index with Docker packages..."
$SUDO apt-get update

echo "Installing Docker Engine, CLI, containerd, and plugins..."
$SUDO apt-get install -y \
  docker-ce \
  docker-ce-cli \
  containerd.io \
  docker-buildx-plugin \
  docker-compose-plugin

echo "Starting and enabling Docker service..."
$SUDO systemctl enable --now docker

# Add the current non-root user to the docker group if running with sudo/as a normal user
CURRENT_USER="${SUDO_USER:-$USER}"
if [ -n "$CURRENT_USER" ] && [ "$CURRENT_USER" != "root" ]; then
  echo "Adding user '$CURRENT_USER' to the docker group..."
  $SUDO usermod -aG docker "$CURRENT_USER"
  echo "Note: Log out and log back in (or run 'newgrp docker') for group changes to take effect."
fi

echo "Verifying Docker installation..."
docker --version
docker compose version

echo "Docker installation completed successfully!"
