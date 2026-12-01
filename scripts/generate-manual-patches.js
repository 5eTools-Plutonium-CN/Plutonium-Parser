#!/usr/bin/env node

const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const ORIGIN_BUNDLE_PATH = path.join(PROJECT_ROOT, 'plutonium_origin/js/Bundle.js');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'patch/manifest.json');
const PATCH_CONFIG_PATH = path.join(PROJECT_ROOT, 'patch/manual-patches.json');
const PATCH_DIR = path.join(PROJECT_ROOT, 'patch');
const SPLITED_DIR = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');

function normalizeFileArgument(value) {
  let normalized = value.replace(/\\/g, '/');
  const generatedPrefix = 'plutonium-cn/js/splited/';
  if (normalized.startsWith(generatedPrefix)) normalized = normalized.slice(generatedPrefix.length);
  if (path.isAbsolute(value) || !normalized || normalized === '..' || normalized.startsWith('../')) {
    throw new Error(`目标必须是 splited 目录内的相对文件路径: ${value}`);
  }
  return path.posix.normalize(normalized);
}

function countOccurrences(content, search) {
  return content.split(search).length - 1;
}

function applyConfiguredReplacements(content, replacements, file) {
  for (const [index, replacement] of replacements.entries()) {
    const label = replacement?.id || `${file}#${index + 1}`;
    const {search, replace} = replacement || {};
    const expected = replacement?.expectedMatches ?? 1;
    if (typeof search !== 'string' || !search || typeof replace !== 'string' || search === replace) {
      throw new Error(`${label}: 补丁必须包含不同的非空 search 和字符串 replace。`);
    }
    if (!Number.isInteger(expected) || expected < 1) {
      throw new Error(`${label}: expectedMatches 必须是正整数。`);
    }

    const searchCount = countOccurrences(content, search);
    if (searchCount === expected) {
      content = content.split(search).join(replace);
      continue;
    }

    if (searchCount === 0 && countOccurrences(content, replace) === expected) continue;
    throw new Error(`${label} (${file}): 现有文本补丁无法重放，请先修复补丁配置。`);
  }
  return content;
}

function runGitApply(cwd, directory, diffPath) {
  execFileSync('git', ['apply', `--directory=${directory}`, diffPath], {
    cwd,
    stdio: 'pipe',
  });
}

function loadInputs() {
  const originLines = fs.readFileSync(ORIGIN_BUNDLE_PATH, 'utf8').split('\n');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const config = JSON.parse(fs.readFileSync(PATCH_CONFIG_PATH, 'utf8'));
  if (!Array.isArray(manifest) || !Array.isArray(config.patches)) {
    throw new Error('manifest.json 或 manual-patches.json 格式无效。');
  }
  return {originLines, manifest, config};
}

function getOriginSegment(originLines, entry, manifest) {
  const start = originLines.findIndex(line => line.trim() === entry.line);
  if (start < 0) throw new Error(`上游 Bundle 找不到锚点: ${entry.line}`);

  const nextEntry = manifest
    .filter(it => it.order > entry.order && it.line)
    .sort((a, b) => a.order - b.order)[0];
  let end = originLines.length;
  if (nextEntry) {
    end = originLines.findIndex((line, index) => index > start && line.trim() === nextEntry.line);
    if (end < 0) throw new Error(`上游 Bundle 找不到下一个锚点: ${nextEntry.line}`);
  }

  return originLines.slice(start, end).join('\n');
}

function getExistingDiffFiles(filePatch) {
  if (!Array.isArray(filePatch.diffFiles || [])) {
    throw new Error(`${filePatch.file}: diffFiles 必须是数组。`);
  }
  return [
    ...(filePatch.diffFile ? [filePatch.diffFile] : []),
    ...(filePatch.diffFiles || []),
  ];
}

function createPatchedBaseline({entry, originLines, manifest, filePatch, tempRoot}) {
  let content = getOriginSegment(originLines, entry, manifest);
  content = applyConfiguredReplacements(content, filePatch?.replacements || [], entry.file);

  const tempFilePath = path.join(tempRoot, ...entry.file.split('/'));
  fs.mkdirSync(path.dirname(tempFilePath), {recursive: true});
  fs.writeFileSync(tempFilePath, content, 'utf8');

  const tempDirectory = path.relative(PROJECT_ROOT, tempRoot).split(path.sep).join('/');
  for (const diffFile of getExistingDiffFiles(filePatch || {})) {
    const diffPath = path.resolve(PATCH_DIR, diffFile);
    const relativeDiffPath = path.relative(PATCH_DIR, diffPath);
    if (path.isAbsolute(diffFile) || relativeDiffPath.startsWith('..') || !fs.existsSync(diffPath)) {
      throw new Error(`diffFile 路径无效或文件不存在: ${diffFile}`);
    }
    try {
      runGitApply(PROJECT_ROOT, tempDirectory, diffPath);
    } catch (error) {
      throw new Error(`无法在上游基线上重放现有补丁 ${diffFile}: ${error.stderr?.toString().trim() || error.message}`);
    }
  }

  return tempFilePath;
}

