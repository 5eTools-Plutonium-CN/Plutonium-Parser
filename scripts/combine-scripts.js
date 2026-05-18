#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

// 定义项目根路径
const PROJECT_ROOT = path.resolve(__dirname, '..');

/**
 * 根据patch/index.json中的配置顺序合并文件
 */
async function combineScripts() {
  try {
    // 读取patch/index.json配置文件
    const patchIndexPath = path.join(PROJECT_ROOT, 'patch', 'index.json');
    console.log(`正在读取配置文件: ${patchIndexPath}`);
    
    if (!fs.existsSync(patchIndexPath)) {
      throw new Error(`配置文件不存在: ${patchIndexPath}`);
    }
    
    const patchIndexContent = fs.readFileSync(patchIndexPath, 'utf8');
    const patchIndex = JSON.parse(patchIndexContent)["infos"];
    
    if (!Array.isArray(patchIndex)) {
      throw new Error('patch/index.json格式错误，应该是一个数组');
    }
    
    console.log(`找到 ${patchIndex.length} 个配置项`);
    
    // 定义源文件目录和目标文件路径
    const sourceDir = path.join(PROJECT_ROOT, 'plutonium-cn', 'js', 'splited');
    const targetFile = path.join(PROJECT_ROOT, 'plutonium-cn', 'js', 'Bundle.js');
    
    // 确保目标目录存在
    const targetDir = path.dirname(targetFile);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
      console.log(`创建目标目录: ${targetDir}`);
    }
    
    // 开始合并文件
    let combinedContent = '';
    let totalFiles = 0;
    
    for (const config of patchIndex) {
      const scriptName = config.scriptName;
      if (!scriptName) {
        console.warn('跳过无效配置项（缺少scriptName）:', config);
        continue;
      }
      
      // 构建源文件路径
      const sourceFilePath = path.join(sourceDir, scriptName);
      
      // 检查文件是否存在
      if (!fs.existsSync(sourceFilePath)) {
        console.warn(`文件不存在，跳过: ${sourceFilePath}`);
        continue;
      }
      
      // 读取文件内容
      console.log(`正在读取文件: ${sourceFilePath}`);
      const fileContent = fs.readFileSync(sourceFilePath, 'utf8');
      
      // 合并内容（添加换行符避免文件连接问题）
      combinedContent += fileContent + '\n';
      totalFiles++;
    }
    
    if (totalFiles === 0) {
      throw new Error('没有找到可合并的文件');
    }
    
    // 保存合并后的文件
    console.log(`正在保存合并后的文件到: ${targetFile}`);
    fs.writeFileSync(targetFile, combinedContent, 'utf8');
    
    console.log(`\n✅ 合并完成！`);
    console.log(`- 成功合并 ${totalFiles} 个文件`);
    console.log(`- 输出文件: ${targetFile}`);
    console.log(`- 文件大小: ${Math.round(combinedContent.length / 1024)} KB`);
    
  } catch (error) {
    console.error('❌ 合并过程中发生错误:', error.message);
    process.exit(1);
  }
}

// 执行合并
combineScripts();