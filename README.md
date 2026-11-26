# 剧本工作台 · Scenario Studio

游戏剧本管理系统。前端是文档式的单页应用（React + Tailwind），后端是零依赖的 Node 服务，用 JSON 管理剧本正文与角色。

结构分三层：**站点 → 项目 → 剧本**。站点是世界观/系列的容器，项目是章节或支线，剧本是实际写作的地方；每个剧本有独立的角色、场次、分镜与台词。

首次访问需要输入**访问密钥**（单密钥校验，不做用户体系）；密钥由服务端生成并保存在 `data/.access-key`。

## 快速开始

```bash
npm install
npm start        # 自动构建并启动 → http://127.0.0.1:5175
```

启动日志里会打印访问密钥，同时保存在 `data/.access-key`。首次打开页面时输入即可。

首次运行若 `data/library.json` 不存在，会从 `data/script.json`（旧版单剧本数据）迁移，或从 `scripts/sample-script.txt` 生成一份示例：站点「我的站点」/ 项目「默认项目」/ 剧本「星盘」（1 场 / 8 分镜 / 23 行 / 3 角色）。名称可以在站点/项目设置里改。

开发模式（前端热更新）：

```bash
npm run server   # 终端 1：API + 静态托管，端口 5175
npm run dev      # 终端 2：Vite，端口 5173，/api 代理到 5175
```

其它命令：

```bash
npm run build      # 只构建前端到 dist/
npm run seed       # 重置为一份示例站点/项目/剧本（会覆盖 library.json）
npm run typecheck  # TypeScript 检查
```

## 三级结构

```text
站点 Site
 └─ 项目 Project（企划中 / 制作中 / 已完成 / 搁置）
     └─ 剧本 Script（角色、场次、分镜、台词）
```

页面路由：

| 地址 | 页面 |
| --- | --- |
| `#/` | 站点列表：全部站点、统计与新增站点 |
| `#/site/:siteId` | 站点页：项目列表、站点设置、新增项目 |
| `#/project/:projectId` | 项目页：剧本列表、项目设置、新增剧本 |
| `#/script/:scriptId` | 剧本总览：简介、角色、场次目录 |
| `#/script/:scriptId/scene/:sceneId` | 场景阅读（可带 `/beatId` 定位到分镜） |
| `#/script/:scriptId/characters` | 角色档案 |

左侧栏是一张三级上下文卡（站点 / 项目 / 剧本），点任意一层即可回到对应页面；下方导航会随层级切换。

## 功能

| 模块 | 说明 |
| --- | --- |
| 站点 | 站点列表与站点页；名称、说明、标识色可改 |
| 项目 | 项目列表与项目页；名称、说明、状态、标识色可改 |
| 剧本 | 项目下可放多部剧本；新建时填写标题与第一场，选「空白一镜」或「四镜骨架」，创建后直接进入编辑 |
| 总览 | 剧本标题、简介、场次 / 分镜 / 台词 / 字数统计、角色卡片、场次目录 |
| 阅读 | 三栏文档式布局：左侧导航、中间剧本、右侧本场角色 + 分镜大纲 + 场景数据；滚动自动高亮当前分镜 |
| 场景 | 场景 = 多个分镜；每条分镜可独立命名、排序、增删 |
| 行 | 四种类型：场景指示 / 动作 / 台词 / 旁白。台词支持括注（cue），无正文即「动作嵌于括注」 |
| 编辑 | 内联编辑场景信息、分镜标题、每一行的类型 / 说话人 / 括注 / 正文；角色档案可改名、换标识色 |
| 导入 | 粘贴或上传纯文本，实时解析预览，支持「替换全部」或「追加到末尾」 |
| 搜索 | ⌘K / Ctrl+K，跨场景搜索台词、动作、角色与分镜标题，命中行闪烁定位 |
| 访问控制 | 单一访问密钥 + 7 天会话 Cookie；连续输错 5 次锁定 60 秒；支持 API 头 `X-Access-Key` |
| 导出 | Markdown（可再导入）/ JSON；服务端也提供 `/api/scripts/:id/export.md` |
| 体验 | 深色模式、三档正文字号、打印样式、未保存修改提醒（Ctrl/⌘+S 保存） |

## 访问密钥

- 首次启动生成随机密钥，写入 `data/.access-key`，同时在终端打印。
- 更换密钥：删除该文件后重启，或启动时覆盖：`SCENARIO_KEY=你的密钥 npm start`。
- 登录成功后服务端签发 HttpOnly 会话 Cookie（HMAC 签名，7 天有效）。签名密钥持久化在 `data/.auth-secret`，重启服务不会踢掉登录态。
- 只有一把钥匙，没有账号、角色或成员管理；同一 IP 连续输错 5 次会锁定 60 秒。
- 直接调用 API 时也可以带请求头：`X-Access-Key: <key>`。

## 新建站点 / 项目 / 剧本

