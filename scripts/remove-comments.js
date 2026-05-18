#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const generate = require('@babel/generator').default;

/**
 * 删除JavaScript文件中的所有注释，多行注释删除后不保留空行，单行注释删除后清理换行符
 * @param {string} inputFilePath - 输入文件路径
 * @param {string} outputFilePath - 输出文件路径（可选，默认为输入文件）
 */
function removeComments(inputFilePath, outputFilePath = null) {
  try {
    // 解析命令行参数
    const args = process.argv.slice(2);
    let sourcePath = inputFilePath;
    let targetPath = outputFilePath;
    
    if (!sourcePath && args.length > 0) {
      sourcePath = args[0];
      targetPath = args.length > 1 ? args[1] : null;
    }
    
    if (!sourcePath) {
      console.error('请提供输入文件路径');
      console.log('使用方法: node remove-comments.js <输入文件.js> [输出文件.js]');
      process.exit(1);
    }
    
    // 确保使用绝对路径
    const absoluteSourcePath = path.isAbsolute(sourcePath) 
      ? sourcePath 
      : path.resolve(process.cwd(), sourcePath);
    
    // 如果未指定输出文件，默认覆盖原文件
    const absoluteTargetPath = targetPath 
      ? (path.isAbsolute(targetPath) ? targetPath : path.resolve(process.cwd(), targetPath))
      : absoluteSourcePath;
    
    console.log(`正在处理文件: ${absoluteSourcePath}`);
    
    // 检查输入文件是否存在
    if (!fs.existsSync(absoluteSourcePath)) {
      throw new Error(`文件不存在: ${absoluteSourcePath}`);
    }
    
    // 读取文件内容
    const code = fs.readFileSync(absoluteSourcePath, 'utf8');
    const originalSize = code.length;
    
    // 使用正则表达式删除注释（这次使用正则表达式作为主要方法，因为可以更精确控制空行删除）
    let codeWithoutComments = code
      // 先处理多行注释 - 直接替换为空字符串，不保留任何空行
      .replace(/\/\*[\s\S]*?\*\//g, '')
      // 处理单行注释 - 匹配整个行（包括换行符）并替换为''
      // 注意：这里需要确保只匹配注释行，不匹配代码行末尾的注释
      .replace(/^\s*\/\/.*$/gm, '');
    
    // 清理多余的空行 - 确保文件不会有多个连续空行
    codeWithoutComments = codeWithoutComments.replace(/\n{3,}/g, '\n\n');
    
    // 确保文件以单个换行符结束（可选）
    codeWithoutComments = codeWithoutComments.trimEnd() + '\n';
    
    // 写入输出文件
    fs.writeFileSync(absoluteTargetPath, codeWithoutComments, 'utf8');
    
    const newSize = codeWithoutComments.length;
    const removedBytes = originalSize - newSize;
    const removalRatio = originalSize > 0 ? (removedBytes / originalSize * 100).toFixed(2) : '0.00';
    
    console.log(`✅ 注释删除成功！`);
    console.log(`- 输入文件: ${absoluteSourcePath}`);
    console.log(`- 输出文件: ${absoluteTargetPath}`);
    console.log(`- 原始大小: ${originalSize} 字节`);
    console.log(`- 新文件大小: ${newSize} 字节`);
    console.log(`- 删除了: ${removedBytes} 字节 (${removalRatio}%)`);
    
  } catch (error) {
    console.error('❌ 处理过程中发生错误:', error.message);
    process.exit(1);
  }
}

// 如果直接运行脚本，则处理命令行参数
if (require.main === module) {
  removeComments();
}

// 导出函数供其他模块使用
module.exports = removeComments;