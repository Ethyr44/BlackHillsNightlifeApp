import { useState, useEffect, useRef } from 'react'
import { supabase } from './supabaseClient'
import { toast } from './GlobalToast'
import ReportModal from './ReportModal'
import {
  SOCIAL_REACTIONS,
  uploadMediaToBucket,
  extractMediaFromClipboardEvent,
  isDirectImageOrGifUrl,
  isReactionRecord,
  parseReactionRecord,
  parseCommentMediaAndText,
  getBlockedUserIdsSet
} from './utils'

const LinkPreview = ({ url }) => {
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Direct image / GIF URLs render inline without needing Microlink
    if (isDirectImageOrGifUrl(url)) {
      setLoading(false)
      return
    }
    const fetchPreview = async () => {
      try {
        const res = await fetch(`https://api.microlink.io?url=${encodeURIComponent(url)}`)
        const data = await res.json()
        if (data.status === 'success') setPreview(data.data)
      } catch (e) {
        console.error('Preview failed', e)
      }
      setLoading(false)
    }
    fetchPreview()
  }, [url])

  if (isDirectImageOrGifUrl(url)) {
    return (
      <div className="mt-2">
        <img
          src={url}
          alt="GIF / Media"
          loading="lazy"
          decoding="async"
          className="max-h-72 rounded-xl object-contain border border-white/10"
        />
      </div>
    )
  }

  if (loading) return (
    <div className="mt-2 h-4 w-32 rounded animate-pulse" style={{ background: 'rgba(255,255,255,0.07)' }} />
  )
  if (!preview || (!preview.image && !preview.title)) return null

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="mt-3 block rounded-xl overflow-hidden group transition-all duration-200 hover:scale-[1.01]"
      style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)' }}
    >
      {preview.image && (
        <div className="h-32 sm:h-44 w-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.05)' }}>
          <img
            src={preview.image.url}
            alt={preview.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        </div>
      )}
      <div className="p-3">
        <h4 className="text-white font-semibold text-sm line-clamp-1">{preview.title || url}</h4>
        {preview.description && (
          <p className="text-xs mt-0.5 line-clamp-2" style={{ color: 'rgba(255,255,255,0.45)' }}>
            {preview.description}
          </p>
        )}
        <span className="text-[9px] font-bold uppercase tracking-widest mt-1.5 block" style={{ color: 'rgba(255,255,255,0.3)' }}>
          {new URL(url).hostname.replace('www.', '')}
        </span>
      </div>
    </a>
  )
}

const Linkify = ({ text }) => {
  if (!text) return null
  const urlRegex = /((?:https?:\/\/|www\.)[^\s]+)/g
  const parts = text.split(urlRegex)
  const match = text.match(urlRegex)
  const firstUrl = match ? (match[0].startsWith('www.') ? `https://${match[0]}` : match[0]) : null

  return (
    <div className="flex flex-col w-full">
      <p className="whitespace-pre-wrap leading-relaxed break-words">
        {parts.map((part, i) => {
          if (part.match(urlRegex)) {
            const href = part.startsWith('www.') ? `https://${part}` : part
            return (
              <a
                key={i}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 break-all transition-colors"
                style={{ color: '#4f8cff' }}
                onClick={(e) => e.stopPropagation()}
              >
                {part}
              </a>
            )
          }
          return part
        })}
      </p>
      {firstUrl && <LinkPreview url={firstUrl} />}
    </div>
  )
}

function HeartIcon({ filled, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? '#f5557a' : 'none'} stroke={filled ? '#f5557a' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  )
}

function CommentIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  )
}

function groupReactionRows(rows, currentUserId) {
  const byEmoji = {}
  ;(rows || []).forEach(r => {
    const parsed = parseReactionRecord(r.content)
    if (!parsed) return
    const emoji = parsed.emoji
    if (!byEmoji[emoji]) {
      byEmoji[emoji] = { emoji, count: 0, userRowId: null }
    }
    byEmoji[emoji].count += 1
    if (r.user_id === currentUserId) {
      byEmoji[emoji].userRowId = r.id
    }
  })
  return Object.values(byEmoji).sort((a, b) => b.count - a.count)
}

