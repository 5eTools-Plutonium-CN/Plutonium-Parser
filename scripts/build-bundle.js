const fs = require('fs-extra');
const path = require('path');
const {execFileSync} = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const splitScriptPath = path.join(PROJECT_ROOT, 'scripts/split-script.js');
const checkOrderScriptPath = path.join(PROJECT_ROOT, 'scripts/check-bundle-order.js');
const checkRuntimeDepsScriptPath = path.join(PROJECT_ROOT, 'scripts/check-bundle-runtime-deps.js');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');
const splitedDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const splitManifestPath = path.join(PROJECT_ROOT, 'patch/manifest.json');
const targetBundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');
const splitedFvttDir = path.join(splitedDir, 'fvtt');

const AUTO_IMPORT_SPECS = [
  {symbol: 'SharedConsts', targetFile: path.join(PROJECT_ROOT, 'plutonium-cn/shared/SharedConsts.js')},
  {symbol: 'DataPrimerConsts', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'ARMOR_PROFICIENCIES', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_ARMOR_PROFICIENCIES', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_ARMOR_PROFICIENCIES__LIGHT', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_ARMOR_PROFICIENCIES__MEDIUM', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_ARMOR_PROFICIENCIES__HEAVY', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_ARMOR_PROFICIENCIES__SHIELDS', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_WEAPON_PROFICIENCIES', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_WEAPON_PROFICIENCIES__SIMPLE', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_WEAPON_PROFICIENCIES__MARTIAL', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_TOOL_PROFICIENCIES', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_TOOL_PROFICIENCIES__ARTISAN', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_TOOL_PROFICIENCIES__GAMING', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_TOOL_PROFICIENCIES__MUSICAL', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'VALID_TOOL_PROFICIENCIES__VEHICLE', targetFile: path.join(splitedFvttDir, 'data-primer/data-primer-base.js')},
  {symbol: 'DocumentBuilderItemPlayer', targetFile: path.join(splitedFvttDir, 'actor/util-actors.js')},
];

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

function mergeImportedIdentifierSets(...sets) {
  const out = new Set();
  sets
    .filter(Boolean)
    .forEach(set => {
      for (const identifier of set) out.add(identifier);
    });
  return out;
}

function stripLegacyObjectNamespaceAliases(content) {
  if (!content) return content;

  const aliases = [];
  const withoutAliasLines = content.replace(
    /^\s*const\s+([A-Za-z_$][A-Za-z0-9_$]*)\$(\d+)\s*=\s*\{\s*\1\s*\};\s*\n?/gm,
    (...m) => {
      aliases.push(m[1]);
      return '';
    },
  );

  if (!aliases.length) return withoutAliasLines;

  const identifiers = aliases
    .sort((a, b) => b.length - a.length)
    .map(identifier => identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  const re = new RegExp(`\\b(${identifiers.join('|')})\\$(\\d+)\\b`, 'g');
  return withoutAliasLines.replace(re, (...m) => m[1]);
}

function rewriteKnownLegacyGlobalRefs(content) {
  if (!content) return content;

  return content
    .replace(/\bVetoolsConfig\$\d+\b/g, 'VetoolsConfig')
    .replace(/\bChooseImporter\$\d+\b/g, 'ChooseImporter')
    .replace(/\b(Importer[A-Za-z0-9_]+)\$\d+\b/g, (...m) => m[1])
    .replace(/\b(SideDataInterface[A-Za-z0-9_]+)\$\d+\b/g, (...m) => m[1])
    .replace(/\bScaleCreature\$\d+\b/g, 'ScaleCreature')
    .replace(/\bScaleSpellSummonedCreature\$\d+\b/g, 'ScaleSpellSummonedCreature')
    .replace(/\bScaleClassSummonedCreature\$\d+\b/g, 'ScaleClassSummonedCreature');
}

function stripTopLevelModuleSyntax(content) {
  if (!content) return content;

  let out = content;

  out = out.replace(/^\s*import[\s\S]*?;\s*\n*/gm, '');
  out = out.replace(/^\s*export\s*\{[\s\S]*?\};\s*\n*/gm, '');

  return out.trim();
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

function walkJsFiles(dirPath) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;

  for (const entry of fs.readdirSync(dirPath, {withFileTypes: true})) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkJsFiles(fullPath));
      continue;
    }
    if (entry.isFile() && fullPath.endsWith('.js')) out.push(fullPath);
  }

  return out;
}

function getRelativeImportPath(fromFile, toFile) {
  let relative = path.relative(path.dirname(fromFile), toFile).replace(/\\/g, '/');
  if (!relative.startsWith('.')) relative = `./${relative}`;
  return relative;
}

function hasNamedImport(content, symbol) {
  const re = new RegExp(`^\\s*import\\s*\\{[\\s\\S]*?\\b${symbol}\\b[\\s\\S]*?\\}\\s*from\\s*['"][^'"]+['"];?\\s*$`, 'm');
  return re.test(content);
}

