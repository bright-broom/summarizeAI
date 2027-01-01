"""録音・文字起こし・要約の異常系（マイク不可・モデル破損・強制終了）のテスト。"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from speech_summarizer_ai.controllers import recording_controller as rc
from speech_summarizer_ai.data import meetings_repository as db
from speech_summarizer_ai.domain.meeting import ProgressStatus


@pytest.fixture
def ctl(qapp, tmp_path):
    db.ensure_database(tmp_path)
    c = rc.RecordingController(tmp_path)
    c.warnings = []
    c.finished = []
    c.message_warning_requested.connect(lambda _t, b: c.warnings.append(b))
    c.meeting_summarization_finished.connect(c.finished.append)
    yield c
    c.shutdown_for_quit()


def _record_until_stopped(stop, slot, **_k):
    stop.wait(10)


def _stt_until_stopped(*, stop_event, **_k):
    stop_event.wait(10)


def _status(ctl) -> ProgressStatus:
    return db.list_meetings(ctl.project_root)[0].progress_status


@pytest.mark.parametrize("raises", [False, True])
def test_recording_stops_and_warns_when_mic_fails(ctl, wait_until, monkeypatch, raises) -> None:
    def fail(stop, slot, **_k):
        if raises:
            raise OSError("no input device")
        slot[0] = "no input device"

    monkeypatch.setattr(rc.audio_backend, "run_recording_session", fail)
    monkeypatch.setattr(rc, "run_realtime_transcription_loop", _stt_until_stopped)
    ctl.toggle_recording()
    assert wait_until(lambda: ctl.finished)
    assert not ctl.is_recording()
    assert ctl.recording_controls_interactive()
    assert len(ctl.warnings) == 1 and "no input device" in ctl.warnings[0]
    assert _status(ctl) is ProgressStatus.FAILED


def test_recording_stops_when_stt_dies(ctl, wait_until, monkeypatch) -> None:
    monkeypatch.setattr(rc.audio_backend, "run_recording_session", _record_until_stopped)
    monkeypatch.setattr(
        rc, "run_realtime_transcription_loop", lambda *, emit_error, **_k: emit_error("model broken")
    )
    ctl.toggle_recording()
    assert wait_until(lambda: ctl.finished)
    assert not ctl.is_recording()
    assert ctl.recording_controls_interactive()  # 次の録音を始められる
    assert len(ctl.warnings) == 1 and "model broken" in ctl.warnings[0]
    assert _status(ctl) is ProgressStatus.FAILED


def test_stt_errors_with_no_transcript_are_reported(ctl, wait_until, monkeypatch) -> None:
    def stt(*, stop_event, emit_error, **_k):
        emit_error("decode error")
        stop_event.wait(10)

    monkeypatch.setattr(rc.audio_backend, "run_recording_session", _record_until_stopped)
    monkeypatch.setattr(rc, "run_realtime_transcription_loop", stt)
    ctl.toggle_recording()
    ctl.toggle_recording()
    assert wait_until(lambda: ctl.finished)
    assert _status(ctl) is ProgressStatus.FAILED
    assert len(ctl.warnings) == 1 and "decode error" in ctl.warnings[0]


def test_status_is_saved_before_modal_warning(ctl, wait_until, monkeypatch) -> None:
    """警告はモーダル。表示中に状態が古いままだと、後から FAILED で上書きされる。"""
    seen: list[ProgressStatus] = []
    ctl.message_warning_requested.connect(lambda *_: seen.append(_status(ctl)))

    def fail(stop, slot, **_k):
        slot[0] = "x"

    monkeypatch.setattr(rc.audio_backend, "run_recording_session", fail)
    monkeypatch.setattr(rc, "run_realtime_transcription_loop", _stt_until_stopped)
    ctl.toggle_recording()
    assert wait_until(lambda: ctl.finished)
    assert seen == [ProgressStatus.FAILED]


def test_normal_recording_is_summarized(ctl, wait_until, monkeypatch, capsys) -> None:
    def stt(*, stop_event, emit_text, **_k):
        emit_text("極秘の発言です", 1.0)
        stop_event.wait(10)

    monkeypatch.setattr(rc.audio_backend, "run_recording_session", _record_until_stopped)
    monkeypatch.setattr(rc, "run_realtime_transcription_loop", stt)
    monkeypatch.setattr(ctl, "_ensure_foundry_summarizer_loaded", lambda: None)
    monkeypatch.setattr(
        rc, "summarize_meeting_from_paragraphs", lambda *_: SimpleNamespace(title="件名", summary="要約。")
    )
    ctl.toggle_recording()
    ctl.toggle_recording()
    assert wait_until(lambda: ctl.finished)
    rec = db.get_meeting(ctl.project_root, ctl.finished[0])
    assert (rec.title, rec.summary, rec.progress_status) == ("件名", "要約。", ProgressStatus.SUCCESS)
    assert ctl.warnings == []
    # 会議の内容をログファイル（標準出力）へ残さない
    assert "極秘" not in capsys.readouterr().out


def test_empty_summary_is_failure_so_it_can_be_retried(ctl, wait_until, monkeypatch) -> None:
    mid = db.insert_meeting_for_recording(ctl.project_root)
    db.append_paragraph_line(ctl.project_root, mid, "00:00:01", "本文")
    monkeypatch.setattr(ctl, "_ensure_foundry_summarizer_loaded", lambda: None)
    monkeypatch.setattr(
        rc, "summarize_meeting_from_paragraphs", lambda *_: SimpleNamespace(title="", summary=" ")
    )
    assert ctl.retry_summarization(mid)
    assert wait_until(lambda: ctl.finished)
    assert _status(ctl) is ProgressStatus.FAILED


def test_interrupted_meetings_are_recovered_on_startup(tmp_path) -> None:
    db.ensure_database(tmp_path)
    ids = []
    for status, line in (
        (ProgressStatus.RECORDING, True), (ProgressStatus.SUMMARIZING, True),
        (ProgressStatus.RECORDING, False), (ProgressStatus.SUCCESS, True),
    ):
        mid = db.insert_meeting_for_recording(tmp_path)
        if line:
            db.append_paragraph_line(tmp_path, mid, "00:00:01", "本文")
        db.update_meeting_progress_status(tmp_path, mid, status)
        ids.append(mid)
    assert db.recover_interrupted_meetings(tmp_path) == 3
    got = [db.get_meeting(tmp_path, i).progress_status for i in ids]
    F, S = ProgressStatus.FAILED, ProgressStatus.SUCCESS
    assert got == [F, F, S, S]
