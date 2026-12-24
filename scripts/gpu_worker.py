"""Persistent local HTTP worker for Qwen TTS and Whisper alignment.

Keeps the Qwen model loaded between slugs (and keeps Whisper loaded too when the GPU has
enough VRAM), avoiding repeated ~3 s model loads in `batch`. Started by the batch
orchestrator; requests are synchronous JSON POSTs on 127.0.0.1.

Usage: python scripts/gpu_worker.py --device cuda:0 [--keep-whisper auto|always|never]
Prints `WORKER_READY port=<n>` on startup. Endpoints: GET /health, POST /tts, POST /align
with body {"args": [<same CLI args as tts_qwen.py / align_whisper.py>]}.
"""
import argparse
import contextlib
import gc
import io
import json
import os
import select
import socket
import sys
import threading
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import torch

import align_whisper as aw
import tts_qwen as tq
from tts_utils import RequestCancelled


class GpuWorker:
    def __init__(self, device: str, keep_whisper: str, idle_timeout_sec: float = 60.0) -> None:
        self.device = device
        self.idle_timeout_sec = max(0.0, float(idle_timeout_sec))
        self.last_activity = time.monotonic()
        self.total_vram_gb = 0.0
        try:
            if device.startswith("cuda") and torch.cuda.is_available():
                props = torch.cuda.get_device_properties(torch.device(device))
                self.total_vram_gb = props.total_memory / 1024**3
        except Exception:  # noqa: BLE001
            self.total_vram_gb = 0.0
        if keep_whisper == "always":
            self.keep_whisper = True
        elif keep_whisper == "never":
            self.keep_whisper = False
        else:
            # Holding Qwen batch 8 + Whisper large-v3 together needs ~16 GB VRAM; on 12 GB
            # only Qwen stays resident and Whisper is loaded per alignment request.
            self.keep_whisper = self.total_vram_gb >= 15.0

        self.qwen = None
        self.qwen_sig = None
        self.qwen_ctx = None
        self.whisper = None
        self.whisper_sig = None
        self.whisper_ctx = None

    def _empty_cuda_cache(self) -> None:
        gc.collect()
        try:
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:  # noqa: BLE001
            pass

    def touch(self) -> None:
        self.last_activity = time.monotonic()

    def maybe_unload_idle(self, now: float | None = None) -> bool:
        """Free GPU memory when no /tts or /align request arrived for a while."""
        if self.idle_timeout_sec <= 0 or (self.qwen is None and self.whisper is None):
            return False
        current = time.monotonic() if now is None else now
        if current - self.last_activity < self.idle_timeout_sec:
            return False
        had_qwen = self.qwen is not None
        had_whisper = self.whisper is not None
        if had_qwen:
            self.unload_qwen()
        if had_whisper:
            self.unload_whisper()
        print(
            f"GPU-WORKER idle unload after {self.idle_timeout_sec:g}s: qwen={int(had_qwen)} whisper={int(had_whisper)}",
            flush=True,
        )
        return True

    def unload_whisper(self) -> None:
        self.whisper = None
        self.whisper_sig = None
        self.whisper_ctx = None
        self._empty_cuda_cache()

    def unload_qwen(self) -> None:
        self.qwen = None
        self.qwen_sig = None
        self.qwen_ctx = None
        self._empty_cuda_cache()

    def handle_tts(self, argv: list[str], cancel: Callable[[], bool] | None = None) -> None:
        self.touch()
        args = tq.parse_args(argv)
        use_cuda, device_obj, device_name = tq.prepare_device(args)
        # Speaker/instruct/reference only change the per-request prompt, not the loaded weights, so
        # switching voices between tasks does not reload Qwen. Reload only when the model setup changes.
        sig = (args.mode, args.model, args.device, args.dtype)
        if self.whisper is not None and not self.keep_whisper:
            self.unload_whisper()
        if self.qwen is None or sig != self.qwen_sig:
            if self.qwen is not None:
                self.unload_qwen()
            model, load_s = tq.load_model(args, device_obj)
            self.qwen = model
            self.qwen_sig = sig
            self.qwen_ctx = (use_cuda, device_obj, device_name)
        else:
            load_s = 0.0
            use_cuda, device_obj, device_name = self.qwen_ctx
        try:
            try:
                tq.run_job(args, self.qwen, device_obj, device_name, use_cuda, load_s, cancel)
            except RuntimeError as e:
                if "out of memory" not in str(e).lower() or self.whisper is None:
                    raise
                # If Whisper is resident on a 16 GB card and Qwen needs the memory, drop Whisper and retry once.
                print("GPU-WORKER unload Whisper after Qwen OOM", flush=True)
                self.unload_whisper()
                tq.run_job(args, self.qwen, device_obj, device_name, use_cuda, load_s, cancel)
        finally:
            self.touch()
            self._empty_cuda_cache()

    def _load_whisper(self, args):
        device_spec = args.device
        device, device_index, compute_type = aw.resolve_device(device_spec, args.compute_type)
        sig = (args.model, device_spec, compute_type)
        if self.whisper is not None and sig == self.whisper_sig:
            print(f"LOADED whisper in 0.0s device={device_spec} compute={compute_type} (cached)", flush=True)
            return self.whisper, sig, (device_spec, compute_type)
        if self.whisper is not None:
            self.unload_whisper()
        t0 = time.time()
        try:
            model = aw.WhisperModel(args.model, device=device, device_index=device_index, compute_type=compute_type)
        except RuntimeError as e:
            if "out of memory" not in str(e).lower() or self.qwen is None:
                raise
            # Keeping Qwen resident can leave too little VRAM for Whisper on 12 GB cards.
            print("GPU-WORKER unload Qwen before loading Whisper after OOM", flush=True)
            self.unload_qwen()
            model = aw.WhisperModel(args.model, device=device, device_index=device_index, compute_type=compute_type)
        print(
            f"LOADED whisper in {time.time() - t0:.1f}s device={device_spec} compute={compute_type}",
            flush=True,
        )
        self.whisper = model
        self.whisper_sig = sig
        self.whisper_ctx = (device_spec, compute_type)
        return model, sig, (device_spec, compute_type)

    def handle_align(self, argv: list[str], cancel: Callable[[], bool] | None = None) -> None:
        self.touch()
        args = aw.build_parser().parse_args(argv)
        model, _sig, (device_spec, compute_type) = self._load_whisper(args)
        job = json.loads(Path(args.job).read_text(encoding="utf-8"))
        segments = job["segments"]
        try:
            try:
                result = aw.execute_alignment(args, model, segments, device_spec, compute_type, cancel)
            except RuntimeError as e:
                if "out of memory" not in str(e).lower() or self.qwen is None:
                    raise
                print("GPU-WORKER unload Qwen after alignment OOM and retry", flush=True)
                self.unload_qwen()
                result = aw.execute_alignment(args, model, segments, device_spec, compute_type, cancel)
            aw.write_result(result, args.out)
            print("DONE", flush=True)
        finally:
            self.touch()
            if not self.keep_whisper and self.qwen is not None:
                self.unload_whisper()


