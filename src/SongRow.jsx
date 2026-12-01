export default function SongRow({ title, artist, indexLabel, badge = null, actions, isSuggestion = false, suggestedBy = '', onReject = null }) {
  return (
    <div className={`relative rounded-2xl p-3.5 sm:p-4 flex flex-row justify-between items-center gap-3 overflow-hidden transition-all duration-200 ${
      isSuggestion
        ? 'bg-emerald-500/5 border border-emerald-500/30 hover:border-emerald-400/50 shadow-[0_0_16px_rgba(34,197,94,0.08)]'
        : 'bg-white/[0.03] border border-white/[0.07] hover:border-white/[0.14] hover:bg-white/[0.05]'
    }`}>

      {/* Suggestion accent line */}
      {isSuggestion && (
        <div className="absolute top-0 left-0 w-full h-0.5 bg-gradient-to-r from-emerald-400 to-teal-400 rounded-t-2xl" />
      )}

      {/* Song info */}
      <div className="flex items-center gap-3 overflow-hidden min-w-0 flex-1">
        {indexLabel && (
          <div className="flex-shrink-0 w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-sm font-bold text-[var(--blue)]">
            {indexLabel}
          </div>
        )}
        <div className="truncate min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h4 className="font-semibold text-white text-sm leading-tight truncate">{title}</h4>
            {badge}
          </div>
          <p className="text-white/40 text-xs font-medium uppercase tracking-widest truncate mt-0.5">
            {artist}
            {isSuggestion && suggestedBy ? ` · Suggested by ${suggestedBy}` : ''}
          </p>
        </div>
      </div>

      {/* Right-aligned action (3-dot kebab menu or custom action) */}
      <div className="flex items-center gap-2 z-10 flex-shrink-0">
        {isSuggestion && onReject && (
          <button
            onClick={onReject}
            className="bg-white/[0.04] text-white/50 hover:bg-red-500/20 hover:text-red-400 border border-white/[0.08] hover:border-red-500/30 px-2.5 py-2 text-[10px] font-bold uppercase tracking-widest rounded-xl transition-all"
          >
            Reject
          </button>
        )}
        {actions}
      </div>
    </div>
  )
}
