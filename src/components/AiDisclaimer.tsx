'use client';

import { AlertCircle } from 'lucide-react';

interface AiDisclaimerProps {
  compact?: boolean;
}

export function AiDisclaimer({ compact = false }: AiDisclaimerProps) {
  return (
    <div
      role="note"
      className={`no-print gt-surface-2 flex items-start gap-2.5 rounded-2xl border ${
        compact ? 'px-3.5 py-2.5 text-xs' : 'mt-4 px-4 py-3.5 text-xs sm:text-sm'
      }`}
    >
      <AlertCircle className="gt-text-muted mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="gt-text-2 leading-relaxed">
        <strong className="gt-text font-bold">AI Disclaimer:</strong>{' '}
        Global Twin uses AI to analyze and estimate product specs, prices, and
        regulatory context. AI can make mistakes and results may differ from
        reality — please verify labels, live store prices, and official specs
        before making purchasing decisions.
      </p>
    </div>
  );
}