export default function FeedPost({ item, currentUser, onViewEntity }) {
  const [liked, setLiked] = useState(() => Boolean(item?.data?.initialLiked))
  const [reportTarget, setReportTarget] = useState(null) // { targetType, targetId, targetAuthorId, targetAuthorName, contentExcerpt }
  const [blockedIds, setBlockedIds] = useState(() => getBlockedUserIdsSet(currentUser))

  useEffect(() => {
    setBlockedIds(getBlockedUserIdsSet(currentUser))
  }, [currentUser?.id, currentUser?.details])

  useEffect(() => {
    const onBlockedChange = () => setBlockedIds(getBlockedUserIdsSet(currentUser))
    window.addEventListener('bhnl-blocked-users-changed', onBlockedChange)
    return () => window.removeEventListener('bhnl-blocked-users-changed', onBlockedChange)
  }, [currentUser])
  const [likeCount, setLikeCount] = useState(() => item?.data?.initialLikeCount ?? 0)
  const [showComments, setShowComments] = useState(false)
  const [comments, setComments] = useState([])
  const [commentReactionRows, setCommentReactionRows] = useState([])
  const [postReactionRows, setPostReactionRows] = useState(() => item?.data?.initialPostReactionRows || [])
  const [openPickerTarget, setOpenPickerTarget] = useState(null) // null | 'post' | comment.id

  const [newComment, setNewComment] = useState('')
  const [commentMediaFile, setCommentMediaFile] = useState(null)
  const [commentMediaPreview, setCommentMediaPreview] = useState(null)
  const [commentGifUrl, setCommentGifUrl] = useState('')
  const [showGifUrlInput, setShowGifUrlInput] = useState(false)
  const [isSendingComment, setIsSendingComment] = useState(false)

  const [replyingTo, setReplyingTo] = useState(null)
  const [isDeleted, setIsDeleted] = useState(false)
  const [commentCount, setCommentCount] = useState(() => item?.data?.initialCommentCount ?? 0)
  const commentFileInputRef = useRef(null)

  // Close open emoji reaction picker when clicking or tapping anywhere outside of it
  useEffect(() => {
    if (!openPickerTarget) return
    const handleOutside = (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-reaction-picker="true"]')) return
      setOpenPickerTarget(null)
    }
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpenPickerTarget(null)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('touchstart', handleOutside, { passive: true })
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('touchstart', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [openPickerTarget])

  useEffect(() => {
    if (!item?.data?.id || !currentUser?.id) return
    // Use batch-loaded counts from MainFeed when available
    if (item?.data?.initialLikeCount !== undefined) {
      setLiked(Boolean(item.data.initialLiked))
      setLikeCount(item.data.initialLikeCount)
      setCommentCount(item.data.initialCommentCount ?? 0)
      if (Array.isArray(item.data.initialPostReactionRows)) {
        setPostReactionRows(item.data.initialPostReactionRows)
      }
      return
    }

    let isMounted = true
    Promise.all([
      supabase.from('post_likes').select('id').eq('post_id', item.data.id).eq('user_id', currentUser.id).maybeSingle(),
      supabase.from('post_likes').select('*', { count: 'exact', head: true }).eq('post_id', item.data.id),
      supabase.from('comments').select('id, user_id, content, reply_to_id').eq('post_id', item.data.id),
    ]).then(([likeStatus, likesRes, commentsRes]) => {
      if (!isMounted) return
      if (likeStatus.data) setLiked(true)
      setLikeCount(likesRes.count || 0)
      const allRows = commentsRes.data || []
      const realCommentsCount = allRows.filter(c => !isReactionRecord(c.content)).length
      const postReacts = allRows.filter(c => !c.reply_to_id && parseReactionRecord(c.content)?.scope === 'post')
      setCommentCount(realCommentsCount)
      setPostReactionRows(postReacts)
    })

    return () => { isMounted = false }
  }, [
    item?.data?.id,
    item?.data?.initialLiked,
    item?.data?.initialLikeCount,
    item?.data?.initialCommentCount,
    item?.data?.initialPostReactionRows,
    currentUser?.id
  ])

  const fetchComments = async () => {
    const { data, error } = await supabase
      .from('comments')
      .select('*, profiles(username, profile_pic)')
      .eq('post_id', item.data.id)
      .order('created_at', { ascending: true })
    if (error) {
      console.error('Comments Error:', error)
      return
    }
    const rows = data || []
    const realComments = rows.filter(c => !isReactionRecord(c.content))
    const cReacts = rows.filter(c => c.reply_to_id && parseReactionRecord(c.content)?.scope === 'comment')
    const pReacts = rows.filter(c => !c.reply_to_id && parseReactionRecord(c.content)?.scope === 'post')
    setComments(realComments)
    setCommentReactionRows(cReacts)
    setPostReactionRows(pReacts)
    setCommentCount(realComments.length)
  }

  const toggleComments = () => {
    if (!showComments) fetchComments()
    setShowComments(!showComments)
  }

  const handleLike = async () => {
    if (!currentUser?.id) return
    if (liked) {
      await supabase.from('post_likes').delete().eq('post_id', item.data.id).eq('user_id', currentUser.id)
      setLikeCount(p => Math.max(0, p - 1))
    } else {
      await supabase.from('post_likes').insert([{ post_id: item.data.id, user_id: currentUser.id }])
      setLikeCount(p => p + 1)
    }
    setLiked(!liked)
  }

  const removeReactionRowSafely = async (rowId) => {
    const { error: delErr } = await supabase
      .from('comments')
      .delete()
      .eq('id', rowId)
      .eq('user_id', currentUser.id)

    if (delErr) {
      // Fallback if RLS restricts DELETE on comments
      await supabase
        .from('comments')
        .update({ content: '__REACTION__:REMOVED' })
        .eq('id', rowId)
        .eq('user_id', currentUser.id)
    }
  }

  const handleTogglePostReaction = async (emoji) => {
    if (!currentUser?.id) return
    setOpenPickerTarget(null)

    const existing = postReactionRows.find(
      r => r.user_id === currentUser.id && parseReactionRecord(r.content)?.emoji === emoji
    )

    if (existing) {
      setPostReactionRows(prev => prev.filter(r => r.id !== existing.id))
      await removeReactionRowSafely(existing.id)
      return
    }

    const tempId = `temp-pr-${Date.now()}`
    const optimisticRow = {
      id: tempId,
      post_id: item.data.id,
      user_id: currentUser.id,
      reply_to_id: null,
      content: `__POST_REACTION__:${emoji}`
    }
    setPostReactionRows(prev => [...prev, optimisticRow])

    const { data: inserted, error } = await supabase
      .from('comments')
      .insert([{
        post_id: item.data.id,
        user_id: currentUser.id,
        content: `__POST_REACTION__:${emoji}`
      }])
      .select('id, post_id, user_id, reply_to_id, content')
      .single()

    if (error) {
      setPostReactionRows(prev => prev.filter(r => r.id !== tempId))
      toast.error('Could not save reaction: ' + error.message)
      return
    }

    setPostReactionRows(prev => prev.map(r => (r.id === tempId ? inserted : r)))

    if (item.data.author_id && item.data.author_id !== currentUser.id) {
      await supabase.from('notifications').insert([{
        user_id: item.data.author_id,
        title: 'Post Reaction',
        content: `${currentUser.username || 'Someone'} reacted ${emoji} to your post.`
      }])
    }
  }

  const handleToggleCommentReaction = async (comment, emoji = '❤️') => {
    if (!currentUser?.id || !comment?.id) return
    setOpenPickerTarget(null)

    const existing = commentReactionRows.find(
      r =>
        String(r.reply_to_id) === String(comment.id) &&
        r.user_id === currentUser.id &&
        parseReactionRecord(r.content)?.emoji === emoji
    )

    if (existing) {
      setCommentReactionRows(prev => prev.filter(r => r.id !== existing.id))
      await removeReactionRowSafely(existing.id)
      return
    }

    const tempId = `temp-cr-${Date.now()}`
    const optimisticRow = {
      id: tempId,
      post_id: item.data.id,
      user_id: currentUser.id,
      reply_to_id: comment.id,
      content: `__REACTION__:${emoji}`
    }
    setCommentReactionRows(prev => [...prev, optimisticRow])

    const { data: inserted, error } = await supabase
      .from('comments')
      .insert([{
        post_id: item.data.id,
        user_id: currentUser.id,
        reply_to_id: comment.id,
        content: `__REACTION__:${emoji}`
      }])
      .select('id, post_id, user_id, reply_to_id, content')
      .single()

    if (error) {
      setCommentReactionRows(prev => prev.filter(r => r.id !== tempId))
      toast.error('Could not save reaction: ' + error.message)
      return
    }

    setCommentReactionRows(prev => prev.map(r => (r.id === tempId ? inserted : r)))

    if (comment.user_id && comment.user_id !== currentUser.id) {
      await supabase.from('notifications').insert([{
        user_id: comment.user_id,
        title: 'Comment Reaction',
        content: `${currentUser.username || 'Someone'} reacted ${emoji} to your comment.`
      }])
    }
  }

  const clearCommentAttachment = () => {
    if (commentMediaPreview && commentMediaPreview.startsWith('blob:')) {
      URL.revokeObjectURL(commentMediaPreview)
    }
    setCommentMediaFile(null)
    setCommentMediaPreview(null)
    setCommentGifUrl('')
    setShowGifUrlInput(false)
    if (commentFileInputRef.current) commentFileInputRef.current.value = ''
  }

  const handleCommentFileSelect = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (commentMediaPreview && commentMediaPreview.startsWith('blob:')) {
      URL.revokeObjectURL(commentMediaPreview)
    }
    setCommentGifUrl('')
    setCommentMediaFile(file)
    setCommentMediaPreview(URL.createObjectURL(file))
  }

  const handleCommentPaste = (e) => {
    const { file, gifUrl } = extractMediaFromClipboardEvent(e)
    if (file) {
      e.preventDefault()
      if (commentMediaPreview && commentMediaPreview.startsWith('blob:')) {
        URL.revokeObjectURL(commentMediaPreview)
      }
      setCommentGifUrl('')
      setCommentMediaFile(file)
      setCommentMediaPreview(URL.createObjectURL(file))
      toast.success('GIF / Image attached!')
    } else if (gifUrl) {
      e.preventDefault()
      setCommentMediaFile(null)
      setCommentGifUrl(gifUrl)
      setCommentMediaPreview(gifUrl)
      toast.success('GIF link attached!')
    }
  }

  const handleComment = async (e) => {
    e.preventDefault()
    const trimmedText = newComment.trim()
    const trimmedGifUrl = commentGifUrl.trim()
    if (!trimmedText && !commentMediaFile && !trimmedGifUrl) return

    setIsSendingComment(true)
    let uploadedMediaUrl = trimmedGifUrl || null

    if (commentMediaFile) {
      try {
        const res = await uploadMediaToBucket(supabase, 'post_images', commentMediaFile, `comment_${currentUser.id}`)
        uploadedMediaUrl = res.publicUrl
      } catch (err) {
        toast.error('GIF / Image upload failed: ' + err.message)
        setIsSendingComment(false)
        return
      }
    }

    const basePayload = {
      post_id: item.data.id,
      user_id: currentUser.id,
      content: trimmedText || (uploadedMediaUrl ? `[media:${uploadedMediaUrl}]` : '')
    }
    if (replyingTo) basePayload.reply_to_id = replyingTo.id

    let insertError = null
    if (uploadedMediaUrl) {
      // Try inserting with image_url column first; fall back cleanly to [media:<url>] if column doesn't exist
      const payloadWithCol = { ...basePayload, content: trimmedText, image_url: uploadedMediaUrl }
      const { error } = await supabase.from('comments').insert([payloadWithCol])
      if (error) {
        const fallbackContent = trimmedText ? `${trimmedText}\n[media:${uploadedMediaUrl}]` : `[media:${uploadedMediaUrl}]`
        const retry = await supabase.from('comments').insert([{ ...basePayload, content: fallbackContent }])
        insertError = retry.error
      }
    } else {
      const { error } = await supabase.from('comments').insert([basePayload])
      insertError = error
    }

    if (!insertError) {
      setNewComment('')
      clearCommentAttachment()
      const repliedTarget = replyingTo
      setReplyingTo(null)
      await fetchComments()

      const notifyUserId = repliedTarget?.user_id || item.data.author_id
      if (notifyUserId && notifyUserId !== currentUser.id) {
        await supabase.from('notifications').insert([{
          user_id: notifyUserId,
          title: repliedTarget ? 'New Reply' : 'New Comment',
          content: `${currentUser.username} ${repliedTarget ? 'replied to your comment' : 'replied to your post'}.`,
        }])
      }
    } else {
      toast.error('Failed to post: ' + insertError.message)
    }
    setIsSendingComment(false)
  }

  const timeAgo = (dateStr) => {
    const s = Math.floor((new Date() - new Date(dateStr)) / 1000)
    if (s < 60) return 'just now'
    if (s < 3600) return `${Math.floor(s / 60)}m`
    if (s < 86400) return `${Math.floor(s / 3600)}h`
    return `${Math.floor(s / 86400)}d`
  }

  const handleDelete = async () => {
    if (window.confirm('Delete this Post?')) {
      const { error } = await supabase.from('posts').delete().eq('id', item.data.id)
      if (!error) { toast.success('Post deleted.'); setIsDeleted(true) }
      else toast.error('Failed to delete post: ' + error.message)
    }
  }

  const canDelete = currentUser?.account_type === 'Admin' || currentUser?.id === item.data.author_id
  const groupedPostReactions = groupReactionRows(postReactionRows, currentUser?.id)
  const canSubmitComment = Boolean(newComment.trim() || commentMediaFile || commentGifUrl.trim())

  if (isDeleted) return null

  return (
    <article
      className="feed-card rounded-2xl overflow-hidden mb-4 transition-all duration-200 hover:translate-y-[-1px] animate-[fadeIn_0.25s_ease-out]"
      style={{
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.08)',
        backdropFilter: 'blur(16px)',
        boxShadow: '0 4px 24px rgba(0,0,0,0.3)',
      }}
    >
      {/* Post Header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <button
          className="flex items-center gap-3 group"
          onClick={() => onViewEntity && onViewEntity(item.data.username)}
        >
          <div
            className="w-9 h-9 rounded-full overflow-hidden flex-shrink-0"
            style={{ border: '2px solid rgba(79,140,255,0.3)' }}
          >
            <img
              src={item.data.profile_pic || `https://api.dicebear.com/7.x/avataaars/svg?seed=${item.data.username}`}
              alt="Avatar"
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="text-left">
            <p className="font-semibold text-sm text-white leading-tight group-hover:text-[#4f8cff] transition-colors">
              {item.data.username}
            </p>
            <p className="text-[10px] font-medium uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)' }}>
              {timeAgo(item.data.created_at)}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1">
          {currentUser?.id && String(item.data.author_id) !== String(currentUser.id) && (
            <button
              type="button"
              onClick={() =>
                setReportTarget({
                  targetType: 'post',
                  targetId: item.data.id,
                  targetAuthorId: item.data.author_id,
                  targetAuthorName: item.data.username,
                  contentExcerpt: item.data.content || '[Media Post]'
                })
              }
              className="w-7 h-7 rounded-lg flex items-center justify-center text-xs transition-all duration-150 hover:bg-red-500/15"
              style={{ color: 'rgba(255,255,255,0.3)' }}
              title="Report or Block"
            >
              🚩
            </button>
          )}
          {canDelete && (
            <button
              onClick={handleDelete}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-xs transition-all duration-150 hover:bg-red-500/20"
              style={{ color: 'rgba(255,255,255,0.3)' }}
              title="Delete Post"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Post Content */}
      {item.data.content && (
        <div className="px-4 pb-3 text-sm no-text-outline" style={{ color: 'rgba(255,255,255,0.85)' }}>
          <Linkify text={item.data.content} />
        </div>
      )}

      {/* Attached Image / Animated GIF */}
      {item.data.image_url && (
        <div className="px-4 pb-3">
          <img
            src={item.data.image_url}
            alt="Post Attachment"
            loading="lazy"
            decoding="async"
            className="w-full rounded-xl object-contain max-h-[500px] bg-black/25"
            style={{ border: '1px solid rgba(255,255,255,0.08)' }}
          />
        </div>
      )}

      {/* Post Emoji Reaction Pills */}
      {groupedPostReactions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2.5">
          {groupedPostReactions.map(r => (
            <button
              key={`post-react-${r.emoji}`}
              type="button"
              onClick={() => handleTogglePostReaction(r.emoji)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold transition-all active:scale-95"
              style={{
                background: r.userRowId ? 'rgba(79,140,255,0.2)' : 'rgba(255,255,255,0.06)',
                border: r.userRowId ? '1px solid rgba(79,140,255,0.55)' : '1px solid rgba(255,255,255,0.1)',
                color: r.userRowId ? '#fff' : 'rgba(255,255,255,0.7)',
              }}
            >
              <span>{r.emoji}</span>
              <span>{r.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Action Bar */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 relative"
        style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}
      >
        <div className="flex items-center gap-5">
          <button
            onClick={handleLike}
            className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider transition-all duration-150 hover:scale-105 active:scale-95"
            style={{ color: liked ? '#f5557a' : 'rgba(255,255,255,0.4)' }}
          >
            <HeartIcon filled={liked} />
            <span>{likeCount}</span>
          </button>

          <button
            type="button"
            data-reaction-picker="true"
            onClick={() => setOpenPickerTarget(prev => (prev === 'post' ? null : 'post'))}
            className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider transition-all duration-150 hover:scale-105 active:scale-95"
            style={{ color: openPickerTarget === 'post' ? '#f5c542' : 'rgba(255,255,255,0.4)' }}
          >
            <span className="text-sm leading-none">😊</span>
            <span>React</span>
          </button>

          <button
            onClick={toggleComments}
            className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider transition-all duration-150 hover:scale-105 active:scale-95"
            style={{ color: showComments ? '#4f8cff' : 'rgba(255,255,255,0.4)' }}
          >
            <CommentIcon />
            <span>{commentCount > 0 ? `${commentCount} ${commentCount === 1 ? 'Reply' : 'Replies'}` : 'Reply'}</span>
          </button>
        </div>

        {/* Inline Post Reaction Picker */}
        {openPickerTarget === 'post' && (
          <div
            data-reaction-picker="true"
            className="absolute left-4 bottom-12 z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full animate-scale-in"
            style={{
              background: 'rgba(10,16,32,0.96)',
              border: '1px solid rgba(255,255,255,0.16)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
            }}
          >
            {SOCIAL_REACTIONS.map(emoji => (
              <button
                key={`post-pick-${emoji}`}
                type="button"
                onClick={() => handleTogglePostReaction(emoji)}
                className="w-8 h-8 rounded-full hover:bg-white/10 active:scale-90 flex items-center justify-center text-lg transition-transform"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Comments Section */}
      {showComments && (
        <div
          className="px-4 pb-4 space-y-3"
          style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div className="pt-3 space-y-3">
            {comments.filter(c => !blockedIds.has(String(c.user_id))).map(c => {
              const { cleanText, mediaUrl } = parseCommentMediaAndText(c)
              const cRows = commentReactionRows.filter(r => String(r.reply_to_id) === String(c.id))
              const grouped = groupReactionRows(cRows, currentUser?.id)
              const heartEntry = grouped.find(g => g.emoji === '❤️')
              const isCommentHearted = Boolean(heartEntry?.userRowId)

              return (
                <div
                  key={c.id}
                  className={`flex gap-2.5 relative ${c.reply_to_id ? 'ml-6 pl-3' : ''}`}
                  style={c.reply_to_id ? { borderLeft: '2px solid rgba(79,140,255,0.25)' } : {}}
                >
                  <div
                    className="w-6 h-6 rounded-full overflow-hidden flex-shrink-0 mt-0.5 cursor-pointer"
                    style={{ border: '1px solid rgba(255,255,255,0.12)' }}
                    onClick={() => onViewEntity && c.profiles?.username && onViewEntity(c.profiles.username)}
                  >
                    <img
                      src={c.profiles?.profile_pic || `https://api.dicebear.com/7.x/avataaars/svg?seed=${c.profiles?.username || 'User'}`}
                      alt="Avatar"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div
                      className="rounded-xl rounded-tl-sm px-3 py-2"
                      style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.07)' }}
                    >
                      <button
                        type="button"
                        onClick={() => onViewEntity && c.profiles?.username && onViewEntity(c.profiles.username)}
                        className="font-semibold text-white text-xs mb-0.5 hover:text-[#4f8cff] transition-colors text-left block"
                      >
                        {c.profiles?.username || 'User'}
                      </button>

                      {cleanText && (
                        <div className="text-xs no-text-outline" style={{ color: 'rgba(255,255,255,0.78)' }}>
                          <Linkify text={cleanText} />
                        </div>
                      )}

                      {mediaUrl && (
                        <div className={cleanText ? 'mt-2' : 'mt-1'}>
                          <img
                            src={mediaUrl}
                            alt="Comment GIF / Attachment"
                            loading="lazy"
                            decoding="async"
                            className="max-h-56 rounded-xl object-contain border border-white/10 bg-black/30"
                          />
                        </div>
                      )}
                    </div>

                    {/* Comment Reaction Pills */}
                    {grouped.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 mt-1.5 ml-1">
                        {grouped.map(r => (
                          <button
                            key={`c-${c.id}-${r.emoji}`}
                            type="button"
                            onClick={() => handleToggleCommentReaction(c, r.emoji)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold transition-all active:scale-95"
                            style={{
                              background: r.userRowId ? 'rgba(79,140,255,0.22)' : 'rgba(255,255,255,0.06)',
                              border: r.userRowId ? '1px solid rgba(79,140,255,0.55)' : '1px solid rgba(255,255,255,0.1)',
                              color: r.userRowId ? '#fff' : 'rgba(255,255,255,0.72)',
                            }}
                          >
                            <span>{r.emoji}</span>
                            <span>{r.count}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Comment Action Row: Time, Like, React, Reply */}
                    <div className="flex flex-wrap items-center gap-3.5 mt-1.5 ml-1 relative">
                      <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.25)' }}>
                        {timeAgo(c.created_at)}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleToggleCommentReaction(c, '❤️')}
                        className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider transition-all active:scale-95"
                        style={{ color: isCommentHearted ? '#f5557a' : 'rgba(255,255,255,0.4)' }}
                      >
                        <HeartIcon filled={isCommentHearted} size={11} />
                        <span>{isCommentHearted ? 'Liked' : 'Like'}</span>
                      </button>

                      <button
                        type="button"
                        data-reaction-picker="true"
                        onClick={() => setOpenPickerTarget(prev => (prev === c.id ? null : c.id))}
                        className="text-[9px] font-bold uppercase tracking-wider transition-colors"
                        style={{ color: openPickerTarget === c.id ? '#f5c542' : 'rgba(255,255,255,0.4)' }}
                      >
                        😊 React
                      </button>

                      <button
                        type="button"
                        onClick={() => setReplyingTo(c)}
                        className="text-[9px] font-bold uppercase tracking-wider transition-colors hover:text-[#4f8cff]"
                        style={{ color: 'rgba(255,255,255,0.4)' }}
                      >
                        Reply
                      </button>

                      {currentUser?.id && String(c.user_id) !== String(currentUser.id) && (
                        <button
                          type="button"
                          onClick={() =>
                            setReportTarget({
                              targetType: 'comment',
                              targetId: c.id,
                              targetAuthorId: c.user_id,
                              targetAuthorName: c.profiles?.username || 'User',
                              contentExcerpt: cleanText || '[Media Comment]'
                            })
                          }
                          className="text-[9px] font-bold uppercase tracking-wider transition-colors hover:text-red-400"
                          style={{ color: 'rgba(255,255,255,0.3)' }}
                        >
                          Report
                        </button>
                      )}

                      {/* Inline Comment Reaction Picker */}
                      {openPickerTarget === c.id && (
                        <div
                          data-reaction-picker="true"
                          className="absolute left-0 bottom-6 z-30 flex items-center gap-1 px-2 py-1 rounded-full animate-scale-in"
                          style={{
                            background: 'rgba(10,16,32,0.96)',
                            border: '1px solid rgba(255,255,255,0.16)',
                            boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
                          }}
                        >
                          {SOCIAL_REACTIONS.map(emoji => (
                            <button
                              key={`pick-${c.id}-${emoji}`}
                              type="button"
                              onClick={() => handleToggleCommentReaction(c, emoji)}
                              className="w-7 h-7 rounded-full hover:bg-white/10 active:scale-90 flex items-center justify-center text-base transition-transform"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Comment / Reply Composer with GIF & Image Support */}
          <form onSubmit={handleComment} className="flex flex-col gap-2 pt-2">
            {replyingTo && (
              <div
                className="flex justify-between items-center px-3 py-1.5 rounded-lg"
                style={{ background: 'rgba(79,140,255,0.1)', border: '1px solid rgba(79,140,255,0.25)' }}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#4f8cff' }}>
                  Replying to {replyingTo.profiles?.username}
                </span>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="text-xs font-bold transition-colors"
                  style={{ color: 'rgba(255,255,255,0.4)' }}
                >
                  ✕
                </button>
              </div>
            )}

            {/* Live GIF / Photo Preview before sending */}
            {commentMediaPreview && (
              <div className="relative inline-block self-start ml-1">
                <img
                  src={commentMediaPreview}
                  alt="Attachment Preview"
                  className="h-24 rounded-xl border border-white/15 object-contain bg-black/40"
                />
                <button
                  type="button"
                  onClick={clearCommentAttachment}
                  className="absolute -top-2 -right-2 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold bg-black/80 text-white border border-white/20"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Optional Paste GIF URL input */}
            {showGifUrlInput && (
              <div className="flex gap-2">
                <input
                  type="url"
                  value={commentGifUrl}
                  onChange={e => {
                    const val = e.target.value
                    setCommentGifUrl(val)
                    if (val.trim()) {
                      setCommentMediaFile(null)
                      setCommentMediaPreview(val.trim())
                    } else if (!commentMediaFile) {
                      setCommentMediaPreview(null)
                    }
                  }}
                  placeholder="Paste direct GIF / image URL (https://...gif)"
                  className="flex-1 rounded-xl py-1.5 px-3 text-[11px] text-white placeholder-white/30 outline-none"
                  style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid rgba(79,140,255,0.35)' }}
                />
                <button
                  type="button"
                  onClick={() => setShowGifUrlInput(false)}
                  className="px-2.5 text-[10px] font-bold uppercase text-white/40 hover:text-white"
                >
                  Hide
                </button>
              </div>
            )}

            <div className="flex items-end gap-2">
              {/* Upload Photo / Animated GIF from Device */}
              <label
                title="Upload Photo or GIF"
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer flex-shrink-0 transition-colors hover:bg-white/10"
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.65)' }}
              >
                <span className="text-[10px] font-black tracking-tighter">GIF</span>
                <input
                  ref={commentFileInputRef}
                  type="file"
                  accept="image/*,image/gif,.gif"
                  onChange={handleCommentFileSelect}
                  className="hidden"
                />
              </label>

              {/* Paste GIF URL quick toggle */}
              <button
                type="button"
                title="Paste a GIF Link"
                onClick={() => setShowGifUrlInput(prev => !prev)}
                className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 transition-colors hover:bg-white/10 text-xs"
                style={{
                  background: showGifUrlInput ? 'rgba(79,140,255,0.2)' : 'rgba(255,255,255,0.06)',
                  border: showGifUrlInput ? '1px solid rgba(79,140,255,0.5)' : '1px solid rgba(255,255,255,0.1)',
                  color: showGifUrlInput ? '#4f8cff' : 'rgba(255,255,255,0.55)',
                }}
              >
                🔗
              </button>

              {/* Textarea instead of <input type="text"> so mobile keyboards & paste allow GIFs! */}
              <textarea
                rows={1}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                onPaste={handleCommentPaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    if (canSubmitComment && !isSendingComment) handleComment(e)
                  }
                }}
                placeholder={replyingTo ? `Reply to ${replyingTo.profiles?.username} or paste/upload a GIF...` : 'Add a vibe or paste/upload a GIF...'}
                className="flex-1 rounded-2xl py-2 px-4 text-xs text-white placeholder-white/30 outline-none resize-none transition-all duration-200 leading-relaxed"
                style={{
                  background: 'rgba(0,0,0,0.3)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  maxHeight: '96px',
                }}
                onFocus={e => e.target.style.borderColor = 'rgba(79,140,255,0.5)'}
                onBlur={e => e.target.style.borderColor = 'rgba(255,255,255,0.1)'}
              />

              <button
                type="submit"
                disabled={!canSubmitComment || isSendingComment}
                className="px-4 h-9 rounded-full text-[10px] font-bold uppercase tracking-widest text-white transition-all duration-200 disabled:opacity-30 flex-shrink-0"
                style={{
                  background: 'linear-gradient(135deg, #4f8cff, #2463d4)',
                  boxShadow: canSubmitComment ? '0 4px 14px rgba(79,140,255,0.35)' : 'none',
                }}
              >
                {isSendingComment ? '...' : 'Send'}
              </button>
            </div>
          </form>
        </div>
      )}

      {reportTarget && (
        <ReportModal
          currentUser={currentUser}
          targetType={reportTarget.targetType}
          targetId={reportTarget.targetId}
          targetAuthorId={reportTarget.targetAuthorId}
          targetAuthorName={reportTarget.targetAuthorName}
          contentExcerpt={reportTarget.contentExcerpt}
          onClose={() => setReportTarget(null)}
          onUserBlocked={() => setBlockedIds(getBlockedUserIdsSet(currentUser))}
        />
      )}
    </article>
  )
}
