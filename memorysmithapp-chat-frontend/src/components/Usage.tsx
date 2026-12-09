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
    <div className="page">
      <div className="page-heading">
        <h1>{t('usage.title')}</h1>
        <label className="field" style={{ width: 200 }}>
          <span className="field-label">{t('usage.monthLabel')}</span>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
      </div>
      {report && (
        <>
          <p className="page-intro">
            {t('usage.summary', { used: dollars(report.total.costUsd), quota: dollars(report.quotaUsd), renews: report.renewsOn })} {t('usage.estimate')}
          </p>
          <div className="card">
            <h2>{t('model')}</h2>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('model')}</th>
                  <th className="is-number">{t('usage.calls')}</th>
                  <th className="is-number">{t('usage.input')}</th>
                  <th className="is-number">{t('usage.output')}</th>
                  <th className="is-number">{t('usage.cost')}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(report.byModel).map(([model, totals]) => (
                  <tr key={model}>
                    <td>{model}</td>
                    <td className="is-number">{totals.calls}</td>
                    <td className="is-number">{totals.inputTokens.toLocaleString()}</td>
                    <td className="is-number">{totals.outputTokens.toLocaleString()}</td>
                    <td className="is-number">{dollars(totals.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card">
            <h2>{t('conversation.plural')}</h2>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('conversation.plural')}</th>
                  <th className="is-number">{t('usage.calls')}</th>
                  <th className="is-number">{t('usage.cost')}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(report.byConversation)
                  .sort((a, b) => b[1].costUsd - a[1].costUsd)
                  .map(([id, totals]) => (
                    <tr key={id}>
                      <td>{titleOf(id)}</td>
                      <td className="is-number">{totals.calls}</td>
                      <td className="is-number">{dollars(totals.costUsd)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
