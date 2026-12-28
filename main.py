"""商店净化 · Store Purifier —— KiraAI 插件商店的「不感兴趣」。

前端行为全部由浏览器端的 web/store-purifier.js 实现：
  1. 插件商店每张卡片的「安装」按钮左侧加一个「不感兴趣」按钮
  2. 点击后卡片立刻消失，本页剩余卡片由 CSS grid 自动前移（不跨页补位，
     空出来的那一张等下次刷新时由官方重新排布补上）
  3. 标签栏「插件商店」右侧加一个「不感兴趣插件」页，集中展示被隐藏的卡片
  4. 隐藏页支持原地恢复或恢复并前往商店，安装交给官方页面。

脚本优先由宿主托管插件 web/ 目录，旧宿主才复制到 data/dist；页面入口仍由插件维护。
index.html 由 serve_spa() 每次请求读盘且禁缓存，所以注入当场生效、无需重启；
启用期间每 15 秒检查一次；同进程更新前端时，覆盖后立即尝试补注入。
正常停用时先解除挂钩，再等进行中的同步结束并清理注入。
"""

from __future__ import annotations

import asyncio
import sys
import threading
from pathlib import Path
from typing import Optional

from core.plugin import BasePlugin, logger

from . import injector

try:
    from core.plugin import on
except ImportError:  # Older hosts may not expose lifecycle events.
    on = None

CHECK_INTERVAL = 15.0
DIST_HOOK_WAIT = 20.0


async def _wait_previous_cleanups() -> None:
    """重载可能重新导入整个插件。只在启用时等同一事件循环里本插件已排队的清理。"""
    current = asyncio.current_task()
    while True:
        pending = next((task for task in asyncio.all_tasks()
                        if task is not current and getattr(task, "_store_purifier_cleanup", False)), None)
        if pending is None:
            return
        await asyncio.shield(pending)  # 等待期间还可能有另一轮停用排队。


def _summary(report: dict) -> str:
    """把 sync/remove 的 report 压成一行人话。"""
    if report.get("error"):
        return "error=%s" % report.get("error")
    # remove 的 report 没有 script_written/injected，硬套 sync 的模板会打出
    # 「脚本无需更新, index.html已是最新」——实际刚删了脚本、清了块，纯误导。
    if "index_cleaned" in report or "script_removed" in report or "script_kept" in report:
        script = "脚本已删除" if report.get("script_removed") else (
            "脚本保留(%s)" % report["script_kept"] if report.get("script_kept") else
            "未确认归属的脚本已保留" if report.get("script_warnings") else "无脚本"
        )
        return "dist=%s, %s, %s" % (
            report.get("dist"),
            "index.html已清理" if report.get("index_cleaned") else "index.html无需清理",
            script,
        )
    if report.get("manual"):
        updated = "，根目录副本已更新" if report.get("script_written") else ""
        return "dist=%s, 保留手动脚本入口%s" % (report.get("dist"), updated)
    return "dist=%s, 脚本%s, index.html%s" % (
        report.get("dist"),
        "官方托管" if report.get("hosted") else ("已更新" if report.get("script_written") else "无需更新"),
        "已写入" if report.get("injected") else "已是最新",
    )


def _register_static(ctx) -> bool:
    # 只能在插件事件循环上注册。冷启动时宿主稍后才挂载，停用时也由宿主移除路由。
    register = getattr(ctx, "register_static", None)
    if not callable(register):
        return False
    try:
        register(injector.STATIC_PATH, injector.WEB_DIR)
    except Exception as exc:
        logger.warning("[store-purifier] 官方静态目录注册失败，回退到 dist: %s" % exc)
        return False
    return True


def _inject_after_dist_apply(sync, dist_dir) -> dict:
    """覆盖完立刻补注入，但最多等 DIST_HOOK_WAIT 秒，绝不让更新流程被 UNC 卡住。"""
    report: dict = {}

    def _run() -> None:
        try:
            report.update(sync(dist_dir))
        except Exception as exc:      # 线程里抛异常会静默吞掉，必须自己收
            report["error"] = "sync raised: %s" % exc

    worker = threading.Thread(target=_run, name="store-purifier-dist-hook", daemon=True)
    worker.start()
    worker.join(DIST_HOOK_WAIT)
    if worker.is_alive():
        return {"error": "补注入超过 %.0f 秒未完成，已放行更新" % DIST_HOOK_WAIT}
    return report