1. 站点列表点「新增站点」，填名称、说明与颜色。
2. 进入站点，点「新增项目」，填名称、说明、状态与颜色。
3. 进入项目，点「新增剧本」，填剧本标题、简介与第一场信息，选起始结构；创建后直接进入第一场的编辑模式。

剧本没有角色也能写：在说话人一栏直接输入新名字，失焦后会自动建档并分配标识色；保存时还会再兜底扫描一次。站点与项目的「设置」入口在页面右上角，也可以从顶栏 ⋯ 菜单进入。

## 导入格式

```text
## 天象楼·顶层天台（黄昏）
地点：天象楼·顶层天台
时间：黄昏
人物：凌霜（冰系主角）、夜阑（双面反派）、苏晚（人质）

--- 对峙
天台狂风呼啸，锈蚀护栏被风吹得微微震颤。
凌霜（从阴影中猛然现身，一挥手，冰链破空）： 
夜阑（冷笑，暗影之刺斩断冰链）：不自量力。
（旁白，低沉）：这一天，她失去了一位同伴。
```

解析规则：

1. `## 标题`、`场景：标题`、`游戏剧本场景：标题` 都会开始一个新场景；标题末尾的 `（黄昏）` 自动识别为时间，标题本身作为地点。
2. `人物：凌霜（冰系主角）、夜阑` 建立人物表，括号内是身份；同名角色在多次导入时合并。
3. `--- 分镜名` 开始新分镜。**没有任何 `---` 标记时**，解析器按「台词结束后接动作」切开，动作段落每满 3 行再切一刀，保证单镜不至于过长。
4. `名字（括注）：台词` 是台词；括注可省略，台词也可为空（表示动作即表演）。`（旁白，低沉）：……` 识别为旁白。
5. 其余段落一律视为动作 / 心理 / 环境描写；每场的第一段非台词内容会标记为「场景指示」。

## 数据模型

`data/library.json` 是目录索引，只存层级与统计；正文分别在 `data/scripts/<scriptId>.json`。

```json
{
  "version": 1,
  "updatedAt": "2026-11-27T00:00:00.000Z",
  "sites": [
    {
      "id": "site_x",
      "name": "天象宇宙",
      "description": "天象系列的世界观与角色档案。",
      "color": "#2f6feb",
      "createdAt": "…",
      "updatedAt": "…",
      "projects": [
        {
          "id": "proj_x",
          "name": "第一章 · 天象楼",
          "description": "…",
          "status": "制作中",
          "color": "#8b5cf6",
          "createdAt": "…",
          "updatedAt": "…",
          "scripts": [
            {
              "id": "scr_x",
              "title": "星盘",
              "subtitle": "第一章 · 天象楼",
              "createdAt": "…",
              "updatedAt": "…",
              "stats": { "scenes": 1, "beats": 8, "lines": 23, "dialogue": 8, "words": 1117 }
            }
          ]
        }
      ]
    }
  ]
}
```

`data/scripts/scr_x.json`：

```json
{
  "meta": { "title": "星盘", "subtitle": "第一章 · 天象楼", "logline": "…", "author": "", "updatedAt": "…" },
  "characters": [
    { "id": "c1", "name": "凌霜", "role": "冰系主角", "color": "#2f6feb", "desc": "…" }
  ],
  "scenes": [
    {
      "id": "s1",
      "title": "天象楼·顶层天台",
      "location": "天象楼·顶层天台",
      "time": "黄昏",
      "summary": "…",
      "cast": ["凌霜", "夜阑", "苏晚"],
      "beats": [
        {
          "id": "b1",
          "title": "对峙",
          "lines": [
            { "id": "l1", "type": "stage", "speaker": "", "cue": "", "text": "天台狂风呼啸……" },
            { "id": "l2", "type": "dialogue", "speaker": "凌霜", "cue": "从阴影中猛然现身，一挥手……", "text": "" },
            { "id": "l3", "type": "dialogue", "speaker": "夜阑", "cue": "嘴角勾起冷笑……", "text": "不自量力。" },
            { "id": "l4", "type": "narration", "speaker": "旁白", "cue": "低沉", "text": "这一天……" }
          ]
        }
      ]
    }
  ]
}
```

`line.type` 取值：

| 值 | 含义 | 渲染 |
| --- | --- | --- |
| `stage` | 场景指示 / 环境 | 独立卡片，左侧强调线 |
| `action` | 动作 / 心理 / 环境描写 | 正文段落 |
| `dialogue` | 台词 | 角色色名 + 括注 + 台词；只有括注时按动作呈现 |
| `narration` | 旁白 / 画外音 | VO 标签 + 虚线卡片 |

## API

