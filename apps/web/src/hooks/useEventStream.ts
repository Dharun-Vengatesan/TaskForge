import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getApiBaseUrl, getAuthToken, type JobEventItem } from "../lib/api";

export type SseConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected";

export function useEventStream() {
  const queryClient = useQueryClient();
  const [connectionState, setConnectionState] = useState<SseConnectionState>("connecting");
  const [liveEvents, setLiveEvents] = useState<JobEventItem[]>([]);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const lastEventIdRef = useRef<string | null>(null);

  useEffect(() => {
    let abortController: AbortController | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const handleSseEvent = (eventType: string, dataRaw: string, frameId: string | null) => {
      if (disposed || !dataRaw) return;

      if (eventType === "connected") {
        setConnectionState("connected");
        return;
      }

      if (eventType === "heartbeat") {
        const parsed = JSON.parse(dataRaw) as { timestamp?: string };
        setLastHeartbeatAt(parsed.timestamp ?? new Date().toISOString());
        setConnectionState("connected");
        return;
      }

      if (eventType === "job_event") {
        const eventData = JSON.parse(dataRaw) as JobEventItem;
        if (frameId) {
          lastEventIdRef.current = frameId;
        } else if (eventData.id) {
          lastEventIdRef.current = eventData.id;
        }

        setLiveEvents((prev) => {
          if (prev.some((item) => item.id === eventData.id)) {
            return prev;
          }
          return [eventData, ...prev].slice(0, 50);
        });

        void queryClient.invalidateQueries({ queryKey: ["metrics-summary"] });
        void queryClient.invalidateQueries({ queryKey: ["jobs"] });
        void queryClient.invalidateQueries({ queryKey: ["job-detail"] });
        void queryClient.invalidateQueries({ queryKey: ["queues"] });
        void queryClient.invalidateQueries({ queryKey: ["workers"] });
        void queryClient.invalidateQueries({ queryKey: ["analytics"] });
        void queryClient.invalidateQueries({ queryKey: ["execution-history"] });
        void queryClient.invalidateQueries({ queryKey: ["workflows"] });
        void queryClient.invalidateQueries({ queryKey: ["workflow-detail"] });
        void queryClient.invalidateQueries({ queryKey: ["workflow-execution"] });
      }
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      setConnectionState("reconnecting");
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        void connect();
      }, 3000);
    };

    const connect = async () => {
      if (disposed) return;
      abortController?.abort();
      const controller = new AbortController();
      abortController = controller;

      const cursorParam = lastEventIdRef.current
        ? `?lastEventId=${encodeURIComponent(lastEventIdRef.current)}`
        : "";
      const token = getAuthToken();

      try {
        const response = await fetch(`${getApiBaseUrl()}/api/v1/events${cursorParam}`, {
          method: "GET",
          headers: {
            Accept: "text/event-stream",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(lastEventIdRef.current ? { "Last-Event-ID": lastEventIdRef.current } : {}),
          },
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          scheduleReconnect();
          return;
        }

        setConnectionState("connected");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!disposed && !controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

          let sepIdx = buffer.indexOf("\n\n");
          while (sepIdx !== -1) {
            const rawFrame = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);

            let eventType = "message";
            let frameId: string | null = null;
            const dataLines: string[] = [];

            for (const line of rawFrame.split("\n")) {
              if (!line || line.startsWith(":")) continue;
              if (line.startsWith("event:")) eventType = line.slice(6).trim();
              else if (line.startsWith("id:")) frameId = line.slice(3).trim();
              else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
            }

            if (dataLines.length > 0) {
              handleSseEvent(eventType, dataLines.join("\n"), frameId);
            }

            sepIdx = buffer.indexOf("\n\n");
          }
        }

        if (!disposed && !controller.signal.aborted) {
          scheduleReconnect();
        }
      } catch {
        if (!disposed && !controller.signal.aborted) {
          scheduleReconnect();
        }
      }
    };

    const handleAuthChanged = () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      setConnectionState("connecting");
      void connect();
    };

    window.addEventListener("taskforge-auth-changed", handleAuthChanged);
    void connect();

    return () => {
      disposed = true;
      window.removeEventListener("taskforge-auth-changed", handleAuthChanged);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      abortController?.abort();
      setConnectionState("disconnected");
    };
  }, [queryClient]);

  return {
    connectionState,
    liveEvents,
    lastHeartbeatAt,
  };
}
