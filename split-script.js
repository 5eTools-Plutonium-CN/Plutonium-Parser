const fs = require('fs-extra');
const path = require('path');

// 读取原始文件
const originalFilePath = path.join(__dirname, 'original-toolkit.js');
const outputDir = path.join(__dirname, 'output');

// 确保输出目录存在
fs.ensureDirSync(outputDir);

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
  const outputFilePath = path.join(outputDir, `part_${index + 1}.js`);
  const contentToWrite = block.join('\n');
  fs.writeFileSync(outputFilePath, contentToWrite);
  console.log(`Created file: ${outputFilePath}`);
});

console.log(`Splitting complete. Total files created: ${blocks.length}`);