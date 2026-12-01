// 插件回归测试：用真实 SVG 的图层名 + 清单，在假 Figma 环境里跑一遍 run()。
//
// 用法：node plugin/sim_test.cjs <设计源.svg> [清单.csv]
// 通过条件（任一不满足即 exit 1）：
//   1. 未选中任何帧时，所有大屏帧都会被遍历（不能只标第一帧）
//   2. 选中任意一帧时，其它帧同样被标满（上传哪一张都有切图，选错帧不再致命）
//   3. 目标帧的标记数 == 清单能对上的实例数
const fs = require('fs');
const path = require('path');

const svgPath = process.argv[2];
const csvPath = process.argv[3];
if (!svgPath) {
  console.error('用法: node plugin/sim_test.cjs <设计源.svg> [清单.csv]');
  process.exit(2);
}

const code = fs.readFileSync(path.join(__dirname, 'code.js'), 'utf8');
const svg = fs.readFileSync(svgPath, 'utf8');
const manifest = csvPath ? fs.readFileSync(csvPath, 'utf8') : '';

const names = [];
const re = /<[a-zA-Z]+[^>]*\bdata-export="[^"]*"[^>]*>/g;
let m;
while ((m = re.exec(svg))) {
  const idm = m[0].match(/\bid="([^"]+)"/) || m[0].match(/\bdata-name="([^"]+)"/);
  if (idm) names.push(idm[1]);
}
if (!names.length) {
  console.error('SVG 里没有 data-export 图层');
  process.exit(2);
}

function mkNode(name, type, parent) {
  const n = { name, type, width: 100, height: 100, children: [], parent, _exp: [] };
  Object.defineProperty(n, 'exportSettings', {
    get() { return this._exp; },
    set(v) { this._exp = v; },
  });
  return n;
}

const page = { type: 'PAGE', name: 'Page 1' };

const target = mkNode('设计源', 'FRAME', page);
target.width = 2752;
target.height = 1204;
for (const nm of names) target.children.push(mkNode(nm, 'GROUP', target));

const other = mkNode('旧稿', 'FRAME', page);
other.width = 2752;
other.height = 1204;
for (const nm of names.slice(0, 3)) other.children.push(mkNode(nm, 'GROUP', other));

const figma = {
  showUI() {},
  notify() {},
  closePlugin() {},
  currentPage: { children: [other, target], selection: [], loadAsync: async () => {} },
  ui: { postMessage(msg) { figma._last = msg; }, onmessage: null },
};

new Function('figma', '__html__', code)(figma, '<html></html>');

function reset() {
  [target, other].forEach((f) => f.children.forEach((c) => { c.exportSettings = []; }));
}
const count = (f) => f.children.filter((c) => c.exportSettings.length).length;

async function runCase(selection) {
  reset();
  figma.currentPage.selection = selection;
  figma._last = null;
  figma.ui.onmessage({ type: 'organize', mode: 'manifest', manifest });
  await new Promise((r) => setTimeout(r, 250));
  return { summary: figma._last ? figma._last.summary : '(无返回)', ok: figma._last ? figma._last.ok : false };
}

(async () => {
  const fails = [];

  const a = await runCase([]);
  const aTarget = count(target);
  const aOther = count(other);
  console.log('[未选中] ' + a.summary);
  if (aTarget !== target.children.length) fails.push('未选中时目标帧没标满：' + aTarget + '/' + target.children.length);
  if (aOther !== other.children.length) fails.push('未选中时其它帧没被遍历：' + aOther + '/' + other.children.length);

  const b = await runCase([target]);
  const bTarget = count(target);
  const bOther = count(other);
  console.log('[选中目标帧] ' + b.summary);
  if (bTarget !== target.children.length) fails.push('选中时目标帧没标满：' + bTarget + '/' + target.children.length);
  if (bOther !== other.children.length) fails.push('选中某帧时其它帧也应标（上传哪张都得有切图）：' + bOther);
  if (!b.ok) fails.push('返回 ok=false');

  if (fails.length) {
    console.error('\n失败：\n- ' + fails.join('\n- '));
    process.exit(1);
  }
  console.log('\n通过：' + target.children.length + ' 个图层全部可标，选不选帧都标满');
})();