def _original_apply(func):
    # v3.0.2 left its hook installed on reload. A third-party functools.wraps
    # wrapper may also have copied our marker; never peel off that outer layer.
    if getattr(func, "_store_purifier_hook", False) is True:
        inner = getattr(func, "__wrapped__", None)
        if callable(inner) and not getattr(inner, "_store_purifier_hook", False):
            return inner
    return func


class _DistHook:
    """One activation, including workers still running after cancellation or timeout."""

    def __init__(self):
        self.active = True
        self.upgrading = False
        self.shutting_down = False
        self.hosted: Optional[bool] = None
        self._lock = threading.Lock()
        self._hook = None

    def sync(self, dist_dir=None) -> dict:
        with self._lock:
            if not self.active:
                return {}
            return injector.sync(dist_dir, hosted=bool(self.hosted))

    def remove(self) -> dict:
        # A cancelled to_thread or a timed-out hook can still be writing.
        with self._lock:
            return injector.remove()

    def install(self) -> bool:
        if self._hook is not None:
            return True
        try:
            from core.utils import dist_checker
        except Exception:  # Keep the 15-second fallback if the host import fails.
            return False
        original = _original_apply(getattr(dist_checker, "apply_dist_archive", None))
        if not callable(original):
            return False

        def hooked(*args, **kwargs):
            result = hooked.__wrapped__(*args, **kwargs)
            if not self.active:
                return result
            # The release route keeps an update transaction; dist-only checks return None.
            self.upgrading = result is not None
            try:
                dist_dir = Path(dist_checker.get_dist_dir())
            except Exception:
                dist_dir = None
            try:
                report = _inject_after_dist_apply(self.sync, dist_dir)
            except Exception as exc:
                report = {"error": str(exc)}
            if report.get("error"):
                logger.warning("[store-purifier] 覆盖后补注入失败: %s" % report["error"])
            elif report:
                logger.info("[store-purifier] 检测到官方覆盖 dist，已当场补注入 (%s)" % _summary(report))
            return result

        hooked._store_purifier_hook = True
        hooked.__wrapped__ = original
        self._hook = hooked
        self._checker = dist_checker
        # releases imports the function by value. Leave unrelated aliases alone.
        for mod in (dist_checker, sys.modules.get("webui.routes.releases")):
            if _original_apply(getattr(mod, "apply_dist_archive", None)) is original:
                mod.apply_dist_archive = hooked
        logger.info("[store-purifier] 已挂钩官方 dist 覆盖")
        return True

    def disable(self) -> None:
        self.active = False
        hook = self._hook
        if hook is None:
            return
        # Also cover a route imported after install, but never undo a newer hook.
        for mod in (self._checker, sys.modules.get("webui.routes.releases")):
            if getattr(mod, "apply_dist_archive", None) is hook:
                mod.apply_dist_archive = hook.__wrapped__
        self._hook = None


