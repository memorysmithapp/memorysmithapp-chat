import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, type UsageReport } from '../api';
import type { WorkspaceData } from './Workspace';

/** What the subscription used in a month: tokens and estimated cost, per model and per conversation. */
export function Usage({ data }: { data: WorkspaceData }) {
  const { t } = useTranslation();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [report, setReport] = useState<UsageReport | null>(null);

  useEffect(() => {
    void api<UsageReport>(`/api/usage?month=${month}`).then(setReport);
  }, [month]);

  const titleOf = (id: string) => data.conversations.find((c) => c.id === id)?.title ?? t('usage.deleted');

  return (
    <div className="panel">
      <h2>{t('usage.title')}</h2>
      <label>
        {t('usage.monthLabel')} <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      {report && (
        <>
          <p>{t('usage.summary', { used: dollars(report.total.costUsd), quota: dollars(report.quotaUsd), renews: report.renewsOn })}</p>
          <p className="muted small">{t('usage.estimate')}</p>
          <table>
            <thead>
              <tr>
                <th>{t('model')}</th>
                <th>{t('usage.calls')}</th>
                <th>{t('usage.input')}</th>
                <th>{t('usage.output')}</th>
                <th>{t('usage.cost')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(report.byModel).map(([model, totals]) => (
                <tr key={model}>
                  <td>{model}</td>
                  <td>{totals.calls}</td>
                  <td>{totals.inputTokens.toLocaleString()}</td>
                  <td>{totals.outputTokens.toLocaleString()}</td>
                  <td>{dollars(totals.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>{t('conversation.plural')}</h3>
          <table>
            <tbody>
              {Object.entries(report.byConversation)
                .sort((a, b) => b[1].costUsd - a[1].costUsd)
                .map(([id, totals]) => (
                  <tr key={id}>
                    <td>{titleOf(id)}</td>
                    <td>{totals.calls}</td>
                    <td>{dollars(totals.costUsd)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
