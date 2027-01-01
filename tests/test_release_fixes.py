"""要約の整形・マイク切断・モデル取得・更新ダイアログ・設定保存・ログのテスト。"""

from __future__ import annotations

import shutil
import sys
import threading
import time
import types
from pathlib import Path

import httpx
import pytest

from speech_summarizer_ai import updater
from speech_summarizer_ai.llm import foundry_local as fl


# ---------------------------------------------------------------- 要約の整形
def test_finalize_keeps_paragraphs_and_short_sentences() -> None:
    text = "本会議では進捗を確認した。\n\nまず、現状の共有があった。了承された。\n\n次回は来週である。"
    assert fl._finalize_refine_segment(text) == text


def test_finalize_drops_repeats_and_cut_off_tail() -> None:
    assert fl._finalize_refine_segment("同じ文章です。同じ文章です。\n\n次の段落。途中で切れ") == (
        "同じ文章です。\n\n次の段落。"
    )


class _ScriptedClient:
    def __init__(self, reply) -> None:
        self.settings = types.SimpleNamespace(temperature=0.0, max_tokens=0)
        self._reply = reply

    def complete_streaming_chat(self, messages):
        text = self._reply(messages)
        yield types.SimpleNamespace(
            choices=[types.SimpleNamespace(delta=types.SimpleNamespace(content=text))]
        )


def _summarizer(reply, tmp_path) -> fl.FoundryLocalSummarizer:
    s = fl.FoundryLocalSummarizer(project_root=tmp_path)
    client = _ScriptedClient(reply)
    s._model = types.SimpleNamespace(get_chat_client=lambda: client)
    s._loaded = True
    return s


def test_chunk_with_broken_json_is_not_dropped(tmp_path, capsys) -> None:
    """長い会議で一部の区間だけ抽出に失敗しても、その区間の内容を要約に残す。"""
    notes: list[str] = []

    def reply(messages):
        system, user = messages[0]["content"], messages[-1]["content"]
        if system == fl.DEFAULT_MAP_EXTRACT_SYSTEM_PROMPT:
            return "壊れた出力" if "後半" in user else '{"key_facts": ["前半の事実"]}'
        if "後半の発言" in user:
            return "後半の要点。"
        notes.append(user)
        return "最終要約。"

    s = _summarizer(reply, tmp_path)
    out = s.summarize_transcript_map_reduce("前半の発言\n後半の発言", chunk_size=8)
    assert out.text == "最終要約。"
    assert "前半の事実" in notes[0] and "後半の要点" in notes[0]
    assert "壊れた出力" not in capsys.readouterr().out


def test_summary_without_full_stop_is_kept(tmp_path) -> None:
    s = _summarizer(lambda m: "- 予算を確認\n- 来週までに提出", tmp_path)
    assert "予算を確認" in s.summarize_transcript_map_reduce("発言").text


# ---------------------------------------------------------------- マイク
def test_capture_loop_gives_up_when_mic_is_gone(monkeypatch) -> None:
    from speech_summarizer_ai.audio import backend

    monkeypatch.setattr(backend, "_MIC_LOST_SECONDS", 0.1)
    reads = iter([b"\0\0" * 1024])  # 1 回読めたあとに外れる

    def read(*_a, **_k):
        for data in reads:
            return data
        raise OSError("gone")

    mic = types.SimpleNamespace(read=read)
    stop = threading.Event()
    threading.Timer(3, stop.set).start()
    with pytest.raises(RuntimeError, match="マイク"):
        backend.capture_loop(mic, None, 1, 48000, 0, 48000, stop, None)
    assert not stop.is_set()


def test_capture_loop_waits_for_first_audio(monkeypatch) -> None:
    """マイク許可ダイアログの表示中（まだ 1 回も音が届いていない間）は打ち切らない。"""
    from speech_summarizer_ai.audio import backend

    monkeypatch.setattr(backend, "_MIC_LOST_SECONDS", 0.05)

    def read(*_a, **_k):
        raise OSError("not yet")

    stop = threading.Event()
    threading.Timer(0.4, stop.set).start()
    backend.capture_loop(types.SimpleNamespace(read=read), None, 1, 48000, 0, 48000, stop, None)
    assert stop.is_set()


def _mac_stream(available):
    from speech_summarizer_ai.audio import mac_pyaudio_compat as mac

    class Raw:
        active = True

        def __init__(self, **_k):
            self.calls = []

        def start(self):
            pass

        @property
        def read_available(self):
            return available()

        def read(self, n):
            self.calls.append(n)
            return b"\1\0" * n, False

    sd = types.SimpleNamespace(RawInputStream=Raw)
    return mac, mac._InputStream(sd, channels=1, rate=48000, frames=1024, device=0)


