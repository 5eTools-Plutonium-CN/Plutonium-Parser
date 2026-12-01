const fs = require('fs-extra');
const path = require('path');
const {execFileSync} = require('child_process');
const babelParser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const PROJECT_ROOT = path.resolve(__dirname, '..');
const checkOrderScriptPath = path.join(PROJECT_ROOT, 'scripts/check-bundle-order.js');
const originBundlePath = path.join(PROJECT_ROOT, 'plutonium_origin/js/Bundle.js');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');
const splitedDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const splitManifestPath = path.join(PROJECT_ROOT, 'patch/manifest.json');
const targetBundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');
const target5etDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/5et');

// These 5etools names are intentionally provided as classic-script globals by the host page.
const LEGACY_5ET_GLOBALS = new Set([
  'BrewUtilRegistry',
  'DataLoader',
  'Filter',
  'FilterBox',
  'List',
  'ListItem',
  'ModalFilterBase',
  'PILL_STATE__IGNORE',
  'PageFilterBase',
  'RangeFilter',
  'ScaleClassSummonedCreature',
  'ScaleCreature',
  'ScaleCreatureDamageExpression',
  'ScaleCreatureUtils',
  'ScaleSpellSummonedCreature',
  'SourceFilter',
  'VetoolsConfig',
]);

function collectExported5etNames(dir, out = new Set()) {
  fs.readdirSync(dir, {withFileTypes: true}).forEach(entry => {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) return collectExported5etNames(filePath, out);
    if (!entry.isFile() || !entry.name.endsWith('.js')) return;

    const ast = babelParser.parse(fs.readFileSync(filePath, 'utf8'), {sourceType: 'module'});
    ast.program.body.forEach(node => {
      if (node.type !== 'ExportNamedDeclaration') return;

      const declaration = node.declaration;
      if (declaration?.id?.name) out.add(declaration.id.name);
      declaration?.declarations?.forEach(item => {
        if (item.id.type === 'Identifier') out.add(item.id.name);
      });
      node.specifiers?.forEach(specifier => {
        out.add(specifier.exported.name || specifier.exported.value);
      });
    });
  });

  return out;
}

function validate5etBundleReferences(content) {
  const exportedNames = collectExported5etNames(target5etDir);
  const ast = babelParser.parse(content, {sourceType: 'module'});
  const missing = new Map();

  traverse(ast, {
    ReferencedIdentifier(p) {
      const name = p.node.name;
      if (!exportedNames.has(name) || LEGACY_5ET_GLOBALS.has(name) || p.scope.getBinding(name)) return;
      if (!missing.has(name)) missing.set(name, p.node.loc.start.line);
    },
  });

  if (!missing.size) return;

  const details = [...missing]
    .map(([name, line]) => `  ${name} (Bundle.js:${line})`)
    .join('\n');
  throw new Error(`Bundle.js 引用了 5et 模块导出的名称，但缺少 bundle 导入配置：\n${details}`);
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

function getMemberExpressionPath(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type !== 'MemberExpression') return '';

  const property = node.computed ? node.property.value : node.property.name;
  return `${getMemberExpressionPath(node.object)}.${property}`;
}

function collectFoundryApiAliases(content) {
  const ast = babelParser.parse(content, {sourceType: 'module'});
  const aliases = new Map();

  traverse(ast, {
    VariableDeclarator(p) {
      const {id, init} = p.node;
      if (id.type !== 'ObjectPattern' || getMemberExpressionPath(init) !== 'foundry.applications.api') return;
      if (!p.parentPath.parentPath.isProgram()) return;

      id.properties.forEach(property => {
        const apiProperty = property.key?.name || property.key?.value;
        if (!['HandlebarsApplicationMixin', 'ApplicationV2'].includes(apiProperty)) return;
        if (property.value?.type !== 'Identifier') return;
        aliases.set(property.value.name, apiProperty);
      });
    },
  });

  return aliases;
}

function normalizeFoundryApiAliases(content) {
  if (!fs.existsSync(originBundlePath)) {
    throw new Error(`未找到原版 Bundle.js，无法安全归一化 Foundry API 别名: ${originBundlePath}`);
  }

  // The split can discard a destructuring declaration that precedes its first retained anchor.
  // Use the original bundle as the complete alias map, then normalize only these known API aliases.
  const aliases = collectFoundryApiAliases(fs.readFileSync(originBundlePath, 'utf8'));
  collectFoundryApiAliases(content).forEach((apiProperty, localName) => aliases.set(localName, apiProperty));

  const ast = babelParser.parse(content, {sourceType: 'module'});
  const edits = [];
  const usedProperties = new Set();

  traverse(ast, {
    VariableDeclarator(p) {
      const {id, init} = p.node;
      if (id.type !== 'ObjectPattern' || getMemberExpressionPath(init) !== 'foundry.applications.api') return;
      if (!p.parentPath.parentPath.isProgram()) return;

      const properties = id.properties;
      if (!properties.length || properties.some(property => {
        const apiProperty = property.key?.name || property.key?.value;
        return !['HandlebarsApplicationMixin', 'ApplicationV2'].includes(apiProperty);
      })) {
        throw new Error(`foundry.applications.api 解构包含未处理属性 (Bundle.js:${p.node.loc.start.line})`);
      }

      const declaration = p.parentPath.node;
      if (declaration.declarations.length !== 1) {
        throw new Error(`foundry.applications.api 解构与其他声明共用一条语句 (Bundle.js:${p.node.loc.start.line})`);
      }
      edits.push({start: declaration.start, end: declaration.end, text: ''});
    },

    ReferencedIdentifier(p) {
      const apiProperty = aliases.get(p.node.name);
      if (!apiProperty) return;
      usedProperties.add(apiProperty);
      if (p.node.name !== apiProperty) {
        edits.push({start: p.node.start, end: p.node.end, text: apiProperty});
      }
    },
  });

  if (!usedProperties.size) return content;

  const strictStatement = ast.program.body.find(node =>
    node.type === 'ExpressionStatement' && node.expression.type === 'StringLiteral' && node.expression.value === 'use strict',
  );
  const insertionPoint = strictStatement?.end ?? 0;
  const declaration = `\nconst {${[...usedProperties].sort().join(', ')}} = foundry.applications.api;`;
  edits.push({start: insertionPoint, end: insertionPoint, text: declaration});

  let out = content;
  edits.sort((a, b) => b.start - a.start || b.end - a.end).forEach(edit => {
    out = `${out.slice(0, edit.start)}${edit.text}${out.slice(edit.end)}`;
  });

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

  const outputContent = `${normalizeUnresolvedSuffixedIdentifiers(normalizeFoundryApiAliases(outputSections.join('\n\n')))}\n`;
  console.log('执行 5et bundle 引用校验 ...');
  validate5etBundleReferences(outputContent);
  fs.writeFileSync(targetBundlePath, outputContent);

  console.log(`已根据现有 split 文件生成 Bundle.js: ${targetBundlePath}`);
  console.log('执行 Bundle.js 顺序校验 ...');
  execFileSync(process.execPath, [checkOrderScriptPath], {stdio: 'inherit'});
  console.log('执行 Bundle.js 语法校验 ...');
  execFileSync(process.execPath, ['--check', targetBundlePath], {stdio: 'inherit'});
}

main();
