# agy-plugin-cortex

Cortex 是为 Antigravity 精简设计的工程开发流程插件：通过单点权威的常驻底线规则、自动防抖的会话需求快照 Hook 与 4 个自包含正交技能，守住**完整调用链查证、架构与可读性平衡、反不可达防御性编程、反通用流程堆叠 `if/else`、真实功能验收与长上下文需求不丢失**，同时保留 AI 自身的思考与编程自由度。

## 目录结构

```text
.
├── plugin.json                         # Antigravity 原生插件清单
├── hooks.json                          # 唯一轻量 Hook：PreInvocation(invocationNum === 0)
├── install-local.py                    # 本地仓库快速挂载/同步脚本（Python 3.12+）
├── README.md
├── LICENSE
├── assets/logo.svg
├── rules/AGENTS.md                     # 常驻核心工程底线（单点权威，英文，~7.5 KB / ~1.5K–1.7K tokens）
├── scripts/
│   └── context.mjs                     # 零依赖 Node.js ESM：需求快照加载与哈希防抖
└── skills/                             # 4 个自包含正交按需技能（共 ~15.8 KB）
    ├── design-and-plan/SKILL.md        # 多文件/行为改动：设计、方案、单次确认、执行与功能验收
    ├── systematic-debugging/SKILL.md   # 故障排查：先证根因再修，禁止用判空掩盖不变量破坏
    ├── requesting-code-review/SKILL.md # 只读审查：真实缺陷 / 开放问题 / 残留风险
    └── testing/SKILL.md                # 仅显式 /testing 触发：真实业务测试点与 TP-NNN 报告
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

在仓库根目录运行本地挂载脚本（需要 Python 3.12+；Windows 下以目录联接方式挂载 `skills/`、`rules/`、`scripts/`、`assets/` 并同步顶层文件，不修改 `config.json`；Antigravity 发现后默认即启用）：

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
| **常驻底线（单点权威）** | [rules/AGENTS.md](rules/AGENTS.md) | 约 7.5 KB（英文，~1.5K–1.7K tokens，占 20K 规则预算 ~8%），常驻生效：源码证据先于结论（含 `gopls` MCP/CLI）、架构与可读性边界、信任边界与单点不变量（含防误伤安全阀）、代码规范与 Diff 剪枝、严格单次确认门禁、三态诚实验收与需求快照规则。 |
| **自动记忆 Hook** | [hooks.json](hooks.json) + [scripts/context.mjs](scripts/context.mjs) | 仅在每回合首次模型调用（`PreInvocation` 且 `invocationNum === 0`）运行：直接读写 Antigravity 原生 `<Artifact Directory>/scratch/context.md`；无文件时返回 `{}` 且零盘写；新建/变更时注入正文；未变更时退化为 1 行路径锚点，随会话生命周期自动管理。 |
| **按需工作流** | [skills/](skills/) | 4 个完全自包含的按需技能（共约 15.8 KB，无跨目录 `references/` 依赖；`/testing` 声明 `disable-model-invocation: true` 严格防误触），仅在对应任务触发时加载。 |

### 2. 统一决策顺序

**业务与契约 → 职责和生命周期 → 最小充分设计 → 对应场景验证**

- **架构与可读性边界**：宏观按职责与变化原因分层（存在 2+ 变体、多方复用或明确扩展需求时抽离窄扩展点，保留契约一致性与匹配模式复用）；微观以调用侧可读性一票否决，不为假想未来或单测注入臆测抽象/`Option`/`reflect`，新增抽象须真实接入主链路并清理被取代的旧逻辑/冗余日志。
- **反通用流程堆叠 `if/else`**：生命周期、有效范围或状态归属变化时，先审视原抽象是否仍成立，将场景专属规则归回实际所有者；允许实际所有者内部合理分支，完成需求所必需的职责调整属于需求范围。
- **反不可达防御性编程**：可见性 ≠ 信任边界，在不可信外部边界与显式外部契约做严格校验，允许在共享包/模块构造与装配边界做一次性 fail-fast 校验以建立不变量；进入下游内部调用链后直接信任已建立的不变量，同时以安全阀保护未查证链路、可选回调/字段、运行期查找未命中与可重置状态。
- **单测与三态诚实验收**：单测按「真实业务场景/不可信外部边界 → 输入与状态来源 → 独立预期 → 匹配已有测试 → 精确执行范围」选择，多模块/核心机制改动须覆盖核心串联主链路，排除内部 `nil` 违约、不可达/同义入参穷举及标准库/第三方库自身行为测试；交付验收落盘 `<Artifact Directory>/scratch/acceptance.md`，状态明确区分 `验收通过`、`验收通过（含环境受限项）` 与 `验收未完成`。

---

## 插件验证流程

新建或修改本插件的清单、规则、技能、Hook 或脚本后，按以下全链路流程执行验证：

```text
确定变更范围与验收标准
  → 清单、Frontmatter、链接、换行符与格式检查
  → 独立只读子会话审查 + 主会话复核
  → 隔离目录 Hook/安装脚本组件测试
  → 本地安装/同步核对 → 宿主实时发现核对（GetAllPlugins / agy plugin list）
  → 新会话端到端实跑（纯问答零噪音 + 工程任务实跑 + context.md 注入与防抖）
  → 汇总全部结果与缺口
  → 清理临时测试产物并核对基线
