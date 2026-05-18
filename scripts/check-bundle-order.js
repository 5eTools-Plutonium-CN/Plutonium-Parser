const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const originBundlePath = path.join(PROJECT_ROOT, 'plutonium_origin/js/Bundle.js');
const targetBundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');

const ANCHORS = [
  {
    id: 'util',
    label: 'Util',
    originNeedle: 'class Util {',
    targetNeedles: ['class Util {'],
  },
  {
    id: 'utilVersions',
    label: 'UtilVersions',
    originNeedle: 'class UtilVersions {',
    targetNeedles: ['class UtilVersions {'],
  },
  {
    id: 'const',
    label: 'Const',
    originNeedle: 'class Const {',
    targetNeedles: [
      'class Const {',
      "import {Const} from '../art-js/Const.js'",
    ],
    isAllowExternalized: true,
  },
  {
    id: 'artBrowserBackendClient',
    label: 'ArtBrowserBackendClient',
    originNeedle: 'class ArtBrowserBackendClient {',
    targetNeedles: ['class ArtBrowserBackendClient {'],
  },
  {
    id: 'artBrowserFvtt',
    label: 'ArtBrowserFvtt',
    originNeedle: 'class ArtBrowserFvtt extends ArtBrowser {',
    targetNeedles: ['class ArtBrowserFvtt extends ArtBrowser {'],
  },
  {
    id: 'artBrowserApp',
    label: 'ArtBrowserApp',
    originNeedle: 'class ArtBrowserApp extends HandlebarsApplicationMixin$n(ApplicationV2$n) {',
    targetNeedles: ['class ArtBrowserApp extends HandlebarsApplicationMixin$n(ApplicationV2$n) {'],
  },
  {
    id: 'utilHandlebars',
    label: 'UtilHandlebars',
    originNeedle: 'class UtilHandlebars {',
    targetNeedles: ['class UtilHandlebars {'],
  },
];

function getLineNumber(content, needle) {
  const index = content.indexOf(needle);
  if (index === -1) return null;
  return content.slice(0, index).split('\n').length;
}

function getTargetMatch(content, needles) {
  for (const needle of needles) {
    const lineNumber = getLineNumber(content, needle);
    if (lineNumber != null) return {needle, lineNumber};
  }

  return null;
}

function main() {
  const originContent = fs.readFileSync(originBundlePath, 'utf8');
  const targetContent = fs.readFileSync(targetBundlePath, 'utf8');

  const rows = ANCHORS.map(anchor => ({
    ...anchor,
    originLineNumber: getLineNumber(originContent, anchor.originNeedle),
    targetMatch: getTargetMatch(targetContent, anchor.targetNeedles),
  }));

  const missingInOrigin = rows.filter(row => row.originLineNumber == null);
  const missingInTarget = rows.filter(row => row.targetMatch == null);

  if (missingInOrigin.length || missingInTarget.length) {
    if (missingInOrigin.length) {
      console.error('origin Bundle.js 缺少锚点:');
      missingInOrigin.forEach(row => console.error(`- ${row.originNeedle}`));
    }

    if (missingInTarget.length) {
      console.error('target Bundle.js 缺少锚点:');
      missingInTarget.forEach(row => console.error(`- ${row.label}`));
    }

    process.exit(1);
  }

  const originOrder = [...rows]
    .filter(row => !(row.isAllowExternalized && row.targetMatch.needle.startsWith('import ')))
    .sort((a, b) => a.originLineNumber - b.originLineNumber)
    .map(row => row.id);

  const targetOrder = [...rows]
    .filter(row => !(row.isAllowExternalized && row.targetMatch.needle.startsWith('import ')))
    .sort((a, b) => a.targetMatch.lineNumber - b.targetMatch.lineNumber)
    .map(row => row.id);

  if (originOrder.join('\n') !== targetOrder.join('\n')) {
    console.error('Bundle.js 锚点顺序不一致。');
    console.error('\norigin 顺序:');
    rows
      .slice()
      .sort((a, b) => a.originLineNumber - b.originLineNumber)
      .forEach(row => console.error(`${row.originLineNumber}:${row.label}`));
    console.error('\ntarget 顺序:');
    rows
      .slice()
      .sort((a, b) => a.targetMatch.lineNumber - b.targetMatch.lineNumber)
      .forEach(row => console.error(`${row.targetMatch.lineNumber}:${row.label} <- ${row.targetMatch.needle}`));
    process.exit(1);
  }

  console.log('Bundle.js 锚点顺序一致。');
  rows
    .slice()
    .filter(row => !(row.isAllowExternalized && row.targetMatch.needle.startsWith('import ')))
    .sort((a, b) => a.targetMatch.lineNumber - b.targetMatch.lineNumber)
    .forEach(row => console.log(`${row.targetMatch.lineNumber}:${row.label} <- ${row.targetMatch.needle}`));

  const externalizedRows = rows.filter(row => row.isAllowExternalized && row.targetMatch.needle.startsWith('import '));
  if (externalizedRows.length) {
    console.log('\n以下锚点已 externalize 为 import，未参与顺序比较:');
    externalizedRows.forEach(row => console.log(`${row.targetMatch.lineNumber}:${row.label} <- ${row.targetMatch.needle}`));
  }
}

main();
