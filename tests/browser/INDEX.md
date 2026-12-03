| 用例 | 页面 | 脚本 |
|---|---|---|
| 管理页交互、popup 的 Key / Value、每行详细设置弹窗、导入导出图标、无保存按钮、600px 尺寸、console / network | /、/popup.html | smoke.mjs、inspect-layout.js |
| 顶部 17 工具横向滑动、长按排序、鼠标／触摸／键盘、取消及边缘滚动 | /tests/browser/tool-strip-fixture.html | tool-strip-fixture.tsx |
| 顶部工具顺序持久化、关闭重载与完整手势 fixture | /popup.html | tool-order-smoke.mjs、more-tools-inspect.js |

- `language-headers-fixture.html`：点击“运行语言与长内容回归”，在内存存储适配器下验证真实 popup 的长字段编辑、只读、无效草稿、17 工具英文视图、600px 布局、语言切换不重挂载、偏好恢复、失败重试与关闭屏障。不会修改用户网页预览配置。
