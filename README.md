# agy-plugin-cortex

Cortex 是面向编码代理的 Antigravity 工程开发流程插件，覆盖需求澄清、源码链路追踪、架构约束、完整方案与一次确认、直接/子代理实施、生成代码规范、根因调试、代码审查、显式 `/testing` 测试点工作流与完成前验收。

## 目录结构

```text
.
├── plugin.json        # Antigravity 原生插件清单
├── hooks.json         # Antigravity 生命周期 Hook（上下文加载 & 证据门禁）
├── README.md
├── LICENSE
├── assets/logo.svg
├── rules/AGENTS.md    # 插件启用时自动生效的常驻规则
├── references/        # 统一架构设计约束（architecture-design.md）
├── scripts/           # 零依赖 Node.js Hook/CLI 脚本（context.mjs, evidence.mjs）
└── skills/            # 11 个工程技能
```

## 安装

需要 Node.js 18+（供生命周期 Hook 与证据 CLI 运行）。

### 通过 GitHub 链接直接安装（推荐，需要 `agy` CLI）

```bash
agy plugin install https://github.com/charlesbases/agy-plugin-cortex
```

### 从本地目录校验与安装

```bash
# 校验清单与组件结构
agy plugin validate --strict .

# 安装本地插件目录
agy plugin install .

# 查看已安装插件
agy plugin list
```

### 手动安装（适用于未安装 `agy` CLI 的 Antigravity App / IDE）

将本仓库克隆到全局或工作区插件目录：

- **全局生效**：`~/.gemini/config/plugins/cortex`
- **当前工作区生效**：`<workspace>/.agents/plugins/cortex`

```bash
git clone --depth 1 https://github.com/charlesbases/agy-plugin-cortex.git ~/.gemini/config/plugins/cortex
```

> 安装或更新后，新开 Antigravity 会话即可加载最新技能与 Hook；若 Antigravity App 界面未及时刷新，刷新或重启应用即可显示。

## 流程与核心约束

```text
需求 → using-cortex（路由与确认门禁）
     → code-tracing / systematic-debugging（按需）
     → brainstorming（需求分析、裁剪与设计）
     → writing-plans（完整方案与一次确认）
     → executing-plans 或 subagent-driven-development
     → testing（仅显式 /testing） / requesting-code-review
     → verification-before-completion
```

### 统一决策顺序

**业务与契约 → 职责和生命周期 → 最小充分改动 → 对应场景验证**

- **最小改动前置条件**：最小改动是在满足业务、契约和职责约束之后取最小；生命周期、有效范围或状态归属变化时，先检查原有抽象是否仍适用，再决定修改位置。
- **防御判断与通用流程约束**：新增防御判断与早退必须有实际可达输入来源或适用外部契约，不针对初始化和调用链已排除的状态补防御，也不因测试夹具省略初始化而反过来给生产代码补防御；通用流程中的类型/场景分支区分编排职责与具体业务职责，后者归回实际所有者（保留合理条件分支，不因多场景自动引入策略接口）。
- **测试收敛**：单测按「需求场景/适用契约 → 输入与状态来源 → 独立预期 → 匹配已有测试 → 精确执行范围」选择；`/testing` 从真实业务行为和适用外部契约生成测试点，“尽可能详细”不解释为枚举方法全部参数值域；允许构造真实可达的前置数据与夹具。

## 内置组件

| 组件 | 路径 | 说明 |
| --- | --- | --- |
| 技能（11 个） | [skills/](skills/) | `using-cortex`, `brainstorming`, `code-tracing`, `writing-plans`, `executing-plans`, `subagent-driven-development`, `code-standards`, `systematic-debugging`, `requesting-code-review`, `testing`, `verification-before-completion` |
| 常驻规则 | [rules/AGENTS.md](rules/AGENTS.md) | 插件启用时自动生效的 Cortex 流程、决策顺序与会话上下文规则 |
| 架构规范 | [references/architecture-design.md](references/architecture-design.md) | 六大设计原则 + 八大 Unix 原则 + 抽象/分支/防御校验补充规则 |
| 生命周期 Hook | [hooks.json](hooks.json) | `SessionStart` / `PreInvocation`（回合首调加载 `$HOME/.sessions/<session_id>/context.md` 并生成 `turn_id`）、`PreToolUse`（文件写前证据与清单门禁）、`Stop`（交付证据与 `acceptance.md` 链接校验） |
| 零依赖脚本 | [scripts/](scripts/) | 纯 Node.js ESM（`context.mjs`, `evidence.mjs`），在 Windows / macOS / Linux 上统一通过 `node` 运行 |

