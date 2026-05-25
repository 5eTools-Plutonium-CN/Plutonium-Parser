const path = require('path');
const {execFileSync} = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const splitScriptPath = path.join(PROJECT_ROOT, 'scripts/split-script.js');
const mergeScriptPath = path.join(PROJECT_ROOT, 'scripts/merge-bundle-inline-fvtt.js');

function main() {
  console.log('执行 split-script.js ...');
  execFileSync(process.execPath, [splitScriptPath], {stdio: 'inherit'});

  console.log('执行 merge-bundle-inline-fvtt.js ...');
  execFileSync(process.execPath, [mergeScriptPath], {stdio: 'inherit'});
}

main();
