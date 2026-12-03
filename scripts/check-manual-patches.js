#!/usr/bin/env node

const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PATCH_DIR = path.join(ROOT, 'patch');
const CONFIG_PATH = path.join(PATCH_DIR, 'manual-patches.json');
const SPLITED_DIR = path.join(ROOT, 'plutonium-cn/js/splited');

function count(text, part) { return text.split(part).length - 1; }

function main() {
	const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
	const tempRoot = fs.mkdtempSync(path.join(ROOT, '.manual-patch-check-'));
	const relTemp = path.relative(ROOT, tempRoot).split(path.sep).join('/');
	const errors = [];
	let checked = 0;
	try {
		fs.cpSync(SPLITED_DIR, path.join(tempRoot, 'splited'), {recursive: true});
		for (const filePatch of config.patches || []) {
			const file = filePatch.file;
			const target = path.join(tempRoot, 'splited', ...file.split('/'));
			if (!fs.existsSync(target)) {
				errors.push(`${file}: 分块文件不存在`);
				continue;
			}
			let content = fs.readFileSync(target, 'utf8');
			let textFailed = false;
			for (const [index, rule] of (filePatch.replacements || []).entries()) {
				checked++;
				const label = rule.id || `${file}#${index + 1}`;
				const expected = rule.expectedMatches ?? 1;
				const actual = count(content, rule.search || '');
				if (actual === expected) content = content.split(rule.search).join(rule.replace);
				else if (!(actual === 0 && count(content, rule.replace || '') === expected)) {
					errors.push(`${label}: search 应匹配 ${expected} 次，实际 ${actual} 次；replace 已存在 ${count(content, rule.replace || '')} 次`);
					textFailed = true;
				}
			}
			if (!textFailed) fs.writeFileSync(target, content, 'utf8');
			const diffs = [...(filePatch.diffFile ? [filePatch.diffFile] : []), ...(filePatch.diffFiles || [])];
			if (diffs.length > 1) {
				errors.push(`${file}: 有 ${diffs.length} 份叠加 diff；请运行 node ./scripts/generate-manual-patches.js 合并。`);
			}
			for (const diff of diffs) {
				checked++;
				const diffPath = path.resolve(PATCH_DIR, diff);
				const diffRel = path.relative(PATCH_DIR, diffPath);
				if (diffRel.startsWith('..') || !fs.existsSync(diffPath)) {
					errors.push(`${file}: diff 文件不存在或路径无效: ${diff}`);
					continue;
				}
				const run = args => {
					try {
						execFileSync('git', ['apply', ...args, `--directory=${relTemp}/splited`, diffPath], {cwd: ROOT, stdio: 'pipe'});
						return {ok: true};
					} catch (error) { return {ok: false, detail: error.stderr?.toString().trim() || error.message}; }
				};
				const forward = run(['--check', '--whitespace=nowarn']);
				if (forward.ok) {
					const applied = run(['--whitespace=nowarn']);
					if (!applied.ok) errors.push(`${file}: ${diff} 检查通过但应用失败: ${applied.detail}`);
					continue;
				}
				const reverse = run(['--reverse', '--check', '--whitespace=nowarn']);
				if (!reverse.ok) errors.push(`${file}: ${diff} 无法应用: ${forward.detail}`);
			}
		}
	} finally {
		fs.rmSync(tempRoot, {recursive: true, force: true});
	}
	console.log(`检查了 ${checked} 条补丁规则，发现 ${errors.length} 处问题。`);
	for (const error of errors) console.error(`- ${error}`);
	if (errors.length) process.exitCode = 1;
}

try { main(); }
catch (error) { console.error(`补丁全量检查失败: ${error.message}`); process.exitCode = 1; }
