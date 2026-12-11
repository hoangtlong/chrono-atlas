"use client";

import type { SynthesizeProgressEvent } from "./synthesizer";

/**
 * Đọc luồng SSE từ các endpoint AI của Studio (/api/studio/generate, /api/studio/expand),
 * xử lý chuẩn bộ đệm tách gói \n\n và ném lỗi rõ ràng khi gặp HTTP lỗi.
 */
export async function consumeStudioSseStream(params: {
  url: string;
  body: unknown;
  signal: AbortSignal;
  onEvent: (event: SynthesizeProgressEvent) => Promise<void> | void;
}): Promise<void> {
  const response = await fetch(params.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: params.signal,
    body: JSON.stringify(params.body),
  });

  if (!response.ok) {
    let errText = `Lỗi HTTP ${response.status}`;
    try {
      const errJson = (await response.json()) as { error?: string };
      if (errJson.error) errText = errJson.error;
    } catch {
      // Bỏ qua nếu response không phải JSON
    }
    throw new Error(errText);
  }

  if (!response.body) {
    throw new Error("Trình duyệt không nhận được luồng phản hồi SSE.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processFrame = async (frame: string) => {
    const lines = frame.split(/\r?\n/);
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;

    try {
      const parsed = JSON.parse(
        dataLines.join("\n"),
      ) as SynthesizeProgressEvent;
      await params.onEvent(parsed);
    } catch {
      // Bỏ qua frame JSON không hợp lệ
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      if (frame.trim()) {
        await processFrame(frame);
      }
    }
  }

  if (buffer.trim()) {
    await processFrame(buffer);
  }
}
