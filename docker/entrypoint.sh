#!/bin/sh
set -e
# Apply database migrations on every start (safe to repeat), then start the app.
node scripts/migrate.js
exec node server.js
