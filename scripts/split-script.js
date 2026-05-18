const fs = require('fs-extra');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const mirrorJsDir = '/data/5etools-mirror-2.github.io/js';
const target5etDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/5et');
const originalFilePath = path.join(PROJECT_ROOT, 'plutonium_origin/js/Bundle.js');
const outputDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');

function normalizeComparableCodeLine(line) {
  if (!line) return '';

  let normalized = line.trim().replace(/^export\s+(?:default\s+)?/, '').trim();

  const classAssignmentMatch = /^(?:const|let|var)\s+[A-Za-z0-9_$]+\$?\d*\s*=\s*(class\s+[A-Za-z0-9_$]+\b.*)$/.exec(normalized);
  if (classAssignmentMatch) return classAssignmentMatch[1];

  normalized = normalized.replace(
    /^((?:const|let|var)\s+)([A-Za-z0-9_$]+)\$\d+(\b.*)$/,
    (...m) => `${m[1]}${m[2]}${m[3]}`,
  );

  return normalized;
}

function getFirstCodeLine(lines) {
  let isInBlockComment = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed || trimmed === '"use strict";') continue;

    if (isInBlockComment) {
      if (trimmed.includes('*/')) isInBlockComment = false;
      continue;
    }

    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) isInBlockComment = true;
      continue;
    }

    if (trimmed.startsWith('//')) continue;

    return trimmed;
  }

  return '';
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getAnchorPattern(codeLine) {
  if (!codeLine) return null;

  let normalized = normalizeComparableCodeLine(codeLine);

  if (/^class\s+/.test(normalized)) {
    const match = /^class\s+([A-Za-z0-9_$]+)/.exec(normalized);
    if (!match) return null;

    return new RegExp(`^(?:let\\s+[A-Za-z0-9_$]+\\$?\\d*\\s*=\\s+)?class\\s+${escapeRegex(match[1])}\\b`);
  }

  if (/^(?:const|let|var)\s+/.test(normalized)) {
    const match = /^(?:const|let|var)\s+([A-Za-z0-9_$]+)/.exec(normalized);
    if (!match) return null;

    return new RegExp(`^(?:const|let|var)\\s+${escapeRegex(match[1])}(?:\\$\\d+)?\\b`);
  }

  if (/^globalThis\./.test(normalized)) {
    return new RegExp(`^${escapeRegex(normalized)}`);
  }

  return new RegExp(`^${escapeRegex(normalized)}`);
}

function buildIndexAnchors(patchIndex) {
  if (!patchIndex?.infos) return [];

  return patchIndex.infos
    .map(info => {
      const firstCodeLine = (info.firstLine || '').trim();
      const pattern = getAnchorPattern(firstCodeLine);
      if (!pattern) return null;

      return {
        scriptName: info.scriptName,
        firstCodeLine,
        pattern,
      };
    })
    .filter(Boolean);
}

function splitByUseStrict(lines) {
  const blocks = [];
  let currentBlock = [];

  lines.forEach(line => {
    if (line.trim() === '"use strict";') {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
      currentBlock.push(line);
      return;
    }

    currentBlock.push(line);
  });

  if (currentBlock.length > 0) blocks.push(currentBlock);
  if (blocks.length === 0 && lines.length > 0) blocks.push(lines);

  return blocks;
}

function splitBlockByAnchors(blockLines, anchors) {
  const startIndexes = [];

  for (let i = 0; i < blockLines.length; i++) {
    const trimmed = blockLines[i].trim();
    if (!trimmed || trimmed === '"use strict";') continue;

    const matchedAnchor = anchors.find(anchor => anchor.pattern.test(trimmed));
    if (!matchedAnchor) continue;

    if (startIndexes.length && startIndexes[startIndexes.length - 1] === i) continue;
    startIndexes.push(i);
  }

  if (startIndexes.length <= 1) return [blockLines];

  const result = [];
  const sortedIndexes = [...new Set(startIndexes)].sort((a, b) => a - b);

  if (sortedIndexes[0] > 0) {
    result.push(blockLines.slice(0, sortedIndexes[0]));
  }

  for (let i = 0; i < sortedIndexes.length; i++) {
    const start = sortedIndexes[i];
    const end = sortedIndexes[i + 1] ?? blockLines.length;
    result.push(blockLines.slice(start, end));
  }

  return result.filter(part => part.length > 0);
}