def test_mac_read_collects_partial_blocks() -> None:
    _mac, st = _mac_stream(lambda: 300)
    assert len(st.read(1024)) == 2048
    assert st._stream.calls == [300, 300, 300, 124]


def test_mac_read_does_not_hang_when_device_stops(monkeypatch) -> None:
    mac, st = _mac_stream(lambda: 0)
    monkeypatch.setattr(mac, "_READ_TIMEOUT_SECONDS", 0.05)
    t0 = time.monotonic()
    with pytest.raises(OSError):
        st.read(1024)
    assert time.monotonic() - t0 < 2


def test_mac_audio_rescans_devices_for_each_recording(monkeypatch) -> None:
    """起動後に接続したマイクや、変更した既定デバイスを使えるようにする。"""
    from speech_summarizer_ai.audio import mac_pyaudio_compat as mac

    calls: list[str] = []
    sd = types.ModuleType("sounddevice")
    sd._terminate = lambda: calls.append("terminate")
    sd._initialize = lambda: calls.append("initialize")
    monkeypatch.setitem(sys.modules, "sounddevice", sd)
    mac.PyAudio()
    assert calls == ["terminate", "initialize"]


# ---------------------------------------------------------------- モデル取得
def test_interrupted_stt_download_is_not_ready(monkeypatch, tmp_path) -> None:
    from speech_summarizer_ai.platform_utils import paths
    from speech_summarizer_ai.stt import model_downloader as md
    from speech_summarizer_ai.stt.model_layout import is_stt_model_directory_ready

    target = paths.stt_model_directory(tmp_path, "base")
    monkeypatch.setattr(md, "HfApi", lambda: None)
    monkeypatch.setattr(md, "_fetch_ordered_repo_files", lambda *_: ("rev", []))

    def interrupted(*_a, **_k):
        (target / "model.bin").write_bytes(b"x")  # 本体だけ取れて辞書が無い
        raise ValueError("stopped")

    monkeypatch.setattr(md, "_download_repository_http", interrupted)
    with pytest.raises(ValueError):
        md.download_stt_model(tmp_path, "base")
    assert not is_stt_model_directory_ready(target)

    monkeypatch.setattr(md, "_download_repository_http", lambda *_a, **_k: None)
    md.download_stt_model(tmp_path, "base")
    assert is_stt_model_directory_ready(target)


def test_mlx_progress_survives_files_moving(monkeypatch, tmp_path) -> None:
    """取得中に一時ファイルが改名されて消えても、進捗の計算で落ちない。"""
    from speech_summarizer_ai.llm import mac_backend

    class Gone:
        def is_file(self):
            return True

        def stat(self):
            raise FileNotFoundError("moved")

    ok = tmp_path / "a"
    ok.write_bytes(b"12345")
    fake_dir = types.SimpleNamespace(rglob=lambda _p: [Gone(), ok])
    assert mac_backend._dir_bytes(fake_dir) == 5


def test_closing_download_dialog_exits_without_waiting(qapp, wait_until, monkeypatch, tmp_path) -> None:
    from PySide6.QtCore import QTimer

    from speech_summarizer_ai.ui.dialogs import startup_ai_models as su

    release = threading.Event()
    monkeypatch.setattr(su, "download_stt_model", lambda *_a, **_k: release.wait(5))

    class Exited(Exception):
        pass

    def fake_exit():
        raise Exited

    monkeypatch.setattr(su, "_exit_process_now", fake_exit)
    dlg = su.StartupModelsSetupDialog(tmp_path, ["base"], False)
    answers = iter([False, True])
    monkeypatch.setattr(dlg, "_confirm_abort", lambda: next(answers))
    closed: list[bool] = []

    def close_twice():
        dlg.close()
        closed.append(dlg.isVisible())  # 「続ける」を選んだら開いたまま
        dlg.close()

    QTimer.singleShot(100, close_twice)
    t0 = time.monotonic()
    with pytest.raises(Exited):
        dlg.start_and_exec()
    assert time.monotonic() - t0 < 3 and closed == [True]
    release.set()
    dlg._shutdown_download_thread()


# ---------------------------------------------------------------- 更新
def _info() -> updater.UpdateInfo:
    return updater.UpdateInfo("9.9", "v9.9", "", "", "a.dmg", "https://x/a.dmg", 1, None)