function hasAnyImportOfSymbol(content, symbol) {
  const re = new RegExp(`^\\s*import[\\s\\S]*?\\b${symbol}\\b[\\s\\S]*?from\\s*['"][^'"]+['"];?\\s*$`, 'm');
  return re.test(content);
}

function declaresLocalSymbol(content, symbol) {
  const re = new RegExp(`^\\s*(?:export\\s+)?(?:class|function|const|let|var)\\s+${symbol}\\b`, 'm');
  return re.test(content);
}

function usesSymbol(content, symbol) {
  const re = new RegExp(`\\b${symbol}\\b`);
  return re.test(content);
}

function prependImport(content, statement) {
  const imports = getImportStatements(content);
  if (!imports.length) return `${statement}\n${content}`;

  const lastImport = imports[imports.length - 1];
  const ix = content.indexOf(lastImport);
  if (ix === -1) return `${statement}\n${content}`;
  const insertAt = ix + lastImport.length;
  return `${content.slice(0, insertAt)}\n${statement}${content.slice(insertAt)}`;
}

function ensureAutoImports() {
  for (const filePath of walkJsFiles(splitedFvttDir)) {
    let content = fs.readFileSync(filePath, 'utf8');
    let nextContent = content;

    for (const spec of AUTO_IMPORT_SPECS) {
      if (!usesSymbol(nextContent, spec.symbol)) continue;
      if (declaresLocalSymbol(nextContent, spec.symbol)) continue;
      if (hasAnyImportOfSymbol(nextContent, spec.symbol)) continue;

      const importPath = getRelativeImportPath(filePath, spec.targetFile);
      nextContent = prependImport(nextContent, `import {${spec.symbol}} from '${importPath}';`);
    }

    if (nextContent !== content) fs.writeFileSync(filePath, nextContent);
  }
}

function applyModuleTransforms(rules) {
  rules
    .filter(rule => rule?.mode === 'fvtt' && rule?.file && rule?.transform)
    .forEach(rule => {
      const transform = rule.transform;
      const filePath = path.join(splitedDir, rule.file);
      if (!fs.existsSync(filePath)) return;

      let content = fs.readFileSync(filePath, 'utf8');

      if (transform.prepend && !content.startsWith(transform.prepend)) {
        content = `${transform.prepend}${content}`;
      }

      if (transform.replacements?.length) {
        for (const replacement of transform.replacements) {
          if (!replacement?.from) continue;
          if (typeof replacement.from === 'string') {
            content = content.split(replacement.from).join(replacement.to ?? '');
            continue;
          }

          content = content.replace(replacement.from, replacement.to ?? '');
        }
      }

      if (transform.append && !content.trimEnd().endsWith(transform.append.trim())) {
        content = `${content.trimEnd()}${transform.append}`;
      }

      fs.writeFileSync(filePath, content);
    });
}

function main() {
  console.log('执行 split-script.js ...');
  execFileSync(process.execPath, [splitScriptPath], {stdio: 'inherit'});

  const rules = loadRewriteRules();
  applyModuleTransforms(rules);
  ensureAutoImports();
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
    const rule = ruleByLine.get(entry.line);

    if (entry.mode === 'vendor') {
      if (!entry.outputFileName) {
        throw new Error('vendor 分块缺少输出文件名。');
      }

      return fs.readFileSync(path.join(splitedDir, entry.outputFileName), 'utf8').trimEnd();
    }

    if (rule?.rewrite && typeof rule.bundle === 'string' && rule.bundle.trim()) {
      return rule.bundle.trimEnd();
    }

    if (entry.mode === 'fvtt') {
      if (!entry.outputFileName) {
        throw new Error(`fvtt 分块缺少输出文件名: ${entry.line || entry.file}`);
      }

      const filePath = path.join(splitedDir, entry.outputFileName);
      let content = fs.readFileSync(filePath, 'utf8').trimEnd();
      console.log(`保留 fvtt 分块: ${entry.outputFileName} -> ${entry.file}`);
      const localImportedIdentifiers = getImportedIdentifiers(content);
      content = rewriteImportedSuffixedRefs(
        content,
        mergeImportedIdentifierSets(importedIdentifiers, localImportedIdentifiers),
      );
      content = stripLegacyObjectNamespaceAliases(content);
      content = rewriteKnownLegacyGlobalRefs(content);
      content = stripTopLevelModuleSyntax(content);
      return content;
    }

    return '';
  }).filter(Boolean);

  const outputContent = `${outputSections.join('\n\n')}\n`;
  fs.writeFileSync(targetBundlePath, outputContent);

  console.log(`已生成 Bundle.js: ${targetBundlePath}`);
  console.log('执行 Bundle.js 顺序校验 ...');
  execFileSync(process.execPath, [checkOrderScriptPath], {stdio: 'inherit'});
  console.log('执行 Bundle.js 运行时依赖校验 ...');
  execFileSync(process.execPath, [checkRuntimeDepsScriptPath], {stdio: 'inherit'});

}

main();
