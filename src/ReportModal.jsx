import { useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabaseClient'
import { toast } from './GlobalToast'
import { REPORT_REASONS, submitContentReport, blockUserOnProfile } from './utils'

/**
 * Reusable Report Content / Report User modal (tap outside to close).
 * Also offers a 1-tap option to immediately block the reported user.
 */
export default function ReportModal({
  currentUser,
  targetType = 'post', // 'post' | 'comment' | 'user'
  targetId,
  targetAuthorId,
  targetAuthorName,
  contentExcerpt = '',
  onClose,
  onSubmitted,
  onUserBlocked
}) {
  const [reason, setReason] = useState(REPORT_REASONS[0])
  const [note, setNote] = useState('')
  const [alsoBlock, setAlsoBlock] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const canBlockAuthor =
    Boolean(targetAuthorId) &&
    Boolean(currentUser?.id) &&
    String(targetAuthorId) !== String(currentUser.id)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!currentUser?.id) return toast.error('Sign in to submit a report.')

    setSubmitting(true)
    const res = await submitContentReport(supabase, currentUser, {
      targetType,
      targetId,
      targetAuthorId,
      targetAuthorName,
      contentExcerpt,
      reason,
      note
    })

    if (!res.ok) {
      toast.error(res.message || 'Could not submit report.')
      setSubmitting(false)
      return
    }

    if (alsoBlock && canBlockAuthor) {
      const blockRes = await blockUserOnProfile(supabase, currentUser, {
        id: targetAuthorId,
        username: targetAuthorName || 'User'
      })
      if (blockRes.ok && onUserBlocked) {
        onUserBlocked(targetAuthorId, blockRes.updatedDetails)
      }
    }

    setSubmitting(false)
    toast.success(
      alsoBlock && canBlockAuthor
        ? `Report submitted & ${targetAuthorName || 'user'} blocked.`
        : 'Report submitted to Black Hills Nightlife moderators.'
    )
    if (onSubmitted) onSubmitted(res.report)
    onClose()
  }

  const modalContent = (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md bg-[#090d1c] border-2 border-red-500/35 rounded-3xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.85)] flex flex-col max-h-[90vh]"
      >
        <div className="p-4 border-b border-white/10 bg-black/50 flex items-center justify-between">
          <div>
            <h3 className="text-2xl font-['Bebas_Neue'] text-red-400 tracking-wider leading-none">
              🚩 Report {targetType === 'user' ? 'User' : targetType === 'comment' ? 'Comment' : 'Post'}
            </h3>
            {targetAuthorName && (
              <p className="text-[10px] text-gray-400 uppercase tracking-widest mt-0.5">
                Regarding: {targetAuthorName}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {contentExcerpt && (
            <div className="bg-black/60 border border-white/10 rounded-xl p-3 text-xs text-gray-300 italic line-clamp-3 no-text-outline">
              &ldquo;{contentExcerpt}&rdquo;
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-400">
              Select a Reason
            </label>
            <div className="space-y-1.5">
              {REPORT_REASONS.map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all flex items-center justify-between ${
                    reason === r
                      ? 'bg-red-500/15 border-red-400/60 text-white'
                      : 'bg-black/40 border-white/10 text-gray-300 hover:border-white/20'
                  }`}
                >
                  <span>{r}</span>
                  {reason === r && <span className="text-red-400 font-bold">✓</span>}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1">
              Additional Details (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={400}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Share any helpful context for our moderation team..."
              className="w-full bg-black border border-white/15 focus:border-red-400 rounded-xl p-3 text-xs text-white outline-none resize-none"
            />
          </div>

          {canBlockAuthor && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer">
              <input
                type="checkbox"
                checked={alsoBlock}
                onChange={e => setAlsoBlock(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-red-500"
              />
              <span className="text-xs text-gray-300 leading-snug">
                Also block <strong className="text-white">{targetAuthorName}</strong> so their posts, comments, and profile are hidden from me.
              </span>
            </label>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-xl border border-white/15 text-gray-300 hover:bg-white/10 text-xs font-bold uppercase tracking-widest"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-extrabold uppercase tracking-widest shadow-lg"
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent
}
