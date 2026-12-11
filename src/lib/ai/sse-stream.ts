import type { NextRequest } from "next/server";
import type { SynthesizeProgressEvent } from "./synthesizer";

/**
 * Tạo Response dạng SSE ReadableStream có AbortController nội bộ đồng bộ với
 * request.signal và callback cancel(), bảo vệ enqueue/close bằng cờ isClosed.
 */
export function createSseStreamResponse(
  request: NextRequest,
  task: (helpers: {
    signal: AbortSignal;
    send: (event: SynthesizeProgressEvent) => void;
  }) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const streamAbortController = new AbortController();
  let isClosed = false;

  const onRequestAbort = () => {
    streamAbortController.abort();
  };

  if (request.signal.aborted) {
    streamAbortController.abort();
  } else {
    request.signal.addEventListener("abort", onRequestAbort, { once: true });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const safeEnqueue = (event: SynthesizeProgressEvent) => {
        if (isClosed) return;
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
          );
        } catch {
          isClosed = true;
        }
      };

      const safeClose = () => {
        if (isClosed) return;
        isClosed = true;
        try {
          controller.close();
        } catch {
          // Stream đã đóng trước đó
        }
      };

      try {
        await task({
          signal: streamAbortController.signal,
          send: (event) => {
            if (!streamAbortController.signal.aborted) {
              safeEnqueue(event);
            }
          },
        });
      } catch (err) {
        const isAbort =
          streamAbortController.signal.aborted ||
          (err instanceof Error && err.name === "AbortError");

        if (!isAbort) {
          safeEnqueue({
            stage: "error",
            message:
              err instanceof Error
                ? err.message
                : "Đã xảy ra lỗi không xác định khi xử lý AI.",
          });
        }
      } finally {
        request.signal.removeEventListener("abort", onRequestAbort);
        safeClose();
      }
    },
    cancel() {
      isClosed = true;
      streamAbortController.abort();
      request.signal.removeEventListener("abort", onRequestAbort);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
