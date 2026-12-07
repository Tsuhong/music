#!/data/data/com.termux/files/usr/bin/bash
set -eu

PORT="${PORT:-3001}"
MODE="${MODE:-development}"
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v node >/dev/null 2>&1; then
  pkg install -y nodejs
fi
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22 || a===22 && b>=13 ? 0 : 1)'; then
  pkg upgrade -y nodejs
fi

cd "$PROJECT_DIR"
if [ ! -f node_modules/next/package.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm ci
fi

echo "网页预览 http://localhost:$PORT/"
case "$MODE" in
  development) exec npm run dev -- --webpack --hostname 127.0.0.1 --port "$PORT" ;;
  production)
    npm run build -- --webpack
    exec npm run start -- --port "$PORT"
    ;;
  *) echo "MODE 只能是 development 或 production。" >&2; exit 2 ;;
esac
