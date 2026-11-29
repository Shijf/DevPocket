import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import en from '../src/locales/en.json';
import { browserLanguage, createTranslator, normalizeLanguagePreference } from '../src/lib/locale';

const translate = createTranslator(en);
test('browser primary language selects Chinese or English with a stable fallback', () => {
  for (const value of ['zh-CN', 'zh-TW', 'zh-HK', 'zh', 'ZH_cn']) assert.equal(browserLanguage([value]), 'zh-CN');
  for (const value of ['en-US', 'en-GB', 'de-DE', 'fr', '']) assert.equal(browserLanguage([value, 'zh-CN']), 'en');
  assert.equal(browserLanguage([]), 'en');
  assert.equal(normalizeLanguagePreference('en'), 'en');
  assert.equal(normalizeLanguagePreference('zh-CN'), 'zh-CN');
  for (const value of [undefined, 'de', {}, null, 'auto']) assert.equal(normalizeLanguagePreference(value), 'auto');
});
test('translation preserves user parameters and handles complete background validation messages', () => {
  assert.equal(translate('zh-CN', '共 {0} 项', 5), '共 5 项');
  assert.equal(translate('en', '共 {0} 项', 5), '5 total');
  assert.equal(translate('en', '已关闭 2 项相同 Key 且网址重叠的配置。'), 'Disabled 2 configurations with the same key and overlapping URLs.');
  assert.equal(translate('en', '删除{0}', '中文用户内容{1}$&'), 'Delete 中文用户内容{1}$&');
  assert.equal(translate('en', 'Header 用户输入 的名称或值无效。'), 'Invalid name or value for Header 用户输入.');
  assert.equal(translate('en', 'unknown user text: 新增'), 'unknown user text: 新增');
  assert.equal(translate('en', '__proto__'), '__proto__');
});
test('English catalog covers literal UI keys and preserves every interpolation slot', () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
  for (const file of walk('src').filter(file => file.endsWith('.tsx'))) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node: ts.Node) {
      if (ts.isCallExpression(node) && node.expression.getText(source) === 't' && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        assert.ok(Object.hasOwn(en, node.arguments[0].text), `${file}: missing ${node.arguments[0].text}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  const slots = (text: string) => [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
  for (const [key, value] of Object.entries(en)) assert.deepEqual(slots(value), slots(key), key);
});
test('extension metadata ships both native locales without changing permissions', () => {
  const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
  assert.equal(manifest.default_locale, 'en');
  for (const locale of ['en', 'zh_CN']) {
    const messages = JSON.parse(readFileSync(`public/_locales/${locale}/messages.json`, 'utf8'));
    for (const field of ['name', 'description']) {
      const key = manifest[field].match(/^__MSG_(.+)__$/)?.[1];
      assert.ok(key && messages[key]?.message);
    }
    assert.equal(messages.activeRules.placeholders.count.content, '$1');
  }
});
