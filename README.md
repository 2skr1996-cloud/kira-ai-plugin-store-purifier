<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="icon-dark.svg">
  <img src="icon.svg" width="72" height="72" alt="">
</picture>

# 商店净化 Store&nbsp;Purifier

**过滤已装插件，常用插件按组整理。**

[![Release](https://img.shields.io/github/v/release/2skr1996-cloud/kira-ai-plugin-store-purifier?style=flat-square&label=release&color=4D6BFE)](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/latest)&nbsp;[![KiraAI](https://img.shields.io/badge/KiraAI-%E2%89%A5%203.0.0-8b5cf6?style=flat-square)](https://github.com/xxynet/KiraAI)<br>[![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)&nbsp;[![powered by dsh](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

**[下载 v3.1.0](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/download/v3.1.0/kira-ai-plugin-store-purifier-v3.1.0.zip)** · [本版更新](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/tag/v3.1.0) · [历史版本](CHANGELOG.md)

<picture>
  <source media="(max-width: 640px)" srcset="docs/overview-mobile.svg">
  <img src="docs/overview.svg" alt="功能示意：在插件商店确认隐藏，在不感兴趣页恢复，在插件页分组和排序" width="100%">
</picture>

</div>

## 从这里开始

打开 KiraAI 的 **附加功能**：

- **找新插件**　进入「插件商店」
- **找回插件**　进入「不感兴趣」
- **整理插件**　进入「插件」

> [!IMPORTANT]
> 从 3.0.2 升级，原名单保留。
>
> **恢复不会自动安装。** 先在商店找到目标插件，再点「安装」并确认版本。

## 安装与升级

适用于 [KiraAI](https://github.com/xxynet/KiraAI) **3.0.0** 及以上。

1. [下载 v3.1.0](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/download/v3.1.0/kira-ai-plugin-store-purifier-v3.1.0.zip)，解压到 `data/plugins/`。
2. 在「插件」页启用或重载商店净化。
3. 刷新管理页，必要时按 `Ctrl+F5`。

**升级前先备份**，再覆盖原目录。检查下方路径，避免嵌套两个同名文件夹。

<details>
<summary><b>如何检查安装路径？</b></summary>

在 KiraAI 目录下，文件层级应为：

```text
data/plugins/
└─ kira-ai-plugin-store-purifier/
   └─ manifest.json
```

</details>

## 整理已安装的插件

「分组管理」和「简化显示」在「安装插件」右侧。停用、待更新的插件也在这里。

- **分组**　「默认分组」只收纳内置插件。其他插件最初在「未分组」。
- **折叠**　点组名收起或展开。搜索时临时展开，清空搜索后恢复。
- **排序**　拖动卡片左上角的折角即可跨组移动。拖动组头手柄调整组序。
- **键盘**　按 `Tab` 选中卡片折角，再按回车或空格打开分组管理窗口。
- **简化**　收起长描述，保留版本、作者、开关和常用操作。悬停图标可看名称。

> [!TIP]
> **卸载插件前，请切回「完整显示」。**

## 隐藏、找回与评论

### 在「插件商店」隐藏

商店自动过滤已安装和已隐藏的插件。卸载后刷新，未手动隐藏的插件会重新出现。

- **隐藏**　「不感兴趣」→「确认隐藏」。卡片淡出，刷新后重新分页。
- **取消**　按 `Esc`、点别处或等 4 秒。

### 在「不感兴趣」找回

名单每页 12 项。恢复后若没找到目标，检查插件源、关键词和分类，再点「刷新」。

- **取消不感兴趣**　恢复后留在本页。
- **恢复并前往商店**　移出名单，转到官方商店。是否安装由你决定。
- **清空名单**　移除所有手动标记，不影响商店对已安装插件的过滤。

由 KiraAI 处理镜像、版本、下载和进度。

### 查看评论

完整卡片左下角、简化卡片右下角可进入官方评论。未连接 GitHub 时按提示操作。

内置插件、没有讨论区的插件，以及无法匹配当前商店条目的插件，不显示评论入口。

## 常见问题

<details>
<summary><b>为什么有些卡片不能隐藏？</b></summary>

- 同名时会核对仓库、作者、版本、标题和描述，必要时比对图标。
- 目标不唯一或卡片还没跟上新插件源时，不显示按钮，以免误操作。
- 两次点击之间刷新或换源，需重新确认。卡片换仓时，要等页面链接更新后再标记。
- 保存失败时原名单不变。恢复浏览器存储权限或腾出空间后再试。

</details>

<details>
<summary><b>分组和拖动会改变什么？</b></summary>

- 分组和排序只影响当前浏览器中的布局，不改变插件加载顺序或启停状态。
- 删除分组后，成员回到「未分组」，不会被卸载。删除前需再次确认。
- 按 `Esc`、切页、修改搜索或在无效区域松手，都会取消拖动。

</details>

<details>
<summary><b>名单与分组会同步吗？</b></summary>

- 名单与分组不跨设备同步。清除当前浏览器的站点数据会重置偏好。
- 保存前会重读名单，避免覆盖其他页的修改。切换显示模式会保留分组。
- 两个页面同时编辑分组时，若内容已变化，会载入最新记录并提示重试。

</details>

<details>
<summary><b>切换插件源后会怎样？</b></summary>

- 共用仓库的插件各自保留。能确认是同一插件的多语言旧记录只需恢复一次。
- 请求失败或当前源没有对应条目时，名单只显示之前保存的资料。
- 刷新或换源时，旧按钮暂不可用。无关条目变化不打断评论。
- 评论目标被移除、更换仓库或确认无效时，评论视图会关闭。

</details>

<details>
<summary><b>如何停用或卸载？</b></summary>

先停用，再按需卸载并刷新管理页。浏览器里的名单和分组会保留。

- 脚本优先由 KiraAI 托管在 `web/`。旧宿主使用 `data/dist` 根目录副本。
- 停用只清理能确认归属的自动入口，以及不再被引用的受管副本。
- 手工入口需自行移除。检测到多个入口会提示核查，不再补写。

</details>

<details>
<summary><b>兼容性与脚本入口</b></summary>

**宿主兼容**

- 最低版本按清单标注，并非所有版本都已实测。正常安装不必改网页。
- 插件依赖官方页面结构和文案。按钮不见时，先强制刷新，再检查是否启用。
- 已装清单、队列和评论只读。仅在分页前过滤同源商店列表的 POST 响应。
- 换源以本页最新请求为准。

**手工入口**

- 建议使用本站根路径，且只添加一次。根目录文件名应为 `store-purifier.js`。
- 大小写不同时，只有能确认指向同一文件，才按同一入口处理。
- 解析相对地址时，连续斜线间的空段也算一层。普通字符的等价编码可识别。
- 外部基址或网址不明时请核查。插件不猜测域名，也不删除未知副本。

**更新与保护**

- 定期检查脚本，前端更新后尝试补回。停用时解除挂钩，重载后再接管。
- 同步和清理会复核网页与脚本的归属，文件被替换时保留新文件。
- 即使等待停用被取消，同一事件循环中的新实例也会等已有清理结束。
- 只写入有效的 UTF-8 网页，按 HTML 结构核对入口唯一且可还原原文。
- 脚本字符串、模板内无 `src` 的 `application/json` 可含标记示例。
- 只修复归属明确的孤立标记，并提示保留旧备份。可疑残片保持原样并提示。

</details>

<details>
<summary><b>本地存储与维护命令</b></summary>

- 隐藏名单：`kira.pluginStore.notInterested.v1`
- 分组、顺序、折叠和显示模式：`kira.pluginStore.groups.v1`
- 布局占位只在当前标签页暂存。

仅供维护，在插件目录运行：

```bash
# 同步网页入口
python injector.py

# 移除自动入口和闲置的受管副本
python injector.py --remove

# 指定网页目录
python injector.py --dist <dir>
```

</details>

---

[MIT](LICENSE) © 2026 sijun · [反馈问题](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/issues) · [早期商店截图](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/blob/c738f23e70d766ba485089a35982dd2988e1f18d/docs/preview.png)

<sub>本项目代码与文档由 AI 生成，人类负责需求与验收。</sub>
