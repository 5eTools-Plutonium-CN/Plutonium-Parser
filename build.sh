#!/bin/bash
set -e

cd "$(dirname "$0")"

BRANCH="v14"
VERSION=${BRANCH#v}

DIST_DIR="dist"
OUTPUT_ZIP="${DIST_DIR}/plutonium-cn-foundry${VERSION}.zip"
OUTPUT_JSON="${DIST_DIR}/module-foundry${VERSION}.json"

mkdir -p "$DIST_DIR"
rm -f "$OUTPUT_ZIP" "$OUTPUT_JSON"

cd plutonium-cn
zip -r "../${OUTPUT_ZIP}" . -x './.git/*' -x './js/splited/*'
cd ..
cp plutonium-cn/module.json "$OUTPUT_JSON"

echo "Built: ${OUTPUT_ZIP}"
echo "Built: ${OUTPUT_JSON}"
