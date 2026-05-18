const fs = require('fs-extra');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const mirrorJsDir = '/data/5etools-mirror-2.github.io/js';
const target5etDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/5et');
const originalFilePath = path.join(PROJECT_ROOT, 'plutonium_origin/js/Bundle.js');
const outputDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');
const splitManifestPath = path.join(outputDir, 'manifest.json');

const VALID_MODES = new Set(['5et', 'art-js', 'shared', 'fvtt']);

function normalizeLine(line) {
  return (line || '').trim();
}

function copy5etScripts() {
  try {
    fs.ensureDirSync(target5etDir);
    fs.copySync(mirrorJsDir, target5etDir, {overwrite: true});
    console.log(`已复制 5etools 脚本: ${mirrorJsDir} -> ${target5etDir}`);
  } catch (error) {
    console.error('复制 5etools 脚本失败:', error.message);
    process.exit(1);
  }
}

function loadRules() {
  let rules;

  try {
    rules = fs.readJsonSync(patchIndexPath);
  } catch (error) {
    console.error('无法读取 patch/index.json:', error.message);
    process.exit(1);
  }

  if (!Array.isArray(rules)) {
    console.error('patch/index.json 必须是数组。');
    process.exit(1);
  }

  const ruleMap = new Map();

  rules.forEach((rule, index) => {
    const line = normalizeLine(rule?.line);
    const mode = rule?.mode;
    const file = rule?.file || '';

    if (!line) {
      console.error(`patch/index.json 第 ${index + 1} 项缺少 line。`);
      process.exit(1);
    }

    if (!VALID_MODES.has(mode)) {
      console.error(`patch/index.json 第 ${index + 1} 项的 mode 无效: ${mode}`);
      process.exit(1);
    }

    if (ruleMap.has(line)) {
      console.error(`patch/index.json 存在重复 line: ${line}`);
      process.exit(1);
    }

    ruleMap.set(line, {
      line,
      mode,
      file,
    });
  });

  console.log(`成功读取 patch/index.json，共 ${ruleMap.size} 条规则`);
  return ruleMap;
}

function getSegments(lines, ruleMap) {
  const matchedStarts = [];

  lines.forEach((line, index) => {
    const matchedRule = ruleMap.get(normalizeLine(line));
    if (!matchedRule) return;

    matchedStarts.push({
      lineIndex: index,
      rule: matchedRule,
    });
  });

  if (!matchedStarts.length) {
    return [
      {
        kind: 'vendor',
        mode: 'vendor',
        file: 'Bundle.vendor.js',
        line: '',
        lines,
      },
    ];
  }

  const segments = [];

  if (matchedStarts[0].lineIndex > 0) {
    segments.push({
      kind: 'vendor',
      mode: 'vendor',
      file: 'Bundle.vendor.js',
      line: '',
      lines: lines.slice(0, matchedStarts[0].lineIndex),
    });
  }

  matchedStarts.forEach((startMeta, index) => {
    const endIndex = matchedStarts[index + 1]?.lineIndex ?? lines.length;
    segments.push({
      kind: 'rule',
      mode: startMeta.rule.mode,
      file: startMeta.rule.file,
      line: startMeta.rule.line,
      lines: lines.slice(startMeta.lineIndex, endIndex),
    });
  });

  return segments.filter(segment => segment.lines.length);
}

function writeSegments(segments) {
  fs.ensureDirSync(outputDir);
  fs.emptyDirSync(outputDir);

  const manifestEntries = [];

  segments.forEach((segment, index) => {
    let outputFileName = null;
    let outputFilePath = null;

    if (segment.kind === 'vendor') {
      outputFileName = 'part_1.js';
      outputFilePath = path.join(outputDir, outputFileName);
      fs.writeFileSync(outputFilePath, segment.lines.join('\n'));
    } else if (segment.mode === 'fvtt') {
      outputFileName = segment.file;
      outputFilePath = path.join(outputDir, outputFileName);
      fs.ensureDirSync(path.dirname(outputFilePath));
      fs.writeFileSync(outputFilePath, segment.lines.join('\n'));
    }

    manifestEntries.push({
      order: index + 1,
      outputFileName,
      kind: segment.kind,
      mode: segment.mode,
      file: segment.file,
      line: segment.line,
      includeInBundle: segment.kind === 'vendor' || segment.mode === 'fvtt',
    });

    if (segment.kind === 'vendor') {
      console.log(`Created vendor segment: ${outputFilePath}`);
      return;
    }

    if (segment.mode === 'fvtt') {
      console.log(`Created fvtt segment: ${outputFilePath} -> line=${segment.line.substring(0, 80)}`);
      return;
    }

    console.log(`Skipped non-fvtt segment: mode=${segment.mode}, file=${segment.file}, line=${segment.line.substring(0, 80)}`);
  });

  fs.writeJsonSync(splitManifestPath, manifestEntries, {spaces: 2});
  console.log(`已写入分块清单: ${splitManifestPath}`);
  console.log(`Splitting complete. Total segments: ${segments.length}`);
}

function main() {
  copy5etScripts();

  const ruleMap = loadRules();
  const fileContent = fs.readFileSync(originalFilePath, 'utf8');
  const lines = fileContent.split('\n');
  const segments = getSegments(lines, ruleMap);

  writeSegments(segments);
}

main();