class StorePurifierPlugin(BasePlugin):

    def __init__(self, ctx, cfg: dict):
        super().__init__(ctx, cfg)
        self._task: Optional[asyncio.Task] = None
        self._cleanup: Optional[asyncio.Task] = None
        self._lifecycle = asyncio.Lock()
        self._dist = _DistHook()
        # 上一次的错误内容：错误变了才告警，恢复了要主动说一声（否则长期静默）
        self._last_error: Optional[str] = None
        self._last_backup_error: Optional[str] = None
        self._last_script_warning = ""
        self._warned_mismatch = False

    def _warn_scripts(self, report: dict) -> None:
        warning = "；".join(report.get("script_warnings", ()))
        if warning and warning != self._last_script_warning:
            logger.warning("[store-purifier] %s" % warning)
        self._last_script_warning = warning

    def _announce(self, report: dict, stage: str, first: bool = False) -> None:
        """按「错误是否变化」打日志：首次失败告警，持续失败不刷屏，恢复要报喜。"""
        self._warn_scripts(report)
        mismatch = report.get("version_mismatch")
        if mismatch:
            if not self._warned_mismatch:
                self._warned_mismatch = True
                logger.warning(
                    "[store-purifier] 脚本版本 %s 与 manifest 版本 %s 不一致，缓存键以脚本为准"
                    % (mismatch.get("script"), mismatch.get("manifest"))
                )
        else:
            # 版本修好后要复位，否则同一个进程里再次写歪就再也不会告警
            self._warned_mismatch = False
        backup_error = report.get("backup_error")
        if backup_error and backup_error != self._last_backup_error:
            self._last_backup_error = backup_error
            logger.warning("[store-purifier] 备份 index.html 失败: %s" % backup_error)
        elif not backup_error:
            self._last_backup_error = None
        error = report.get("error")
        if error:
            if error != self._last_error:
                self._last_error = error
                logger.warning("[store-purifier] %s失败: %s" % (stage, error))
            return
        if self._last_error is not None:
            self._last_error = None
            logger.info("[store-purifier] %s恢复正常 (%s)" % (stage, _summary(report)))
        elif first:
            logger.info("[store-purifier] WebUI 注入就绪 (%s)" % _summary(report))
        elif report.get("injected") or report.get("script_written"):
            action = "已同步手动入口" if report.get("manual") else "检测到 dist 被覆盖，已重新注入"
            logger.info("[store-purifier] %s (%s)" % (action, _summary(report)))

    async def _sync(self) -> dict:
        """跑一次同步，异常转成 report 交给 _announce 判定；取消必须原样抛出，
        否则 terminate() 里的 task.cancel() 会被吞掉。

        sync 会读盘 / 写盘，dist 是 UNC 共享时一次 SMB 超时能卡几十秒，
        放在事件循环线程里会连带着把整个 KiraAI 冻住 —— 一律丢到线程池执行。
        """
        try:
            return await asyncio.to_thread(self._dist.sync)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            return {"error": "sync raised: %s" % exc}

    async def initialize(self):
        # 旧一轮停用还在清理磁盘时，不能提前开始新一轮注入。
        async with self._lifecycle:
            await self._wait_cleanup()
            await _wait_previous_cleanups()
            if self._task is not None:
                return
            if not self._dist.active:
                self._dist = _DistHook()
            dist = self._dist
            if dist.hosted is None:
                dist.hosted = _register_static(self.ctx)
            dist.install()
        # 同步仍可被停用打断，后台写入由 _DistHook 的线程锁兜底。
        report = await self._sync()
        if not dist.active or self._task is not None:
            return
        self._announce(report, "WebUI 注入", first=True)
        self._task = asyncio.create_task(self._guard_loop(), name="store-purifier-guard")

    if hasattr(on, "shutdown"):
        @on.shutdown()
        async def on_shutdown(self):
            self._dist.shutting_down = True

    async def _guard_loop(self):
        """官方升级（整包覆盖 dist）后自动重新注入。"""
        while True:
            await asyncio.sleep(CHECK_INTERVAL)
            self._announce(await self._sync(), "守护同步")

    async def terminate(self):
        async with self._lifecycle:
            if self._dist.active:
                self._dist.disable()
                self._cleanup = asyncio.create_task(self._finish_terminate(self._dist))
                self._cleanup._store_purifier_cleanup = True
            await self._wait_cleanup()

    async def _wait_cleanup(self):
        # 调用者被取消时立即退出，但不能取消还在线程池排队的清理。下次启停继续等它。
        if self._cleanup is not None:
            await asyncio.shield(self._cleanup)
            self._cleanup = None

    async def _finish_terminate(self, dist: _DistHook):
        if self._task is not None:
            task, self._task = self._task, None
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            except Exception as exc:
                logger.warning("[store-purifier] 守护任务退出异常: %s" % exc)
        if dist.shutting_down and dist.upgrading:
            logger.info("[store-purifier] 官方升级正在重启，保留 WebUI 注入")
            return
        try:
            # 同样不能在事件循环里做 UNC 磁盘操作
            report = await asyncio.to_thread(dist.remove)
            self._warn_scripts(report)
            if report.get("error"):
                logger.warning("[store-purifier] 移除 WebUI 注入未完全成功: %s" % report)
            else:
                logger.info("[store-purifier] 已移除 WebUI 注入 (%s)" % _summary(report))
        except Exception as exc:
            logger.warning("[store-purifier] 移除 WebUI 注入失败: %s" % exc)
