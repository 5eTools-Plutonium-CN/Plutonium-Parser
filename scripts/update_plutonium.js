#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const zlib = require('zlib');
const { execSync } = require('child_process');

// 常量定义
const MODULE_JSON_URL = "https://github.com/TheGiddyLimit/plutonium-next/releases/download/v2.20.5/module-foundry14.json";
const PROXY_URL = "https://gh-proxy.org";

/**
 * 下载URL内容为Buffer
 * @param {string} url - 要下载的URL
 * @returns {Promise<Buffer>} - 返回下载的内容
 */
async function downloadUrlToBytes(url) {
    try {
        return await downloadWithRequest(url);
    } catch (error) {
        // 尝试使用代理URL
        const proxyUrl = `${PROXY_URL}/${url}`;
        console.log(`使用代理 URL: ${proxyUrl}`);
        return await downloadWithRequest(proxyUrl);
    }
}

/**
 * 使用Node.js的http/https模块下载内容
 * @param {string} url - 要下载的URL
 * @returns {Promise<Buffer>} - 返回下载的内容
 */
function downloadWithRequest(url) {
    return new Promise((resolve, reject) => {
        const protocol = url.startsWith('https') ? https : http;
        
        protocol.get(url, (resp) => {
            if (resp.statusCode !== 200) {
                reject(new Error(`Failed to download ${url}: HTTP ${resp.statusCode}`));
                return;
            }
            
            const chunks = [];
            
            resp.on('data', (chunk) => {
                chunks.push(chunk);
            });
            
            resp.on('end', () => {
                resolve(Buffer.concat(chunks));
            });
        }).on('error', (err) => {
            reject(err);
        });
    });
}

/**
 * 下载URL内容到文件
 * @param {string} url - 要下载的URL
 * @param {string} destPath - 目标文件路径
 */
async function downloadUrlToFile(url, destPath) {
    const proxyUrl = `${PROXY_URL}/${url}`;
    console.log(`使用代理 URL: ${proxyUrl}`);
    
    const data = await downloadWithRequest(proxyUrl);
    fs.writeFileSync(destPath, data);
}

/**
 * 确保目录存在
 * @param {string} dirPath - 目录路径
 */
function ensureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

/**
 * 删除目录及其内容
 * @param {string} dirPath - 目录路径
 */
function removeDir(dirPath) {
    if (fs.existsSync(dirPath)) {
        fs.rmSync(dirPath, { recursive: true, force: true });
    }
}

/**
 * 主函数
 */
async function main() {
    const repoRoot = process.cwd(); // 项目根目录
    const destDir = path.join(repoRoot, 'plutonium_origin');
    let info = null;
    
    try {
        console.log('下载 module.json ...');
        const data = await downloadUrlToBytes(MODULE_JSON_URL);
        info = JSON.parse(data.toString('utf-8'));
        
        // 检查是否已有 module.json 并且版本一致
        const localModuleJson = path.join(destDir, 'module.json');
        if (fs.existsSync(localModuleJson)) {
            try {
                const localInfo = JSON.parse(fs.readFileSync(localModuleJson, 'utf-8'));
                
                // 比较版本号
                if (info.version && localInfo.version && info.version === localInfo.version) {
                    console.log(`版本 ${info.version} 已经是最新的，无需更新。`);
                    process.exit(0);
                } else {
                    console.log(`检测到新版本，当前版本: ${localInfo.version || '未知'}, 新版本: ${info.version || '未知'}`);
                }
            } catch (e) {
                console.log(`读取本地 module.json 失败: ${e}，将继续更新。`);
            }
        }
    } catch (e) {
        console.error('下载或解析 module.json 失败:', e);
        process.exit(1);
    }
    
    try {
        // 创建临时目录
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plutonium-'));
        
        try {
            const downloadField = info.download;
            if (!downloadField) {
                console.error('module.json 中没有 download 字段');
                process.exit(1);
            }
            
            // 支持相对URL
            const zipUrl = new URL(downloadField, MODULE_JSON_URL).href;
            console.log(`解析到 zip URL: ${zipUrl}`);
            
            const tmpZip = path.join(tmpDir, 'module.zip');
            try {
                console.log('下载 zip 文件 ...');
                await downloadUrlToFile(zipUrl, tmpZip);
            } catch (e) {
                console.error('下载 zip 失败:', e);
                process.exit(1);
            }
            
            // 清除旧目录
            if (fs.existsSync(destDir)) {
                console.log('删除旧的 plutonium_origin ...');
                try {
                    removeDir(destDir);
                } catch (e) {
                    console.error('删除目录失败:', e);
                    process.exit(1);
                }
            }
            
            // 创建目标目录
            ensureDir(destDir);
            
            // 解压到目标目录
            console.log('解压 zip 到 plutonium_origin ...');
            
            // 使用系统命令解压，因为Node.js原生处理zip比较复杂
            try {
                // 检查系统类型
                if (process.platform === 'win32') {
                    // Windows系统
                    execSync(`powershell -Command "Expand-Archive -Path '${tmpZip}' -DestinationPath '${destDir}' -Force"`, { stdio: 'inherit' });
                } else {
                    // Unix/Linux/Mac系统
                    execSync(`unzip '${tmpZip}' -d '${destDir}'`, { stdio: 'inherit' });
                }
                
                // 检查是否有单个顶层目录
                const items = fs.readdirSync(destDir);
                if (items.length === 1) {
                    const singleTopDir = path.join(destDir, items[0]);
                    if (fs.statSync(singleTopDir).isDirectory()) {
                        console.log('检测到单个顶层目录，正在处理...');
                        
                        // 将顶层目录内的文件移动到目标目录
                        const topDirItems = fs.readdirSync(singleTopDir);
                        for (const item of topDirItems) {
                            const srcPath = path.join(singleTopDir, item);
                            const destPath = path.join(destDir, item);
                            
                            // 如果目标路径已存在，先删除
                            if (fs.existsSync(destPath)) {
                                if (fs.statSync(destPath).isDirectory()) {
                                    removeDir(destPath);
                                } else {
                                    fs.unlinkSync(destPath);
                                }
                            }
                            
                            // 移动文件/目录
                            fs.renameSync(srcPath, destPath);
                        }
                        
                        // 删除空的顶层目录
                        fs.rmdirSync(singleTopDir);
                    }
                }
            } catch (e) {
                console.error('解压失败:', e);
                process.exit(1);
            }
            
            console.log('完成。plutonium_origin 已更新。');
        } finally {
            // 清理临时目录
            removeDir(tmpDir);
        }
    } catch (e) {
        console.error('处理过程中出错:', e);
        process.exit(1);
    }
}

// 确保os模块被导入
const os = require('os');

// 执行主函数
main();