```

### 完整验证要求与环境恢复

- 独立子会话审查、主会话复核、本地安装核对、新会话实跑和过程清理均是必需阶段；若某项工具缺失（例如本机未装 `agy` CLI），应明确记录缺口，不笼统宣称全绿。
- 验证前记录 `~/.gemini/config/plugins/`、`~/.gemini/antigravity/plugin_data/` 及 `GetAllPlugins` 原始状态；**禁止手工修改 `~/.gemini/config/config.json`**。
- **保护已有正式安装**：若 `~/.gemini/config/plugins/cortex` 已是正式安装目录，仅做同步与核对，**切勿覆盖破坏或清理删除正式安装目录**；若为本次临时创建的安装目录与临时验证会话（`DeleteConversation`），结束后必须精确删除并核对恢复基线。

### 1. 静态与结构校验

```bash
git status --short -- .
git diff --check -- .
git diff --cached --check -- .
# 如已安装 agy CLI：
agy plugin validate --strict .
```

检查项：
- `plugin.json` 仅包含 Antigravity 官方支持的顶层字段（无静默丢弃字段）、`logo` 存在、`repository` 为有效 `https://` 字符串。
- `rules/AGENTS.md` 无异常 frontmatter、体积远低于 24 KB 单文件上限。
- 全部 4 个 `skills/<name>/SKILL.md` 的 `name` 与目录名一致、`description` 清晰、技能自包含无损坏相对链接、无旧宿主/旧路径残留。
- `hooks.json` 位于根目录、采用原生命名 Hook 组格式、`scripts/context.mjs` 为 `LF` 换行符。

### 2. 独立只读子会话审查与主会话复核

派发只读子代理（不传预设结论、禁止改文件），围绕四项维度独立审计：
1. 官方与社区规范符合度；
2. 上下文冲突与 Token 开销；
3. 跨文件语义一致性；
4. 合理性、过度设计与思考自由度。

主会话逐条复核引用源码与行号，修复所有已确认缺陷。

### 3. 组件测试（隔离目录）

- 在独立临时 `artifactDirectoryPath` 中测试 `scripts/context.mjs`：
  - 无 `scratch/context.md` 返回 `{}` 且不写状态文件（普通问答零噪音）；
  - `invocationNum !== 0` 防抖返回 `{}`；
  - 新建/变更 `context.md` 正确注入 JSON 字符串正文；
  - 未变更 `present` 退化为 1 行锚点、未变更 `oversized` 退化为 1 行精简锚点、未变更 `empty`/`error` 防抖返回 `{}`；
  - 超 32 KiB 触发精简提示、符号链接/联接重定向被拒绝、符号链接插件目录下 `isDirectEntry()` 正常执行、非法或缺失 `artifactDirectoryPath` fail-open 返回 `{}`。
- 在独立临时 `--gemini-config-root` 中测试 `install-local.py`：首次安装、重跑同步刷新顶层文件、子目录冲突原子拒绝、空 `GEMINI_CONFIG_ROOT` 回退及不创建/修改 `config.json`。

### 4. 本地安装与新会话实跑

1. 确认 `~/.gemini/config/plugins/cortex` 已安装或同步最新内容，调用 `GetAllPlugins`（或 `agy plugin list --json`）确认发现 4 个技能、`rules/AGENTS.md` 与 `hooks: true`。
2. 启动独立新会话实测：
   - **纯问答**：验证 `PreInvocation` 返回 `{}`（零注入噪音）、不创建 `scratch/context.md`；
   - **工程任务 + 已有 `scratch/context.md`**：验证 `PreInvocation` 正确注入保存的需求，后续无变更回合仅注入 1 行路径锚点，且工程回答遵守常驻规则。
3. 清理本次新建的临时验证会话及临时测试目录（保留已有正式安装），核对基线恢复。

### 参考规范

- [Antigravity Plugins Guide](https://antigravity.google/docs/plugins)
- [Antigravity Build Plugins & Manifest Schema](https://antigravity.google/docs/build-plugins)
- [Antigravity Lifecycle Hooks](https://antigravity.google/docs/hooks)
- [Antigravity Rules & Context Budget](https://antigravity.google/docs/rules)
- [Agent Skills Specification](https://agentskills.io/specification)
