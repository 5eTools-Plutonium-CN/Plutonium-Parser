const fs = require('fs-extra');
const path = require('path');
const {execFileSync} = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const checkOrderScriptPath = path.join(PROJECT_ROOT, 'scripts/check-bundle-order.js');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');
const splitedDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const splitManifestPath = path.join(PROJECT_ROOT, 'patch/manifest.json');
const targetBundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');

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

function normalizeUnresolvedSuffixedIdentifiers(content) {
  if (!content) return content;

  const declared = new Set();
  const declRe = /\b(?:const|let|var|class|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
  for (const match of content.matchAll(declRe)) declared.add(match[1]);

  const destructuringRe = /\b(?:const|let|var)\s*\{([\s\S]*?)\}\s*=/g;
  for (const match of content.matchAll(destructuringRe)) {
    const inner = match[1] || '';
    for (const aliasMatch of inner.matchAll(/:\s*([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
      declared.add(aliasMatch[1]);
    }
  }

  const tokens = [...new Set(content.match(/\b[A-Za-z_$][A-Za-z0-9_$]*\$[0-9a-z]{1,2}\b/g) || [])]
    .filter(token => !declared.has(token))
    .sort((a, b) => b.length - a.length);

  let out = content;
  for (const token of tokens) {
    const base = token.replace(/\$[A-Za-z0-9_]+$/, '');
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'g'), base);
  }

  return out;
}

function main() {
  const rules = loadRewriteRules();
  const ruleByLine = new Map(
    rules
      .filter(rule => rule?.line)
      .map(rule => [rule.line, rule]),
  );

  const manifestEntries = loadManifestEntries();
  const outputSections = manifestEntries.map(entry => {
    const rule = ruleByLine.get(entry.line);

    if (entry.mode === 'vendor') {
      if (!entry.outputFileName) throw new Error('vendor 分块缺少输出文件名。');
      return fs.readFileSync(path.join(splitedDir, entry.outputFileName), 'utf8').trimEnd();
    }

    if (entry.mode === 'fvtt') {
      if (!entry.outputFileName) {
        throw new Error(`fvtt 分块缺少输出文件名: ${entry.line || entry.file}`);
      }
      return fs.readFileSync(path.join(splitedDir, entry.outputFileName), 'utf8').trimEnd();
    }

    if (rule?.rewrite && typeof rule?.bundle === 'string' && rule.bundle.trim()) {
      return rule.bundle.trimEnd();
    }

    return '';
  }).filter(Boolean);

  const outputContent = `${normalizeUnresolvedSuffixedIdentifiers(outputSections.join('\n\n'))}\n`;
  fs.writeFileSync(targetBundlePath, outputContent);

  console.log(`已根据现有 split 文件生成 Bundle.js: ${targetBundlePath}`);
  console.log('执行 Bundle.js 顺序校验 ...');
  execFileSync(process.execPath, [checkOrderScriptPath], {stdio: 'inherit'});
  console.log('执行 Bundle.js 语法校验 ...');
  execFileSync(process.execPath, ['--check', targetBundlePath], {stdio: 'inherit'});
}

main();
