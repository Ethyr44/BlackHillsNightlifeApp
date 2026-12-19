-- ============================================================================
-- BLACK HILLS NIGHTLIFE (BHNL) — 4-HOUR PERIODIC EMAIL NOTIFICATION DIGESTS
-- ============================================================================
-- Compresses all in-app notifications into a single branded summary digest
-- email sent to each opted-in user NO SOONER than once every 4 hours.
--
-- HOW TO ACTIVATE:
-- 1. Open your Supabase Dashboard -> SQL Editor.
-- 2. Paste this entire file and replace 'YOUR_RESEND_API_KEY_HERE' with your
--    live Resend API key (do NOT commit your live `re_...` key to GitHub).
-- 3. Run the script. It automatically disables the old per-notification email
--    trigger and schedules the 4-hour pg_cron digest job.
-- ============================================================================

-- 1. Enable required Supabase extensions
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 2. Disable legacy immediate per-notification email trigger (no more 1-email-per-alert spam)
DROP TRIGGER IF EXISTS trg_send_notification_email ON public.notifications;
DROP FUNCTION IF EXISTS public.send_notification_email();

-- 3. Ensure digest tracking columns exist
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS email_notifications boolean DEFAULT true;

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS last_email_digest_at timestamptz;

ALTER TABLE public.notifications
ADD COLUMN IF NOT EXISTS email_digest_sent_at timestamptz;

-- Mark historical notifications older than 4 hours as already digested so enabling
-- this migration does not blast users with old notifications from past weeks.
UPDATE public.notifications
SET email_digest_sent_at = now()
WHERE email_digest_sent_at IS NULL
  AND created_at < now() - interval '4 hours';

CREATE INDEX IF NOT EXISTS idx_notifications_pending_digest
  ON public.notifications (user_id, created_at)
  WHERE email_digest_sent_at IS NULL;