class GpuWorkerHTTPServer(HTTPServer):
    worker: GpuWorker

    def service_actions(self) -> None:
        self.worker.maybe_unload_idle()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A002 - silence default access log
        return

    def _send(self, payload: dict) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except OSError:
            # The orchestrator was killed/cancelled and closed the socket.
            pass

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._send({"ok": True})
        else:
            self._send({"ok": False, "error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        worker: GpuWorker = self.server.worker  # type: ignore[attr-defined]
        log = io.StringIO()
        cancel = threading.Event()
        done = threading.Event()
        sock = self.connection

        def watch_client() -> None:
            # The TTS/align call blocks this handler thread; a helper thread notices when the
            # orchestrator process is killed/cancelled and lets long GPU loops stop early.
            while not done.is_set():
                try:
                    readable, _, _ = select.select([sock], [], [], 0.25)
                    if readable and not sock.recv(1, socket.MSG_PEEK):
                        cancel.set()
                        return
                except OSError:
                    cancel.set()
                    return

        watcher = threading.Thread(target=watch_client, daemon=True)
        watcher.start()
        try:
            length = int(self.headers.get("Content-Length", "0"))
            req = json.loads(self.rfile.read(length).decode("utf-8"))
            argv = req.get("args")
            if not isinstance(argv, list):
                raise ValueError("body must contain {'args': [...]}")
            started = time.time()
            with contextlib.redirect_stdout(log):
                if self.path == "/tts":
                    worker.handle_tts([str(a) for a in argv], cancel=cancel.is_set)
                elif self.path == "/align":
                    worker.handle_align([str(a) for a in argv], cancel=cancel.is_set)
                else:
                    raise ValueError(f"unknown endpoint {self.path}")
            self._send({"ok": True, "logs": log.getvalue(), "elapsedSec": round(time.time() - started, 2)})
        except RequestCancelled:
            self._send({"ok": False, "logs": log.getvalue(), "error": "cancelled"})
        except Exception as e:  # noqa: BLE001 - report failure to the orchestrator
            self._send({"ok": False, "logs": log.getvalue(), "error": f"{type(e).__name__}: {e}"})
        finally:
            done.set()
            watcher.join(timeout=1)
            worker.touch()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--device", default="cuda:0")
    ap.add_argument(
        "--keep-whisper",
        choices=["auto", "always", "never"],
        default=os.environ.get("GPU_WORKER_KEEP_WHISPER", "auto"),
        help="keep Whisper model loaded alongside Qwen (auto: only on GPUs with >=15 GB VRAM)",
    )
    ap.add_argument(
        "--idle-timeout-sec",
        type=float,
        default=float(os.environ.get("GPU_WORKER_IDLE_TIMEOUT_SEC", "60")),
        help="unload Qwen/Whisper models from VRAM after this many idle seconds (0 disables)",
    )
    ap.add_argument("--port", type=int, default=0)
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    worker = GpuWorker(args.device, args.keep_whisper, args.idle_timeout_sec)
    server = GpuWorkerHTTPServer(("127.0.0.1", args.port), Handler)
    server.worker = worker  # type: ignore[attr-defined]
    port = server.server_address[1]
    print(
        f"WORKER_READY port={port} device={args.device} keepWhisper={worker.keep_whisper} vramGb={worker.total_vram_gb:.1f} idleTimeoutSec={worker.idle_timeout_sec:g}",
        flush=True,
    )
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
