import { useState, useEffect } from 'react'
import { supabase } from './supabaseClient'
import { toast } from './GlobalToast'

export default function AdminModeration({ onOpenCountChange }) {
  const [reports, setReports] = useState([])
  const [rawConfig, setRawConfig] = useState({})
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('open') // 'open' | 'resolved' | 'all'
  const [busyId, setBusyId] = useState(null)

  const fetchReports = async () => {
    setLoading(true)
    const { data } = await supabase
      .from('system_config')
      .select('page_visibility')
      .eq('id', 1)
      .maybeSingle()

    const pv = data?.page_visibility || {}
    setRawConfig(pv)
    const list = Array.isArray(pv.moderation_reports) ? pv.moderation_reports : []
    setReports(list)
    if (onOpenCountChange) {
      onOpenCountChange(list.filter(r => r.status === 'open').length)
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchReports()
  }, [])

  const saveReportsList = async (nextList) => {
    const { data: latest } = await supabase
      .from('system_config')
      .select('page_visibility')
      .eq('id', 1)
      .maybeSingle()
    const base = latest?.page_visibility || rawConfig || {}
    const { error } = await supabase
      .from('system_config')
      .update({ page_visibility: { ...base, moderation_reports: nextList } })
      .eq('id', 1)

    if (error) {
      toast.error('Failed to update reports: ' + error.message)
      return false
    }
    setReports(nextList)
    if (onOpenCountChange) {
      onOpenCountChange(nextList.filter(r => r.status === 'open').length)
    }
    return true
  }

  const handleUpdateStatus = async (reportId, nextStatus, resolutionNote = '') => {
    setBusyId(reportId)
    const nextList = reports.map(r =>
      r.id === reportId
        ? { ...r, status: nextStatus, resolved_at: new Date().toISOString(), resolution_note: resolutionNote || r.resolution_note }
        : r
    )
    const ok = await saveReportsList(nextList)
    if (ok) toast.success(`Report marked ${nextStatus}.`)
    setBusyId(null)
  }

  const handleDeleteReportedContent = async (report) => {
    if (!report?.target_id) return
    if (!window.confirm(`Permanently delete this reported ${report.target_type} by ${report.target_author_name}?`)) return

    setBusyId(report.id)
    const table = report.target_type === 'comment' ? 'comments' : report.target_type === 'post' ? 'posts' : null
    if (table) {
      const { error } = await supabase.from(table).delete().eq('id', report.target_id)
      if (error) {
        toast.error(`Could not delete ${report.target_type}: ` + error.message)
        setBusyId(null)
        return
      }
    }

    await handleUpdateStatus(report.id, 'resolved', `${report.target_type} removed by Admin`)
  }

  const filtered = reports.filter(r => {
    if (filter === 'all') return true
    return r.status === filter
  })

  if (loading) {
    return <div className="p-6 text-center text-gray-400 text-xs font-bold uppercase tracking-widest">Loading Moderation Queue...</div>
  }

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-white uppercase tracking-widest">🚩 Moderation &amp; Safety Reports</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Review reported posts, comments, and user accounts to keep Black Hills Nightlife safe.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchReports}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold uppercase tracking-wider text-gray-200"
        >
          ↻ Refresh
        </button>
      </div>

      <div className="flex gap-2">
        {[
          { id: 'open', label: `Open (${reports.filter(r => r.status === 'open').length})` },
          { id: 'resolved', label: `Resolved (${reports.filter(r => r.status !== 'open').length})` },
          { id: 'all', label: `All (${reports.length})` }
        ].map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all ${
              filter === tab.id
                ? 'bg-red-600/25 text-red-300 border border-red-500/40'
                : 'bg-black/40 text-gray-400 border border-gray-800 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-black/40 border border-dashed border-gray-800 rounded-2xl p-10 text-center">
          <p className="text-sm font-bold text-gray-500 uppercase tracking-widest">
            {filter === 'open' ? '✅ No open reports — community looks clean!' : 'No reports in this view.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(rep => (
            <div
              key={rep.id}
              className={`p-4 rounded-2xl border space-y-2.5 ${
                rep.status === 'open'
                  ? 'bg-red-950/20 border-red-500/35'
                  : 'bg-black/40 border-gray-800 opacity-75'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-red-500/20 text-red-300 border border-red-500/35">
                    {rep.target_type}
                  </span>
                  <span className="text-xs font-bold text-white">{rep.reason}</span>
                </div>
                <span className="text-[10px] text-gray-400">
                  {rep.created_at ? new Date(rep.created_at).toLocaleString() : ''}
                </span>
              </div>

              <div className="text-xs text-gray-300 space-y-1">
                <p>
                  <span className="text-gray-500">Reported User:</span>{' '}
                  <strong className="text-white">{rep.target_author_name}</strong>
                  {' · '}
                  <span className="text-gray-500">Submitted by:</span>{' '}
                  <span className="text-blue-300">{rep.reporter_username}</span>
                </p>
                {rep.content_excerpt && (
                  <div className="bg-black/60 border border-white/10 rounded-xl p-2.5 text-gray-200 italic no-text-outline">
                    &ldquo;{rep.content_excerpt}&rdquo;
                  </div>
                )}
                {rep.note && (
                  <p className="text-[11px] text-amber-200">
                    📝 Reporter note: {rep.note}
                  </p>
                )}
                {rep.resolution_note && (
                  <p className="text-[11px] text-emerald-300 font-semibold">
                    ✓ Action taken: {rep.resolution_note}
                  </p>
                )}
              </div>

              {rep.status === 'open' && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {(rep.target_type === 'post' || rep.target_type === 'comment') && rep.target_id && (
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleDeleteReportedContent(rep)}
                      className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-[10px] font-bold uppercase tracking-widest"
                    >
                      🗑️ Delete {rep.target_type}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === rep.id}
                    onClick={() => handleUpdateStatus(rep.id, 'resolved', 'Reviewed & dismissed by Admin')}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-300 hover:text-white text-[10px] font-bold uppercase tracking-widest transition-colors"
                  >
                    ✓ Mark Resolved / Dismiss
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
