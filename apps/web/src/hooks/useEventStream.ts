import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getApiBaseUrl, type JobEventItem } from "../lib/api";

export type SseConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected";

export function useEventStream() {
  const queryClient = useQueryClient();
  const [connectionState, setConnectionState] = useState<SseConnectionState>("connecting");
  const [liveEvents, setLiveEvents] = useState<JobEventItem[]>([]);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const lastEventIdRef = useRef<string | null>(null);

  useEffect(() => {
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) {
        return;
      }
      const cursorParam = lastEventIdRef.current
        ? `?lastEventId=${encodeURIComponent(lastEventIdRef.current)}`
        : "";
      source = new EventSource(`${getApiBaseUrl()}/api/v1/events${cursorParam}`);

      source.addEventListener("connected", () => {
        if (!disposed) {
          setConnectionState("connected");
        }
      });

      source.addEventListener("heartbeat", (ev) => {
        if (!disposed) {
          const parsed = JSON.parse((ev as MessageEvent).data) as { timestamp?: string };
          setLastHeartbeatAt(parsed.timestamp ?? new Date().toISOString());
          setConnectionState("connected");
        }
      });

      source.addEventListener("job_event", (ev) => {
        if (disposed) {
          return;
        }
        const msg = ev as MessageEvent<string>;
        const eventData = JSON.parse(msg.data) as JobEventItem;
        if (msg.lastEventId) {
          lastEventIdRef.current = msg.lastEventId;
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
      });

      source.onerror = () => {
        if (disposed) {
          return;
        }
        setConnectionState("reconnecting");
        source?.close();
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
        }
        reconnectTimer = setTimeout(() => {
          connect();
        }, 3000);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      source?.close();
      setConnectionState("disconnected");
    };
  }, [queryClient]);

  return {
    connectionState,
    liveEvents,
    lastHeartbeatAt,
  };
}
