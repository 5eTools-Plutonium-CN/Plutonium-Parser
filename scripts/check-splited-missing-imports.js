const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const splitedFvttDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited/fvtt');
const smokeScriptPath = path.join(PROJECT_ROOT, 'scripts/check-bundle-runtime-smoke.js');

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

function getSmokeGlobalNames() {
  const content = fs.readFileSync(smokeScriptPath, 'utf8');
  const match = content.match(/const globalNames = \[([\s\S]*?)\];/);
  if (!match) throw new Error(`Unable to locate globalNames in ${smokeScriptPath}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

function getExportedNames(content) {
  const out = new Set();

  for (const match of content.matchAll(/^\s*export\s*\{([\s\S]*?)\};?\s*$/gm)) {
    match[1]
      .split(',')
      .map(it => it.trim())
      .filter(Boolean)
      .forEach(spec => {
        const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
        out.add((aliasMatch ? aliasMatch[2] : spec).trim());
      });
  }

  for (const match of content.matchAll(/^\s*export\s+(?:class|function|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
    out.add(match[1]);
  }

  return out;
}

function stripCommentsAndStrings(content) {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
}

function hasAnyImportOfSymbol(content, symbol) {
  const re = new RegExp(`^\\s*import[\\s\\S]*?\\b${symbol.replace(/[$]/g, '\\$&')}\\b[\\s\\S]*?from\\s*['"][^'"]+['"];?\\s*$`, 'm');
  return re.test(content);
}

function declaresLocalSymbol(content, symbol) {
  const escaped = symbol.replace(/[$]/g, '\\$&');
  const directRe = new RegExp(`^\\s*(?:export\\s+)?(?:class|function|const|let|var)\\s+${escaped}\\b`, 'm');
  if (directRe.test(content)) return true;

  const objectDestructureRe = new RegExp(`^\\s*(?:const|let|var)\\s*\\{[\\s\\S]*?\\b${escaped}\\b[\\s\\S]*?\\}\\s*=`, 'm');
  if (objectDestructureRe.test(content)) return true;

  const arrayDestructureRe = new RegExp(`^\\s*(?:const|let|var)\\s*\\[[\\s\\S]*?\\b${escaped}\\b[\\s\\S]*?\\]\\s*=`, 'm');
  if (arrayDestructureRe.test(content)) return true;

  return false;
}

function usesSymbol(content, symbol) {
  const re = new RegExp(`\\b${symbol.replace(/[$]/g, '\\$&')}\\b`);
  return re.test(content);
}

function getAutoCheckedSymbols(files) {
  const smokeGlobals = new Set(getSmokeGlobalNames());
  const exportedLocals = new Set();

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const exported of getExportedNames(content)) exportedLocals.add(exported);
  }

  return [...smokeGlobals].filter(name => exportedLocals.has(name)).sort();
}

function main() {
  const files = walkJsFiles(splitedFvttDir);
  const checkedSymbols = getAutoCheckedSymbols(files);
  const problems = [];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const sanitizedContent = stripCommentsAndStrings(content);

    for (const symbol of checkedSymbols) {
      if (!usesSymbol(sanitizedContent, symbol)) continue;
      if (declaresLocalSymbol(content, symbol)) continue;
      if (hasAnyImportOfSymbol(content, symbol)) continue;

      problems.push({
        filePath: path.relative(PROJECT_ROOT, filePath),
        symbol,
      });
    }
  }

  if (!problems.length) {
    console.log('No locally-exported smoke-global symbols are missing imports in plutonium-cn/js/splited/fvtt.');
    return;
  }

  console.error(`Found ${problems.length} locally-exported smoke-global missing-import issue(s):`);
  problems.forEach(problem => {
    console.error(`- ${problem.filePath}: ${problem.symbol}`);
  });
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = {
  walkJsFiles,
  getSmokeGlobalNames,
  getExportedNames,
  hasAnyImportOfSymbol,
  declaresLocalSymbol,
  usesSymbol,
  getAutoCheckedSymbols,
};