function getFlatBlocks(lines, anchors) {
  return splitByUseStrict(lines)
    .flatMap(block => splitBlockByAnchors(block, anchors));
}

function isExisting5etTarget(scriptName) {
  return scriptName.startsWith('../5et/');
}

function isExternalReferenceTarget(scriptName) {
  return scriptName.includes('/');
}

function isNamedSplitedTarget(scriptName) {
  return !scriptName.includes('/') && scriptName.endsWith('.js');
}

// 先同步 5etools mirror 脚本到 5et 目录
try {
  fs.ensureDirSync(target5etDir);
  fs.copySync(mirrorJsDir, target5etDir, { overwrite: true });
  console.log(`已复制 5etools 脚本: ${mirrorJsDir} -> ${target5etDir}`);
} catch (error) {
  console.error('复制 5etools 脚本失败:', error.message);
  process.exit(1);
}

fs.ensureDirSync(outputDir);
fs.emptyDirSync(outputDir);

let patchIndex = null;
try {
  patchIndex = fs.readJsonSync(patchIndexPath);
  console.log('成功读取patch/index.json');
} catch (error) {
  console.error('无法读取patch/index.json:', error.message);
}

const indexAnchors = buildIndexAnchors(patchIndex);
console.log(`已构建 index 锚点: ${indexAnchors.length} 个`);

const fileContent = fs.readFileSync(originalFilePath, 'utf8');
const lines = fileContent.split('\n');
const blocks = getFlatBlocks(lines, indexAnchors);

blocks.forEach((block, index) => {
  const firstLine = getFirstCodeLine(block);
  if (!firstLine) {
    console.log(`跳过空白/注释残片: part_${index + 1}.js`);
    return;
  }

  let fileName = `part_${index + 1}.js`;
  let isMatched5etTarget = false;
  let isMatchedExternalReferenceTarget = false;
  let isMatchedNamedSplitedTarget = false;

  if (patchIndex && patchIndex.infos) {
    const matchedInfo = patchIndex.infos.find(info =>
      info.firstLine
      && normalizeComparableCodeLine(firstLine) === normalizeComparableCodeLine(info.firstLine.trim()),
    );

    if (matchedInfo && matchedInfo.scriptName) {
      const matchedScriptName = matchedInfo.scriptName.trim();
      isMatched5etTarget = isExisting5etTarget(matchedScriptName);
      isMatchedExternalReferenceTarget = isExternalReferenceTarget(matchedScriptName);
      isMatchedNamedSplitedTarget = isNamedSplitedTarget(matchedScriptName);

      if (isMatched5etTarget || isMatchedNamedSplitedTarget) fileName = matchedScriptName;

      console.log(`找到匹配: ${firstLine.substring(0, 80)}... -> ${matchedScriptName}`);
    }
  }

  if (isMatched5etTarget) {
    console.log(`跳过生成: ${fileName}，使用已有 5et 汉化脚本`);
    return;
  }

  if (isMatchedExternalReferenceTarget && !isMatchedNamedSplitedTarget) {
    console.log(`不写入外部目标: ${fileName}，仅将其作为分块锚点并保留为 splited/part`);
  }

  const outputFilePath = path.resolve(outputDir, fileName);
  fs.ensureDirSync(path.dirname(outputFilePath));
  fs.writeFileSync(outputFilePath, block.join('\n'));
  console.log(`Created file: ${outputFilePath}`);
});

console.log(`Splitting complete. Total blocks processed: ${blocks.length}`);
