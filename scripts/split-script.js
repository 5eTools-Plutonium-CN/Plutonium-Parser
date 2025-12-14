const fs = require('fs-extra');
const path = require('path');

// 读取原始文件
const PROJECT_ROOT = path.resolve(__dirname, '..');
const originalFilePath = path.join(PROJECT_ROOT, 'plutonium-cn/js/Bundle.js');
const outputDir = path.join(PROJECT_ROOT, 'plutonium-cn/js/splited');
const patchIndexPath = path.join(PROJECT_ROOT, 'patch/index.json');

// 确保输出目录存在
fs.ensureDirSync(outputDir);

// 读取patch/index.json文件，用于匹配文件名
let patchIndex = null;
try {
  patchIndex = fs.readJsonSync(patchIndexPath);
  console.log('成功读取patch/index.json');
} catch (error) {
  console.error('无法读取patch/index.json:', error.message);
}

// 读取文件内容
const fileContent = fs.readFileSync(originalFilePath, 'utf8');

// 分割内容，查找所有独立的"use strict";行
const lines = fileContent.split('\n');
const blocks = [];
let currentBlock = [];

lines.forEach((line, index) => {
  // 检查是否是独立的"use strict";行
  const trimmedLine = line.trim();
  if (trimmedLine === '"use strict";') {
    // 如果当前块不为空，先保存当前块
    if (currentBlock.length > 0) {
      blocks.push(currentBlock);
      currentBlock = [];
    }
    // 添加包含"use strict";的新块
    currentBlock.push(line);
  } else {
    // 不是"use strict";行，添加到当前块
    currentBlock.push(line);
  }
});

// 添加最后一个块（如果有）
if (currentBlock.length > 0) {
  blocks.push(currentBlock);
}

// 如果没有找到"use strict";行，但文件不为空，整个文件作为一个块
if (blocks.length === 0 && lines.length > 0) {
  blocks.push(lines);
}

// 保存分割后的文件
blocks.forEach((block, index) => {
  let fileName = `part_${index + 1}.js`;
  
  // 如果能够读取到patchIndex，尝试根据firstLine匹配对应的scriptName
  if (patchIndex && patchIndex.infos) {
    // 获取当前块中除了"use strict";之外的第一个非空行，用于匹配
    const contentLine = block.find(line => {
      const trimmed = line.trim();
      return trimmed !== '' && trimmed !== '"use strict";';
    });
    const firstLine = contentLine ? contentLine.trim() : '';
    
    // 查找匹配的info对象
    const matchedInfo = patchIndex.infos.find(info => 
      info.firstLine && firstLine.includes(info.firstLine.trim())
    );
    
    // 如果找到匹配的info对象，使用对应的scriptName
    if (matchedInfo && matchedInfo.scriptName) {
      fileName = matchedInfo.scriptName;
      console.log(`找到匹配: ${firstLine.substring(0, 50)}... -> ${fileName}`);
    }
  }
  
  const outputFilePath = path.join(outputDir, fileName);
  const contentToWrite = block.join('\n');
  fs.writeFileSync(outputFilePath, contentToWrite);
  console.log(`Created file: ${outputFilePath}`);
});

console.log(`Splitting complete. Total files created: ${blocks.length}`);