#!/bin/sh

cd /app

pnpm config set store-dir $PNPM_HOME

echo "Installing node_modules..."
pnpm install

echo "Starting app..."
pnpm start:dev
