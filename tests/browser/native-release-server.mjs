// Manual Chrome MV3 release verification. No browser automation or extension APIs.
// Only serves this fixture and synthetic JSON on loopback.
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';

const port = 8789, origin = `http://127.0.0.1:${port}`;
const directory = 'artifacts/native-0.1.2';
mkdirSync(directory, { recursive: true });
const empty = { enabled: true, rules: [], proxies: [], proxyEnabled: true, mocks: [], mockEnabled: true };
const longKey = 'x-devpocket-' + 'long-key-'.repeat(12);
const longValue = 'native-long-value-'.repeat(30);
function config(env) {
  const header = (id, name, value, path, methods = []) => ({ id, name: id, description: '', enabled: true, patterns: [`${origin}${path}`], methods, scope: 'all', updatedAt: 1, headers: [{ id: id + '-entry', name, value, operation: 'set' }] });
  return {
    ...empty,
    rules: [header('native-header', 'x-devpocket-test', env, '/echo*'), header('native-long', longKey, longValue, '/echo*'), header('native-method', 'x-devpocket-method', 'post-only', '/echo*', ['POST'])],
    proxies: [{ id: 'native-proxy', enabled: true, source: `${origin}/proxy-source/*`, target: `${origin}/proxy-target/${env}/*`, methods: [], resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'script'] }],
    mocks: [{ id: 'native-mock', enabled: true, source: `${origin}/mock/api*`, pageOrigin: origin, methods: [], status: 201, delay: 20, body: JSON.stringify({ mock: true, environment: env }), contentType: 'application/json' }],
  };
}
const a = config('Native-A'), b = config('Native-B');
writeFileSync(`${directory}/test-config.json`, JSON.stringify({ version: 1, revision: 0, ...a, activeEnvironmentId: 'native-a', environments: [{ id: 'default', name: '默认配置', config: empty }, { id: 'native-a', name: 'Native-A', config: a }, { id: 'native-b', name: 'Native-B', config: b }] }, null, 2));
writeFileSync(`${directory}/empty-config.json`, JSON.stringify({ version: 1, revision: 0, ...empty }, null, 2));
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>DevPocket · Chrome 原生验证</title><style>body{font:15px system-ui;margin:32px;background:#fffdf9;color:#3a332d;max-width:1000px}button,input{font:inherit;padding:8px 12px;margin:5px;border:1px solid #dfd9d2;border-radius:6px}button{cursor:pointer;background:#fff3e5}pre{background:#f4f2ef;padding:16px;white-space:pre-wrap;line-height:1.7}h1{font-size:24px}.pass{color:#256b45}</style><h1>DevPocket 0.1.2 · Chrome 原生验证</h1><p>通过 Chrome 的真实 HTTP 请求、DNR 与页面 fetch / XHR 检查。规则只匹配本地 ${origin}。</p><button id="baseline">检查空配置 / 恢复结果</button><button data-env="Native-A">验证 Native-A</button><button data-env="Native-B">验证 Native-B</button><p><label>自定义 Header 预期值 <input id="expected" value="Native-A"></label><button id="header">仅检查 Header</button></p><p><a href="/echo-navigation">检查主页面导航 Header</a> · <a href="/proxy-source/navigation">检查主页面导航代理</a></p><pre id="result">等待验证</pre><script>
const out=document.getElementById('result'),key=${JSON.stringify(longKey)},value=${JSON.stringify(longValue)};
const nonce=()=>'?check='+Date.now();
const json=async(path,options)=>{const r=await fetch(path+nonce(),{cache:'no-store',...options});return {status:r.status,url:r.url,body:await r.json()}};
const xhr=()=>new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('GET','/mock/api'+nonce());x.onload=()=>resolve({status:x.status,body:JSON.parse(x.responseText)});x.onerror=reject;x.send()});
let lines=[];function check(ok,label,detail){lines.push((ok?'PASS ':'FAIL ')+label+(ok?'':' '+JSON.stringify(detail)));out.textContent=lines.join('\\n');if(!ok)throw Error(label)}
async function run(env){lines=[];out.textContent='运行中…';try{
 const get=await json('/echo');check(get.body.headers['x-devpocket-test']===env,'GET Header / 环境 '+env,get);
 check(get.body.headers[key]===value,'长键名与长 Value 完整传输');check(!get.body.headers['x-devpocket-method'],'GET 不应用仅 POST 的 Header');
 const post=await json('/echo',{method:'POST'});check(post.body.headers['x-devpocket-method']==='post-only','POST 方法匹配',post);
 const other=await json('/other');check(!other.body.headers['x-devpocket-test'],'非匹配 URL 不修改 Header');
 const upper=await json('/Echo');check(!upper.body.headers['x-devpocket-test'],'路径匹配区分大小写');
 const proxy=await json('/proxy-source/asset.js');check(proxy.body.path.startsWith('/proxy-target/'+env+'/asset.js'),'代理通配路径替换 / '+env,proxy);
 const mock=await json('/mock/api');check(mock.status===201&&mock.body.mock===true&&mock.body.environment===env,'fetch Mock 状态码与正文 / '+env,mock);
 const x=await xhr();check(x.status===201&&x.body.environment===env,'异步 XHR Mock / '+env,x);
 out.textContent=lines.join('\\n')+'\\n全部通过：9 / 9';
 }catch(error){out.textContent=lines.join('\\n')+'\\nSTOP '+error.message}}
document.querySelectorAll('[data-env]').forEach(b=>b.onclick=()=>run(b.dataset.env));
document.getElementById('baseline').onclick=async()=>{lines=[];try{const h=await json('/echo');check(!h.body.headers['x-devpocket-test'],'空配置：没有测试 Header',h);const p=await json('/proxy-source/asset.js');check(p.body.path.startsWith('/proxy-source/'),'空配置：没有资源重定向',p);const m=await json('/mock/api');check(m.status===200&&m.body.network===true,'空配置：Mock 回到真实网络',m);out.textContent=lines.join('\\n')+'\\n空配置检查通过：3 / 3'}catch(error){out.textContent+= '\\nSTOP '+error.message}};
document.getElementById('header').onclick=async()=>{const h=await json('/echo');const expected=document.getElementById('expected').value;out.textContent=(h.body.headers['x-devpocket-test']===expected?'PASS':'FAIL')+' Header 值 = '+JSON.stringify(h.body.headers['x-devpocket-test'])+'\\n'+JSON.stringify(h.body,null,2)};
</script></html>`;
createServer((req,res)=>{
  if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}
  const path=new URL(req.url,origin).pathname;
  if(path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(html);return;}
  if(/^\/(echo|Echo|other|proxy-source|proxy-target|mock\/api)/.test(path)){
    res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify({network:true,path,method:req.method,headers:req.headers},null,2));return;
  }
  res.writeHead(404);res.end('Not found');
}).listen(port,'127.0.0.1',()=>console.log(`Native Chrome fixture: ${origin}; test configs: ${directory}`));