@pytest.fixture
def update_ui(qapp, monkeypatch):
    from PySide6.QtCore import QObject

    from speech_summarizer_ai.ui import update_prompt as up

    overlay = QObject()
    overlay.quit_called = []
    overlay._quit_application = lambda: overlay.quit_called.append(1)
    shown: list[tuple[str, str]] = []
    for kind in ("information", "warning"):
        monkeypatch.setattr(up.QMessageBox, kind, lambda _p, _t, b, k=kind: shown.append((k, b)))
    ctl = up.UpdateController(overlay)
    return types.SimpleNamespace(ctl=ctl, shown=shown, overlay=overlay, up=up)


def test_update_failure_is_shown(update_ui, wait_until, monkeypatch) -> None:
    def boom(*_a):
        raise RuntimeError("SHA-256 不一致")

    monkeypatch.setattr(updater, "prepare_update", boom)
    update_ui.ctl._begin_download(_info())
    assert wait_until(lambda: update_ui.shown, 3)
    assert update_ui.shown[0][0] == "warning" and "SHA-256" in update_ui.shown[0][1]


def test_cancel_while_preparing_does_not_install(update_ui, wait_until, monkeypatch, tmp_path) -> None:
    work = tmp_path / "work"
    work.mkdir()
    go = threading.Event()
    swapped: list[int] = []
    monkeypatch.setattr(updater, "prepare_update", lambda *_a: (go.wait(5), (work / "x.app", work))[1])
    monkeypatch.setattr(updater, "schedule_swap_and_relaunch", lambda *_a: swapped.append(1))
    update_ui.ctl._begin_download(_info())
    update_ui.ctl._dialog.canceled.emit()
    go.set()
    assert wait_until(lambda: not work.exists(), 3)
    assert not swapped and not update_ui.overlay.quit_called and not update_ui.shown


def test_successful_update_installs_and_quits(update_ui, wait_until, monkeypatch, tmp_path) -> None:
    swapped: list[int] = []
    monkeypatch.setattr(updater, "prepare_update", lambda *_a: (tmp_path / "x.app", tmp_path))
    monkeypatch.setattr(updater, "schedule_swap_and_relaunch", lambda *_a: swapped.append(1))
    update_ui.ctl._begin_download(_info())
    assert wait_until(lambda: update_ui.overlay.quit_called, 3)
    assert swapped == [1]


def test_manual_check_offline_does_not_claim_latest(update_ui, wait_until, monkeypatch) -> None:
    class Offline:
        def __init__(self, **_k):
            pass

        def get(self, *_a, **_k):
            raise httpx.ConnectError("offline")

        def close(self):
            pass

    monkeypatch.setattr(updater.httpx, "Client", Offline)
    update_ui.ctl.check(manual=True)
    assert wait_until(lambda: update_ui.shown, 3)
    assert update_ui.shown[0][0] == "warning" and "最新のバージョンです" not in update_ui.shown[0][1]
    update_ui.shown.clear()
    update_ui.ctl.check(manual=False)  # 自動確認の失敗は黙って次回に回す
    assert wait_until(lambda: not update_ui.ctl._busy, 3)
    assert not update_ui.shown


# ---------------------------------------------------------------- 設定・ログ
def test_stt_model_choice_is_remembered(qapp, tmp_path) -> None:
    from PySide6.QtCore import QObject

    from speech_summarizer_ai.ui.windows.meeting_summary_list import MeetingSummaryListWindow

    def open_list():
        host = QObject()
        host._save_dir = tmp_path
        host.folders = []
        host.set_live_stt_folder_name = host.folders.append
        return MeetingSummaryListWindow(host), host

    w, _ = open_list()
    w._voice_combo.setCurrentIndex(w._voice_combo.findData("small"))
    w2, host2 = open_list()
    assert w2._voice_combo.currentData() == "small" and host2.folders[-1] == "small"
    w2._voice_combo.setCurrentIndex(w2._voice_combo.findData("kotoba"))


def test_log_file_is_capped_and_old_transcripts_removed(tmp_path: Path) -> None:
    from speech_summarizer_ai.app import _tidy_log_file

    log = tmp_path / "a.log"
    log.write_text("start\n[STT 00:00:12] 極秘の発言\n[STT] VAD: x\n", encoding="utf-8")
    _tidy_log_file(log)
    assert log.read_text(encoding="utf-8") == "start\n[STT] VAD: x\n"
    log.write_text("あいう\n" * 1_000_000, encoding="utf-8")
    _tidy_log_file(log)
    assert 0 < log.stat().st_size <= 1_100_000
    shutil.rmtree(tmp_path)
    _tidy_log_file(log)  # 無くても落ちない
