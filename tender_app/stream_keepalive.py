"""Keep a long streamed response alive while the server is busy.

Client review 14 Dec: the Bid response failed with "network error" after two to three minutes, while it was reading the
tender documents. That stage sends nothing until the AI answers, and the gateway in front of the app closes a response
that stays silent for that long. `keepalive` runs the stream's generator in a worker thread and, whenever it has been
quiet for `every` seconds, sends a small ping line, which the page ignores.

When the browser goes away, the worker's generator is closed at its next yield, exactly as before, so its own
GeneratorExit handling (the credit refund for an undelivered draft) still runs.
"""
from __future__ import annotations

import contextvars
import queue
import threading
from typing import Callable, Iterator

PING = '{"status": "ping"}\n'


def keepalive(make_gen: Callable[[], Iterator], every: float = 15.0, ping: str = PING,
              wrap: Callable[[Callable], Callable] | None = None) -> Iterator:
    """Yield what `make_gen()` yields, plus `ping` after each `every` seconds without output.

    `wrap` decorates the worker function before it is started; pass flask.copy_current_request_context so the
    generator still sees the request and session."""
    q: queue.Queue = queue.Queue()
    stop = threading.Event()

    def work():
        gen = None
        try:
            gen = make_gen()
            for item in gen:
                q.put(("item", item))
                if stop.is_set():
                    gen.close()  # GeneratorExit at the generator's yield, as when the server closed it directly
                    return
            q.put(("end", None))
        except BaseException as exc:  # noqa: BLE001 - handed to the reader, which raises it
            q.put(("error", exc))

    target = wrap(work) if wrap else work
    ctx = contextvars.copy_context()
    worker = threading.Thread(target=ctx.run, args=(target,), name="stream-keepalive", daemon=True)
    worker.start()
    try:
        while True:
            try:
                kind, value = q.get(timeout=every)
            except queue.Empty:
                yield ping
                continue
            if kind == "item":
                yield value
            elif kind == "end":
                return
            else:
                raise value
    finally:
        stop.set()
