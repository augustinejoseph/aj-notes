import type { LoanMonth } from "@/lib/loans";
import { formatMoney } from "@/lib/expenses";

export function LoanCharts({
  amount,
  startMonth,
  ledger,
  forecast,
}: {
  amount: number;
  startMonth: string;
  ledger: LoanMonth[];
  forecast: LoanMonth[];
}) {
  const history = [{ month: startMonth, balance: amount }, ...ledger];
  const points = [...history, ...forecast];
  const max = Math.max(amount, ...points.map((p) => p.balance), 1);
  const x = (i: number) => 52 + (i / Math.max(points.length - 1, 1)) * 488;
  const y = (balance: number) => 160 - (balance / max) * 136;
  const line = (values: typeof history, offset: number) =>
    values.map((p, i) => `${x(i + offset)},${y(p.balance)}`).join(" ");
  const principal = ledger.reduce((sum, m) => sum + m.principalPaid, 0);
  const interest = ledger.reduce((sum, m) => sum + m.interestPaid, 0);
  const total = principal + interest;
  return (
    <div className="loan-charts">
      <section className="loan-chart" aria-label="Principal balance chart">
        <h3>Principal balance</h3>
        <div className="chart-legend">
          <span>● Recorded</span>
          {forecast.length > 0 && <span>┄ Projected</span>}
        </div>
        <svg
          viewBox="0 0 560 200"
          role="img"
          aria-label={`Principal balance from ${formatMoney(amount)} to ${formatMoney(points.at(-1)!.balance)}. ${forecast.length ? "Dashed line shows projected balances." : "Recorded balances only."}`}
        >
          {[0, 0.5, 1].map((fraction) => (
            <g key={fraction}>
              <line
                x1="52"
                x2="540"
                y1={y(max * fraction)}
                y2={y(max * fraction)}
                className="chart-grid"
              />
              <text x="45" y={y(max * fraction) + 4} textAnchor="end">
                {new Intl.NumberFormat("en-IN", {
                  notation: "compact",
                  maximumFractionDigits: 1,
                }).format((max * fraction) / 100)}
              </text>
            </g>
          ))}
          <polyline points={line(history, 0)} className="chart-history" />
          {forecast.length > 0 && (
            <polyline
              points={line([history.at(-1)!, ...forecast], history.length - 1)}
              className="chart-forecast"
            />
          )}
          <text x="52" y="188">
            {startMonth}
          </text>
          <text x="540" y="188" textAnchor="end">
            {points.at(-1)!.month}
          </text>
        </svg>
        <small>
          Balance in ₹ · Monthly estimates. Full figures are in the ledger
          below.
        </small>
      </section>
      <section className="loan-chart" aria-label="Payments breakdown chart">
        <h3>Payments breakdown</h3>
        <strong>{formatMoney(total)}</strong>
        <p className="chart-caption">Total recorded payments</p>
        {total > 0 ? (
          <div
            className="payment-chart"
            role="img"
            aria-label={`Principal ${formatMoney(principal)}, interest ${formatMoney(interest)}`}
          >
            <span style={{ width: `${(principal / total) * 100}%` }} />
            <span style={{ width: `${(interest / total) * 100}%` }} />
          </div>
        ) : (
          <p className="chart-caption">
            Record a payment to see the breakdown.
          </p>
        )}
        <dl className="payment-legend">
          <div>
            <dt>● Principal</dt>
            <dd>{formatMoney(principal)}</dd>
          </div>
          <div>
            <dt>● Interest</dt>
            <dd>{formatMoney(interest)}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
