#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PATCH_CONFIG_PATH = path.join(PROJECT_ROOT, 'patch/manual-patches.json');
const SPLITED_DIR = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');

function countOccurrences(content, search) {
  return content.split(search).length - 1;
}

function resolveTargetPath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    throw new Error('补丁缺少有效的 file 路径。');
  }

  if (path.isAbsolute(relativePath)) {
    throw new Error(`补丁路径必须是相对路径: ${relativePath}`);
  }

  const targetPath = path.resolve(SPLITED_DIR, relativePath);
  const relativeTargetPath = path.relative(SPLITED_DIR, targetPath);
  if (relativeTargetPath.startsWith('..') || path.isAbsolute(relativeTargetPath)) {
    throw new Error(`补丁路径不能越出 splited 目录: ${relativePath}`);
  }

  return targetPath;
}

function resolveDiffPath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.trim() || path.isAbsolute(relativePath)) {
    throw new Error(`diffFile 必须是 patch 目录内的相对路径: ${relativePath}`);
  }

  const patchDir = path.join(PROJECT_ROOT, 'patch');
  const diffPath = path.resolve(patchDir, relativePath);
  const relativeDiffPath = path.relative(patchDir, diffPath);
  if (relativeDiffPath.startsWith('..') || path.isAbsolute(relativeDiffPath)) {
    throw new Error(`diffFile 不能越出 patch 目录: ${relativePath}`);
  }
  if (!fs.existsSync(diffPath)) throw new Error(`diff 补丁文件不存在: ${diffPath}`);

  return diffPath;
}

function loadPatchConfig() {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(PATCH_CONFIG_PATH, 'utf8'));
  } catch (error) {
    throw new Error(`无法读取补丁配置 ${PATCH_CONFIG_PATH}: ${error.message}`);
  }

  if (!config || !Array.isArray(config.patches)) {
    throw new Error('patch/manual-patches.json 必须包含 patches 数组。');
  }

  return config.patches;
}

function applyReplacement(content, replacement, patchLabel, relativePath) {
  const {search, replace} = replacement;
  const expectedMatches = replacement.expectedMatches ?? 1;

  if (typeof search !== 'string' || !search.length) {
    throw new Error(`${patchLabel}: search 必须是非空字符串。`);
  }
  if (typeof replace !== 'string') {
    throw new Error(`${patchLabel}: replace 必须是字符串。`);
  }
  if (!Number.isInteger(expectedMatches) || expectedMatches < 1) {
    throw new Error(`${patchLabel}: expectedMatches 必须是正整数。`);
  }
  if (search === replace) {
    throw new Error(`${patchLabel}: search 与 replace 内容相同。`);
  }

  const searchCount = countOccurrences(content, search);
  if (searchCount === expectedMatches) {
    return {
      content: content.split(search).join(replace),
      changed: true,
    };
  }

  // Allow the script to be run repeatedly without applying the same patch twice.
  const replaceCount = countOccurrences(content, replace);
  if (searchCount === 0 && replaceCount === expectedMatches) {
    console.log(`已应用，跳过: ${patchLabel} (${relativePath})`);
    return {content, changed: false};
  }

  throw new Error(
    `${patchLabel} (${relativePath}): 原文应匹配 ${expectedMatches} 次，实际 ${searchCount} 次；` +
    `替换文应匹配 ${expectedMatches} 次，实际 ${replaceCount} 次。` +
    '请检查上游代码是否变化，并更新补丁。',
  );
}

function applyFilePatch(filePatch) {
  if (!filePatch || typeof filePatch !== 'object') {
    throw new Error('补丁项必须是对象。');
  }

  const targetPath = resolveTargetPath(filePatch.file);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`补丁目标文件不存在: ${filePatch.file}`);
  }

  let content = fs.readFileSync(targetPath, 'utf8');
  let hasChanges = false;
  const replacements = filePatch.replacements || [];
  if (!Array.isArray(replacements)) throw new Error(`${filePatch.file}: replacements 必须是数组。`);

  replacements.forEach((replacement, index) => {
    const patchLabel = replacement?.id || `${filePatch.file}#${index + 1}`;
    const result = applyReplacement(content, replacement || {}, patchLabel, filePatch.file);
    content = result.content;
    hasChanges ||= result.changed;
  });

  if (hasChanges) {
    fs.writeFileSync(targetPath, content, 'utf8');
    console.log(`已应用 ${replacements.length} 条文本补丁: ${filePatch.file}`);
  }

  if (!Array.isArray(filePatch.diffFiles || [])) {
    throw new Error(`${filePatch.file}: diffFiles 必须是数组。`);
  }
  const diffFiles = [
    ...(filePatch.diffFile ? [filePatch.diffFile] : []),
    ...(filePatch.diffFiles || []),
  ];
  if (diffFiles.length > 1) {
    throw new Error(`${filePatch.file}: 检测到多份叠加 diff。请先运行 node ./scripts/generate-manual-patches.js 合并为单份规范补丁。`);
  }

  for (const diffFile of diffFiles) {
    const diffPath = resolveDiffPath(diffFile);
    const applyArgs = [
      'apply',
      '--directory=plutonium-cn/js/splited',
      '--whitespace=nowarn',
    ];
    const check = args => {
      try {
        execFileSync('git', [...args, diffPath], {cwd: PROJECT_ROOT, stdio: 'pipe'});
        return {ok: true};
      } catch (error) {
        return {ok: false, error};
      }
    };

    const forwardCheck = check(['apply', '--check', ...applyArgs.slice(1)]);
    if (forwardCheck.ok) {
      try {
        execFileSync('git', [...applyArgs, diffPath], {cwd: PROJECT_ROOT, stdio: 'inherit'});
        console.log(`已应用 diff 补丁: ${diffFile}`);
      } catch (error) {
        throw new Error(`应用 diff 补丁失败 ${diffFile}: ${error.message}`);
      }
    } else {
      const reverseCheck = check(['apply', '--reverse', '--check', ...applyArgs.slice(1)]);
      if (reverseCheck.ok) {
        console.log(`diff 补丁已应用，跳过: ${diffFile}`);
      } else {
        const detail = forwardCheck.error?.stderr?.toString().trim();
        throw new Error(
          `无法应用 diff 补丁 ${diffFile}${detail ? `: ${detail}` : ''}。` +
          '请检查上游文件变化并更新补丁。',
        );
      }
    }
  }
}

function main() {
  if (!fs.existsSync(SPLITED_DIR)) {
    throw new Error(`拆分目录不存在，请先运行 scripts/split-script.js: ${SPLITED_DIR}`);
  }

  const patches = loadPatchConfig();
  if (!patches.length) {
    console.log('没有配置手工补丁。');
    return;
  }

  patches.forEach(applyFilePatch);
}

try {
  main();
} catch (error) {
  console.error(`应用手工补丁失败: ${error.message}`);
  process.exitCode = 1;
}
