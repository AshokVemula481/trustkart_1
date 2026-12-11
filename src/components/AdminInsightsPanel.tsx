import { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { AlertTriangle, PackagePlus, TrendingUp } from 'lucide-react';
import { formatINR, type AdminInsightsResponse } from '../types';

interface AdminInsightsPanelProps {
  insights: AdminInsightsResponse | null;
  onRestock: (productId: number, productName: string) => Promise<void>;
}

/**
 * Tier 3 Admin Insights Dashboard powered by Chart.js:
 *  1. 30-day actual INR revenue + 3-day Moving Average + 7-day OLS Linear Regression forecast
 *  2. Top-selling products by unit volume & INR revenue
 *  3. Actionable Low-Stock Alerts (stock <= 15) with live 1-click +20 restock
 */
export function AdminInsightsPanel({ insights, onRestock }: AdminInsightsPanelProps) {
  const forecastCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const topSellersCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [restockingId, setRestockingId] = useState<number | null>(null);

  // Chart 1: 30-Day Revenue, 3-Day Moving Average & 7-Day Linear Regression Forecast
  useEffect(() => {
    if (!insights || !forecastCanvasRef.current) return;

    const histLabels = insights.daily_sales.map((d) => d.label);
    const forecastLabels = insights.forecast_days.map((d) => d.label);
    const allLabels = [...histLabels, ...forecastLabels];

    const actualSeries: Array<number | null> = [
      ...insights.daily_sales.map((d) => d.revenue_inr),
      ...forecastLabels.map(() => null),
    ];
    const maSeries: Array<number | null> = [
      ...insights.daily_sales.map((d) => d.moving_avg_3d),
      ...forecastLabels.map(() => null),
    ];

    // Anchor forecast line cleanly on the final historical moving average point
    const lastHistValue =
      insights.daily_sales.length > 0
        ? insights.daily_sales[insights.daily_sales.length - 1].moving_avg_3d
        : 0;
    const forecastSeries: Array<number | null> = [
      ...insights.daily_sales.map((_, idx) =>
        idx === insights.daily_sales.length - 1 ? lastHistValue : null,
      ),
      ...insights.forecast_days.map((f) => f.predicted_revenue_inr),
    ];

    const chart = new Chart(forecastCanvasRef.current, {
      type: 'line',
      data: {
        labels: allLabels,
        datasets: [
          {
            label: 'Daily Revenue (₹)',
            data: actualSeries,
            borderColor: '#1B4332',
            backgroundColor: 'rgba(27, 67, 50, 0.08)',
            borderWidth: 2,
            pointRadius: 2.5,
            pointHoverRadius: 5,
            fill: true,
            tension: 0.25,
          },
          {
            label: '3-Day Moving Avg (₹)',
            data: maSeries,
            borderColor: '#575D54',
            borderWidth: 1.75,
            pointRadius: 0,
            tension: 0.35,
          },
          {
            label: '7-Day Linear Forecast (₹)',
            data: forecastSeries,
            borderColor: '#B0893E',
            backgroundColor: 'rgba(176, 137, 62, 0.10)',
            borderWidth: 2.25,
            borderDash: [6, 4],
            pointRadius: 3,
            pointBackgroundColor: '#B0893E',
            tension: 0.1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#575D54',
              font: { family: "'Plus Jakarta Sans', sans-serif", size: 11 },
              boxWidth: 14,
              padding: 16,
            },
          },
          tooltip: {
            backgroundColor: '#181A17',
            titleColor: '#FAF8F3',
            bodyColor: '#FAF8F3',
            padding: 10,
            callbacks: {
              label: (ctx) => {
                const v = ctx.parsed.y;
                if (v == null) return '';
                return `${ctx.dataset.label}: ₹${Math.round(v).toLocaleString('en-IN')}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: '#575D54',
              maxTicksLimit: 10,
              font: { family: "'JetBrains Mono', monospace", size: 10 },
            },
          },
          y: {
            beginAtZero: true,
            grid: { color: '#E5DEC9' },
            ticks: {
              color: '#575D54',
              font: { family: "'JetBrains Mono', monospace", size: 10 },
              callback: (val) => `₹${Number(val).toLocaleString('en-IN')}`,
            },
          },
        },
      },
    });

    return () => chart.destroy();
  }, [insights]);

  // Chart 2: Top Selling Products (Horizontal Bar Chart)
  useEffect(() => {
    if (!insights || !topSellersCanvasRef.current || insights.top_sellers.length === 0) return;

    const sellers = insights.top_sellers;
    const shortLabels = sellers.map((s) =>
      s.name.length > 28 ? `${s.name.slice(0, 26)}…` : s.name,
    );

    const chart = new Chart(topSellersCanvasRef.current, {
      type: 'bar',
      data: {
        labels: shortLabels,
        datasets: [
          {
            label: 'Units Sold',
            data: sellers.map((s) => s.units_sold),
            backgroundColor: sellers.map((_, idx) => (idx === 0 ? '#1B4332' : '#B0893E')),
            borderRadius: 6,
            barThickness: 20,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#181A17',
            padding: 10,
            callbacks: {
              label: (ctx) => {
                const item = sellers[ctx.dataIndex];
                if (!item) return '';
                return `${item.units_sold} units · ${formatINR(item.revenue_inr)} · Trust ${item.trust_score}/100`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: '#E5DEC9' },
            ticks: {
              stepSize: 1,
              color: '#575D54',
              font: { family: "'JetBrains Mono', monospace", size: 10 },
            },
          },
          y: {
            grid: { display: false },
            ticks: {
              color: '#181A17',
              font: { family: "'Plus Jakarta Sans', sans-serif", size: 11 },
            },
          },
        },
      },
    });

    return () => chart.destroy();
  }, [insights]);

  if (!insights) {
    return <div className="mt-6 h-72 bg-[#F3EFE6] rounded-xl animate-pulse" />;
  }

  const slopeSign = insights.slope_per_day_inr >= 0 ? '+' : '';

  return (
    <div className="mt-6 space-y-8">
      {/* Executive Forecast Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5DEC9] rounded-xl p-5">
          <p className="text-xs text-[#575D54]">30-Day Gross Revenue</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#181A17]">
            {formatINR(insights.total_30d_revenue_inr)}
          </p>
          <p className="mt-1 text-xs text-[#575D54] font-mono tabular-nums">
            {insights.total_30d_units} total units fulfilled
          </p>
        </div>

        <div className="bg-white border border-[#E5DEC9] rounded-xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#575D54]">Next 7-Day Forecast (OLS)</p>
            <TrendingUp className="w-4 h-4 text-[#8C6826]" aria-hidden="true" />
          </div>
          <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#1B4332]">
            {formatINR(insights.projected_7d_revenue_inr)}
          </p>
          <p className="mt-1 text-xs text-[#575D54] font-mono tabular-nums">
            Trend slope: {slopeSign}₹{insights.slope_per_day_inr}/day
          </p>
        </div>

        <div className="bg-white border border-[#E5DEC9] rounded-xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#575D54]">Low-Stock Alerts</p>
            <AlertTriangle className="w-4 h-4 text-[#9E2A2B]" aria-hidden="true" />
          </div>
          <p className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#9E2A2B]">
            {insights.low_stock_alerts.length}
          </p>
          <p className="mt-1 text-xs text-[#575D54]">
            Products at or below {insights.low_stock_threshold} units remaining
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-[#E5DEC9] rounded-xl p-6">
          <div className="mb-4">
            <h2 className="font-serif text-xl font-medium text-[#181A17]">
              Demand Forecast &amp; Moving Average
            </h2>
            <p className="mt-0.5 text-xs text-[#575D54]">
              30-day INR sales curve smoothed with a 3-day moving average and projected 7 days via Ordinary Least Squares linear regression.
            </p>
          </div>
          <div className="h-[300px]">
            <canvas ref={forecastCanvasRef} aria-label="Demand forecast chart" />
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-[#E5DEC9] rounded-xl p-6">
          <div className="mb-4">
            <h2 className="font-serif text-xl font-medium text-[#181A17]">
              Top Selling Products
            </h2>
            <p className="mt-0.5 text-xs text-[#575D54]">
              Highest-velocity SKUs ranked by units ordered across verified customer baskets.
            </p>
          </div>
          {insights.top_sellers.length === 0 ? (
            <p className="text-sm text-[#575D54] py-12 text-center">No order volume recorded yet.</p>
          ) : (
            <div className="h-[300px]">
              <canvas ref={topSellersCanvasRef} aria-label="Top selling products bar chart" />
            </div>
          )}
        </section>
      </div>

      {/* Low-Stock Alerts Action Table */}
      <section className="bg-white border border-[#E5DEC9] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5DEC9] bg-[#F3EFE6]/50 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg font-medium text-[#181A17]">
              Low-Stock Restock Alerts (≤ {insights.low_stock_threshold} units)
            </h2>
            <p className="text-xs text-[#575D54]">
              Replenish fast-moving listings before they drop out of budget planner and catalog results.
            </p>
          </div>
          <span className="text-xs font-mono text-[#9E2A2B] font-semibold">
            {insights.low_stock_alerts.length} SKU(s) require attention
          </span>
        </div>

        {insights.low_stock_alerts.length === 0 ? (
          <p className="p-8 text-sm text-[#1B4332]">
            All catalog inventory is healthy above the {insights.low_stock_threshold}-unit threshold.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E5DEC9] text-xs text-[#575D54]">
                  <th className="py-3 px-6 font-medium">Product</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">MRP</th>
                  <th className="py-3 px-4 font-medium text-right">Trust</th>
                  <th className="py-3 px-4 font-medium text-right">Stock Left</th>
                  <th className="py-3 px-6 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5DEC9]/70">
                {insights.low_stock_alerts.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAF8F3]">
                    <td className="py-3.5 px-6">
                      <p className="font-medium text-[#181A17]">{item.name}</p>
                      <p className="text-xs text-[#575D54]">{item.brand}</p>
                    </td>
                    <td className="py-3.5 px-4 capitalize text-[#575D54]">{item.category}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                      {formatINR(item.price_inr)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#1B4332] font-medium">
                      {item.trust_score}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#9E2A2B]">
                      {item.stock} left
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        disabled={restockingId === item.id}
                        onClick={async () => {
                          setRestockingId(item.id);
                          try {
                            await onRestock(item.id, item.name);
                          } finally {
                            setRestockingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FAF8F3] bg-[#1B4332] hover:bg-[#143326] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{restockingId === item.id ? 'Restocking…' : 'Restock +20'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
