const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');
const bundlePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');
const splitedDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function getImportStatements(content) {
  const statements = [];
  const lines = content.split('\n');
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

function parseImports(content) {
  const imports = [];

  for (const statement of getImportStatements(content)) {
    const bareMatch = /^\s*import\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (bareMatch) {
      imports.push({source: bareMatch[1], isBare: true, named: [], namespace: null, defaultImport: null});
      continue;
    }

    const fromMatch = /^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (!fromMatch) continue;

    const clause = (fromMatch[1] || '').trim();
    const source = fromMatch[2];
    const named = [];
    let namespace = null;
    let defaultImport = null;

    const namedImportsMatch = /\{([\s\S]*?)\}/.exec(clause);
    if (namedImportsMatch) {
      namedImportsMatch[1]
        .split(',')
        .map(it => it.trim())
        .filter(Boolean)
        .forEach(spec => {
          const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
          named.push({
            imported: (aliasMatch ? aliasMatch[1] : spec).trim(),
            local: (aliasMatch ? aliasMatch[2] : spec).trim(),
          });
        });
    }

    const clauseWithoutNamedImports = clause.replace(/\{[\s\S]*?\}/, '').trim();
    if (clauseWithoutNamedImports) {
      clauseWithoutNamedImports
        .split(',')
        .map(it => it.trim())
        .filter(Boolean)
        .forEach(part => {
          if (part.startsWith('* as ')) {
            namespace = part.replace(/^\* as /, '').trim();
            return;
          }

          defaultImport = part;
        });
    }

    imports.push({source, isBare: false, named, namespace, defaultImport});
  }

  return imports;
}

function parseExportedNames(content) {
  const exported = new Set();

  for (const match of content.matchAll(/^\s*export\s*\{([\s\S]*?)\};?\s*$/gm)) {
    match[1]
      .split(',')
      .map(it => it.trim())
      .filter(Boolean)
      .forEach(spec => {
        const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
        exported.add((aliasMatch ? aliasMatch[2] : spec).trim());
      });
  }

  for (const match of content.matchAll(/^\s*export\s+(?:class|function|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
    exported.add(match[1]);
  }

  return exported;
}

function resolveImportPath(fromFile, importSource) {
  if (!importSource.startsWith('.')) return null;
  const basePath = path.resolve(path.dirname(fromFile), importSource);
  return basePath.endsWith('.js') ? basePath : `${basePath}.js`;
}

function parseDefinedSuffixedNames(content) {
  const analyzableContent = stripStringsAndComments(content);
  const out = new Set();

  for (const match of analyzableContent.matchAll(/\b(?:const|let|var|class|function)\s+([A-Za-z_$][A-Za-z0-9_$]*\$\d+)\b/g)) {
    out.add(match[1]);
  }

  for (const match of analyzableContent.matchAll(/\b(?:const|let|var)\s*\{([\s\S]*?)\}\s*=/g)) {
    const body = match[1];
    for (const aliasMatch of body.matchAll(/:\s*([A-Za-z_$][A-Za-z0-9_$]*\$\d+)\b/g)) {
      out.add(aliasMatch[1]);
    }
  }

  for (const imp of parseImports(content)) {
    if (imp.defaultImport?.includes('$')) out.add(imp.defaultImport);
    if (imp.namespace?.includes('$')) out.add(imp.namespace);
    imp.named.forEach(spec => {
      if (spec.local.includes('$')) out.add(spec.local);
    });
  }

  return out;
}

function parseUsedSuffixedNames(content) {
  const analyzableContent = stripStringsAndComments(content);
  const out = new Set();
  for (const match of analyzableContent.matchAll(/\b([A-Za-z_$][A-Za-z0-9_$]*\$\d+)\b/g)) {
    out.add(match[1]);
  }
  return out;
}

function stripStringsAndComments(content) {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/`(?:\\.|[^`])*`/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, ' ');
}

function checkModuleFile(filePath) {
  const content = readText(filePath);
  const imports = parseImports(content);
  const exported = parseExportedNames(content);
  const issues = [];
  const IGNORE_MODULE_SUFFIXED = new Set(['ImporterMap$1']);

  for (const imp of imports) {
    const resolved = resolveImportPath(filePath, imp.source);
    if (!resolved) continue;

    if (!fs.existsSync(resolved)) {
      issues.push(`missing import target: ${path.relative(PROJECT_ROOT, filePath)} -> ${imp.source}`);
      continue;
    }

    if (imp.isBare) continue;

    const targetContent = readText(resolved);
    const targetExports = parseExportedNames(targetContent);

    for (const spec of imp.named) {
      if (!targetExports.has(spec.imported)) {
        issues.push(`missing export "${spec.imported}" in ${path.relative(PROJECT_ROOT, resolved)} (imported by ${path.relative(PROJECT_ROOT, filePath)})`);
      }
    }
  }

  const definedSuffixed = parseDefinedSuffixedNames(content);
  const usedSuffixed = parseUsedSuffixedNames(content);
  for (const name of usedSuffixed) {
    if (IGNORE_MODULE_SUFFIXED.has(name)) continue;
    if (!definedSuffixed.has(name)) {
      issues.push(`unresolved suffixed identifier "${name}" in ${path.relative(PROJECT_ROOT, filePath)}`);
    }
  }

  return {imports, exported, issues};
}

function checkBundleImports() {
  const content = readText(bundlePath);
  const imports = parseImports(content);
  const issues = [];
  let externalizedCount = 0;

  for (const imp of imports) {
    const resolved = resolveImportPath(bundlePath, imp.source);
    if (!resolved || !imp.source.includes('/splited/fvtt/')) continue;
    externalizedCount++;

    if (!fs.existsSync(resolved)) {
      issues.push(`Bundle import target missing: ${imp.source}`);
      continue;
    }

    const targetExports = parseExportedNames(readText(resolved));
    for (const spec of imp.named) {
      if (!targetExports.has(spec.imported)) {
        issues.push(`Bundle imports missing export "${spec.imported}" from ${imp.source}`);
      }
    }
  }

  const definedSuffixed = parseDefinedSuffixedNames(content);
  const usedSuffixed = parseUsedSuffixedNames(content);
  const IGNORE_BUNDLE_SUFFIXED = new Set(['experience$3']);
  for (const name of usedSuffixed) {
    if (IGNORE_BUNDLE_SUFFIXED.has(name)) continue;
    if (!definedSuffixed.has(name)) {
      issues.push(`unresolved suffixed identifier "${name}" in Bundle.js`);
    }
  }

  return {issues, externalizedCount};
}

function main() {
  const rules = readJson(patchIndexPath);
  const rewrittenFvttRules = rules.filter(it => it.mode === 'fvtt' && it.rewrite && it.file);

  const moduleSummaries = rewrittenFvttRules.map(rule => {
    const filePath = path.join(splitedDir, rule.file);
    if (!fs.existsSync(filePath)) {
      return {
        file: rule.file,
        issues: [`missing rewritten fvtt file: ${rule.file}`],
        imports: [],
        exported: new Set(),
      };
    }

    return {
      file: rule.file,
      ...checkModuleFile(filePath),
    };
  });

  const bundleCheck = checkBundleImports();
  const issues = [
    ...bundleCheck.issues,
    ...moduleSummaries.flatMap(summary => summary.issues),
  ];

  console.log(`Checked externalized fvtt modules: ${moduleSummaries.length}`);
  console.log(`Checked Bundle.js externalized imports: ${bundleCheck.externalizedCount}`);

  const modulesWithMostImports = moduleSummaries
    .map(summary => ({file: summary.file, importCount: summary.imports.length, exportCount: summary.exported.size}))
    .sort((a, b) => b.importCount - a.importCount)
    .slice(0, 10);

  console.log('\nTop modules by import count:');
  modulesWithMostImports.forEach(it => {
    console.log(`- ${it.file}: imports=${it.importCount}, exports=${it.exportCount}`);
  });

  if (issues.length) {
    console.error('\nRuntime dependency check found issues:');
    issues.forEach(issue => console.error(`- ${issue}`));
    process.exit(1);
  }

  console.log('\nRuntime dependency check passed.');
}

main();