---

## 插件验证流程

本节为本插件（及同类 Antigravity 原生插件）的完整验证指南，适用于新建插件或修改清单、规则、技能、Hook 与脚本后的全链路回归。

```text
定义能力与验收标准
  → 确定插件格式与实际组件
  → 结构、Schema、路径与依赖校验
  → 独立只读子会话审查 + 主会话复核
  → 按组件进行功能验证（隔离目录）
  → 临时本地安装 → 宿主实时发现与资源核对（GetAllPlugins / agy plugin list）
  → 新会话使用安装版进行端到端行为验证（含 Hook 实跑）
  → 汇总全部结果、缺口与必要证据摘要
  → 清理全部过程产物与临时安装，并核对恢复状态
```

### 完整验证的验收条件

- 新建或修改插件后请求“验证插件”，默认执行完整流程；不能自行缩小为静态源码检查或单次脚本烟测，也不能跨会话省略阶段。
- 独立子会话审查、主会话复核、所选环境安装与宿主资源核对、新会话中的安装版行为验证均是必需阶段；未声明的组件可记为“不适用”，但必需阶段不能记为不适用。
- 若 CLI 工具、子会话、本地安装权限或外部依赖不可用，应明确记录阻塞和缺口并报告“完整验证未完成”，不能改称另一种范围通过。

### 验证环境与恢复

- **隔离测试**：组件级脚本/Hook 单测在独立临时目录（独立 `HOME`、`PLUGIN_DATA`、临时工作区）执行，不污染日常 `~/.gemini/config` 与 `$HOME/.sessions`。
- **可恢复本地安装验证**：
  - 安装前先记录 `~/.gemini/config/plugins/`、`~/.gemini/config/plugin-data/` 及 `GetAllPlugins` 原始状态。
  - 临时安装仅复制插件目录到 `~/.gemini/config/plugins/<name>`（或通过 `agy plugin install .`），**禁止手工改写 `~/.gemini/config/config.json`**。
  - 验证结束后（无论通过、失败或中断），精确删除本次临时安装的插件目录、本次新建的测试会话（`DeleteConversation`）及对应 `$HOME/.sessions/<test_conv_id>` 与临时证据数据，保留既有用户配置、会话及无关改动。
  - 清理后重新查询 `GetAllPlugins` 并核对磁盘目录，确认与验证前基线一致；恢复失败或残留不能被功能通过掩盖。

### 1. 定义验证范围与检查变更

明确目标宿主（Antigravity App / CLI / IDE）、运行环境（Node.js 18+）及本次变更范围：

```bash
git status --short -- .
git diff --stat -- .
git diff --cached --stat -- .
git diff --check -- .
git diff --cached --check -- .
```

### 2. 格式、Schema 与结构校验

- **清单（`plugin.json`）**：校验 JSON 语法及 `https://antigravity.google/schemas/v1/plugin.json` 允许字段（`additionalProperties: false`），确认 `name` 为小写 `kebab-case`、`logo` 相对路径存在、`suggestedPrompts` 不超过 3 条且非空、`repository` 为字符串。
- **规则（`rules/AGENTS.md`）**：确认无异常前置元数据、体积不超过 Antigravity 单文件上限（24 KB）且与技能无矛盾。
- **技能（`skills/<name>/SKILL.md`）**：逐个校验 YAML Frontmatter 存在、非空 `description`、且 `name` 与父目录名严格一致；校验全部 Markdown 相对链接可达；确认无其他宿主遗留语法或失效文件。
- **Hook（`hooks.json`）**：确认位于插件根目录；顶层为命名 Hook 组；`SessionStart` / `PreInvocation` / `PostInvocation` / `Stop` 为扁平处理器数组；`PreToolUse` / `PostToolUse` 使用 `matcher` + `hooks` 分组；命令路径相对插件根目录且脚本存在、换行符为 `LF`。
- **官方 CLI 校验**（已安装 `agy` CLI 时必跑；未安装时记为缺口）：

```bash
agy plugin validate --strict .
```

### 3. 独立只读子会话审查与主会话复核

启动新的只读子代理（不传递主会话预设结论，禁止修改文件），独立审计以下维度：

