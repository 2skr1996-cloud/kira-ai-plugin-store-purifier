"""把「不感兴趣」前端脚本注入 KiraAI WebUI 产物目录（data/dist）。

只依赖标准库，可脱离 KiraAI 进程单独运行：

    python injector.py                # 同步脚本 + 注入 index.html
    python injector.py --remove       # 移除注入（恢复原状）
    python injector.py --dist <dir>   # 手动指定 dist 目录

宿主注册成功时自动入口指向插件 web/；旧宿主或独立运行时使用根路径。
手工入口保留原标签；引用根路径时仍需核验并同步 <dist>/store-purifier.js。

为什么改 dist 也能立即生效（且不需重启）：
  - webui/routes/auth.py 的 serve_spa() 每次请求都重新读 dist/index.html 并带 no-cache 头；
  - 同文件里的 SPAStaticFallbackMiddleware 对「不含 / 的单段根文件名」会直接从 dist
    返回文件，所以 /store-purifier.js 无论插件是否加载都能取到。
  官方升级会用整包覆盖 dist（core/utils/dist_checker.py），因此插件带守护轮询自动重注入。

安全性约定：
  - index.html 只接受合法 UTF-8、只做「加/减一段带标记的块」，不做任何其它改写；
    换行风格（CRLF/LF）按原样写回，标准文档上 sync→remove 逐字节还原；
  - 官方升级可能在读与写之间把整个 dist 换掉，写回前复核 stat，变了就放弃这一轮；
  - 写入走「临时文件 + 原子替换」，服务端永远读不到半截文件。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import threading
import time
import uuid
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from typing import Callable, Dict, Optional, Tuple
from urllib.parse import urlsplit

SCRIPT_NAME = "store-purifier.js"
WEB_DIR = "web"
STATIC_PATH = "/" + WEB_DIR
HOSTED_SCRIPT = f"/static/plugin/kira-ai-plugin-store-purifier{STATIC_PATH}/{SCRIPT_NAME}"
MARK_START = "<!-- store-purifier:start -->"
MARK_END = "<!-- store-purifier:end -->"

# 2.x 时代的注入标识。线上 dist 的 index.html 里可能还留着旧块，dist 根目录也可能
# 躺着旧脚本；改名之后必须仍然认得出来并清掉，否则页面上会同时挂着新旧两份脚本。
LEGACY_SCRIPT_NAMES = ("kira-not-interested.js",)
LEGACY_MARK_START = "<!-- kira-not-interested:start -->"
LEGACY_MARK_END = "<!-- kira-not-interested:end -->"

# 已核实的历史原件（CRLF）。2.x 没有可核实的原件，保留未知文件而非猜测。
_HISTORICAL_SHA256 = {
    SCRIPT_NAME: {
        "c7d71a1aedc510ff4c99e22d5965c956af79f7e1052ed913713d996c0bbc4583",
        "081425581137d03a7c01ba10261ec81c682758291e2fe588161bb693225c8029",
        "f4698e39f745e28be9f19bbe53f384a5c403c035c59b042de33713e2284e4d9a",
        "08405fe782070f9ea6199ce82ae8914fafd25fbf5e119235c9e1b64ccd0ec710",
        "2f9ab6a231775f655674ffbcee36e9795be2407fb704639c21ed76fac706de0d",
        "4b6ba48acf1a4ad9eed7f1acb5d4aa266972fd83b2da1eb0d02e1b97d0f75958",
        "6be121ec430b175713e6ef41d0f240131dadf01e5616e2abae41fdb3c6c22447",
        "0410292298e88214fd25451dbb557b3f73f17b0514180ceed6a00924fbcaddd2",
        "cf1cb067bd8499024f5a2b12f2a0bc7880367a3be7f259e2cfc17dc117bcbb4e",
        "f4a43a0e8182f1940b976bdf8aac5049976930206bb3502020f4f295798fd725",
        "c30ae89047d288036df856e8bce9d821b5d315d55150f019cf968f0309dd44ba",
        "624db41b13761d613e368f04213128742bac350ee55ec6248ec02dae193c895c",
        "8d2fe8b603a0beeca4fe3fa6a66ce0fd4190abf267c5d95713d3fb82388b572c",
        "522fab5c8ce84f97f8ad6bb3b3fb92998011b53f951d18ed20350ce484d03ed6",
    },
}

# 脚本 URL 上带版本号：浏览器对同名静态文件会走启发式缓存，
# 版本一变 URL 就变，用户强刷一次之后永远不会再吃到旧脚本。
# 兼容单双引号、任意空白与「=」两侧无空格（压缩过的脚本），但只认形如 1.2.3 的值，
# 以免把文件头注释里的普通文本当成版本号。
_VERSION_RE = re.compile(r"version\s*:\s*[\"']([0-9][0-9A-Za-z.+-]{0,31})[\"']")
_ASSIGN_RE = re.compile(r"__storePurifier\s*=\s*\{", re.S)

PLUGIN_DIR = Path(__file__).resolve().parent
SOURCE_SCRIPT = PLUGIN_DIR / WEB_DIR / SCRIPT_NAME
BACKUP_DIR = PLUGIN_DIR / "backup"
# 插件商店源文件：由 manifest.json 生成，不手改
STORE_FILE = PLUGIN_DIR / "store.json"

# sync/remove 会对同一份 dist 做「写脚本 + 改 index」的两步操作。插件卸载时
# terminate 会先取消守护任务，但 asyncio.to_thread 里的那轮 sync 停不下来，
# 于是它可能和 remove 交错：remove 删掉脚本后 sync 才写回 index（页面 404），
# 或 sync 落在 remove 之后（禁用后功能还在）。把两个操作串行化即可。
_IO_LOCK = threading.Lock()


_ENTRY_PATHS = ("/" + SCRIPT_NAME, HOSTED_SCRIPT)
_MARK_PAIRS = {
    MARK_START: (MARK_END, _ENTRY_PATHS),
    LEGACY_MARK_START: (LEGACY_MARK_END, ("/" + LEGACY_SCRIPT_NAMES[0],)),
}
_MARKS = (MARK_START, MARK_END, LEGACY_MARK_START, LEGACY_MARK_END)
_SCRIPT_END = re.compile(r"\s*</script\s*>\s*", re.I)
_SPACE = re.compile(r"\s*")
_LINE_END = re.compile(r"[ \t]*\r?\n")
_ESCAPE = re.compile(r"%([0-9A-Fa-f]{2})")


def _safe_version(value: str) -> str:
    """版本号要拼进 HTML 属性，只留安全字符。"""
    # 只留 ASCII 安全字符：版本号要拼进 HTML 属性与 URL 查询串，中文虽然无害，
    # 但出现在 ?v= 里没有意义，还会在日志与代理里被转义得难以排查。
    return re.sub(r"[^0-9A-Za-z.+-]", "", str(value or ""))[:32]


def _manifest_version() -> str:
    """插件清单里的版本号（脚本里读不到版本号时的兜底）。"""
    try:
        meta = json.loads((PLUGIN_DIR / "manifest.json").read_text(encoding="utf-8"))
        return _safe_version(meta.get("version") or "")
    except Exception:
        return ""


def _raw_base(repo: str) -> str:
    """把 GitHub 仓库地址换成 raw 文件前缀；不是 GitHub 地址就返回空串。"""
    url = str(repo or "").strip().rstrip("/")
    marker = "github.com/"
    if marker not in url:
        return ""
    slug = url.split(marker, 1)[1]
    if slug.endswith(".git"):
        slug = slug[: -len(".git")]
    return "https://raw.githubusercontent.com/%s/main/" % slug


def build_store() -> dict:
    """按 manifest.json 生成插件商店源文件的内容。

    版本号只留一个来源：改完 manifest 跑一次 python injector.py --store，
    store.json 跟着变，商店里不会出现旧版本号、更新检测也不会误判。
    """
    meta = json.loads((PLUGIN_DIR / "manifest.json").read_text(encoding="utf-8"))
    repo = str(meta.get("repo") or "").strip()
    raw = _raw_base(repo)
    entry = {
        "plugin_id": meta.get("plugin_id") or PLUGIN_DIR.name,
        "display_name": meta.get("display_name") or "",
        "version": _safe_version(meta.get("version") or ""),
        "author": meta.get("author") or "",
        "description": meta.get("description") or "",
        "repo": repo,
        "icon": (raw + str(meta.get("icon"))) if raw and meta.get("icon") else "",
        "icon_dark": (raw + str(meta.get("icon-dark"))) if raw and meta.get("icon-dark") else "",
        "tags": [str(tag) for tag in (meta.get("tags") or []) if tag],
        "core_version": str(meta.get("core_version") or ""),
        "locales": meta.get("locales") or {},
    }
    # 空字段不写：extract_plugins 对缺省值本来就有一致的处理，留空串只是噪音
    entry = {key: value for key, value in entry.items() if value not in ("", [], {})}
    return {"plugins": {entry["plugin_id"]: entry}}


def write_store() -> Tuple[Path, dict]:
    """重新生成 store.json，返回 (路径, 内容)。"""
    data = build_store()
    STORE_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return STORE_FILE, data


def _script_version(data: bytes) -> str:
    """从脚本源码里读出 `version: 'x.y.z'`，用于给 <script src> 加缓存破坏参数。

    优先取 `window.__storePurifier = {...}` 字面量里的那一份（文件头注释里写
    "version: ..." 时不会被误认），取不到再全文找第一条形如版本号的值。
    """
    # errors="replace" 保证 decode 不会抛异常，这里不需要再包一层 try
    text = data.decode("utf-8", errors="replace")
    for match in _ASSIGN_RE.finditer(text):
        window = text[match.end(): match.end() + 400]
        found = _VERSION_RE.search(window)
        if found:
            return _safe_version(found.group(1))
    found = _VERSION_RE.search(text)
    return _safe_version(found.group(1)) if found else ""


def make_snippet(version: str = "", *, hosted: bool = False) -> str:
    """生成要插进 </head> 前的注入块（起止标记 + 带版本号的 script 标签）。"""
    url = HOSTED_SCRIPT if hosted else "/" + SCRIPT_NAME
    safe = _safe_version(version)
    query = ("?v=" + safe) if safe else ""
    return (
        "    " + MARK_START + "\n"
        '    <script src="' + url + query + '" defer></script>\n'
        "    " + MARK_END + "\n"
    )


def _count_blocks(html: str) -> int:
    return sum(mark == MARK_START for _, _, mark in _marker_spans(html))


def find_dist_dir() -> Optional[Path]:
    """定位 WebUI 产物目录：优先用 KiraAI 的路径配置，失败则按插件位置推断。"""
    try:
        from core.utils.path_utils import get_webui_dist_path  # type: ignore

        candidate = Path(get_webui_dist_path())
        if candidate.is_dir():
            return candidate
    except Exception:
        pass
    try:
        # <root>/data/plugins/<plugin_id>/injector.py -> <root>/data/dist
        candidate = PLUGIN_DIR.parents[1] / "dist"
        if candidate.is_dir():
            return candidate
    except Exception:
        pass
    return None


def _drop_quietly(path: Path) -> None:
    """删掉临时文件；不存在或删不掉（被占用）都不影响主流程。"""
    try:
        path.unlink()
    except OSError:
        pass


def _clean_stale_tmp(path: Path) -> None:
    """清掉本进程遗留的临时文件（写入中途进程被杀才会留下）。

    只认带本进程 pid 的名字：别的进程可能正写着它自己的临时文件，不能动。
    """
    prefix = path.name + ".kn-tmp-" + str(os.getpid()) + "-"
    try:
        for stale in path.parent.glob(path.name + ".kn-tmp-*"):
            if not stale.name.startswith(prefix):
                continue
            if stale.is_file():
                _drop_quietly(stale)
    except OSError:
        pass


def _same_stat(path: Path, st: os.stat_result) -> bool:
    """即使大小和时间相同，整包替换后的文件也不能视作刚读过的原件。"""
    try:
        now = path.stat()
    except OSError:
        return False
    return (os.path.samestat(now, st) and now.st_mtime_ns == st.st_mtime_ns
            and now.st_size == st.st_size)


def _write_bytes(path: Path, data: bytes, verify: Optional[Callable[[], bool]] = None) -> bool:
    """先写临时文件再原子替换，避免服务端读到半截内容。

    Windows 上目标文件可能正被 KiraAI 读取（serve_spa 每次请求都读 index.html），
    os.replace 会短暂抛 PermissionError，这里小间隔重试几次再放弃。

    verify 在 os.replace 前一刻调用：建 tmp、写 8KB、fsync 在 SMB 上要几十毫秒，
    调用方「读完再写回」的复核覆盖不到这一段。返回 False 表示已放弃覆盖（临时文件已删）。
    """
    # pid + 随机串：守护线程、手工 CLI、未来可能的并发调用各写各的临时文件，
    # 最后一次性 os.replace，谁都读不到半截内容，也不会互相覆盖同一个 tmp。
    tmp = path.with_name(path.name + ".kn-tmp-" + str(os.getpid()) + "-" + uuid.uuid4().hex[:8])
    try:
        with open(tmp, "wb") as fh:
            fh.write(data)
            fh.flush()
            try:
                os.fsync(fh.fileno())
            except OSError:
                # SMB/部分网络盘不支持 fsync（EINVAL）：内容已 flush，不能因此判写失败
                pass
    except OSError:
        _drop_quietly(tmp)
        raise
    last: Optional[OSError] = None
    for _ in range(5):
        try:
            if verify is not None and not verify():
                _drop_quietly(tmp)
                return False
            os.replace(tmp, path)
            return True
        except OSError as exc:
            last = exc
            time.sleep(0.05)
    _drop_quietly(tmp)
    if last is not None:
        raise last
    return False


def _encode_index(html: str, crlf: bool) -> bytes:
    """按原文件的换行风格写回。"""
    text = html.replace("\n", "\r\n") if crlf else html
    return text.encode("utf-8")


def _decode_index(raw: bytes) -> Optional[str]:
    """严格 UTF-8 解码。

    以前的实现遇到非 UTF-8 会退回 errors="replace"，U+FFFD 直接被写回文件，
    原字节永久丢失（GBK 的 index.html 会变成乱码）。现在一律拒绝对这种文件动刀。
    """
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return None


def _uses_crlf(raw: bytes) -> bool:
    """文件是否通篇 CRLF（混用时按 LF 处理，避免把一半行改成 CRLF）。"""
    return b"\n" in raw and raw.count(b"\n") == raw.count(b"\r\n")


def _load_index(index: Path) -> Tuple[str, os.stat_result, bool]:
    """读取 index.html 并严格解码，返回 (换行已统一为 \n 的 html, 读盘时的 stat, 原文件是否 CRLF)。

    读失败抛 OSError、非 UTF-8 抛 ValueError —— sync 和 remove 对这两种情况的报告文案
    不一样，翻成哪种措辞交给调用方。
    """
    st = index.stat()
    raw = index.read_bytes()
    if not _same_stat(index, st):
        raise OSError("index.html changed during read; skipped this round")
    html = _decode_index(raw)
    if html is None:
        raise ValueError("index.html is not valid UTF-8")
    crlf = _uses_crlf(raw)
    return (html.replace("\r\n", "\n") if crlf else html), st, crlf


def _backup_target(dist: Path) -> Path:
    """备份文件名按 dist 路径区分。

    早先所有 dist 共用一个 backup/index.html.orig：用 --dist 指向临时目录做冒烟或
    测试时，那份无关的 index.html 会把真正的线上原版备份顶掉，回滚时拿到的是假文件。
    """
    key = hashlib.sha1(os.path.normcase(str(dist)).encode("utf-8", "replace")).hexdigest()[:8]
    return BACKUP_DIR / ("index.%s.orig" % key)


def _backup_index(index: Path, page: _ScriptRefs, crlf: bool, report: Dict[str, object]) -> None:
    """只备份通过结构校验的原页。脚本文字示例不是注入标记；已注入页不是原版。"""
    if page.marks:
        if any(mark is None for _, _, mark in _marker_spans(page.html, page)):
            report.setdefault("script_warnings", []).append("index.html 含残缺注入标记，已跳过原页备份")
        return
    try:
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        target = _backup_target(index.parent)
        # Back up the validated snapshot, not whatever now occupies the index path.
        original = _encode_index(page.html, crlf)
        if not target.is_file() or target.read_bytes() != original:
            _write_bytes(target, original)
        report["backup"] = str(target)
    except OSError as exc:
        # 备份失败不该拦住注入，但必须让调用方看得见（否则用户以为有备份）
        report["backup_error"] = str(exc)


def _script_record(target: Path) -> Path:
    """只记录本插件实际写出的内容；不同 dist 不能互相授权。"""
    key = hashlib.sha256(os.fsencode(os.path.normcase(target.absolute()))).hexdigest()
    return BACKUP_DIR / f"{target.name}.{key}.sha256"


def _is_plugin_script(path: Path) -> bool:
    """赋值、文件名、页面标记都不能证明归属。只核对整个文件，不缓存 stat。"""
    if path.is_symlink() or not path.is_file():
        return False
    st = path.stat()
    data = path.read_bytes()
    return (_matches_script(path, data) and not path.is_symlink()
            and _same_stat(path, st))


def _matches_script(path: Path, data: bytes) -> bool:
    digest = hashlib.sha256(data).hexdigest()
    known = _HISTORICAL_SHA256.get(path.name, ())
    if digest in known or (known and b"\r" not in data and
                           hashlib.sha256(data.replace(b"\n", b"\r\n")).hexdigest() in known):
        return True
    if path.name != SCRIPT_NAME:
        return False
    if SOURCE_SCRIPT.is_file() and SOURCE_SCRIPT.stat().st_size == len(data) and SOURCE_SCRIPT.read_bytes() == data:
        return True
    record = _script_record(path)
    try:
        return not record.is_symlink() and record.read_bytes() == digest.encode("ascii")
    except OSError:
        return False


def _remove_owned(path: Path, report: dict, page_stat: Optional[os.stat_result]) -> bool:
    if not _is_plugin_script(path):
        report.setdefault("script_warnings", []).append(f"无法确认归属，已保留 {path.name}")
        return False
    # 核验副本时网页可能已更新，之前的“无人引用”结论随之失效。
    index = path.parent / "index.html"
    changed = os.path.lexists(index) if page_stat is None else not _same_stat(index, page_stat)
    if changed:
        report.setdefault("script_warnings", []).append(f"网页已变化，已保留 {path.name}")
        return False
    path.unlink()
    return True


def _sync_root_script(target: Path, data: bytes, report: Dict[str, object]) -> None:
    # A marker in index.html says nothing about the current owner of this file.
    def replaceable() -> bool:
        return not target.is_symlink() and (not target.exists() or _is_plugin_script(target))

    try:
        if (
            not target.is_symlink()
            and target.is_file()
            and target.stat().st_size == len(data)
            and target.read_bytes() == data
        ):
            return
        if not replaceable() or not _write_bytes(target, data, verify=replaceable):
            report["error"] = "refusing to replace unrelated script: %s" % target
            return
        report["script_written"] = True
    except OSError as exc:
        report["error"] = "write script failed: %s" % exc
        return
    try:
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        _write_bytes(_script_record(target), hashlib.sha256(data).hexdigest().encode("ascii"))
    except OSError as exc:
        report.setdefault("script_warnings", []).append(f"写入脚本副本摘要失败: {exc}")


def _drop_legacy_scripts(dist: Path, page: _ScriptRefs, report: Dict[str, object]) -> None:
    """只有新入口已就绪且无人引用时，才清理 2.x 文件及旧版根目录副本。"""
    names = LEGACY_SCRIPT_NAMES
    if report["hosted"]:
        names += (SCRIPT_NAME,)
    dropped = []
    for name in names:
        if name in page.keep:
            continue
        stale = dist / name
        try:
            if not stale.is_file():
                continue
            # 官方整包更新可能已替换 dist，不能依据旧页面删新目录中的文件。
            html, page_stat, _ = _load_index(dist / "index.html")
            if html != page.html:
                break
            if _remove_owned(stale, report, page_stat):
                dropped.append(name)
        except (OSError, ValueError):
            continue
    if dropped:
        report["legacy_script_removed"] = dropped


def _marker_spans(html: str, page: Optional[_ScriptRefs] = None):
    """返回可摘除区间和完整块的起始标记；孤标只摘自己，第三项为 None。"""
    if not any(mark in html for mark in _MARKS):
        return
    if page is None:
        page = _ScriptRefs(html)
    if page.error:
        return
    end = 0
    for pos, mark in page.marks.items():
        if pos < end:
            continue
        end = pos + len(mark)
        complete = False
        if mark in _MARK_PAIRS:
            closing, urls = _MARK_PAIRS[mark]
            tag_pos = _SPACE.match(html, end).end()
            url, close_pos = page.generated.get(tag_pos, (None, None))
            if url in urls and page.marks.get(close_pos) == closing:
                end = close_pos + len(closing)
                complete = True
        # 与别的标签同行的孤标只能摘自己，不能连带删缩进或换行。
        start = html.rfind("\n", 0, pos) + 1
        newline = _LINE_END.match(html, end)
        inline = bool(html[start:pos].strip(" \t"))
        if not complete and (inline or not newline):
            start = pos
        else:
            if inline:
                start = pos - 4 if html.startswith("    ", pos - 4) else pos
            if newline:
                end = newline.end()
        yield start, end, mark if complete else None


def _strip_injection(html: str, page: Optional[_ScriptRefs] = None) -> str:
    parts = []
    cursor = 0
    for start, end, _ in _marker_spans(html, page):
        parts.append(html[cursor:start])
        cursor = end
    return "".join(parts) + html[cursor:]


def _insert_snippet(page: _ScriptRefs, snippet: str) -> str:
    """把注入块插到 </head> 之前；没有 head 的残缺页面另行安置。

    优先级：</head> 前 → <body> 前 → 文件末尾。绝不能插到文件最前面，
    否则 <!doctype html> 不再是首行，浏览器会退到怪异模式（quirks mode），
    整个 WebUI 的布局都会变。
    """
    html = page.html
    pos = page.head_end if page.head_end is not None else page.body_start
    # Keep original indentation on the host side of the block, even at EOF.
    before = html[:pos].rstrip(" \t")
    return before + snippet + html[len(before):]


def _decode_unreserved(text: str) -> str:
    # Decode once. Never turn escaped separators, percent signs or non-ASCII bytes into syntax.
    def decode(match: re.Match) -> str:
        char = chr(int(match[1], 16))
        if char.isascii() and (char.isalnum() or char in "-._~"):
            return char
        return match[0]

    return _ESCAPE.sub(decode, text)


_JS_MIME = re.compile(
    r"(?:application|text)/(?:x-)?(?:java|ecma)script|text/(?:javascript1\.[0-5]|jscript|livescript)"
)


_URL_TRIM = "".join(map(chr, range(33)))
_SCHEME = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*:")


def _url_text(value: str) -> str:
    # 浏览器会忽略首尾 C0/空格及 URL 内的制表与换行；属性内的字符引用已由 HTMLParser 解码。
    return value.strip(_URL_TRIM).replace("\t", "").replace("\n", "").replace("\r", "")


def _resolve_path(base: str, value: str) -> str:
    """只处理路径：空段占一层，不能像 urljoin 那样折叠，也不能重新解释为主机。"""
    path = _decode_unreserved(value.partition("?")[0].partition("#")[0])
    if not path:
        return base
    if not path.startswith("/"):
        path = base.rpartition("/")[0] + "/" + path
    parts = []
    for part in path[1:].split("/"):
        if part == "..":
            if parts:
                parts.pop()
        elif part != ".":
            parts.append(part)
    # 最后的 . 或 .. 指向目录，供后续相对 src 继续解析。
    if path.endswith(("/.", "/..")):
        parts.append("")
    return "/" + "/".join(parts)


def _local_path(base: str, value: str) -> Optional[str]:
    """只把没有协议、主机或歧义分隔符的路径当作本站路径。"""
    value = value.partition("?")[0].partition("#")[0]
    if value.startswith("//") or "\\" in value or _SCHEME.match(value):
        return None
    return _resolve_path(base, value)


def _kept_scripts(text: str, dist: Optional[Path]) -> set[str]:
    """模板和非执行脚本也可能使用副本。大小写别名只保留已核实的同一文件。"""
    keep = set()
    for name in (*LEGACY_SCRIPT_NAMES, SCRIPT_NAME):
        if name in text:
            keep.add(name)
        elif dist is not None:
            for alias in set(re.findall(re.escape(name), text, re.ASCII | re.IGNORECASE)):
                try:
                    if (dist / alias).samefile(dist / name):
                        keep.add(name)
                        break
                except FileNotFoundError:
                    continue
    return keep


def _root_entry(path: Optional[str], dist: Optional[Path]) -> bool:
    """只对已存在的同一根文件接受大小写别名；托管路由和其它路径仍严格匹配。"""
    if path == "/" + SCRIPT_NAME:
        return True
    if dist is None or not path or not path.isascii() or path.lower() != "/" + SCRIPT_NAME:
        return False
    try:
        return (dist / path[1:]).samefile(dist / SCRIPT_NAME)
    except FileNotFoundError:
        # 大小写不敏感的路径上，创建根副本可能使原先无效的手工入口同时生效。
        if os.path.normcase(path[1:]) == SCRIPT_NAME and not os.path.lexists(dist / SCRIPT_NAME):
            raise
        return False


def _uncertain_entry(base: str, src: str, dist: Optional[Path] = None) -> bool:
    """不知道部署域名。带主机的目标路径只能阻止重复注入，不能授权接管文件。"""
    value = src.replace("\\", "/")
    scheme = _SCHEME.match(value)
    if scheme:
        value = value[scheme.end():]
    if value.startswith("//"):
        value = urlsplit("//" + value.lstrip("/")).path
        base = "/"
    elif scheme and scheme[0].lower() not in ("http:", "https:"):
        return False
    path = _resolve_path(base, value)
    return path == HOSTED_SCRIPT or _root_entry(path, dist)


_STRUCTURE_ERROR = "index.html 结构不完整，无法安全修改页面或清理脚本"


class _ScriptRefs(HTMLParser):
    """识别真实 HTML 标记和可执行引用，不处理内联 JS、注释或模板里的同名文本。"""

    # Older Python versions only treat <script> and <style> as raw text.
    CDATA_CONTENT_ELEMENTS = (
        "script", "style", "textarea", "title", "iframe", "noembed", "noframes", "xmp", "noscript",
    )

    def __init__(self, html: str, dist: Optional[Path] = None):
        super().__init__()
        self.html = html
        self.dist = dist
        self._lines = [0] + [m.end() for m in re.finditer("\n", html)]
        self._base = "/"
        self._has_base = False
        self._templates = 0
        self._svg_context = []
        self._raw_tag = None
        self._example_script = False
        self._example_marks = 0
        self.error = None
        self.head_end = self.body_start = None
        self.root_count = 0
        self.hosted_tags = []
        self.marks = {}
        self.generated = {}
        self.keep = set()
        try:
            self.feed(html)
            # close() can reinterpret incomplete markup as ordinary text.
            if self._templates or self._svg_context or self._raw_tag or self.rawdata.startswith("<"):
                self.error = _STRUCTURE_ERROR
            self.close()
            self.keep.update(_kept_scripts(self._reference_text(), dist))
        except OSError:
            self.error = "无法确认根目录脚本是否为同一文件，已跳过注入和清理；请核查权限及文件名大小写"
        except (AssertionError, ValueError):
            self.error = _STRUCTURE_ERROR
        # Never repair old misplaced markers by deleting style, title or attribute text.
        if sum(html.count(mark) for mark in _MARKS) != len(self.marks) + self._example_marks:
            self.error = "index.html 含错位或可疑注入标记，已跳过备份、修改和清理"

    def _offset(self) -> int:
        line, column = self.getpos()
        return self._lines[line - 1] + column

    def _reference_text(self) -> str:
        """只在已确认的托管标签内排除路径；不抹掉模板、其它属性或查询参数中的文件名。"""
        parts = []
        start = 0
        for pos, tag, src in self.hosted_tags:
            parts.append(unescape(self.html[start:pos]))
            text = _url_text(unescape(tag))
            path = src.partition("?")[0].partition("#")[0]
            if path and text.count(path) == 1:
                text = text.replace(path, " ", 1)
            parts.append(text)
            start = pos + len(tag)
        parts.append(unescape(self.html[start:]))
        return _decode_unreserved(_url_text("".join(parts)))

    def handle_data(self, data):
        if self._raw_tag != "script" or not self._example_script or "<!--" not in data or "<script" in data.lower():
            return
        if self._templates:
            try:
                json.loads(data)
            except (ValueError, RecursionError):
                return  # 不是完整的 JSON 说明，保留错位标记保护。
        self._example_marks += sum(data.count(mark) for mark in _MARKS)

    def handle_comment(self, data):
        mark = "<!--" + data + "-->"
        if not self._templates and mark in _MARKS and self.html.startswith(mark, self._offset()):
            self.marks[self._offset()] = mark

    def handle_endtag(self, tag):
        if self._svg_context and self._svg_context[-1] == tag:
            self._svg_context.pop()
        if tag == self._raw_tag:
            self._raw_tag = None
        elif tag == "template" and self._templates:
            self._templates -= 1
        elif not self._templates and tag == "head" and self.head_end is None:
            self.head_end = self._offset()

    def _in_svg(self) -> bool:
        return bool(self._svg_context) and self._svg_context[-1] == "svg"

    def handle_startendtag(self, tag, attrs):
        # A slash does not close non-void text and template elements in HTML.
        if self._in_svg() and tag in ("title", "style", "script"):
            super().handle_startendtag(tag, attrs)
        elif tag in self.CDATA_CONTENT_ELEMENTS or tag == "template":
            self.error = _STRUCTURE_ERROR
        else:
            super().handle_startendtag(tag, attrs)

    def handle_starttag(self, tag, attrs):
        # foreignObject、desc 的子元素回到 HTML；非空 title 已由解析器按文本处理。
        if tag == "svg" or (self._in_svg() and tag in ("foreignobject", "desc")):
            self._svg_context.append(tag)
        if tag == "template":
            self._templates += 1
        elif tag in self.CDATA_CONTENT_ELEMENTS:
            self._raw_tag = tag
        elif tag == "plaintext":
            self.error = _STRUCTURE_ERROR
        if self._templates and tag != "script":
            return
        if tag == "body" and self.body_start is None:
            self.body_start = self._offset()
        if tag not in ("script", "base"):
            return
        count = len(attrs)
        attrs = dict(reversed(attrs))  # Browsers use the first occurrence of a duplicate attribute.
        if tag == "base":
            if not self._has_base and "href" in attrs:
                base = _local_path(self._base, _url_text(attrs["href"] or ""))
                self._has_base = True
                if base is None:
                    self.error = "无法确认 index.html 的 <base href> 指向本站，已跳过注入和清理"
                else:
                    self._base = base
            return
        kind = (attrs.get("type") or "").strip(" \t\r\n\f").lower()
        svg = self._in_svg()
        source_attr = ("href" if "href" in attrs else "xlink:href") if svg else "src"
        # 模板内无 src 的 JSON 可以包含标记示例，但模板脚本绝不算作页面入口。
        self._example_script = not svg and "src" not in attrs and (not self._templates or kind == "application/json")
        if self._templates:
            return
        if "type" not in attrs and attrs.get("language"):
            kind = "text/" + attrs["language"].lower()
        if kind != "module" and ("nomodule" in attrs or (kind and not _JS_MIME.fullmatch(kind))):
            return
        src = _url_text(attrs.get(source_attr) or "")
        if not src or self.error:
            return
        path = _local_path(self._base, src)
        if path is None and _uncertain_entry(self._base, src, self.dist):
            self.error = "无法确认 index.html 中净化脚本的 src 属于本站，已保留原页和文件；请使用本站根路径"
            return
        # 自动块只有 src 和可选的 defer；其它属性、重复属性、内联内容都归用户。
        if not svg and count == len(attrs) and attrs.keys() <= {"src", "defer"}:
            pos = self._offset()
            end = _SCRIPT_END.match(self.html, pos + len(self.get_starttag_text()))
            if end:
                self.generated[pos] = (src.partition("?")[0].partition("#")[0], end.end())
        if path == HOSTED_SCRIPT:
            self.hosted_tags.append((self._offset(), self.get_starttag_text(), src))
        elif _root_entry(path, self.dist):
            self.root_count += 1
            self.keep.add(SCRIPT_NAME)

    def matches_insertion(self, original: str, snippet: str) -> bool:
        spans = list(_marker_spans(self.html, self))
        if len(spans) != 1:
            return False
        start, end, mark = spans[0]
        return (mark == MARK_START and self.html[start:end] == snippet
                and self.html[:start] + self.html[end:] == original)


def is_injected(html: str) -> bool:
    """只认来源安全、标记配对且包含本代受管标签的完整注入块。"""
    return any(mark == MARK_START for _, _, mark in _marker_spans(html))


def _unmanaged_page(page: _ScriptRefs, report: dict) -> Optional[_ScriptRefs]:
    """同步和停用都先验证原页及摘除结果，来源或结构不明时不动任何入口。"""
    if page.error:
        report["error"] = page.error
        return None
    if not page.marks:
        return page
    refs = _ScriptRefs(_strip_injection(page.html, page), page.dist)
    if refs.error or refs.marks:
        report["error"] = refs.error or "cannot safely strip index.html injection markers"
        return None
    return refs


def sync(dist_dir: Optional[Path] = None, source: Optional[Path] = None, *, hosted: bool = False) -> Dict[str, object]:
    """同步脚本文件并确保 index.html 里有注入标签。返回执行报告。

    与 remove() 互斥：两者都要写同一份 dist，交错执行会留下「块在脚本没了」的 404
    或「卸载后功能还在」的残留（见 _IO_LOCK 的说明）。
    """
    with _IO_LOCK:
        return _sync(dist_dir, source, hosted=hosted)


def _sync(dist_dir: Optional[Path], source: Optional[Path], *, hosted: bool) -> Dict[str, object]:
    src = Path(source) if source is not None else SOURCE_SCRIPT
    dist = Path(dist_dir) if dist_dir is not None else find_dist_dir()
    report: Dict[str, object] = {
        "dist": str(dist) if dist else None,
        "hosted": hosted,
        "script_written": False,
        "injected": False,
        "already": False,
        "error": None,
    }

    if dist is None or not dist.is_dir():
        report["error"] = "dist directory not found"
        return report
    if not src.is_file():
        report["error"] = "source script not found: %s" % src
        return report

    try:
        data = src.read_bytes()
    except OSError as exc:
        report["error"] = "read source script failed: %s" % exc
        return report

    index = dist / "index.html"
    if not index.is_file():
        # 先确认 index.html 在，再动 dist：目录残缺时不该往里丢一个没人引用的孤立脚本。
        report["error"] = "index.html not found in dist"
        return report

    try:
        html, st0, crlf = _load_index(index)
    except OSError as exc:
        report["error"] = "read index.html failed: %s" % exc
        return report
    except ValueError:
        report["error"] = "index.html is not valid UTF-8; refusing to modify it"
        return report

    page = _ScriptRefs(html, dist)
    refs = _unmanaged_page(page, report)
    if refs is None:
        return report
    stripped = refs.html
    entries = len(refs.hosted_tags) + refs.root_count
    if entries:
        report["manual"] = True
    if entries > 1:
        report["error"] = "index.html 有多个手工净化脚本入口，已保留原页和文件；请只保留一个入口"
        return report
    if refs.hosted_tags and not hosted:
        report["error"] = "manual script requires unavailable static hosting: %s" % HOSTED_SCRIPT
        return report
    script_version = _script_version(data)
    manifest_version = _manifest_version()
    version = script_version or manifest_version
    report["version"] = version
    if script_version and manifest_version and script_version != manifest_version:
        # 报告脚本和清单差异，不用清单覆盖脚本的版本。
        report["version_mismatch"] = {"script": script_version, "manifest": manifest_version}

    # 热重载未必改变清单版本。官方地址按文件内容换缓存键，旧入口保留原 URL 约定。
    cache_key = hashlib.sha256(data).hexdigest()[:16] if hosted else version
    snippet = make_snippet(cache_key, hosted=hosted)
    if report.get("manual"):
        candidate = refs
    elif page.matches_insertion(stripped, snippet):
        # 已有唯一有效块，即使其后另加了其他脚本，也不改变加载顺序。
        candidate = page
    else:
        candidate = _ScriptRefs(_insert_snippet(refs, snippet), dist)
        if not candidate.matches_insertion(stripped, snippet):
            report["error"] = "cannot verify a unique reversible injection in index.html"
            return report

    _clean_stale_tmp(dist / SCRIPT_NAME)
    _clean_stale_tmp(index)
    if refs.root_count or not hosted:
        _sync_root_script(dist / SCRIPT_NAME, data, report)
        if report["error"]:
            return report
    if candidate.html == html:
        report["already"] = True
        _drop_legacy_scripts(dist, candidate, report)
        return report

    # 写前复核：官方升级是用 UpdateTransaction 整目录 rename 替换 dist 的，
    # 若刚好处在"读完未写回"的窗口，写回去的旧 index.html 会和新的 assets 对不上（白屏）。
    if not _same_stat(index, st0):
        report["error"] = "index.html changed during sync; skipped this round"
        return report
    _backup_index(index, page, crlf, report)

    def _still_same() -> bool:
        return _same_stat(index, st0)

    try:
        # verify 在 os.replace 前一刻执行：建 tmp + 写文件 + fsync 的这段时间，
        # st0/st1 那次复核看不到，官方升级整目录 rename 落在里面就会被旧内容盖掉。
        if not _write_bytes(index, _encode_index(candidate.html, crlf), verify=_still_same):
            report["error"] = "index.html changed during sync; skipped this round"
            return report
        report["injected"] = True
    except OSError as exc:
        report["error"] = "write index.html failed: %s" % exc
    if report["injected"]:
        # 新文档里已没有旧块，旧脚本可以收了；上面的 already 分支同理。
        _drop_legacy_scripts(dist, candidate, report)
    return report


def remove(dist_dir: Optional[Path] = None) -> Dict[str, object]:
    """移除注入标签与脚本文件。

    与 sync() 互斥，理由见 _IO_LOCK。
    """
    with _IO_LOCK:
        return _remove(dist_dir)


def _index_references(index: Path) -> Tuple[Optional[set[str]], Optional[os.stat_result]]:
    """引用结论只对这次读取的页面有效，页面不明时不允许删除。"""
    try:
        html, st, _ = _load_index(index)
    except FileNotFoundError:
        return set(), None
    except (OSError, ValueError):
        return None, None
    page = _ScriptRefs(html, index.parent)
    if page.error:
        return None, st
    if page.marks:
        return {SCRIPT_NAME, *LEGACY_SCRIPT_NAMES}, st
    return page.keep, st


def _remove(dist_dir: Optional[Path] = None) -> Dict[str, object]:
    """移除注入标签与脚本文件。"""
    dist = Path(dist_dir) if dist_dir is not None else find_dist_dir()
    report: Dict[str, object] = {
        "dist": str(dist) if dist else None,
        "index_cleaned": False,
        "script_removed": False,
        "error": None,
    }
    if dist is None or not dist.is_dir():
        report["error"] = "dist directory not found"
        return report

    index = dist / "index.html"
    html = None
    if index.is_file():
        try:
            html, st0, crlf = _load_index(index)
        except OSError as exc:
            report["error"] = "read index.html failed: %s" % exc
        except ValueError:
            report["error"] = "index.html is not valid UTF-8; refusing to modify it"
    # 读出来的文档换行已归一化成 \n，清完按原风格写回；没有标记的文件一个字节都不动
    page = _ScriptRefs(html, dist) if html is not None else None
    if page is not None and (page.error or page.marks):
        refs = _unmanaged_page(page, report)
        if refs is None:
            return report
        cleaned = refs.html
        if not _same_stat(index, st0):
            report["error"] = "index.html changed during remove; skipped"
        else:
            try:
                if _write_bytes(index, _encode_index(cleaned, crlf), verify=lambda: _same_stat(index, st0)):
                    report["index_cleaned"] = True
                else:
                    report["error"] = "index.html changed during remove; skipped"
            except OSError as exc:
                report["error"] = "clean index.html failed: %s" % exc

    # 旧版留下的脚本也一并清掉：改名之后它已无人引用，留着只会让下次排查多一个迷惑项。
    targets = [dist / SCRIPT_NAME] + [dist / name for name in LEGACY_SCRIPT_NAMES]
    # index.html 只读一次：UNC 共享上每读一次都是一次网络往返，而这里最多要查两份脚本
    refs, page_stat = _index_references(index)
    unreadable = False
    still_referenced = []
    for target in targets:
        if not target.is_file():
            continue
        if refs is None:
            # 读不出 index 就不知道有没有人在用这份脚本，宁可留着（无害冗余）
            unreadable = True
        elif target.name in refs:
            still_referenced.append(target.name)
        else:
            try:
                if _remove_owned(target, report, page_stat):
                    report["script_removed"] = True
            except OSError as exc:
                report["error"] = "remove script failed: %s" % exc
    # 汇总而不是一路覆盖：新旧脚本可能一个删掉、一个因为还被引用而保留，
    # 只报最后一份的决定会让报告和磁盘实际状态对不上。
    if unreadable and not still_referenced:
        report["script_kept"] = "index.html unreadable; script kept"
    elif still_referenced:
        report["script_kept"] = "index.html still references %s" % ", ".join(still_referenced)

    # 写入中途失败或进程被杀可能留下临时文件（名字带 pid + uuid）。
    # 只清本进程的：别的进程可能正写着它自己那一份。
    _clean_stale_tmp(index)
    for target in targets:
        _clean_stale_tmp(target)
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        prog="injector.py",
        description="把「不感兴趣」前端脚本注入 KiraAI WebUI 产物目录（data/dist）。",
    )
    parser.add_argument("--dist", type=Path, default=None, help="手动指定 dist 目录")
    parser.add_argument("--remove", "-r", action="store_true", help="移除注入（恢复原状）")
    parser.add_argument("--store", action="store_true", help="按 manifest.json 重新生成 store.json（插件商店源）")
    args = parser.parse_args(argv)

    if args.store:
        if args.remove or args.dist is not None:
            parser.error("--store 不能和 --dist / --remove 一起用")
        try:
            path, data = write_store()
        except (OSError, ValueError) as exc:
            print(json.dumps({"error": "write store.json failed: %s" % exc}, ensure_ascii=False))
            return 1
        print(json.dumps({"store": str(path), "plugins": list(data["plugins"])}, ensure_ascii=False, indent=2))
        return 0

    started = time.time()
    report = remove(args.dist) if args.remove else sync(args.dist)
    report["action"] = "remove" if args.remove else "sync"
    report["elapsed_ms"] = int((time.time() - started) * 1000)
    try:
        sys.stdout.reconfigure(errors="replace")  # 非 UTF-8 控制台不要把 report 打成 traceback
    except Exception:
        pass
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if report.get("version_mismatch"):
        print(
            "warning: script version %s != manifest version %s (?v= 只会跟着脚本走)"
            % (
                report["version_mismatch"]["script"],
                report["version_mismatch"]["manifest"],
            ),
            file=sys.stderr,
        )
    return 1 if report.get("error") else 0


if __name__ == "__main__":
    raise SystemExit(main())
