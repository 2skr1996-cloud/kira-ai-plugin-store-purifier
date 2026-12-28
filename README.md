<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="icon-dark.svg">
  <img src="icon.svg" width="72" height="72" alt="">
</picture>

# 商店净化 · Store Purifier

**商店只看还没安装的插件，常用插件按自己的习惯排。**

[![Release](https://img.shields.io/github/v/release/2skr1996-cloud/kira-ai-plugin-store-purifier?style=flat-square&label=release&color=4D6BFE)](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/latest)
[![KiraAI](https://img.shields.io/badge/KiraAI-%E2%89%A5%203.0.0-8b5cf6?style=flat-square)](https://github.com/xxynet/KiraAI)
[![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)
[![powered by dsh](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

**[下载 v3.1.0 安装包](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/download/v3.1.0/kira-ai-plugin-store-purifier-v3.1.0.zip)**　·　[本版更新](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/tag/v3.1.0)　·　[历史版本](CHANGELOG.md)

<img src="docs/overview.svg" alt="功能示意：在插件商店确认隐藏，在不感兴趣页恢复，在插件页分组和排序" width="100%">

</div>

## 从这里开始

打开 KiraAI 的 **附加功能**，按你想做的事选页面。

| 想做什么 | 去哪里 | 怎么做 |
| :--- | :--- | :--- |
| 找新插件 | **插件商店** | 自动过滤已安装和已隐藏项。碰到暂时用不上的插件，点「不感兴趣」→「确认隐藏」。 |
| 找回隐藏的插件 | **不感兴趣** | 每页 12 项。点「取消不感兴趣」留在名单页，或点「恢复并前往商店」继续查找。 |
| 管理已装插件 | **插件** | 在「安装插件」右侧打开「分组管理」或「简化显示」。停用、有更新的插件也在这里。 |

> [!IMPORTANT]
> **从 3.0.2 升级：恢复不会自动安装。** 旧名单仍保留在原浏览器。点「恢复并前往商店」后，在官方商店找到目标再点「安装」。镜像、版本确认、下载和进度都由 KiraAI 处理。

## 安装与升级

插件声明的最低版本为 [KiraAI](https://github.com/xxynet/KiraAI) **3.0.0**，并非每个版本都经过实测。正常安装无需手动修改网页。

1. 下载 [商店净化 v3.1.0](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/releases/download/v3.1.0/kira-ai-plugin-store-purifier-v3.1.0.zip)，解压到 KiraAI 的 `data/plugins/`。
2. 检查目录：`data/plugins/kira-ai-plugin-store-purifier/manifest.json`。升级时先备份旧目录，更新同一目录，不要嵌套两层。
3. 在「附加功能 → 插件」中启用或重载「商店净化」，刷新已打开的管理页。仍是旧界面时按 `Ctrl + F5`。

## 按自己的习惯整理插件

**分组与折叠**　系统内置插件在「默认分组」，其他插件起初在「未分组」。点组名折叠或展开。搜索时会临时展开匹配项，清空搜索即可回到原来的折叠状态。

**拖动与键盘**　按住卡片左上角的折角拖动，可跨组排序；拖动组头的手柄调整组序。按 `Esc`、在无效位置松手、切换页面或修改搜索都会取消拖动。也可以用 `Tab` 选中折角，按回车或空格打开管理窗口。

**简化显示**　收起长描述，保留名称、版本、作者、开关和常用操作。窄卡片会把部分按钮换成图标，悬停可看名称。需要卸载时，先切回「完整显示」。

> [!TIP]
> 删除自定义组需要再次确认，成员会回到「未分组」。分组和排序只改变页面布局，不会卸载插件，也不改变加载顺序或启停状态。

## 隐藏、找回与评论

- **误点了？** 第一次点击只是待确认。静候 4 秒、按 `Esc` 或点别处都会取消。确认后卡片淡出，刷新时商店会重新分页。
- **想恢复全部？** 在「不感兴趣」页使用「清空名单」。它只清除手动标记，不会把已经安装的插件重新放回商店。
- **恢复后没找到？** 检查当前插件源、关键词和分类筛选，再点「刷新」。插件源没有返回该项时，名单里只能看到保存的资料。
- **想看评价？** 在完整卡片左下角或简化卡片右下角点「评论」，进入 KiraAI 官方评论界面。未连接 GitHub 时按官方提示操作。内置插件、没有讨论区或无法确认对应关系的条目不会提供额外入口。

## 常见问题

<details>
<summary><b>为什么有些卡片没有隐藏按钮？</b></summary>

同名不一定是同一个插件。商店净化会核对仓库、作者、版本、标题和描述，必要时还会比对图标。若目标不唯一，或卡片还没跟上新的插件源，就不显示隐藏按钮，以免把另一个插件收入名单。

**确认隐藏**：两次点击之间刷新或换源会取消旧确认，需在新清单上重新确认。卡片换仓时，页面链接也更新后才能重新标记。保存失败时原名单不变，恢复浏览器存储权限或空间后可重试。

</details>

<details>
<summary><b>换浏览器、切换插件源或同时开两个页面，会怎样？</b></summary>

- 名单和分组偏好保存在当前浏览器的本站数据里，不跨设备同步。清除站点数据会重置这些偏好。
- 切换来源不会因两个插件共用仓库就把它们合并。能确定属于同一插件的旧版多语言记录会合并，恢复一次即可。保存前会重新读取名单，避免覆盖另一页刚做的修改。
- 在另一页切换显示模式会保留已保存的分组；两个页面同时编辑分组时，若内容已变化，会载入新值并提示重试。
- 刷新或切换来源时，不从旧按钮打开新的评论。已打开的评论在无关项变化时保留；目标移除、换仓或确认无效时关闭。

</details>

<details>
<summary><b>如何停用、卸载或处理手工添加的脚本？</b></summary>

正常停用会撤去自动入口，不清除浏览器里的名单和分组。先停用，再按需卸载并刷新已打开的管理页面。手工添加的入口需要自行移除。

- 优先使用官方托管的 `web/` 静态目录；旧宿主回退使用 `data/dist` 根目录副本。停用只清理可确认归属的自动入口及不再被引用的受管副本。
- 手工入口建议用本站根路径，不要重复添加。检测到多个可执行的手工入口时会提示核查，不自动补写第二份脚本。根目录脚本文件名应与 `store-purifier.js` 大小写一致；如果写法不同，只有确认是同一文件后才按同一个入口处理。解析相对地址时，连续斜线中的空段也占一层目录，也会识别文件名中普通字符的等价网址编码。若网页另设了外部基址，或完整网址可能指向同一入口但来源无法核实，请按提示检查地址。插件不会猜测本站域名或删除归属不明的副本。

</details>

<details>
<summary><b>兼容性与维护命令</b></summary>

- 插件依赖官方管理页面的结构与文案。宿主改版后若按钮未出现，先强制刷新，再核对插件启用状态。
- 已安装清单、任务队列与评论只读观察。仅同源商店列表的 POST 响应在官方分页前过滤。切换来源时，以当前页面发出的最新请求为准；请求失败时，隐藏名单只显示保存的离线资料。
- 启用时，KiraAI 更新前端后会尝试补回脚本；定期检查负责兜底。正常停用会解除挂钩，重新启用或重载时再接管。同步和清理会复核网页及脚本归属，发现文件被替换时保留新文件。即使等待停用的操作被取消，在同一运行循环中重新载入插件也会等待已有清理结束。
- 只写入合法 UTF-8 网页。按 HTML 结构核对脚本来源和插入位置，确认自动入口唯一、移除后能还原原文。普通脚本字符串和模板内无 `src` 的 `application/json` 数据可包含纯标记示例。能确认归属的孤立标记会修复并提示保留旧备份；疑似误插的脚本残片则保留原样并提示。
- 当前浏览器使用 `kira.pluginStore.notInterested.v1` 保存名单，使用 `kira.pluginStore.groups.v1` 保存分组、顺序、折叠和显示模式。布局占位只在当前标签页暂存。

以下命令供维护时在插件目录运行，正常安装无需执行：

```bash
python injector.py                 # 同步网页入口
python injector.py --remove        # 清理自动入口和不再使用的受管副本
python injector.py --dist <dir>    # 指定网页目录
```

</details>

---

[MIT](LICENSE) © 2026 sijun　·　[反馈问题](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/issues)　·　[早期商店截图](https://github.com/2skr1996-cloud/kira-ai-plugin-store-purifier/blob/c738f23e70d766ba485089a35982dd2988e1f18d/docs/preview.png)

<sub>本项目代码与文档由 AI 生成，人类负责需求与验收。</sub>
