import React from 'react';

/**
 * OnboardingStep
 * Renders a single accessible, mobile-responsive onboarding step card with optional role-relevant guidance.
 */
export default function OnboardingStep({
  icon: Icon,
  iconColorClass = 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
  title,
  description,
  bullets = [],
  roleTip = null,
}) {
  return (
    <div className="flex flex-col items-center text-center space-y-4">
      {Icon && (
        <div className={`p-4 rounded-2xl border ${iconColorClass}`} aria-hidden="true">
          <Icon className="w-8 h-8 sm:w-9 sm:h-9" />
        </div>
      )}

      <div className="space-y-2 max-w-md">
        <h3 className="text-lg sm:text-xl font-bold text-white break-words">{title}</h3>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed break-words">{description}</p>
      </div>

      {bullets.length > 0 && (
        <ul className="w-full max-w-md text-left space-y-1.5 bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 text-xs text-slate-300">
          {bullets.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="text-cyan-400 font-bold shrink-0" aria-hidden="true">•</span>
              <span className="break-words">{item}</span>
            </li>
          ))}
        </ul>
      )}

      {roleTip && (
        <div className="w-full max-w-md rounded-xl bg-cyan-500/10 border border-cyan-500/30 px-3.5 py-2.5 text-left text-[11px] text-cyan-200">
          <strong className="text-cyan-300">Role Tip: </strong>
          <span>{roleTip}</span>
        </div>
      )}
    </div>
  );
}
