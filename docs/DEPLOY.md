# 部署与运维

> 从 README 拆出：常驻运行、备份还原、健康监控、限流与故障排查。


## 常驻运行（强烈建议）

不要用 `nohup` 或宝塔「终端」裸跑：进程崩了没人拉起，nginx 就一直 502。

**pm2（推荐）**

```bash
npm i -g pm2
cd /path/to/scenario
pm2 start ecosystem.config.js     # 仓库里已带：崩溃自动重启、512M 内存上限、限流参数
pm2 save && pm2 startup           # 开机自启（按提示执行输出的那条命令）
pm2 install pm2-logrotate         # 日志切割，避免磁盘写满
pm2 logs scenario-studio --lines 100
```

**systemd**

```bash
sudo cp deploy/scenario-studio.service /etc/systemd/system/
# 先改里面的 WorkingDirectory / ExecStart 为实际路径
sudo systemctl daemon-reload && sudo systemctl enable --now scenario-studio
journalctl -u scenario-studio -n 100 --no-pager
```

## 备份与还原

**备份**（`⋯ → 导出全库备份`）产出 `scenario-backup-YYYYMMDD-HHMM.json`，包含：

- `library`：站点 / 项目 / 剧本目录、项目角色档案、角色关系
- `scripts`：每部剧本的完整正文（含已归档）
- `lore`：设定集（v2 起）
- **不含**：音频文件、历史版本（`data/backups`）、访问密钥

**还原 A：服务能启动**

`⋯ → 从备份还原…` → 选文件 → 勾选确认 → 覆盖并还原。服务会先把当前数据复制到 `data/pre-restore-<时间戳>/`，再整库覆盖，最后重建搜索索引。

**还原 B：服务起不来 / 端口不可用**

```bash
pm2 stop scenario-studio        # 或 systemctl stop scenario-studio
node scripts/restore.mjs /path/to/scenario-backup-xxxx.json
pm2 start scenario-studio
```

脚本做同样的三件事：先快照 `data/pre-restore-*`、写回 `library.json` 与剧本文件、删掉备份里不存在的剧本文件。旧版备份（v1）没有 `lore` 字段时不会动现有设定集。

还原后建议跑一遍：

```bash
curl -s http://127.0.0.1:5175/api/health
node scripts/smoke.mjs
```

## 定时异地备份（建议）

仓库里带 `deploy/backup.sh`：把 `data/` 打成 tar.gz，按天数保留，可选 rclone 同步到对象存储。

```bash
# 每天 04:10 备份，保留 14 天
crontab -e
10 4 * * * /www/wwwroot/scenario/deploy/backup.sh

# 变量（可写在 crontab 行首或系统环境）
SCENARIO_BACKUP_DIR=/www/backup/scenario
SCENARIO_BACKUP_KEEP_DAYS=14
SCENARIO_RCLONE_REMOTE=oss:milimoe-backup/scenario   # 可选
```

产物：`scenario-YYYYMMDD-HHMMSS.tar.gz` + `backup.log`（只留最近 2000 行）。失败时脚本返回非 0，方便宝塔计划任务告警。

## 留一份健康时间线（建议）

崩溃时手忙脚乱，事后又没有数据，是最难查的。仓库里带了一个每分钟记一次快照的脚本：

```bash
crontab -e
* * * * * /www/wwwroot/scenario/deploy/healthcheck.sh
```

它把 `rss / heap / uptime / maxEventLoopBlockMs` 记到 `data/health.log`（只留最近 5000 行）。下次再出现尖峰或 502，直接看这个文件就能分清：

- `uptime` 突然归零 → 进程被重启过
- `rssMB` 一路涨到几百 → 内存问题
- `maxEventLoopBlockMs` 变大 → 我们的同步代码卡住了
- 整段时间没有记录 → 机器本身或 nginx 出问题

## 重启过机器之后

`dmesg` 只保留**本次开机**的日志。如果崩完重启过机器，OOM 痕迹要看上一次启动：

```bash
journalctl --list-boots | tail -5
journalctl -k -b -1 | grep -i -E "out of memory|killed process|segfault" | tail
journalctl -b -1 --since "21:20" --until "21:45" | tail -100
```

