const fs = require('fs-extra');
const path = require('path');
const {execFileSync} = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const splitScriptPath = path.join(PROJECT_ROOT, 'scripts/split-script.js');
const importFilePath = path.join(PROJECT_ROOT, 'patch/import.js');
const splitedDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const targetBundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');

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
    if (trimmed.startsWith('import ')) continue;

    return trimmed;
  }

  return '';
}

function getFirstCodeLineFromFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  return getFirstCodeLine(content.split('\n'));
}

function normalizeComparableCodeLine(line) {
  if (!line) return '';

  let normalized = line.trim().replace(/^export\s+(?:default\s+)?/, '').trim();

  const classAssignmentMatch = /^(?:const|let|var)\s+[A-Za-z0-9_$]+\$?\d*\s*=\s*(class\s+[A-Za-z0-9_$]+\b.*)$/.exec(normalized);
  if (classAssignmentMatch) normalized = classAssignmentMatch[1];

  normalized = normalized.replace(
    /^((?:const|let|var)\s+)([A-Za-z0-9_$]+)\$\d+(\b.*)$/,
    (...m) => `${m[1]}${m[2]}${m[3]}`,
  );

  return normalized;
}

function getImportStatements(importContent) {
  const statements = [];
  const lines = importContent.split('\n');
  let buffer = [];
  let isCollecting = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!isCollecting) {
      if (!trimmed.startsWith('import ')) continue;
      buffer = [line];
      isCollecting = true;

      if (trimmed.includes(' from ') || /^import\s+['"][^'"]+['"];?$/.test(trimmed)) {
        statements.push(buffer.join('\n').trim());
        buffer = [];
        isCollecting = false;
      }
      continue;
    }

    buffer.push(line);

    if (trimmed.includes(' from ') || /^['"][^'"]+['"];?$/.test(trimmed)) {
      statements.push(buffer.join('\n').trim());
      buffer = [];
      isCollecting = false;
    }
  }

  return statements;
}

function getImportedModulePaths(importContent) {
  const out = [];
  const statements = getImportStatements(importContent);

  for (const statement of statements) {
    const sideEffectMatch = /^\s*import\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (sideEffectMatch) {
      out.push(sideEffectMatch[1]);
      continue;
    }

    const fromMatch = /\sfrom\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (fromMatch) out.push(fromMatch[1]);
  }

  return [...new Set(out)];
}

function getImportedIdentifiers(importContent) {
  const out = new Set();
  const statements = getImportStatements(importContent);

  for (const statement of statements) {
    const fromMatch = /^\s*import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"];?\s*$/.exec(statement);
    if (!fromMatch) continue;

    const clause = (fromMatch[1] || '').trim();
    if (!clause) continue;

    const namedImportsMatch = /\{([\s\S]*?)\}/.exec(clause);
    if (namedImportsMatch) {
      namedImportsMatch[1]
        .split(',')
        .map(it => it.trim())
        .filter(Boolean)
        .forEach(spec => {
          const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
          out.add((aliasMatch ? aliasMatch[2] : spec).trim());
        });
    }

    const clauseWithoutNamedImports = clause.replace(/\{[\s\S]*?\}/, '').trim();
    if (!clauseWithoutNamedImports) continue;

    clauseWithoutNamedImports
      .split(',')
      .map(it => it.trim())
      .filter(Boolean)
      .forEach(part => {
        if (part.startsWith('* as ')) {
          out.add(part.replace(/^\* as /, '').trim());
          return;
        }

        out.add(part);
      });
  }

  return out;
}

function rewriteImportedSuffixedRefs(content, importedIdentifiers) {
  if (!content || !importedIdentifiers?.size) return content;

  const identifiers = [...importedIdentifiers]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(identifier => identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  if (!identifiers.length) return content;

  const re = new RegExp(`\\b(${identifiers.join('|')})\\$(\\d+)\\b`, 'g');
  return content.replace(re, (...m) => m[1]);
}

function sortPartFiles(fileNames) {
  return [...fileNames].sort((a, b) => {
    const matchA = /^part_(\d+)\.js$/.exec(a);
    const matchB = /^part_(\d+)\.js$/.exec(b);

    if (matchA && matchB) return Number(matchA[1]) - Number(matchB[1]);
    if (matchA) return -1;
    if (matchB) return 1;
    return a.localeCompare(b);
  });
}

function main() {
  console.log('执行 split-script.js ...');
  execFileSync(process.execPath, [splitScriptPath], {stdio: 'inherit'});

  const importContent = fs.readFileSync(importFilePath, 'utf8');
  const importedModulePaths = getImportedModulePaths(importContent);
  const importedIdentifiers = getImportedIdentifiers(importContent);

  const importedFirstLines = new Set(
    importedModulePaths
      .map(importPath => path.resolve(path.dirname(targetBundlePath), importPath))
      .filter(filePath => {
        const isExists = fs.existsSync(filePath);
        if (!isExists) console.warn(`import.js 引用的文件不存在，跳过过滤: ${filePath}`);
        return isExists;
      })
      .map(filePath => normalizeComparableCodeLine(getFirstCodeLineFromFile(filePath)))
      .filter(Boolean),
  );

  const splitFiles = sortPartFiles(
    fs.readdirSync(splitedDir).filter(fileName => fileName.endsWith('.js')),
  );

  const localForageFileName = splitFiles.find(fileName => fileName === 'part_1.js');
  if (!localForageFileName) {
    throw new Error('未找到 localForage 分块 part_1.js');
  }

  const localForageContent = fs.readFileSync(path.join(splitedDir, localForageFileName), 'utf8').trimEnd();
  const keptParts = [];

  for (const fileName of splitFiles) {
    if (fileName === localForageFileName) continue;

    const filePath = path.join(splitedDir, fileName);
    const content = rewriteImportedSuffixedRefs(
      fs.readFileSync(filePath, 'utf8').trimEnd(),
      importedIdentifiers,
    );
    const firstCodeLine = normalizeComparableCodeLine(getFirstCodeLine(content.split('\n')));

    if (firstCodeLine && importedFirstLines.has(firstCodeLine)) {
      console.log(`跳过已由 import.js 引用覆盖的分块: ${fileName}`);
      continue;
    }

    keptParts.push(content);
    console.log(`保留未被 import.js 引用的分块: ${fileName}`);
  }

  const outputSections = [
    localForageContent,
    importContent.trim(),
    ...keptParts,
  ].filter(Boolean);

  const outputContent = `${outputSections.join('\n\n')}\n`;
  fs.writeFileSync(targetBundlePath, outputContent);

  console.log(`已生成 Bundle.js: ${targetBundlePath}`);
}

main();
