import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalyticsResponse } from "../lib/api";

interface AnalyticsChartsProps {
  data: AnalyticsResponse;
  compact?: boolean;
}

export function AnalyticsCharts({ data, compact = false }: AnalyticsChartsProps) {
  const height = compact ? 220 : 260;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="rounded-lg border border-border bg-card p-5">
        <h3 className="text-sm font-semibold mb-4">Jobs Processed Over Time</h3>
        <div style={{ width: "100%", height }}>
          <ResponsiveContainer>
            <AreaChart data={data.timeline}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="total"
                name="Total Jobs"
                stroke="#3b82f6"
                fill="#3b82f6"
                fillOpacity={0.2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-5">
        <h3 className="text-sm font-semibold mb-4">Success vs Failure</h3>
        <div style={{ width: "100%", height }}>
          <ResponsiveContainer>
            <BarChart data={data.timeline}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip />
              <Legend />
              <Bar dataKey="completed" name="Completed" stackId="a" fill="#10b981" />
              <Bar dataKey="failed" name="Failed" stackId="a" fill="#f43f5e" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {!compact && (
        <>
          <div className="rounded-lg border border-border bg-card p-5">
            <h3 className="text-sm font-semibold mb-4">Queue Throughput</h3>
            <div style={{ width: "100%", height }}>
              <ResponsiveContainer>
                <BarChart data={data.queueThroughput}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="queue" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="completed" name="Completed" fill="#10b981" />
                  <Bar dataKey="queued" name="Queued" fill="#f59e0b" />
                  <Bar dataKey="failed" name="Failed" fill="#f43f5e" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-5">
            <h3 className="text-sm font-semibold mb-4">Execution Duration Trends (ms)</h3>
            <div style={{ width: "100%", height }}>
              <ResponsiveContainer>
                <LineChart data={data.timeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="avgDurationMs"
                    name="Avg Duration (ms)"
                    stroke="#8b5cf6"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-5 lg:col-span-2">
            <h3 className="text-sm font-semibold mb-4">Worker Activity</h3>
            {data.workerActivity.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No workers recorded yet. Start <code>pnpm --filter @taskforge/worker dev</code> to
                capture worker activity.
              </div>
            ) : (
              <div style={{ width: "100%", height }}>
                <ResponsiveContainer>
                  <BarChart data={data.workerActivity}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="workerId"
                      tick={{ fontSize: 11 }}
                      stroke="hsl(var(--muted-foreground))"
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="processedCount" name="Processed" fill="#3b82f6" />
                    <Bar dataKey="failedCount" name="Failed" fill="#f43f5e" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
