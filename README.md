# agy-plugin-cortex

Cortex 是为 Antigravity 深度精简设计的工程开发流程插件：通过极低上下文开销的常驻底线规则、自动防抖的长上下文需求快照 Hook 与 4 个正交按需技能，守住**反过度设计、反不可达防御性编程、反通用流程堆叠 `if/else`、代码规范、真实功能验收与长上下文需求不丢失**，同时保留 AI 自身的思考与编程自由度。

## 目录结构

```text
.
├── plugin.json                      # Antigravity 原生插件清单
├── hooks.json                       # 唯一轻量 Hook：PreInvocation(invocationNum === 0)
├── install-local.py                 # 本机开发/本地仓库快速安装脚本（Windows 使用目录联接）
├── README.md
├── LICENSE
├── assets/logo.svg
├── rules/AGENTS.md                  # 常驻核心工程底线（~5 KB / ~1.2K–1.5K tokens）
├── references/
│   └── architecture-design.md       # 精炼架构原则与反模式参考（按需读取）
├── scripts/
│   └── context.mjs                  # 零依赖 Node.js ESM：需求快照加载与哈希防抖
└── skills/                          # 4 个正交按需技能
    ├── design-and-plan/SKILL.md     # 多文件/行为改动：设计、方案、单次确认、执行与功能验收
    ├── systematic-debugging/SKILL.md# 故障排查：先证根因再修，禁止用判空掩盖不变量破坏
    ├── requesting-code-review/SKILL.md # 只读审查：真实缺陷 / 开放问题 / 残留风险
    └── testing/SKILL.md             # 仅显式 /testing 触发：真实业务测试点与 TP-NNN 报告
```

## 安装

需要 Node.js 18+（供 `scripts/context.mjs` 运行）。

### 通过 GitHub 链接直接安装（推荐，需要 `agy` CLI）

```bash
agy plugin install https://github.com/charlesbases/agy-plugin-cortex
```

### 从本地目录校验与安装

```bash
agy plugin validate --strict .
agy plugin install .
agy plugin list
```

### 本地仓库快速安装（适用于未安装 `agy` CLI 的 Antigravity App / IDE）

在仓库根目录运行本地安装脚本（Windows 下会以目录联接方式挂载 `skills/`、`rules/`、`references/`、`scripts/` 等目录并启用插件）：

```bash
python install-local.py
```

或手动将本仓库克隆到全局 / 工作区插件目录：

- **全局生效**：`~/.gemini/config/plugins/cortex`
- **当前工作区生效**：`<workspace>/.agents/plugins/cortex`

```bash
git clone --depth 1 https://github.com/charlesbases/agy-plugin-cortex.git ~/.gemini/config/plugins/cortex
```

> 安装或更新后，新开 Antigravity 会话即可生效；若 Antigravity App 界面未及时刷新，刷新或重启应用即可显示。

## 设计理念与核心机制

### 1. 三层极简分层（避免约束过多限制思考）

| 层级 | 组件 | 作用 |
| --- | --- | --- |
| **常驻底线** | [rules/AGENTS.md](rules/AGENTS.md) | 约 5 KB（~1.2K–1.5K tokens，占 20K 规则预算 ~7%），常驻生效：源码证据先于结论、统一决策顺序、代码规范与写后自查（默认中文注释 + 英文日志、Go 工具按需适用，均以用户/仓库约定优先）、严格单次确认门禁、诚实验收与需求快照规则。不强制播报技能名、不微管理小改动。 |
| **自动记忆 Hook** | [hooks.json](hooks.json) + [scripts/context.mjs](scripts/context.mjs) | 仅在每回合首次模型调用（`PreInvocation` 且 `invocationNum === 0`）运行：普通问答无 `context.md` 时返回 `{}` 且不写状态文件（零噪音、零盘写）；新建/变更时注入 `$HOME/.sessions/<session_id>/context.md`；未变时仅输出 1 行路径锚点，避免长对话轨迹膨胀并支持压缩后恢复。 |
| **按需工作流** | [skills/](skills/) + [references/architecture-design.md](references/architecture-design.md) | 仅在对应任务触发时按需加载（`/testing` 声明 `disable-model-invocation: true` 严格防误触），全部按需文档共约 18.6 KB（~4.6K–5.3K tokens），单次复杂任务总加载约 4.1K–4.9K tokens（较原 160 KB 精简约 85%）。 |

### 2. 统一决策顺序

**业务与契约 → 职责和生命周期 → 最小充分设计 → 对应场景验证**

- **反过度设计**：仅在有真实职责或确认变化点时引入抽象；不因存在多种场景自动引入策略接口，保留实际所有者内部的合理条件分支。
- **反通用流程堆叠 `if/else`**：生命周期、有效范围或状态归属变化时，先审视原有抽象是否仍成立，将场景专属规则归回实际所有者；完成需求所必需的职责调整属于需求范围。
- **反不可达防御性编程**：在真实外部边界做校验；不为初始化和调用链已排除的状态写判空/兜底，也不为迎合省略初始化的测试夹具给生产代码补防御。
- **单测与功能验收**：单测按「需求场景/适用契约 → 输入与状态来源 → 独立预期 → 匹配已有测试 → 精确执行范围」选择（允许构造真实可达的前置夹具，不穷举方法参数值域）；正式实施交付落盘 `$HOME/.sessions/<session_id>/acceptance.md` 并在回复附可点击状态链接与关键结论。

