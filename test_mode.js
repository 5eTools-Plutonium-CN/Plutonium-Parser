// 导入main函数进行测试
const { main } = require('./ast-patcher.js');

// 测试splited模式
main('splited').catch(err => {
  console.error('测试失败:', err);
});