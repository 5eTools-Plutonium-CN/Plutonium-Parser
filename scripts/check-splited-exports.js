const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const SPLITED_DIR = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function listJsFiles(dirPath) {
  const out = [];

  for (const entry of fs.readdirSync(dirPath, {withFileTypes: true})) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...listJsFiles(fullPath));
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
    out.push(fullPath);
  }

  return out.sort();
}

function stripStringsAndComments(content) {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/`(?:\\.|[^`])*`/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, ' ');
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
        statements.push(buffer.join('\n'));
        buffer = [];
        isCollecting = false;
      }
      continue;
    }

    buffer.push(line);
    if (trimmed.includes(' from ') || /^['"][^'"]+['"];?$/.test(trimmed)) {
      statements.push(buffer.join('\n'));
      buffer = [];
      isCollecting = false;
    }
  }

  return statements;
}

function parseImportedLocals(content) {
  const locals = new Set();

  for (const statement of getImportStatements(content)) {
    const bareMatch = /^\s*import\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (bareMatch) continue;

    const fromMatch = /^\s*import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"];?\s*$/.exec(statement.trim());
    if (!fromMatch) continue;

    const clause = (fromMatch[1] || '').trim();
    const namedImportsMatch = /\{([\s\S]*?)\}/.exec(clause);
    if (namedImportsMatch) {
      namedImportsMatch[1]
        .split(',')
        .map(it => it.trim())
        .filter(Boolean)
        .forEach(spec => {
          const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
          locals.add((aliasMatch ? aliasMatch[2] : spec).trim());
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
          locals.add(part.replace(/^\* as /, '').trim());
          return;
        }
        locals.add(part);
      });
  }

  return locals;
}

function parseDeclaredLocals(content) {
  const locals = parseImportedLocals(content);
  const stripped = stripStringsAndComments(content);

  for (const match of content.matchAll(/\b(?:class|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/g)) {
    locals.add(match[1]);
  }

  for (const match of content.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/g)) {
    locals.add(match[1]);
  }

  for (const match of content.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*class(?:\s+([A-Za-z_$][A-Za-z0-9_$]*))?\b/g)) {
    locals.add(match[1]);
    if (match[2]) locals.add(match[2]);
  }

  for (const match of content.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*function(?:\s+([A-Za-z_$][A-Za-z0-9_$]*))?\b/g)) {
    locals.add(match[1]);
    if (match[2]) locals.add(match[2]);
  }

  for (const match of stripped.matchAll(/\b(?:const|let|var)\s*\{([\s\S]*?)\}\s*=/g)) {
    match[1]
      .split(',')
      .map(it => it.trim())
      .filter(Boolean)
      .forEach(spec => {
        const clean = spec.replace(/=[\s\S]*$/, '').trim();
        const aliasMatch = /^(.*?)\s*:\s*([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(clean);
        if (aliasMatch) {
          locals.add(aliasMatch[2].trim());
          return;
        }

        const bareMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(clean);
        if (bareMatch) locals.add(bareMatch[1]);
      });
  }

  return locals;
}

function getLineNumber(content, index) {
  return content.slice(0, index).split('\n').length;
}

function parseExportSpecIssues(content, declaredLocals) {
  const issues = [];

  for (const match of content.matchAll(/^\s*export\s*\{([\s\S]*?)\};?\s*$/gm)) {
    const body = match[1];
    const line = getLineNumber(content, match.index);

    body
      .split(',')
      .map(it => it.trim())
      .filter(Boolean)
      .forEach(spec => {
        const aliasMatch = /^(.*?)\s+as\s+(.*)$/.exec(spec);
        const localName = (aliasMatch ? aliasMatch[1] : spec).trim();
        if (localName === 'default') return;
        if (declaredLocals.has(localName)) return;

        issues.push({
          line,
          exported: spec,
          localName,
        });
      });
  }

  return issues;
}

function parseDirectExportedDeclarations(content, declaredLocals) {
  const issues = [];

  for (const match of content.matchAll(/^\s*export\s+(?:class|function|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
    const localName = match[1];
    if (declaredLocals.has(localName)) continue;

    issues.push({
      line: getLineNumber(content, match.index),
      exported: localName,
      localName,
    });
  }

  return issues;
}

function checkFile(filePath) {
  const content = readText(filePath);
  const declaredLocals = parseDeclaredLocals(content);

  return [
    ...parseExportSpecIssues(content, declaredLocals),
    ...parseDirectExportedDeclarations(content, declaredLocals),
  ];
}

function main() {
  const files = listJsFiles(SPLITED_DIR);
  const allIssues = [];

  for (const filePath of files) {
    const issues = checkFile(filePath);
    issues.forEach(issue => {
      allIssues.push({
        filePath,
        ...issue,
      });
    });
  }

  if (!allIssues.length) {
    console.log(`No undeclared exports found in ${path.relative(PROJECT_ROOT, SPLITED_DIR)}.`);
    return;
  }

  console.error(`Found ${allIssues.length} undeclared export(s):`);
  for (const issue of allIssues) {
    console.error(`- ${path.relative(PROJECT_ROOT, issue.filePath)}:${issue.line} exports "${issue.exported}" but "${issue.localName}" is not declared or imported in this file`);
  }
  process.exitCode = 1;
}

main();