除 `/api/health` 与 `/api/auth/*` 外，所有接口都需要登录态或 `X-Access-Key` 请求头。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/login` | 校验访问密钥，设置会话 Cookie |
| GET | `/api/auth/session` | 当前登录状态 |
| POST | `/api/auth/logout` | 退出登录 |
| GET | `/api/tree` | 完整目录：站点 / 项目 / 剧本索引与统计 |
| POST | `/api/sites` | 新增站点 |
| PUT | `/api/sites/:id` | 修改站点名称 / 说明 / 颜色 |
| POST | `/api/sites/:id/projects` | 在站点下新增项目 |
| PUT | `/api/projects/:id` | 修改项目名称 / 说明 / 状态 / 颜色 |
| POST | `/api/projects/:id/scripts` | 在项目下新增剧本（空白或四镜骨架） |
| GET | `/api/scripts/:id` | 读取剧本正文 |
| PUT | `/api/scripts/:id` | 保存整篇剧本（规范化 → 备份 → 原子写入） |
| GET | `/api/scripts/:id/export.md` | 导出 Markdown |
| GET | `/api/sample` | 示例剧本原文 |
| GET | `/api/health` | 健康检查（无需登录） |

每次保存前会把该剧本的旧版本写入 `data/backups/<scriptId>/`，每个剧本保留最近 20 份。

## 发布打包（Windows）

双击根目录的 `package.bat`，或在命令行执行：

```bat
package.bat          :: 结束后暂停
package.bat /yes     :: 跳过暂停，适合脚本调用
```

脚本依次完成：检查 Node/npm → 安装依赖（缺失时）→ 构建前端 → 组装 `release/scenario-studio-v<版本>-<时间>/` → 用系统 `tar` 打成同名 ZIP（失败时回退 PowerShell `Compress-Archive`）。

发布目录包含：

```text
server.js  shared/parser.js  scripts/  dist/
package.json  start.bat  README.md
```

不包含 `data/` 与 `node_modules/`：首次启动会自动生成示例站点/项目/剧本和新的访问密钥。进入发布目录双击 `start.bat`（或执行 `node server.js`）即可运行。若要携带当前数据，把整个 `data/` 复制进去，但**不要**复制 `.access-key` 与 `.auth-secret`。

`package.bat` 为 ANSI（GBK / 936）编码、CRLF 换行，适配中文 Windows 的 cmd；脚本内仅在构建阶段临时切到 65001，让 Vite 的 UTF-8 输出正常显示。

## 目录结构

```text
├─ package.bat            # Windows 发布打包（ANSI）
├─ server.js              # 零依赖 Node 服务（API + 静态托管 + 备份）
├─ shared/parser.js       # 剧本解析 / 序列化（前端与 Node 共用）
├─ scripts/
│  ├─ sample-script.txt   # 示例剧本原文
│  └─ seed.mjs            # 生成示例站点/项目/剧本
├─ data/
│  ├─ library.json        # 站点 / 项目 / 剧本索引（唯一真源）
│  ├─ scripts/            # 每部剧本一个 JSON
│  ├─ backups/<scriptId>/ # 每次保存前的旧版本
│  ├─ script.legacy.json  # 从旧版单剧本迁移后留下的原文件
│  ├─ .access-key         # 访问密钥（不入版本库）
│  └─ .auth-secret        # 会话签名密钥（不入版本库）
├─ src/
│  ├─ App.tsx             # 外壳、路由、快捷键、浮层
│  ├─ components/         # 站点/项目/剧本页、编辑器、导入/搜索/设置
│  ├─ lib/                # workspace / store / hooks / api / utils
│  └─ index.css           # Tailwind v4 主题变量与排版
├─ release/               # 打包输出（不入版本库）
└─ dist/                  # 构建产物
```

## 设计说明

- **目录索引与正文分离**：`library.json` 只存层级、标题与统计，剧本正文各自一个文件；站点页/项目页不需要读取所有正文，保存时也只写一部剧本。
- **整篇 PUT 而不是逐字段 PATCH**：剧本是强一致文档，角色改名会级联到所有台词与出场记录；整篇提交 + 服务端规范化，天然支持「放弃修改」。
- **单密钥而不是用户体系**：按需求只做访问校验，服务端不存用户、不区分权限；登录态只是一个签名 Cookie。
- **解析放客户端**：导入时能实时预览；解析器同时是可被 Node 复用的纯函数（`shared/parser.js`）。
- **括注是独立字段**：渲染时可自由决定「随台词一起」或「单独成段」，导出时再拼回 `（…）：` 的编剧写法。

## 已知边界

- 还没有站点/项目/剧本的删除与跨项目移动；需要清理时直接改 `data/library.json` 并删除对应剧本文件。
- 单机单用户，未做并发合并；默认只监听 `127.0.0.1`，不建议直接暴露公网。
- 只有一把访问密钥，没有账号与权限分级；需要多人协作时请在外层再加一层鉴权。
- 改角色名会级联已有台词；但直接改正文里的名字不会反向建立角色关联。
- 解析器面向「一场一标题、一段一行」的编剧文本，不处理嵌套场景或多级标题。