function getUnifiedDiff(basePath, targetPath, relativeFile) {
  try {
    return execFileSync('diff', [
      '-u',
      '--label', `a/${relativeFile}`,
      '--label', `b/${relativeFile}`,
      basePath,
      targetPath,
    ], {encoding: 'utf8'});
  } catch (error) {
    if (error.status === 1 && error.stdout) return error.stdout;
    throw new Error(`生成 ${relativeFile} 的 diff 失败: ${error.message}`);
  }
}

function getNextDiffPath(file, filePatch) {
  const slug = file.replace(/[^A-Za-z0-9._-]+/g, '__');
  const existing = new Set(getExistingDiffFiles(filePatch));
  let index = 1;
  while (true) {
    const relativePath = `manual/generated/${slug}.${index}.diff`;
    if (!existing.has(relativePath) && !fs.existsSync(path.join(PATCH_DIR, relativePath))) return relativePath;
    index++;
  }
}

function verifyPatchReproducesTarget({entry, inputs, filePatch, targetPath, tempRoot}) {
  const replayedPath = createPatchedBaseline({
    entry,
    originLines: inputs.originLines,
    manifest: inputs.manifest,
    filePatch,
    tempRoot,
  });
  const replayed = fs.readFileSync(replayedPath);
  const target = fs.readFileSync(targetPath);
  if (!replayed.equals(target)) {
    throw new Error(`补丁重放结果与手动文件不一致: ${entry.file}`);
  }
  console.log(`补丁重放验证通过: ${entry.file}`);
}

function generateForFile(file, inputs, tempRoot) {
  const entry = inputs.manifest.find(it => it.mode === 'fvtt' && it.file === file && it.outputFileName);
  if (!entry) throw new Error(`manifest 中没有 FVTT 分块: ${file}`);

  const targetPath = path.resolve(SPLITED_DIR, ...file.split('/'));
  const relativeTarget = path.relative(SPLITED_DIR, targetPath);
  if (relativeTarget.startsWith('..') || path.isAbsolute(relativeTarget)) {
    throw new Error(`目标路径越出 splited 目录: ${file}`);
  }
  if (!fs.existsSync(targetPath)) throw new Error(`手动分块不存在: ${targetPath}`);

  let filePatch = inputs.config.patches.find(it => it.file === file);
  const baselinePath = createPatchedBaseline({
    entry,
    originLines: inputs.originLines,
    manifest: inputs.manifest,
    filePatch,
    tempRoot,
  });
  const diff = getUnifiedDiff(baselinePath, targetPath, file);
  if (!diff) {
    console.log(`没有新修改: ${file}`);
    verifyPatchReproducesTarget({entry, inputs, filePatch, targetPath, tempRoot});
    return false;
  }

  if (!filePatch) {
    filePatch = {file, replacements: []};
    inputs.config.patches.push(filePatch);
  }
  if (!Array.isArray(filePatch.diffFiles)) filePatch.diffFiles = [];

  const diffFile = getNextDiffPath(file, filePatch);
  const diffPath = path.join(PATCH_DIR, diffFile);
  fs.mkdirSync(path.dirname(diffPath), {recursive: true});
  fs.writeFileSync(diffPath, diff, 'utf8');
  filePatch.diffFiles.push(diffFile.replace(/\\/g, '/'));
  try {
    verifyPatchReproducesTarget({entry, inputs, filePatch, targetPath, tempRoot});
  } catch (error) {
    filePatch.diffFiles.pop();
    fs.rmSync(diffPath, {force: true});
    throw error;
  }
  console.log(`新增 ${diffFile}（${file}）`);
  return true;
}

function main() {
  const {originLines, manifest, config} = loadInputs();
  const args = process.argv.slice(2);
  const files = args.length
    ? [...new Set(args.map(normalizeFileArgument))]
    : [...new Set(manifest.filter(it => it.mode === 'fvtt' && it.outputFileName).map(it => it.file))];
  if (!files.length) throw new Error('manifest 中没有可扫描的 FVTT 分块。');

  const tempRoot = fs.mkdtempSync(path.join(PROJECT_ROOT, '.manual-patch-generator-'));
  try {
    let hasChanges = false;
    for (const file of files) hasChanges = generateForFile(file, {originLines, manifest, config}, tempRoot) || hasChanges;
    if (hasChanges) fs.writeFileSync(PATCH_CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`);
  } finally {
    fs.rmSync(tempRoot, {recursive: true, force: true});
  }
}

try {
  main();
} catch (error) {
  console.error(`生成手工补丁失败: ${error.message}`);
  process.exitCode = 1;
}