1. **官方与社区规范符合度**：`plugin.json`、`hooks.json`、`rules/AGENTS.md`、`skills/*/SKILL.md`、`scripts/*.mjs` 是否符合 Antigravity 官方规范与 Agent Skills 最佳实践（渐进披露、职责边界、跨平台性、失败安全）。
2. **上下文冲突**：常驻规则 `rules/AGENTS.md`、Hook 注入内容（`SessionStart` / `PreInvocation`）、各技能指令与宿主内置能力之间是否存在覆盖、重复注入或触发冲突。
3. **前后语义一致性**：跨技能交接（路由 → 追踪 → 设计 → 规划 → 实施/SDD → 调试 → 审查 → `/testing` → 验收）、审批门禁、R1 决策顺序与测试约束、以及脚本行为与文档声明是否存在前后矛盾或循环依赖。

主会话须逐条核对子代理引用的文件、行号与路径，确认真实缺陷并修复，不能仅凭一句“通过”或未经复核的指责下结论。

### 4. 按组件执行功能验证

| 组件 | 验证内容 |
| --- | --- |
| `skills/` | 全部 11 个技能 Frontmatter、相对链接、渐进披露与无冲突触发描述 |
| `rules/AGENTS.md` | 体积与预算占用、是否与技能/用户全局规则冲突 |
| `hooks.json` + `scripts/context.mjs` | `SessionStart` 缺失/正常/超 32 KiB 场景、`PreInvocation` 仅在 `invocationNum === 0` 注入并生成 `turn_id`、`invocationNum > 0` 防抖返回 `{}`、严格 protojson 输出 |
| `hooks.json` + `scripts/evidence.mjs` | `SessionStart` 命令前缀与 `hook_seen`、`PreInvocation` 更新 `current_turn`、`read`/`check`/`begin`/`completion` 状态机、`PreToolUse` 写前拦截与 `context.md`/`plan_file` 豁免、`Stop` 读取 `transcriptPath` 校验 `acceptance.md` 链接可见性、二次失败退出不死循环、`USER_CANCELED` 不阻断 |
| `assets/logo.svg` | 1:1 比例、明暗主题可读性及相对路径可加载 |

### 5. 临时本地安装与宿主资源核对

在记录基线状态后，临时将插件安装到 `~/.gemini/config/plugins/cortex`（或使用 `agy plugin install .`），然后核对宿主实时发现结果：

- 已安装 `agy` CLI 时：运行 `agy plugin list --json`，核对 `name`、`enabled`、`version`、`path`、`skills`、`rules`、`hooks`。
- 在 Antigravity App 中：调用本地 Language Server 的 `GetAllPlugins` RPC（投影必要字段，避免原始响应内联全部 `SKILL.md` 溢出上下文），核对发现的 `cortex` 插件包含全部 11 个技能、`rules/AGENTS.md`、`hooks: true` 且 `disabled: false`，并确认安装目录文件与源码一致。

### 6. 新会话端到端行为验证

使用已安装版本启动独立新会话（如通过 `ConversationService/CreateConversation` 或 `agy` 新会话，使用独立标签便于识别与清理），执行代表性场景并检查实际会话记录（`transcript.jsonl`）与状态产物：

- **安装版发现与 Hook 实跑**：核对新会话 `transcript.jsonl` 出现 `SessionStart` 与 `PreInvocation` 注入的系统消息，且证据存储中记录 `hook_seen: true`。
- **正常技能路由与不误触发**：验证工程类请求遵循 Cortex 路由与规则，非工程/无关纯问答不强行触发完整实施流程或误拦截。
- **规则与上下文协同**：确认 `rules/AGENTS.md` 与 `context.mjs` 注入无冲突、不重复刷屏。

### 7. 汇总结果与过程产物清理

- 按「通过 / 失败 / 未执行（含原因）/ 证据不足」逐项记录：结构校验、独立审查与复核、组件测试、本地安装核对、新会话实跑和清理结果。
- 精确清理：删除本次新建的临时验证会话（`DeleteConversation`）、临时安装目录 `~/.gemini/config/plugins/cortex`、临时验证产生的 `$HOME/.sessions/<test_conv_id>`、临时证据库及临时工作目录。
- 清理后重新查询 `GetAllPlugins` 并检查目标目录，确认恢复到验证前基线、无任何残留。

### 参考规范

- [Antigravity Plugins Guide](https://antigravity.google/docs/plugins)
- [Antigravity Build Plugins & Manifest Schema](https://antigravity.google/docs/build-plugins)
- [Antigravity Lifecycle Hooks](https://antigravity.google/docs/hooks)
- [Antigravity Rules & Context Budget](https://antigravity.google/docs/rules)
- [Agent Skills Specification](https://agentskills.io/specification)