---

## 插件验证流程

新建或修改本插件的清单、规则、技能、Hook 或脚本后，按以下全链路流程执行验证：

```text
确定变更范围与验收标准
  → 清单 Schema、Frontmatter、链接、换行符与格式检查
  → 独立只读子会话审查 + 主会话复核
  → 隔离目录 Hook/脚本组件测试
  → 临时本地安装 → 宿主实时发现核对（GetAllPlugins / agy plugin list）
  → 新会话端到端实跑（纯问答零噪音 + 工程任务实跑 + context.md 注入与防抖）
  → 汇总全部结果与缺口
  → 精确清理临时安装与测试产物，并核对恢复基线
```

### 完整验证要求与环境恢复

- 独立子会话审查、主会话复核、本地安装与资源核对、新会话实跑和过程清理均是必需阶段；若某项工具缺失（例如本机未装 `agy` CLI），应明确记录缺口，不笼统宣称通过。
- 本地验证前记录 `~/.gemini/config/plugins/`、`~/.gemini/antigravity/plugin_data/` 及 `GetAllPlugins` 原始状态；**禁止手工修改 `~/.gemini/config/config.json`**。
- 无论通过、失败或中断，结束后精确删除临时安装的插件目录、本次新建的验证会话（`DeleteConversation`）及其产生的 `$HOME/.sessions/<test_conv_id>` 和临时状态文件，并重查 `GetAllPlugins` 与磁盘目录确认完全恢复。

### 1. 静态与结构校验

```bash
git status --short -- .
git diff --check -- .
git diff --cached --check -- .
# 如已安装 agy CLI：
agy plugin validate --strict .
```

检查项：
- `plugin.json` 字段符合 `https://antigravity.google/schemas/v1/plugin.json`、`logo` 存在、`repository` 为字符串。
- `rules/AGENTS.md` 无异常 frontmatter、体积远低于 24 KB 单文件上限。
- 全部 4 个 `skills/<name>/SKILL.md` 的 `name` 与目录名一致、`description` 清晰、全部相对链接可达、无旧宿主残留。
- `hooks.json` 位于根目录、采用原生命名 Hook 组格式、`scripts/context.mjs` 为 `LF` 换行符。

### 2. 独立只读子会话审查与主会话复核

派发只读子代理（不传预设结论、禁止改文件），围绕四项维度独立审计：
1. 官方与社区规范符合度；
2. 上下文冲突与 Token 开销；
3. 跨文件语义一致性；
4. 合理性、过度设计与思考自由度。

主会话逐条复核引用源码与行号，修复所有已确认缺陷。

### 3. 组件测试（隔离目录）

在独立 `HOME`、独立 `artifactDirectoryPath` 中测试 `scripts/context.mjs`：
- 无 `context.md` 返回 `{}`（普通问答零噪音）；
- `invocationNum !== 0` 防抖返回 `{}`；
- 新建/变更 `context.md` 正确注入 JSON 字符串正文；
- 未变更 `context.md` 仅注入 1 行路径锚点；
- 超 32 KiB 触发精简提示、符号链接重定向被拒绝、Windows MSYS `HOME=/c/...` 正确回退、符号链接插件目录（如 `~/.gemini -> D:\Gemini`）下 `isDirectEntry()` 正常执行、非法输入 fail-open 返回 `{}`。

### 4. 临时本地安装与新会话实跑

1. 临时复制插件文件至 `~/.gemini/config/plugins/cortex`（或 `agy plugin install .`），调用 `GetAllPlugins`（或 `agy plugin list --json`）确认发现 4 个技能、`rules/AGENTS.md` 与 `hooks: true`。
2. 启动独立新会话实测：
   - **纯问答**：验证 `PreInvocation` 返回 `{}`（零注入噪音）、不创建 `context.md`；
   - **工程任务 + 已有 `context.md`**：验证 `PreInvocation` 正确注入保存的需求，后续无变更回合仅注入 1 行路径锚点，且工程回答遵守常驻规则。
3. 执行清理（删除临时会话、临时安装目录、临时测试 `.sessions/<test_id>` 及 scratch 状态），重新核对 `GetAllPlugins` 与磁盘目录恢复到验证前基线。

### 参考规范

- [Antigravity Plugins Guide](https://antigravity.google/docs/plugins)
- [Antigravity Build Plugins & Manifest Schema](https://antigravity.google/docs/build-plugins)
- [Antigravity Lifecycle Hooks](https://antigravity.google/docs/hooks)
- [Antigravity Rules & Context Budget](https://antigravity.google/docs/rules)
- [Agent Skills Specification](https://agentskills.io/specification)