另外确认服务是**开机自启**的（没 enable 的话，重启后就是 502）：

```bash
systemctl is-enabled scenario-studio     # 或 pm2 startup 是否执行过
```

## 服务没响应时的三步

```bash
ss -lntp | grep 5175                     # 1. 有没有在监听（没输出就是进程没了）
pm2 status   /   systemctl status scenario-studio   # 2. 守护进程状态与重启次数
pm2 logs scenario-studio --lines 100     # 3. 最近日志（崩溃栈 / OOM / 被 kill）
```

`/api/health` 完全没输出、`ps` 里也没有 `node server.js`，就是进程已经退出；此时先看第 3 步的日志末尾，再决定是修代码还是加内存。

## 自检

```bash
curl -s http://127.0.0.1:5175/api/health   # 不需要密钥；看 pid / uptime / memory
node mcp/server.mjs --check                # MCP 配置自检：地址、密钥、能否连上
```

`/api/health` 返回 `memory.rssMB` / `heapMB` / `uptime`。内存持续上涨通常不是正常波动，先怀疑进程被重复拉起。

## 服务器整机卡死时按这个顺序查

```bash
free -h                                    # 内存是否被吃光（available 接近 0）
df -h                                      # 磁盘是否满（宝塔日志/备份常见）
dmesg -T | grep -i -E "out of memory|killed process" | tail -20   # 是否触发 OOM killer
ps aux --sort=-%mem | head -10             # 谁在占内存
ps aux | grep -E "mcp/server.mjs|node server.js" | grep -v grep   # 进程是否重复
```

| 现象 | 常见原因 | 处理 |
| --- | --- | --- |
| `dmesg` 出现 `Killed process ... node` | 内存不足，被内核 OOM 杀掉 | 加 swap；确认 MCP 只有一个进程；`/api/health` 看 rss |
| `ps` 里出现多个 `mcp/server.mjs` | MCP 客户端每次调用都新起进程 / 断开后没回收 | 升级客户端或改成常驻；本版 MCP 在 stdin 关闭、stdout 断开时会主动退出 |
| 磁盘 100% | 访问日志没切割 | 用 `SCENARIO_LOG=quiet` 只记慢请求和错误，或在宝塔里给日志配切割 |
| 服务没死但页面转圈 | 请求被卡住 | MCP 调用现在有 30 秒超时；`/api/health` 的 `uptime` 突变说明进程被重启过 |

## CPU 被打满、nginx 跟着挂

单核 VPS 上，Node 一旦有同步重活或进程数暴增，nginx 抢不到 CPU 就会 502。本版加了三道闸：

| 环境变量 | 默认 | 作用 |
| --- | --- | --- |
| `SCENARIO_MAX_ACTIVE` | 6 | 同时处理的 API 请求上限，超出的排队 |
| `SCENARIO_WRITE_PER_MIN` | 60 | 每分钟写请求（POST/PUT/DELETE）上限，超出返回 `429 + Retry-After` |
| `SCENARIO_LOG` | `all` | 设为 `quiet` 只记录慢请求与错误 |

`/api/health` 的 `limits.maxEventLoopBlockMs` 是**事件循环被阻塞的最长时间**：

- 数字接近 0：说明 CPU 尖峰不是剧本服务的同步代码造成的，去看系统层面（进程数、宝塔任务、MySQL）
- 出现几百毫秒到几秒：说明有重活（大剧本、超大场景文本），服务会打一行 `事件循环阻塞 xxx ms` 的日志，配合访问日志里那条耗时很长的请求一起看

排查时先翻访问日志里 21:35 前后耗时最长的请求，再对照 `ps aux | grep mcp/server.mjs` 的进程数。

## 本版加固

- MCP：每次调用 30 秒超时；每次工具调用写一行 stderr（`tool xxx ok 123ms`），方便对时间线；stdin 关闭或 stdout 断开即退出，避免僵尸进程。
- 服务端：`/api/health` 带内存与运行时长；未捕获异常只记录不退出（一次请求不该把整个服务带走）；访问日志可用 `SCENARIO_LOG=quiet` 降噪。
