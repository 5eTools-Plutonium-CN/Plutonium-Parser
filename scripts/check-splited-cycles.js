const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const SPLITED_DIR = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited/fvtt');

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function walkJsFiles(dirPath) {
  const out = [];

  for (const entry of fs.readdirSync(dirPath, {withFileTypes: true})) {
    const abs = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkJsFiles(abs));
      continue;
    }

    if (entry.isFile() && abs.endsWith('.js')) out.push(abs);
  }

  return out.sort();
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

function parseRelativeImports(content) {
  const out = [];

  for (const statement of getImportStatements(content)) {
    const bareMatch = /^\s*import\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (bareMatch) {
      if (bareMatch[1].startsWith('.')) out.push(bareMatch[1]);
      continue;
    }

    const fromMatch = /^\s*import\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"];?\s*$/.exec(statement);
    if (!fromMatch) continue;
    if (!fromMatch[1].startsWith('.')) continue;
    out.push(fromMatch[1]);
  }

  return out;
}

function resolveImportPath(fromFile, importSource) {
  const abs = path.resolve(path.dirname(fromFile), importSource);
  return abs.endsWith('.js') ? abs : `${abs}.js`;
}

function buildGraph() {
  const files = walkJsFiles(SPLITED_DIR);
  const fileSet = new Set(files);
  const graph = new Map();

  for (const filePath of files) {
    const imports = parseRelativeImports(readText(filePath))
      .map(source => resolveImportPath(filePath, source))
      .filter(target => fileSet.has(target));

    graph.set(filePath, [...new Set(imports)].sort());
  }

  return graph;
}

function findStronglyConnectedComponents(graph) {
  let index = 0;
  const indices = new Map();
  const lowlinks = new Map();
  const stack = [];
  const onStack = new Set();
  const sccs = [];

  function strongConnect(node) {
    indices.set(node, index);
    lowlinks.set(node, index);
    index++;
    stack.push(node);
    onStack.add(node);

    for (const neighbor of graph.get(node) || []) {
      if (!indices.has(neighbor)) {
        strongConnect(neighbor);
        lowlinks.set(node, Math.min(lowlinks.get(node), lowlinks.get(neighbor)));
      } else if (onStack.has(neighbor)) {
        lowlinks.set(node, Math.min(lowlinks.get(node), indices.get(neighbor)));
      }
    }

    if (lowlinks.get(node) === indices.get(node)) {
      const component = [];
      while (stack.length) {
        const top = stack.pop();
        onStack.delete(top);
        component.push(top);
        if (top === node) break;
      }
      sccs.push(component.sort());
    }
  }

  for (const node of graph.keys()) {
    if (!indices.has(node)) strongConnect(node);
  }

  return sccs;
}

function findCycleEdges(component, graph) {
  const members = new Set(component);
  const edges = [];

  for (const node of component) {
    for (const neighbor of graph.get(node) || []) {
      if (!members.has(neighbor)) continue;
      edges.push([
        path.relative(PROJECT_ROOT, node),
        path.relative(PROJECT_ROOT, neighbor),
      ]);
    }
  }

  return edges.sort((a, b) => `${a[0]}->${a[1]}`.localeCompare(`${b[0]}->${b[1]}`));
}

function main() {
  const graph = buildGraph();
  const sccs = findStronglyConnectedComponents(graph);
  const cyclicComponents = sccs.filter(component => {
    if (component.length > 1) return true;
    const [only] = component;
    return (graph.get(only) || []).includes(only);
  });

  if (!cyclicComponents.length) {
    console.log('No relative-import cycles found in plutonium-cn/js/splited/fvtt.');
    return;
  }

  console.error(`Found ${cyclicComponents.length} relative-import cycle(s) in plutonium-cn/js/splited/fvtt:`);
  for (const component of cyclicComponents) {
    console.error('');
    console.error(`Component (${component.length} file(s))`);
    component
      .map(filePath => path.relative(PROJECT_ROOT, filePath))
      .forEach(filePath => console.error(`- ${filePath}`));

    const edges = findCycleEdges(component, graph);
    if (edges.length) {
      console.error('Edges:');
      edges.forEach(([from, to]) => console.error(`  ${from} -> ${to}`));
    }
  }

  process.exitCode = 1;
}

main();
