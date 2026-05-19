const fs = require('fs-extra');
const path = require('path');
const {execFileSync} = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const splitScriptPath = path.join(PROJECT_ROOT, 'scripts/split-script.js');
const checkOrderScriptPath = path.join(PROJECT_ROOT, 'scripts/check-bundle-order.js');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');
const splitedDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const splitManifestPath = path.join(PROJECT_ROOT, 'patch/manifest.json');
const targetBundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');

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

function loadManifestEntries() {
  if (!fs.existsSync(splitManifestPath)) {
    throw new Error(`未找到分块清单: ${splitManifestPath}`);
  }

  const entries = fs.readJsonSync(splitManifestPath, {throws: false});
  if (!Array.isArray(entries) || !entries.length) {
    throw new Error(`分块清单为空或格式错误: ${splitManifestPath}`);
  }

  return [...entries].sort((a, b) => a.order - b.order);
}

function loadRewriteRules() {
  const rules = fs.readJsonSync(patchIndexPath, {throws: false});
  if (!Array.isArray(rules)) {
    throw new Error(`patch/index.json 格式错误: ${patchIndexPath}`);
  }

  return rules;
}

function main() {
  console.log('执行 split-script.js ...');
  execFileSync(process.execPath, [splitScriptPath], {stdio: 'inherit'});

  const rules = loadRewriteRules();
  const ruleByLine = new Map(
    rules
      .filter(rule => rule?.line)
      .map(rule => [rule.line, rule]),
  );
  const bundleRewriteBlock = rules
    .filter(rule => rule?.rewrite && typeof rule?.bundle === 'string' && rule.bundle.trim())
    .map(rule => rule.bundle.trimEnd())
    .join('\n');
  const importedIdentifiers = getImportedIdentifiers(bundleRewriteBlock);
  const manifestEntries = loadManifestEntries();
  const outputSections = manifestEntries.map(entry => {
    if (entry.mode === 'vendor') {
      if (!entry.outputFileName) {
        throw new Error('vendor 分块缺少输出文件名。');
      }

      return fs.readFileSync(path.join(splitedDir, entry.outputFileName), 'utf8').trimEnd();
    }

    if (entry.mode === 'fvtt') {
      if (!entry.outputFileName) {
        throw new Error(`fvtt 分块缺少输出文件名: ${entry.line || entry.file}`);
      }

      const filePath = path.join(splitedDir, entry.outputFileName);
      const content = fs.readFileSync(filePath, 'utf8').trimEnd();
      console.log(`保留 fvtt 分块: ${entry.outputFileName} -> ${entry.file}`);
      return rewriteImportedSuffixedRefs(content, importedIdentifiers);
    }

    const rule = ruleByLine.get(entry.line);
    if (rule?.rewrite && typeof rule.bundle === 'string' && rule.bundle.trim()) {
      return rule.bundle.trimEnd();
    }

    return '';
  }).filter(Boolean);

  const outputContent = `${outputSections.join('\n\n')}\n`;
  fs.writeFileSync(targetBundlePath, outputContent);

  console.log(`已生成 Bundle.js: ${targetBundlePath}`);
  console.log('执行 Bundle.js 顺序校验 ...');
  execFileSync(process.execPath, [checkOrderScriptPath], {stdio: 'inherit'});
}

main();
