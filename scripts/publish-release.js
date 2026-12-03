#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGET_REPO = path.resolve(process.env.PLUTONIUM_RELEASE_REPO || path.join(ROOT, 'Plutonium-CN-Next'));
const MODULE_FILE = path.join(ROOT, 'plutonium-cn/module.json');
const DIST_DIR = path.join(ROOT, 'dist');

function run(command, args, options = {}) {
	const output = execFileSync(command, args, {cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...options});
	return typeof output === 'string' ? output.trim() : '';
}

function getChangelogPath() {
	const expected = path.join(TARGET_REPO, 'CHANGELOG.md');
	if (fs.existsSync(expected)) return expected;
	const typo = path.join(TARGET_REPO, 'CHAGELOG.md');
	if (fs.existsSync(typo)) return typo;
	throw new Error(`找不到 ${expected}`);
}

function extractSection(changelog, version) {
	const lines = changelog.split(/\r?\n/);
	const headerRx = /^#{1,6}\s+v?(\d+\.\d+\.\d+(?:\.cn\.\d+)?)\s*$/i;
	const starts = [];
	for (let i = 0; i < lines.length; i++) {
		const match = lines[i].match(headerRx);
		if (match) starts.push({index: i, version: match[1]});
	}
	const idx = starts.findIndex(it => it.version === version);
	if (idx < 0) throw new Error(`CHANGELOG.md 中没有版本 ${version}`);
	const end = starts[idx + 1]?.index ?? lines.length;
	return lines.slice(starts[idx].index, end).join('\n').trim();
}

function main() {
	if (!fs.existsSync(TARGET_REPO)) throw new Error(`目标仓库不存在：${TARGET_REPO}`);
	const moduleData = JSON.parse(fs.readFileSync(MODULE_FILE, 'utf8'));
	const version = moduleData.version;
	if (!version) throw new Error('module.json 缺少 version 字段');
	if (!/^\d+\.\d+\.\d+(?:\.cn\.\d+)?$/.test(version)) throw new Error(`不支持的版本格式：${version}`);
	const changelogPath = getChangelogPath();
	const changelog = fs.readFileSync(changelogPath, 'utf8');
	const notes = extractSection(changelog, version);
	let releaseNotes = notes;
	const cnMatch = version.match(/^(\d+\.\d+\.\d+)\.cn\.1$/);
	if (cnMatch) releaseNotes += `\n\n${extractSection(changelog, cnMatch[1])}`;
	try {
		execFileSync('gh', ['--version'], {stdio: 'ignore'});
	} catch {
		throw new Error('找不到 GitHub CLI（gh），请先安装并运行 gh auth login');
	}
	if (run('git', ['-C', TARGET_REPO, 'branch', '--show-current']) === '') throw new Error('无法确定目标仓库分支');
	if (!run('git', ['-C', TARGET_REPO, 'remote', 'get-url', 'origin'])) throw new Error('目标仓库没有 origin remote');

	console.log('正在构建 dist 产物...');
	run('bash', ['build.sh'], {stdio: 'inherit'});
	const json = fs.readdirSync(DIST_DIR).filter(name => /^module-foundry\d+\.json$/.test(name)).map(name => path.join(DIST_DIR, name));
	const zips = fs.readdirSync(DIST_DIR).filter(name => /^plutonium-cn-foundry\d+\.zip$/.test(name)).map(name => path.join(DIST_DIR, name));
	if (json.length !== 1 || zips.length !== 1) throw new Error('dist 中必须恰有一个 module-foundry*.json 和 plutonium-cn-foundry*.zip');
	const releaseZip = path.join(DIST_DIR, 'plutonium-cn.zip');
	fs.copyFileSync(zips[0], releaseZip);
	const moduleCopy = path.join(TARGET_REPO, 'module.json');
	fs.copyFileSync(MODULE_FILE, moduleCopy);
	try {
		run('git', ['add', '--', 'module.json'], {cwd: TARGET_REPO});
		run('git', ['commit', '--only', '-m', version, '--', 'module.json'], {cwd: TARGET_REPO});
	} catch (error) {
		throw new Error(`提交目标仓库失败：${error.message}`);
	}
	const branch = run('git', ['branch', '--show-current'], {cwd: TARGET_REPO});
	run('git', ['push', 'origin', branch], {cwd: TARGET_REPO});

	const assets = [json[0], releaseZip, moduleCopy];
	const remote = run('git', ['remote', 'get-url', 'origin'], {cwd: TARGET_REPO});
	const repoMatch = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/);
	if (!repoMatch) throw new Error(`无法从 origin 解析 GitHub 仓库名：${remote}`);
	run('gh', ['release', 'create', version, '--repo', repoMatch[1], '--title', version, '--notes', releaseNotes, ...assets]);
	console.log(`已发布 ${version}，提交并推送分支 ${branch}，上传 ${assets.length} 个制品。`);
}

try {
	main();
} catch (error) {
	console.error(`发布失败：${error.message}`);
	process.exitCode = 1;
}