-- 4. Safe HTML escaper to prevent HTML injection from usernames/comments/titles
CREATE OR REPLACE FUNCTION public.bhnl_escape_html(input_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT replace(
    replace(
      replace(
        replace(
          replace(COALESCE(input_text, ''), '&', '&amp;'),
          '<', '&lt;'
        ),
        '>', '&gt;'
      ),
      '"', '&quot;'
    ),
    '''', '&#39;'
  );
$$;

-- 5. Periodic Digest Dispatcher (enforces >= 4 hours between digests per user)
CREATE OR REPLACE FUNCTION public.send_pending_notification_digests()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, net, extensions
AS $$
DECLARE
  v_resend_api_key text := 'YOUR_RESEND_API_KEY_HERE';
  v_sender_email   text := 'Black Hills Nightlife <alerts@blackhillsnightlife.com>';
  v_run_bucket     timestamptz := date_trunc('minute', now());
  v_sent_count     integer := 0;
  v_user_rec       record;
  v_notif_rec      record;
  v_notif_ids      text[];
  v_total_notifs   integer;
  v_shown_count    integer;
  v_items_html     text;
  v_more_html      text;
  v_subject        text;
  v_html           text;
  v_time_label     text;
  v_single_title   text;
BEGIN
  IF v_resend_api_key = 'YOUR_RESEND_API_KEY_HERE' OR v_resend_api_key = '' THEN
    RAISE NOTICE 'BHNL Email Digest skipped: configure your Resend API key first.';
    RETURN 0;
  END IF;

  -- Find every opted-in user with unsent notifications whose last digest was >= 4 hours ago
  FOR v_user_rec IN
    SELECT
      p.id AS user_id,
      COALESCE(NULLIF(TRIM(p.username), ''), u.email) AS display_name,
      u.email AS user_email
    FROM public.profiles p
    INNER JOIN auth.users u ON u.id = p.id
    WHERE COALESCE(p.email_notifications, true) = true
      AND u.email IS NOT NULL
      AND u.email NOT LIKE 'debug_%@example.com'
      AND (
        p.last_email_digest_at IS NULL
        OR p.last_email_digest_at <= v_run_bucket - interval '4 hours'
      )
      AND EXISTS (
        SELECT 1
        FROM public.notifications n
        WHERE n.user_id = p.id
          AND n.email_digest_sent_at IS NULL
      )
  LOOP
    v_notif_ids := ARRAY[]::text[];
    v_total_notifs := 0;
    v_shown_count := 0;
    v_items_html := '';
    v_single_title := NULL;

    -- Collect all pending notifications for this user (oldest to newest)
    FOR v_notif_rec IN
      SELECT id, title, content, created_at
      FROM public.notifications
      WHERE user_id = v_user_rec.user_id
        AND email_digest_sent_at IS NULL
      ORDER BY created_at ASC
    LOOP
      v_total_notifs := v_total_notifs + 1;
      v_notif_ids := array_append(v_notif_ids, v_notif_rec.id::text);

      IF v_total_notifs = 1 THEN
        v_single_title := NULLIF(TRIM(v_notif_rec.title), '');
      END IF;

      -- Render up to 25 notification cards per digest email to keep emails clean
      IF v_shown_count < 25 THEN
        v_shown_count := v_shown_count + 1;
        v_time_label := to_char(v_notif_rec.created_at AT TIME ZONE 'America/Denver', 'Mon DD, HH12:MI AM') || ' MT';
        v_items_html := v_items_html || format(
          '<div style="background-color:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);border-radius:12px;padding:12px 14px;margin-bottom:10px;">' ||
            '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:4px;">' ||
              '<strong style="color:#ffffff;font-size:14px;">%s</strong>' ||
              '<span style="color:#6c88ab;font-size:11px;white-space:nowrap;">%s</span>' ||
            '</div>' ||
            '<p style="color:#b8d0f0;font-size:13px;line-height:1.5;margin:0;">%s</p>' ||
          '</div>',
          public.bhnl_escape_html(COALESCE(NULLIF(TRIM(v_notif_rec.title), ''), 'BHNL Update')),
          public.bhnl_escape_html(v_time_label),
          public.bhnl_escape_html(COALESCE(v_notif_rec.content, ''))
        );
      END IF;
    END LOOP;

    IF v_total_notifs = 0 THEN
      CONTINUE;
    END IF;

    IF v_total_notifs > 25 THEN
      v_more_html := format(
        '<p style="color:#7e99ba;font-size:12px;font-weight:700;margin:8px 0 18px 0;">+ %s more notification%s waiting in the app.</p>',
        (v_total_notifs - 25)::text,
        CASE WHEN (v_total_notifs - 25) = 1 THEN '' ELSE 's' END
      );
    ELSE
      v_more_html := '';
    END IF;

    v_subject := CASE
      WHEN v_total_notifs = 1 THEN
        'BHNL Digest: ' || COALESCE(v_single_title, '1 New Notification')
      ELSE
        format('BHNL Digest: %s New Notifications', v_total_notifs)
    END;

    v_html := format(
      '<div style="background-color:#070d1a;color:#eef2ff;font-family:Inter,Arial,sans-serif;padding:28px 20px;border-radius:16px;max-width:560px;margin:0 auto;border:1px solid rgba(79,140,255,0.28);">' ||
        '<div style="margin-bottom:18px;">' ||
          '<span style="display:inline-block;background:linear-gradient(135deg,#4f8cff,#2463d4);color:#ffffff;font-weight:900;font-size:14px;padding:6px 12px;border-radius:8px;letter-spacing:0.08em;">BHNL</span>' ||
          '<span style="color:#7e99ba;font-size:12px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;margin-left:10px;">4-Hour Notification Digest</span>' ||
        '</div>' ||
        '<h2 style="color:#ffffff;font-size:20px;margin:0 0 6px 0;">Hey %s, here''s what you missed</h2>' ||
        '<p style="color:#8aa6c9;font-size:13px;margin:0 0 18px 0;">You have <strong style="color:#ffffff;">%s</strong> new update%s on Black Hills Nightlife.</p>' ||
        '%s' ||
        '%s' ||
        '<div style="margin-top:22px;">' ||
          '<a href="https://blackhillsnightlife.com" style="display:inline-block;background:#4f8cff;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:12px 22px;border-radius:10px;letter-spacing:0.06em;text-transform:uppercase;">Open Black Hills Nightlife</a>' ||
        '</div>' ||
        '<hr style="border:none;border-top:1px solid rgba(255,255,255,0.08);margin:26px 0 12px 0;" />' ||
        '<p style="color:#4b6482;font-size:11px;margin:0;line-height:1.5;">You receive compressed email digests at most once every 4 hours when you have new notifications. You can toggle Email Notification Digests anytime in App Settings.</p>' ||
      '</div>',
      public.bhnl_escape_html(v_user_rec.display_name),
      v_total_notifs::text,
      CASE WHEN v_total_notifs = 1 THEN '' ELSE 's' END,
      v_items_html,
      v_more_html
    );

    -- Dispatch ONE single Resend digest email for this user
    PERFORM net.http_post(
      url := 'https://api.resend.com/emails',
      body := jsonb_build_object(
        'from', v_sender_email,
        'to', jsonb_build_array(v_user_rec.user_email),
        'subject', v_subject,
        'html', v_html
      ),
      params := '{}'::jsonb,
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || v_resend_api_key,
        'Content-Type', 'application/json'
      )
    );

    -- Mark bundled notifications as digested and stamp the 4-hour user cooldown
    UPDATE public.notifications
    SET email_digest_sent_at = now()
    WHERE user_id = v_user_rec.user_id
      AND email_digest_sent_at IS NULL
      AND id::text = ANY(v_notif_ids);

    UPDATE public.profiles
    SET last_email_digest_at = v_run_bucket
    WHERE id = v_user_rec.user_id;

    v_sent_count := v_sent_count + 1;
  END LOOP;

  RETURN v_sent_count;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'BHNL Email Digest error: %', SQLERRM;
    RETURN v_sent_count;
END;
$$;

-- 6. Schedule pg_cron to run strictly once every 4 hours (idempotent re-schedule)
DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id
  FROM cron.job
  WHERE jobname = 'bhnl-email-notification-digest'
  LIMIT 1;

  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
END;
$$;

SELECT cron.schedule(
  'bhnl-email-notification-digest',
  '0 */4 * * *',
  $$SELECT public.send_pending_notification_digests();$$
);
