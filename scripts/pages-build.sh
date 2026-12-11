#!/usr/bin/env bash
# Cloudflare Pages 빌드: 공개해도 되는 정적 파일만 dist/ 로 복사 (Worker 의 .assetsignore 와 같은 기준)
set -euo pipefail
rm -rf dist && mkdir dist
tar --exclude='./dist' --exclude='./.git' --exclude='./.github' --exclude='./src' --exclude='./functions' \
    --exclude='./scripts' --exclude='./node_modules' --exclude='./.wrangler' --exclude='./.dev.vars' \
    --exclude='./wrangler.jsonc' --exclude='./package.json' --exclude='./package-lock.json' \
    --exclude='./.assetsignore' --exclude='./.gitignore' --exclude='./*.md' --exclude='*.jsp' --exclude='.DS_Store' \
    -cf - . | tar -xf - -C dist
# Worker 로 넘길 주소만 함수가 받음 (나머지는 정적 파일, 요청 수 제한 없음)
cat > dist/_routes.json <<'JSON'
{ "version": 1, "include": ["/api/*", "/media/*", "/d", "/d/*"], "exclude": [] }
JSON
echo "dist ready: $(find dist -type f | wc -l) files"
