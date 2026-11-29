import { execFileSync } from 'node:child_process';
import { readFileSync, copyFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const cli = (...args) => execFileSync(process.env.DEVPOCKET_BROWSER_CLI || 'browser-cli', args, { encoding: 'utf8', timeout: 30000 });
const publicDir = cli('public_dir').trim();
copyFileSync(resolve('tests/browser/more-tools-inspect.js'), resolve(publicDir, 'more-tools-inspect.js'));
const indexPath = resolve(publicDir, 'INDEX.md');
const catalog = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '| 域名 | path | 功能 | 文件 |\n|---|---|---|---|';
writeFileSync(indexPath, catalog.split('\n').filter(line => !line.includes('more-tools-inspect.js')).join('\n').trimEnd() + '\n| 127.0.0.1:5173 | /popup.html | 顶部完整顺序、保存和尺寸 | more-tools-inspect.js |\n');
function contents(output) { const path = output.match(/(?:snapshotPath|spillPath|output):\s*([^\n]+\.(?:md|json))/)?.[1]; return path && existsSync(path) ? readFileSync(path, 'utf8') : output; }
const opened = cli('new_tab', '--url', 'http://127.0.0.1:5173/popup.html', '--timeout-ms', '15000');
const tab = opened.match(/tabId:\s*(\S+)/)?.[1] || opened.match(/^tab (\S+)/m)?.[1]; assert.ok(tab, opened);
let snapshot = contents(cli('reload', '--tab-id', tab));
function action(command, label, ...args) {
  const line = snapshot.split('\n').find(line => line.includes(`button "${label}"`) && line.includes('[ref=')); assert.ok(line, `Missing ${label}`);
  snapshot = contents(cli(command, '--tab-id', tab, '--ref', line.match(/\[ref=(\w+)\]/)[1], ...args));
}
function inspect() {
  const raw = cli('evaluate', '--tab-id', tab, '--expression-file', resolve(publicDir, 'more-tools-inspect.js'));
  const value = JSON.parse(raw.match(/value: (\{.*\})/)[1]);
  assert.equal(value.popupWidth, 520); assert.ok(value.popupHeight <= 760); assert.deepEqual(value.overflow, []); assert.equal(value.order.length, 18); return value;
}
const baseline = inspect().order;
assert.ok(!snapshot.includes('button "更多工具"'));
action('click', '请求头'); action('press_key', '请求头', '--key', 'Alt+End');
const moved = [...baseline.filter(id => id !== 'headers'), 'headers'];
assert.deepEqual(inspect().order, moved); assert.equal(inspect().toolSelected, '请求头');
action('click', '关闭工具箱'); action('click', '重新打开');
snapshot = contents(cli('reload', '--tab-id', tab));
assert.deepEqual(inspect().order, moved); assert.deepEqual(inspect().saved, moved);
action('click', '请求头');
for (let i = moved.length - 1; i > baseline.indexOf('headers'); i--) action('press_key', '请求头', '--key', 'Alt+ArrowLeft');
assert.deepEqual(inspect().order, baseline);
action('press_key', '请求头', '--key', 'End'); assert.ok(inspect().scrollLeft > 0);
snapshot = contents(cli('navigate', '--tab-id', tab, '--url', 'http://127.0.0.1:5173/tests/browser/tool-strip-fixture.html'));
action('click', '运行顶部工具回归');
cli('wait_for', '--tab-id', tab, '--text', 'ALL TOOL STRIP CHECKS PASSED', '--timeout-ms', '15000');
console.log('18-tool navigation, saved ordering, keyboard controls, close/reload and synthetic pointer gesture regression passed.');
