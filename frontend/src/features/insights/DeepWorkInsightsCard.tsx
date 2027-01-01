import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';

import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import * as api from '@/lib/tauri';
import type { FocusTelemetrySummary } from '@/lib/types';

export function DeepWorkInsightsCard({ rangeDays }: { rangeDays: number }) {
  const locale = useLocaleStore((s) => s.locale);
  const isVi = locale === 'vi';
  const [summary, setSummary] = useState<FocusTelemetrySummary | null>(null);

  useEffect(() => {
    void api
      .getDeepWorkSummary(rangeDays)
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [rangeDays]);

  return (
    <Card className="fb-card-chart">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck size={15} style={{ color: 'var(--fb-primary)' }} />
              {isVi ? 'Deep Work Ratio (100% cục bộ)' : 'Deep Work Ratio (100% Local)'}
            </CardTitle>
            <CardDescription>
              {isVi
                ? 'Chỉ thống kê tên tiến trình khi bạn chủ động bật Context Tracking trong Cài đặt.'
                : 'Aggregates process names locally only when Context Tracking is opted in.'}
            </CardDescription>
          </div>
          <Badge variant="accent" className="tabular-nums text-xs">
            {summary ? `${summary.deepWorkRatio}%` : '—'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {!summary || summary.totalSecs === 0 ? (
          <p className="m-0 text-xs" style={{ color: 'var(--fb-on-surface-variant)' }}>
            {isVi
              ? 'Chưa có dữ liệu phiên Focus nào trong khoảng thời gian này.'
              : 'No tracked Focus telemetry recorded for this period yet.'}
          </p>
        ) : (
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex flex-wrap gap-3 tabular-nums">
              <span>
                {isVi ? 'Làm việc' : 'Work'}: <strong>{Math.round(summary.workSecs / 60)}m</strong>
              </span>
              <span>
                {isVi ? 'Xao nhãng' : 'Distraction'}:{' '}
                <strong>{Math.round(summary.distractionSecs / 60)}m</strong>
              </span>
              <span>
                {isVi ? 'Trung tính' : 'Neutral'}:{' '}
                <strong>{Math.round(summary.neutralSecs / 60)}m</strong>
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {summary.topApps.slice(0, 6).map((app) => (
                <Badge
                  key={`${app.appName}-${app.category}`}
                  variant={
                    app.category === 'work'
                      ? 'success'
                      : app.category === 'distraction'
                        ? 'danger'
                        : 'outline'
                  }
                  className="tabular-nums text-[10px]"
                >
                  {app.appName} · {Math.max(1, Math.round(app.durationSecs / 60))}m
                </Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
