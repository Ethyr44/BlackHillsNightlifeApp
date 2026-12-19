export function getDistanceInFeet(lat1, lon1, lat2, lon2) {
    const R = 3958.8;
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return (R * c) * 5280;
}

// Returns a Date object anchored to Black Hills local time (America/Denver)
export function getBlackHillsDate(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (isNaN(d.getTime())) return new Date();
    return new Date(d.toLocaleString('en-US', { timeZone: 'America/Denver' }));
}

// Safely parses an event_date string into a Black Hills Date object
export function parseEventBlackHillsDate(eventDateStr) {
    if (!eventDateStr) return getBlackHillsDate();
    if (eventDateStr instanceof Date) return getBlackHillsDate(eventDateStr);
    const str = String(eventDateStr);
    const safeStr = str.includes('Z') || str.includes('+') || (str.includes('-') && str.lastIndexOf('-') > 10)
        ? str
        : `${str}Z`;
    return getBlackHillsDate(safeStr);
}

// Returns the normalized recurring pattern: 'weekly' | 'biweekly' | 'monthly' | 'none'
export function getRecurringPattern(event) {
    if (!event) return 'none';
    const raw = (event.recurring_pattern || '').toLowerCase();
    if (raw === 'weekly' || raw === 'biweekly' || raw === 'monthly') return raw;
    if (event.recurring_weekly) return 'weekly';
    return 'none';
}

export function isRecurringEvent(event) {
    return getRecurringPattern(event) !== 'none';
}

export function isSpecialEvent(event) {
    if (!event) return false;
    const rawPattern = (event.recurring_pattern || '').toLowerCase();
    if (rawPattern === 'special') return true;
    return ['Specials', 'Special', 'Featured', 'Ticketed'].includes(event.event_type);
}

// Returns 'Recurring' | 'Special' | 'Non-Recurring'
export function getEventCategory(event) {
    if (isRecurringEvent(event)) return 'Recurring';
    if (isSpecialEvent(event)) return 'Special';
    return 'Non-Recurring';
}

// Checks whether an event takes place on targetDateObj (anchored to Black Hills Time)
export function doesEventOccurOnDate(event, targetDateObj, options = {}) {
    if (!event || !event.event_date) return false;
    const { ignoreStartDateForRecurring = false } = options;

    const eDate = parseEventBlackHillsDate(event.event_date);
    const tDate = targetDateObj instanceof Date ? targetDateObj : getBlackHillsDate(targetDateObj);

    const pattern = getRecurringPattern(event);
    if (pattern === 'none') {
        return (
            eDate.getFullYear() === tDate.getFullYear() &&
            eDate.getMonth() === tDate.getMonth() &&
            eDate.getDate() === tDate.getDate()
        );
    }

    // Recurring event must match day of the week
    if (eDate.getDay() !== tDate.getDay()) return false;

    const startDay = new Date(eDate.getFullYear(), eDate.getMonth(), eDate.getDate());
    const currentDay = new Date(tDate.getFullYear(), tDate.getMonth(), tDate.getDate());

    if (!ignoreStartDateForRecurring && currentDay < startDay) {
        return false;
    }

    if (pattern === 'weekly') return true;
    if (pattern === 'biweekly') {
        const diffWeeks = Math.round(Math.abs(currentDay - startDay) / (1000 * 60 * 60 * 24 * 7));
        return diffWeeks % 2 === 0;
    }
    if (pattern === 'monthly') {
        return Math.ceil(startDay.getDate() / 7) === Math.ceil(currentDay.getDate() / 7);
    }
    return false;
}

// Builds the 7-day Recurring Events schedule for a specific venue
export function buildVenueRecurringSchedule(venue, eventsData = [], baseDate = getBlackHillsDate()) {
    const schedule = [];
    const legacySchedule = venue?.details?.schedule || [];
    const venueNameClean = (venue?.name || '').trim().toLowerCase();

    const venueRecurringEvents = (eventsData || []).filter(e => {
        if (!e || (e.venue || '').trim().toLowerCase() !== venueNameClean) return false;
        return isRecurringEvent(e);
    });

    for (let i = 0; i < 7; i++) {
        const slotDate = new Date(baseDate);
        slotDate.setDate(baseDate.getDate() + i);
        const dayName = slotDate.toLocaleDateString('en-US', { weekday: 'short' });
        const longDayName = slotDate.toLocaleDateString('en-US', { weekday: 'long' });

        let matchedEvent = venueRecurringEvents.find(e =>
            doesEventOccurOnDate(e, slotDate, { ignoreStartDateForRecurring: true })
        );

        if (!matchedEvent) {
            const ls = legacySchedule.find(s => s.day === dayName || s.day === longDayName);
            if (ls?.event) {
                matchedEvent = {
                    ...ls.event,
                    venue: venue.name,
                    recurring_pattern: ls.event.recurring_pattern || 'weekly',
                    recurring_weekly: true
                };
            }
        }

        schedule.push({
            day: dayName,
            longDay: longDayName,
            date: slotDate,
            event: matchedEvent || null
        });
    }

    return schedule;
}

// ============================================================================
// UNIVERSAL IMAGE & ANIMATED GIF UPLOAD / REACTION HELPERS
// ============================================================================

const EXT_TO_MIME = {
    gif: 'image/gif',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    avif: 'image/avif',
    bmp: 'image/bmp',
    heic: 'image/heic',
    heif: 'image/heif'
};

const MIME_TO_EXT = {
    'image/gif': 'gif',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
    'image/heic': 'heic',
    'image/heif': 'heif'
};

/**
 * Detects true image MIME type, extension, and animation flag by inspecting magic bytes
 * first, then falling back to MIME type and filename extension.
 * Handles mobile browsers (Android/iOS) that sometimes provide empty MIME types for GIFs.
 */
export async function detectImageMetadata(file) {
    if (!file) return null;

    const rawName = typeof file.name === 'string' ? file.name : '';
    const nameMatch = rawName.toLowerCase().match(/\.([a-z0-9]+)$/);
    const extFromName = nameMatch ? nameMatch[1] : '';
    const rawType = (file.type || '').toLowerCase().trim();

    // 1. Inspect magic bytes when possible (bulletproof against empty/wrong mobile MIME types)
    try {
        if (typeof file.slice === 'function') {
            const headerSlice = file.slice(0, 64);
            const buf = await headerSlice.arrayBuffer();
            const bytes = new Uint8Array(buf);

            // GIF87a / GIF89a: 47 49 46 38 ("GIF8")
            if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
                return { mime: 'image/gif', ext: 'gif', isAnimated: true };
            }
            // PNG: 89 50 4E 47
            if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
                return { mime: 'image/png', ext: 'png', isAnimated: false };
            }
            // JPEG: FF D8 FF
            if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
                return { mime: 'image/jpeg', ext: 'jpg', isAnimated: false };
            }
            // WEBP: RIFF....WEBP (check for "ANIM" chunk for animated WebP)
            if (
                bytes.length >= 12 &&
                bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
                bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
            ) {
                let isAnimWebp = false;
                for (let i = 12; i <= bytes.length - 4; i++) {
                    if (bytes[i] === 0x41 && bytes[i + 1] === 0x4E && bytes[i + 2] === 0x49 && bytes[i + 3] === 0x4D) {
                        isAnimWebp = true;
                        break;
                    }
                }
                return { mime: 'image/webp', ext: 'webp', isAnimated: isAnimWebp };
            }
        }
    } catch {
        // Ignore ArrayBuffer read errors and fall back to MIME / extension
    }

    // 2. Fallback to file.type
    if (rawType.startsWith('image/')) {
        const ext = MIME_TO_EXT[rawType] || extFromName || 'png';
        return {
            mime: rawType === 'image/jpg' ? 'image/jpeg' : rawType,
            ext,
            isAnimated: rawType === 'image/gif'
        };
    }

    // 3. Fallback to file extension (common when Android Downloads / mobile keyboards omit MIME type)
    if (extFromName && EXT_TO_MIME[extFromName]) {
        const mime = EXT_TO_MIME[extFromName];
        return {
            mime,
            ext: extFromName === 'jpeg' ? 'jpg' : extFromName,
            isAnimated: mime === 'image/gif'
        };
    }

    return null;
}

// Client-side image validator and WebP resizer/compressor for fast mobile uploads
// Preserves animated GIFs, animated WebPs, and SVGs without flattening frames.
export async function compressImageToWebP(file, maxDimension = 1200, quality = 0.82) {
    const meta = await detectImageMetadata(file);
    if (!meta) {
        throw new Error('Please select a valid image or GIF file.');
    }

    const baseName = (file.name || `upload_${Date.now()}`).replace(/\.[^/.]+$/, '') || `upload_${Date.now()}`;

    // Never compress animated GIFs, animated WebPs, SVGs, or tiny files (< 120KB)
    if (meta.isAnimated || meta.mime === 'image/gif' || meta.mime === 'image/svg+xml' || file.size < 120 * 1024) {
        const safeName = `${baseName}.${meta.ext}`;
        if (file.type === meta.mime && file.name === safeName) {
            return file;
        }
        return new File([file], safeName, { type: meta.mime });
    }

    return new Promise((resolve) => {
        const img = new Image();
        const objectUrl = URL.createObjectURL(file);

        img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            let { width, height } = img;

            if (width > maxDimension || height > maxDimension) {
                if (width > height) {
                    height = Math.round((height * maxDimension) / width);
                    width = maxDimension;
                } else {
                    width = Math.round((width * maxDimension) / height);
                    height = maxDimension;
                }
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(new File([file], `${baseName}.${meta.ext}`, { type: meta.mime }));

            ctx.drawImage(img, 0, 0, width, height);
            canvas.toBlob(
                (blob) => {
                    if (!blob || blob.size >= file.size) {
                        return resolve(new File([file], `${baseName}.${meta.ext}`, { type: meta.mime }));
                    }
                    resolve(new File([blob], `${baseName}.webp`, { type: 'image/webp' }));
                },
                'image/webp',
                quality
            );
        };

        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(new File([file], `${baseName}.${meta.ext}`, { type: meta.mime }));
        };

        img.src = objectUrl;
    });
}

/**
 * Safely uploads any photo or animated GIF to Supabase Storage with explicit contentType,
 * preserving GIF animation and automatically falling back across buckets if one restricts GIFs.
 */
export async function uploadMediaToBucket(supabase, bucketName, rawFile, prefix = 'media', maxDimension = 1200) {
    const processedFile = await compressImageToWebP(rawFile, maxDimension, 0.82);
    const meta = await detectImageMetadata(processedFile);
    const ext = meta?.ext || 'gif';
    const contentType = meta?.mime || processedFile.type || 'image/gif';

    const cleanPrefix = String(prefix || 'media').replace(/[^a-zA-Z0-9/_-]/g, '');
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const filePath = cleanPrefix.includes('/')
        ? `${cleanPrefix}_${uniqueSuffix}`
        : `${cleanPrefix}_${uniqueSuffix}`;

    const uploadOptions = { contentType, cacheControl: '3600', upsert: false };

    let activeBucket = bucketName;
    let { error } = await supabase.storage.from(activeBucket).upload(filePath, processedFile, uploadOptions);

    if (error) {
        // Fallback to alternate public bucket if the primary bucket has a MIME/policy restriction
        const fallbackBucket = bucketName === 'post_images' ? 'avatars' : 'post_images';
        const retry = await supabase.storage.from(fallbackBucket).upload(filePath, processedFile, uploadOptions);
        if (!retry.error) {
            activeBucket = fallbackBucket;
            error = null;
        } else {
            throw error;
        }
    }

    const { data } = supabase.storage.from(activeBucket).getPublicUrl(filePath);
    return {
        publicUrl: data.publicUrl,
        contentType,
        isGif: contentType === 'image/gif'
    };
}

/**
 * Extracts pasted/keyboard-inserted GIFs or images from an onPaste event (mobile Gboard,
 * Samsung Keyboard, iOS Safari copy/paste, or Desktop Ctrl+V).
 */
export function extractMediaFromClipboardEvent(e) {
    const dt = e?.clipboardData;
    if (!dt) return { file: null, gifUrl: null };

    // 1. Check clipboardData.files
    if (dt.files && dt.files.length > 0) {
        for (let i = 0; i < dt.files.length; i++) {
            const f = dt.files[i];
            if (f && (f.type?.startsWith('image/') || /\.(gif|png|jpe?g|webp|avif)$/i.test(f.name || ''))) {
                return { file: f, gifUrl: null };
            }
        }
    }

    // 2. Check clipboardData.items
    if (dt.items && dt.items.length > 0) {
        for (let i = 0; i < dt.items.length; i++) {
            const item = dt.items[i];
            if (item.kind === 'file' && (item.type?.startsWith('image/') || item.type === '')) {
                const blob = item.getAsFile();
                if (blob) {
                    const ext = item.type === 'image/gif' ? 'gif' : item.type === 'image/webp' ? 'webp' : 'png';
                    const namedFile = blob.name ? blob : new File([blob], `pasted_${Date.now()}.${ext}`, { type: item.type || 'image/gif' });
                    return { file: namedFile, gifUrl: null };
                }
            }
        }
    }

    // 3. Check if pasted text is a direct GIF / image URL
    const text = dt.getData?.('text/plain')?.trim();
    if (text && isDirectImageOrGifUrl(text)) {
        return { file: null, gifUrl: text };
    }

    return { file: null, gifUrl: null };
}

export function isDirectImageOrGifUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!/^https?:\/\/\S+$/i.test(trimmed)) return false;
    return (
        /\.(gif|webp|png|jpe?g|avif)(\?.*)?$/i.test(trimmed) ||
        /^https?:\/\/(media[0-9]*\.giphy\.com|i\.giphy\.com|media\.tenor\.com|c\.tenor\.com|i\.imgur\.com)\//i.test(trimmed)
    );
}

export const SOCIAL_REACTIONS = ['❤️', '🔥', '😂', '🍻', '🙌', '😮'];

export function isReactionRecord(content) {
    if (typeof content !== 'string') return false;
    return content.startsWith('__REACTION__:') || content.startsWith('__POST_REACTION__:');
}

export function parseReactionRecord(content) {
    if (typeof content !== 'string') return null;
    if (content.startsWith('__REACTION__:')) {
        const emoji = content.slice('__REACTION__:'.length).trim();
        return emoji && emoji !== 'REMOVED' ? { scope: 'comment', emoji } : null;
    }
    if (content.startsWith('__POST_REACTION__:')) {
        const emoji = content.slice('__POST_REACTION__:'.length).trim();
        return emoji && emoji !== 'REMOVED' ? { scope: 'post', emoji } : null;
    }
    return null;
}

/**
 * Extracts clean text and attached media/GIF URL from a comment row.
 * Supports dedicated `image_url`, inline `[media:<url>]` markers, or standalone GIF URLs.
 */
export function parseCommentMediaAndText(comment) {
    let rawContent = typeof comment?.content === 'string' ? comment.content : '';
    let mediaUrl = comment?.image_url || null;

    const mediaTagRegex = /\[media:(https?:\/\/[^\]]+)\]/i;
    const tagMatch = rawContent.match(mediaTagRegex);
    if (tagMatch) {
        if (!mediaUrl) mediaUrl = tagMatch[1];
        rawContent = rawContent.replace(mediaTagRegex, '').trim();
    }

    // If the user pasted a direct GIF URL inside the text, render it cleanly as media
    if (!mediaUrl && rawContent) {
        const urlMatch = rawContent.match(/(https?:\/\/[^\s]+)/i);
        if (urlMatch && isDirectImageOrGifUrl(urlMatch[1])) {
            mediaUrl = urlMatch[1];
            const stripped = rawContent.replace(urlMatch[1], '').trim();
            rawContent = stripped;
        }
    }

    return { cleanText: rawContent, mediaUrl };
}

// ============================================================================
// CONSUMABLE ITEMS, POINT SYSTEM & DUAL SETLIST HELPERS
// ============================================================================

export const CONSUMABLE_CATALOG = {
    // Instant Single-Use L$ Items (NOT multiplied by active multipliers)
    Quartz: {
        kind: 'instant_lp',
        bonusLp: 80,
        color: '#f9a8d4',
        glow: 'rgba(249,168,212,0.28)',
        icon: '💎',
        label: '+80 L$ (Single Use)',
        description: 'Instantly grants +80 L$ upon consumption.'
    },
    Agate: {
        kind: 'instant_lp',
        bonusLp: 50,
        color: '#fb923c',
        glow: 'rgba(251,146,60,0.28)',
        icon: '🪨',
        label: '+50 L$ (Single Use)',
        description: 'Instantly grants +50 L$ upon consumption.'
    },
    Opal: {
        kind: 'instant_lp',
        bonusLp: 100,
        color: '#a5b4fc',
        glow: 'rgba(165,180,252,0.28)',
        icon: '🔮',
        label: '+100 L$ (Single Use)',
        description: 'Instantly grants +100 L$ upon consumption.'
    },
    Onyx: {
        kind: 'instant_lp',
        bonusLp: 150,
        color: '#94a3b8',
        glow: 'rgba(148,163,184,0.28)',
        icon: '🖤',
        label: '+150 L$ (Single Use)',
        description: 'Instantly grants +150 L$ upon consumption.'
    },
    Jade: {
        kind: 'instant_lp',
        bonusLp: 300,
        color: '#34d399',
        glow: 'rgba(52,211,153,0.28)',
        icon: '🟢',
        label: '+300 L$ (Single Use)',
        description: 'Instantly grants +300 L$ upon consumption.'
    },

    // Action/Event Multiplier Gems (Applies ONLY to Action/Event L$ rewards)
    Ruby: {
        kind: 'multiplier',
        mult: 2,
        uses: 5,
        color: '#f87171',
        glow: 'rgba(248,113,113,0.28)',
        icon: '♦️',
        label: 'x2 L$ (Next 5 Rewards)',
        description: 'Doubles L$ earned from the next 5 action/event rewards.'
    },
    Emerald: {
        kind: 'multiplier',
        mult: 3,
        uses: 3,
        color: '#10b981',
        glow: 'rgba(16,185,129,0.28)',
        icon: '💚',
        label: 'x3 L$ (Next 3 Rewards)',
        description: 'Triples L$ earned from the next 3 action/event rewards.'
    },
    Diamond: {
        kind: 'multiplier',
        mult: 4,
        uses: 1,
        color: '#67e8f9',
        glow: 'rgba(103,232,249,0.28)',
        icon: '💠',
        label: 'x4 L$ (Next 1 Reward)',
        description: 'Quadruples L$ earned from the next action/event reward.'
    },

    // KSocial Single-Song Vote Buff Items
    Microphone: {
        kind: 'ksocial_buff',
        buffKey: 'microphone',
        mult: 2,
        uses: 1,
        color: '#c084fc',
        glow: 'rgba(192,132,252,0.28)',
        icon: '🎤',
        label: 'x2 Incoming Votes (1 Song)',
        description: 'Doubles all Vote Points you receive for your next single song sung.'
    },
    Megaphone: {
        kind: 'ksocial_buff',
        buffKey: 'megaphone',
        mult: 2,
        uses: 1,
        color: '#facc15',
        glow: 'rgba(250,204,21,0.28)',
        icon: '📢',
        label: 'x2 Outgoing Votes (1 Song)',
        description: 'Doubles the Vote Points you send to a singer for 1 song.'
    }
};

const inFlightRewardGuards = new Set();

/**
 * Computes RPG Level & XP info for a user profile.
 * Every 1000 L$ earned = +1 Level (starts at Lvl 1).
 * Level NEVER decreases even if the user spends L$ in the Shop.
 */
export function getUserLevelInfo(profile) {
    const details = profile?.details || {};
    const storedXp = Number(details.total_lp_earned || 0);
    const currentLp = Number(profile?.lifestyle_points || 0);
    // When an Admin explicitly sets a debug level, honor details.total_lp_earned as the XP baseline
    // so the Admin can test both higher and lower levels without wiping the user's L$ balance.
    const hasAdminOverride = Boolean(details.rpg_level_override) && Number.isFinite(Number(details.total_lp_earned));
    const lifetimeXp = hasAdminOverride
        ? Math.max(storedXp, 0)
        : Math.max(storedXp, currentLp, 0);
    const computedLevel = Math.floor(lifetimeXp / 1000) + 1;
    const storedLevel = Number(details.rpg_level || 1);
    const level = Math.max(storedLevel, computedLevel, 1);
    const xpIntoCurrentLevel = lifetimeXp % 1000;
    const nextLevelXp = level * 1000;
    return { level, lifetimeXp, xpIntoCurrentLevel, nextLevelXp };
}

/**
 * Builds updated profile.details JSONB for an Admin debug level override.
 * Allows setting any level >= 1 (higher or lower) while keeping normal upward XP progression afterward.
 */
export function buildAdminLevelDetails(existingDetails, targetLevel) {
    const safeLevel = Math.max(1, Math.min(999, Math.floor(Number(targetLevel) || 1)));
    const syncedXp = (safeLevel - 1) * 1000;
    return {
        ...(existingDetails || {}),
        rpg_level: safeLevel,
        total_lp_earned: syncedXp,
        rpg_level_override: true,
        rpg_level_updated_at: new Date().toISOString()
    };
}

/**
 * Advances lifetime L$ XP and RPG level inside a profile's details JSONB.
 * Strictly monotonic: total_lp_earned and rpg_level can only increase.
 */
export function applyXpProgressToDetails(profile, earnedLp, baseDetails = null) {
    const details = { ...(baseDetails || profile?.details || {}) };
    const prevInfo = getUserLevelInfo({ ...profile, details });
    const gained = Math.max(0, Number(earnedLp || 0));
    const nextLifetimeXp = prevInfo.lifetimeXp + gained;
    const nextLevel = Math.max(prevInfo.level, Math.floor(nextLifetimeXp / 1000) + 1);
    details.total_lp_earned = nextLifetimeXp;
    details.rpg_level = nextLevel;
    return {
        details,
        prevLevel: prevInfo.level,
        nextLevel,
        leveledUp: nextLevel > prevInfo.level,
        nextLifetimeXp
    };
}

/**
 * Ensures an existing user's current L$ balance is snapshotted into total_lp_earned & rpg_level
 * before they spend L$ (so spending L$ can never lower their RPG level).
 */
export async function syncBaselineXpOnProfile(supabase, userId) {
    if (!supabase || !userId) return;
    const { data: profile } = await supabase
        .from('profiles')
        .select('id, lifestyle_points, details')
        .eq('id', userId)
        .maybeSingle();
    if (!profile) return;

    const currentLp = Number(profile.lifestyle_points || 0);
    const storedXp = Number(profile.details?.total_lp_earned || 0);
    const computedLevel = Math.floor(Math.max(currentLp, storedXp, 0) / 1000) + 1;
    const storedLevel = Number(profile.details?.rpg_level || 0);

    if (currentLp > storedXp || computedLevel > storedLevel) {
        const nextDetails = {
            ...(profile.details || {}),
            total_lp_earned: Math.max(currentLp, storedXp),
            rpg_level: Math.max(computedLevel, storedLevel, 1)
        };
        await supabase.from('profiles').update({ details: nextDetails }).eq('id', userId);
    }
}

export function getTodayBlackHillsKey() {
    const bh = getBlackHillsDate();
    const y = bh.getFullYear();
    const m = String(bh.getMonth() + 1).padStart(2, '0');
    const d = String(bh.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function getBlackHillsDayStartUtcIso() {
    const now = new Date();
    const bhNow = new Date(now.toLocaleString('en-US', { timeZone: 'America/Denver' }));
    const offsetMs = now.getTime() - bhNow.getTime();
    const bhMidnight = new Date(bhNow.getFullYear(), bhNow.getMonth(), bhNow.getDate(), 0, 0, 0, 0);
    return new Date(bhMidnight.getTime() + offsetMs).toISOString();
}

/**
 * Awards Action/Event-based Lifestyle Points (L$) to a user.
 * Automatically applies & decrements active gem multipliers (Ruby/Emerald/Diamond).
 * Multiplier bonuses NEVER apply to consumed items (those use consumeInventoryAsset).
 * Protected against concurrent double-triggers via in-memory lock, localStorage cache,
 * profiles.details.reward_guards, and (for daily login) server-side notification audit.
 */
export async function awardLifestylePoints(supabase, userId, baseAmount, options = {}) {
    if (!supabase || !userId || !baseAmount || baseAmount <= 0) {
        return { awarded: 0, skipped: true };
    }
    const {
        title = 'Reward Earned!',
        guardKey = null,
        applyMultiplier = true,
        emitToast = true
    } = options;

    const lockId = guardKey ? `lp:${userId}:${guardKey}` : null;
    const localGuardKey = guardKey ? `bhnl_reward_guard_${userId}_${guardKey}` : null;

    // Layer 1 & 2: Synchronous in-flight mutex + device localStorage check
    if (lockId) {
        if (inFlightRewardGuards.has(lockId)) {
            return { awarded: 0, skipped: true };
        }
        if (typeof window !== 'undefined' && localGuardKey && localStorage.getItem(localGuardKey)) {
            return { awarded: 0, skipped: true };
        }
        inFlightRewardGuards.add(lockId);
    }

    try {
        const { data: profile, error: fetchErr } = await supabase
            .from('profiles')
            .select('id, lifestyle_points, active_multiplier, multiplier_uses_left, details')
            .eq('id', userId)
            .maybeSingle();

        if (fetchErr || !profile) {
            return { awarded: 0, error: fetchErr };
        }

        const details = { ...(profile.details || {}) };
        const rewardGuards = { ...(details.reward_guards || {}) };
        const isDailyLogin = typeof guardKey === 'string' && guardKey.startsWith('daily_login_');
        const dailyDayKey = isDailyLogin ? guardKey.slice('daily_login_'.length) : null;

        // Layer 3: Database profile guard check
        if (
            (guardKey && rewardGuards[guardKey]) ||
            (isDailyLogin && details.last_daily_login_day === dailyDayKey)
        ) {
            if (typeof window !== 'undefined' && localGuardKey) {
                localStorage.setItem(localGuardKey, 'claimed');
            }
            return { awarded: 0, skipped: true };
        }

        // Layer 4: Independent server-side daily login audit in notifications table
        // Ensures even if profiles.details was modified/reset, a user STILL only receives 1 daily bonus per day
        if (isDailyLogin) {
            const dayStartIso = getBlackHillsDayStartUtcIso();
            const { data: existingDailyNotifs } = await supabase
                .from('notifications')
                .select('id')
                .eq('user_id', userId)
                .ilike('content', '%Daily Login Bonus%')
                .gte('created_at', dayStartIso)
                .limit(1);

            if (existingDailyNotifs && existingDailyNotifs.length > 0) {
                rewardGuards[guardKey] = new Date().toISOString();
                details.reward_guards = rewardGuards;
                details.last_daily_login_day = dailyDayKey;
                await supabase.from('profiles').update({ details }).eq('id', userId);
                if (typeof window !== 'undefined' && localGuardKey) {
                    localStorage.setItem(localGuardKey, 'claimed');
                }
                return { awarded: 0, skipped: true };
            }
        }

        let multUses = Number(profile.multiplier_uses_left || 0);
        let activeMult = Number(profile.active_multiplier || 1);
        let appliedMult = 1;

        if (applyMultiplier && multUses > 0 && activeMult > 1) {
            appliedMult = activeMult;
            multUses -= 1;
            if (multUses <= 0) {
                multUses = 0;
                activeMult = 1;
            }
        }

        const finalAward = Math.round(baseAmount * appliedMult);
        const newLp = Number(profile.lifestyle_points || 0) + finalAward;

        if (guardKey) {
            rewardGuards[guardKey] = new Date().toISOString();
            details.reward_guards = rewardGuards;
        }
        if (isDailyLogin && dailyDayKey) {
            details.last_daily_login_day = dailyDayKey;
        }

        // Advance RPG Level XP (+1 Level per 1000 L$ earned, never decreases)
        const xpProgress = applyXpProgressToDetails(profile, finalAward, details);
        const updatedDetailsWithXp = xpProgress.details;

        const { error: updateErr } = await supabase
            .from('profiles')
            .update({
                lifestyle_points: newLp,
                active_multiplier: activeMult,
                multiplier_uses_left: multUses,
                details: updatedDetailsWithXp
            })
            .eq('id', userId);

        if (updateErr) {
            return { awarded: 0, error: updateErr };
        }

        if (typeof window !== 'undefined' && localGuardKey) {
            localStorage.setItem(localGuardKey, 'claimed');
        }

        const displayTitle = appliedMult > 1 ? `${title} (${appliedMult}x Boost!)` : title;

        // Insert a persistent notification for every L$ reward earned (+ Level Up if triggered)
        const notifsToInsert = [
            {
                user_id: userId,
                title: `💰 +${finalAward} L$ Earned!`,
                content: `${displayTitle} — +${finalAward} L$ added to your balance.`
            }
        ];
        if (xpProgress.leveledUp) {
            notifsToInsert.push({
                user_id: userId,
                title: `⭐ Level Up! Lvl ${xpProgress.nextLevel}`,
                content: `You reached Lvl ${xpProgress.nextLevel} (${xpProgress.nextLifetimeXp.toLocaleString()} total L$ XP)!`
            });
        }
        await supabase
            .from('notifications')
            .insert(notifsToInsert)
            .then(() => {})
            .catch(() => {});

        if (emitToast && typeof window !== 'undefined') {
            window.dispatchEvent(
                new CustomEvent('bhnl-reward-earned', {
                    detail: { title: displayTitle, points: `${finalAward} L$` }
                })
            );
        }

        return {
            awarded: finalAward,
            appliedMultiplier: appliedMult,
            remainingUses: multUses,
            newTotal: newLp,
            updatedDetails: updatedDetailsWithXp
        };
    } finally {
        if (lockId) {
            inFlightRewardGuards.delete(lockId);
        }
    }
}

/**
 * Awards KSocial Points (league_monthly & league_all_time) to a user.
 */
export async function awardKSocialPoints(supabase, userId, pointsToAdd, options = {}) {
    if (!supabase || !userId || !pointsToAdd || pointsToAdd <= 0) {
        return { awarded: 0, skipped: true };
    }
    const {
        title = 'KSocial Points!',
        guardKey = null,
        clearMicrophoneBuff = false,
        emitToast = false
    } = options;

    const lockId = guardKey ? `ks:${userId}:${guardKey}` : null;
    if (lockId) {
        if (inFlightRewardGuards.has(lockId)) {
            return { awarded: 0, skipped: true };
        }
        inFlightRewardGuards.add(lockId);
    }

    try {
        const { data: profile, error: fetchErr } = await supabase
            .from('profiles')
            .select('id, league_monthly, league_all_time, details')
            .eq('id', userId)
            .maybeSingle();

        if (fetchErr || !profile) {
            return { awarded: 0, error: fetchErr };
        }

        const details = { ...(profile.details || {}) };
        const rewardGuards = { ...(details.reward_guards || {}) };

        if (guardKey && rewardGuards[guardKey]) {
            return { awarded: 0, skipped: true };
        }

        if (guardKey) {
            rewardGuards[guardKey] = new Date().toISOString();
            details.reward_guards = rewardGuards;
        }

        if (clearMicrophoneBuff && details.active_buffs?.microphone) {
            details.active_buffs = {
                ...details.active_buffs,
                microphone: false
            };
        }

        const newMonthly = Number(profile.league_monthly || 0) + pointsToAdd;
        const newAllTime = Number(profile.league_all_time || 0) + pointsToAdd;

        const { error: updateErr } = await supabase
            .from('profiles')
            .update({
                league_monthly: newMonthly,
                league_all_time: newAllTime,
                details
            })
            .eq('id', userId);

        if (updateErr) {
            return { awarded: 0, error: updateErr };
        }

        if (emitToast && typeof window !== 'undefined') {
            window.dispatchEvent(
                new CustomEvent('bhnl-reward-earned', {
                    detail: { title, points: `${pointsToAdd} KSocial PTS` }
                })
            );
        }

        return { awarded: pointsToAdd, newMonthly, newAllTime };
    } finally {
        if (lockId) {
            inFlightRewardGuards.delete(lockId);
        }
    }
}

/**
 * Consumes a gem or item from the user's inventory (inv_gems or inv_items),
 * removes it when quantity hits 0, and applies its exact single-use or instance effect.
 * Multiplier bonuses DO NOT apply to consumed items.
 */
export async function consumeInventoryAsset(supabase, userId, rawItemName) {
    if (!supabase || !userId || !rawItemName) {
        return { ok: false, message: 'Invalid item.' };
    }

    const canonicalName = Object.keys(CONSUMABLE_CATALOG).find(
        k => k.toLowerCase() === String(rawItemName).trim().toLowerCase()
    ) || rawItemName;

    const spec = CONSUMABLE_CATALOG[canonicalName];
    if (!spec) {
        return { ok: false, message: `${rawItemName} cannot be consumed directly.` };
    }

    const { data: profile, error: fetchErr } = await supabase
        .from('profiles')
        .select('id, lifestyle_points, active_multiplier, multiplier_uses_left, inv_gems, inv_items, details')
        .eq('id', userId)
        .maybeSingle();

    if (fetchErr || !profile) {
        return { ok: false, message: 'Could not load profile inventory.' };
    }

    const invGems = { ...(profile.inv_gems || {}) };
    const invItems = { ...(profile.inv_items || {}) };

    // Locate item in inv_gems or inv_items
    const gemKey = Object.keys(invGems).find(k => k.toLowerCase() === canonicalName.toLowerCase());
    const itemKey = Object.keys(invItems).find(k => k.toLowerCase() === canonicalName.toLowerCase());

    let sourceBucket = null;
    let sourceKey = null;
    if (gemKey && Number(invGems[gemKey]) > 0) {
        sourceBucket = 'gems';
        sourceKey = gemKey;
    } else if (itemKey && Number(invItems[itemKey]) > 0) {
        sourceBucket = 'items';
        sourceKey = itemKey;
    } else {
        return { ok: false, message: `You do not have any ${canonicalName} in your inventory.` };
    }

    const details = { ...(profile.details || {}) };
    const updates = {};
    let gemXpProgress = null;

    if (spec.kind === 'instant_lp') {
        // Flat L$ grant — NEVER multiplied by active_multiplier
        updates.lifestyle_points = Number(profile.lifestyle_points || 0) + spec.bonusLp;
        gemXpProgress = applyXpProgressToDetails(profile, spec.bonusLp, details);
        updates.details = gemXpProgress.details;
    } else if (spec.kind === 'multiplier') {
        if (Number(profile.multiplier_uses_left || 0) > 0 && Number(profile.active_multiplier || 1) > 1) {
            return {
                ok: false,
                message: `You already have an active ${profile.active_multiplier}x multiplier (${profile.multiplier_uses_left} uses left). Use it up before activating ${canonicalName}!`
            };
        }
        updates.active_multiplier = spec.mult;
        updates.multiplier_uses_left = spec.uses;
    } else if (spec.kind === 'ksocial_buff') {
        const activeBuffs = { ...(details.active_buffs || {}) };
        if (activeBuffs[spec.buffKey]) {
            return {
                ok: false,
                message: `${canonicalName} is already active for your next song!`
            };
        }
        activeBuffs[spec.buffKey] = true;
        details.active_buffs = activeBuffs;
        updates.details = details;
    }

    // Decrement and remove key if 0
    if (sourceBucket === 'gems') {
        const nextQty = Number(invGems[sourceKey]) - 1;
        if (nextQty <= 0) delete invGems[sourceKey];
        else invGems[sourceKey] = nextQty;
        updates.inv_gems = invGems;
    } else {
        const nextQty = Number(invItems[sourceKey]) - 1;
        if (nextQty <= 0) delete invItems[sourceKey];
        else invItems[sourceKey] = nextQty;
        updates.inv_items = invItems;
    }

    const { data: updatedProfile, error: updateErr } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select('*')
        .maybeSingle();

    if (updateErr) {
        return { ok: false, message: 'Network error: ' + updateErr.message };
    }

    let message = `${canonicalName} consumed!`;
    if (spec.kind === 'instant_lp') {
        message = `${spec.icon} ${canonicalName} consumed! +${spec.bonusLp} L$ added to your wallet.`;
        const gemNotifs = [
            {
                user_id: userId,
                title: `💎 +${spec.bonusLp} L$ Received!`,
                content: `Consumed ${canonicalName} and received +${spec.bonusLp} L$!`
            }
        ];
        if (gemXpProgress?.leveledUp) {
            gemNotifs.push({
                user_id: userId,
                title: `⭐ Level Up! Lvl ${gemXpProgress.nextLevel}`,
                content: `You reached Lvl ${gemXpProgress.nextLevel} (${gemXpProgress.nextLifetimeXp.toLocaleString()} total L$ XP)!`
            });
        }
        await supabase
            .from('notifications')
            .insert(gemNotifs)
            .then(() => {})
            .catch(() => {});

        if (typeof window !== 'undefined') {
            window.dispatchEvent(
                new CustomEvent('bhnl-reward-earned', {
                    detail: { title: `${canonicalName} Consumed!`, points: `${spec.bonusLp} L$` }
                })
            );
        }
    } else if (spec.kind === 'multiplier') {
        message = `${spec.icon} ${canonicalName} activated! x${spec.mult} L$ applied to your next ${spec.uses} reward${spec.uses > 1 ? 's' : ''}.`;
    } else if (spec.kind === 'ksocial_buff') {
        message =
            spec.buffKey === 'microphone'
                ? '🎤 Microphone active! Incoming Vote Points on your next song sung will be doubled (x2).'
                : '📢 Megaphone active! Your next outgoing KSocial song vote will be doubled (x2).';
    }

    return { ok: true, message, spec, updatedProfile };
}

/**
 * Extracts Side A and Side B setlists from a profile row.
 */
export function extractSetlistsFromProfile(profile) {
    const rawSetlists = profile?.details?.setlists;
    const legacyActive = Array.isArray(profile?.active_setlist) ? profile.active_setlist : [];
    const sideA = Array.isArray(rawSetlists?.sideA) ? rawSetlists.sideA : legacyActive;
    const sideB = Array.isArray(rawSetlists?.sideB) ? rawSetlists.sideB : [];
    const activeSide = rawSetlists?.activeSide === 'B' ? 'B' : 'A';
    return {
        sideA,
        sideB,
        activeSide,
        currentIds: activeSide === 'B' ? sideB : sideA
    };
}

/**
 * Saves Side A / Side B setlists to profiles.details.setlists and syncs profiles.active_setlist.
 * Also awards +40 L$ the very first time a user fills a setlist to 7/7 songs!
 */
export async function updateDualSetlistOnProfile(supabase, userId, { sideA, sideB, activeSide }) {
    const { data: profile, error: fetchErr } = await supabase
        .from('profiles')
        .select('active_setlist, details')
        .eq('id', userId)
        .maybeSingle();

    if (fetchErr) return { error: fetchErr };

    const existing = extractSetlistsFromProfile(profile);
    const nextSideA = Array.isArray(sideA) ? sideA : existing.sideA;
    const nextSideB = Array.isArray(sideB) ? sideB : existing.sideB;
    const nextActiveSide = activeSide === 'B' ? 'B' : activeSide === 'A' ? 'A' : existing.activeSide;
    const nextActiveList = nextActiveSide === 'B' ? nextSideB : nextSideA;

    const nextDetails = {
        ...(profile?.details || {}),
        setlists: {
            sideA: nextSideA,
            sideB: nextSideB,
            activeSide: nextActiveSide
        }
    };

    const { error } = await supabase
        .from('profiles')
        .update({
            active_setlist: nextActiveList,
            details: nextDetails
        })
        .eq('id', userId);

    if (!error && (nextSideA.length >= 7 || nextSideB.length >= 7)) {
        await awardLifestylePoints(supabase, userId, 40, {
            title: 'First Full Setlist!',
            guardKey: 'first_full_setlist'
        });
    }

    return {
        error,
        sideA: nextSideA,
        sideB: nextSideB,
        activeSide: nextActiveSide,
        currentIds: nextActiveList
    };
}

/**
 * Extracts a numeric rotation timestamp/order for a session_singers row.
 * Uses setlist[0]._rotOrder when present, falling back to created_at or id.
 */
export function getSingerRotationOrder(singer, fallbackIdx = 0) {
    const fromSetlist = Number(singer?.setlist?.[0]?._rotOrder);
    if (Number.isFinite(fromSetlist) && fromSetlist > 0) return fromSetlist;
    if (singer?.created_at) {
        const ts = new Date(singer.created_at).getTime();
        if (Number.isFinite(ts) && ts > 0) return ts;
    }
    return 1000000 + fallbackIdx * 1000;
}

/**
 * Attaches _rotOrder onto the first item of a singer's setlist array so queue order
 * persists in Supabase without requiring extra schema columns.
 */
export function withSingerRotationOrder(setlist, rotOrder = Date.now()) {
    const list = Array.isArray(setlist) && setlist.length > 0
        ? setlist.map(item => ({ ...item }))
        : [{ id: 'manual-entry', title: 'TBD', artist: 'TBD' }];
    list[0] = { ...list[0], _rotOrder: rotOrder };
    return list;
}

/**
 * Sorts active (non-pending) contenders in true karaoke rotation order:
 * 1. Currently on stage (singing / voting / results)
 * 2. On deck (standby)
 * 3. Queued contenders ordered by their rotation timestamp (_rotOrder / created_at)
 */
export function sortSingersForRotation(singers = []) {
    const statusPriority = (status) => {
        if (status === 'singing' || status === 'voting' || status === 'results') return 0;
        if (status === 'standby') return 1;
        return 2;
    };

    return singers
        .filter(s => s.status !== 'pending')
        .map((s, idx) => ({ s, idx }))
        .sort((a, b) => {
            const pa = statusPriority(a.s.status);
            const pb = statusPriority(b.s.status);
            if (pa !== pb) return pa - pb;
            const oa = getSingerRotationOrder(a.s, a.idx);
            const ob = getSingerRotationOrder(b.s, b.idx);
            if (oa !== ob) return oa - ob;
            return String(a.s.id).localeCompare(String(b.s.id));
        })
        .map(item => item.s);
}

// ============================================================================
// QR CODE PARSER & BHNL RECEIPT HUB SINGLE-USE REDEMPTION ENGINE
// ============================================================================

/**
 * Parses any scanned QR code payload (URL, URI scheme, or raw BHNL code)
 * into a structured action for the In-App QR Scanner.
 */
export function parseBHNLQrPayload(rawText) {
    const cleaned = String(rawText || '').trim();
    if (!cleaned) return { type: 'unknown', raw: '' };

    // 1. Direct schemes or bare BHNL receipt code (e.g. BHNL-8F2K-9Q1M)
    if (/^bhnl-receipt:/i.test(cleaned)) {
        const code = cleaned.replace(/^bhnl-receipt:/i, '').trim().toUpperCase();
        return { type: 'receipt', code, raw: cleaned };
    }
    if (/^bhnl-(visit|checkin|venue):/i.test(cleaned)) {
        const venueName = decodeURIComponent(cleaned.replace(/^bhnl-(visit|checkin|venue):/i, '').trim());
        return { type: 'venue', venueName, source: 'flyer', raw: cleaned };
    }
    if (/^BHNL-[A-Z0-9]{4,}(-[A-Z0-9]{4,})?$/i.test(cleaned)) {
        return { type: 'receipt', code: cleaned.toUpperCase(), raw: cleaned };
    }

    // 2. Robust URL & Query Parameter parsing (supports https://, http://, bare domain, relative /?, and #/? hash params)
    const extractFromParams = (params) => {
        if (!params) return null;
        // Case-insensitive lookup map
        const map = {};
        for (const [k, v] of params.entries()) {
            const lk = String(k || '').trim().toLowerCase();
            if (lk && v != null && String(v).trim() !== '' && !(lk in map)) {
                map[lk] = String(v).trim();
            }
        }

        const receipt = map.receipt || map.receipt_code;
        if (receipt) {
            return { type: 'receipt', code: receipt.toUpperCase(), raw: cleaned };
        }
        const connect = map.connect;
        if (connect) {
            return { type: 'connect', userId: connect, raw: cleaned };
        }
        const join = map.join;
        if (join) {
            return { type: 'ksocial', sessionId: join, raw: cleaned };
        }
        const checkin = map.visit || map.checkin || map.check_in || map.venue || map.venue_name;
        if (checkin) {
            return {
                type: 'venue',
                venueName: checkin,
                source: (map.source || 'flyer').toLowerCase(),
                raw: cleaned
            };
        }
        const eventId = map.event;
        if (eventId) {
            return { type: 'event', eventId, raw: cleaned };
        }
        return null;
    };

    try {
        let normalizedUrl = null;
        if (/^https?:\/\//i.test(cleaned)) {
            normalizedUrl = cleaned;
        } else if (cleaned.startsWith('/') || cleaned.startsWith('?')) {
            normalizedUrl = `https://blackhillsnightlife.com/${cleaned.replace(/^\/+/, '')}`;
        } else if (cleaned.includes('?') || /^[\w.-]+\.[a-z]{2,}/i.test(cleaned)) {
            normalizedUrl = `https://${cleaned}`;
        }

        if (normalizedUrl) {
            const u = new URL(normalizedUrl);
            const fromSearch = extractFromParams(u.searchParams);
            if (fromSearch) return fromSearch;

            if (u.hash && u.hash.includes('?')) {
                const hashQuery = u.hash.slice(u.hash.indexOf('?') + 1);
                const fromHash = extractFromParams(new URLSearchParams(hashQuery));
                if (fromHash) return fromHash;
            }
        }
    } catch {
        // Fallback: parse raw query substring directly if URL constructor failed
        const qIdx = cleaned.indexOf('?');
        if (qIdx !== -1) {
            try {
                const fromRawQuery = extractFromParams(new URLSearchParams(cleaned.slice(qIdx + 1)));
                if (fromRawQuery) return fromRawQuery;
            } catch {}
        }
    }

    return { type: 'unknown', raw: cleaned };
}

export const VENUE_VISIT_COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours in milliseconds

export function formatCooldownRemaining(ms) {
    const clamped = Math.max(0, Number(ms) || 0);
    const totalMinutes = Math.ceil(clamped / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
    if (hours > 0) return `${hours}h`;
    return `${Math.max(1, minutes)}m`;
}

/**
 * Unified Venue Visit engine shared by:
 *   1. Venue Flyer QR Scans (In-App Scanner or Native Camera ?visit=...)
 *   2. BHNL Receipt Hub QR Redemptions
 *   3. Manual Map Venue Links / Check-Ins
 *
 * Enforces a strict global 4-hour cooldown on Venue Visit L$ bonuses across ALL three methods.
 * Automatically posts "{Username} visited {VenueName}!" to the user's status & Public Feed
 * (de-duplicated per venue within the 4-hour window so scanning a Flyer + Receipt doesn't double-post).
 */
export async function recordVenueVisit(supabase, currentUser, venueName, options = {}) {
    const cleanVenue = String(venueName || '').trim();
    if (!supabase || !cleanVenue) {
        return { ok: false, bonusApplied: false, visitPoints: 0, message: 'Invalid venue name.' };
    }

    const {
        source = 'flyer', // 'flyer' | 'receipt' | 'map'
        skipNotification = false,
        skipToast = false
    } = options;

    let activeUser = currentUser?.id ? currentUser : null;
    if (!activeUser) {
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = sessionData?.session?.user;
        if (authUser?.id) {
            const { data: prof } = await supabase
                .from('profiles')
                .select('id, username, account_type, lifestyle_points, details')
                .eq('id', authUser.id)
                .maybeSingle();
            activeUser = prof || { id: authUser.id, username: authUser.email?.split('@')[0] || 'Member', account_type: 'Regular' };
        }
    }

    if (!activeUser?.id || activeUser.account_type === 'Temp/Guest' || activeUser.account_type === 'Temp_Crawl') {
        return {
            ok: false,
            bonusApplied: false,
            visitPoints: 0,
            cooldownActive: false,
            message: 'Sign in with a valid Black Hills Nightlife account to check in and earn Venue Visit rewards.'
        };
    }

    const userId = activeUser.id;
    const lockId = `venue_visit:${userId}`;
    if (inFlightRewardGuards.has(lockId)) {
        return {
            ok: true,
            bonusApplied: false,
            visitPoints: 0,
            cooldownActive: true,
            remainingMs: VENUE_VISIT_COOLDOWN_MS,
            remainingText: '4h',
            message: 'Venue visit is already being processed.'
        };
    }
    inFlightRewardGuards.add(lockId);

    try {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const localCooldownKey = `bhnl_last_venue_visit_bonus_${userId}`;
        const venueKey = cleanVenue.toLowerCase();

        // Fetch fresh profile & most recent venue_checkins row in parallel
        const [{ data: freshProf }, { data: recentCheckin }] = await Promise.all([
            supabase
                .from('profiles')
                .select('id, username, lifestyle_points, details')
                .eq('id', userId)
                .maybeSingle(),
            supabase
                .from('venue_checkins')
                .select('venue_name, created_at')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle()
        ]);

        const prof = freshProf || activeUser;
        const username = prof.username || activeUser.username || 'Member';
        const details = { ...(prof.details || {}) };

        // Determine the most recent Venue Visit BONUS timestamp (profile details + localStorage + legacy venue_checkins fallback)
        const profileBonusMs = details.last_venue_visit_bonus_at
            ? new Date(details.last_venue_visit_bonus_at).getTime()
            : 0;
        const localBonusMs = typeof window !== 'undefined'
            ? Number(localStorage.getItem(localCooldownKey) || 0)
            : 0;
        const checkinMs = recentCheckin?.created_at
            ? new Date(recentCheckin.created_at).getTime()
            : 0;

        // If profileBonusMs isn't set yet (pre-update check-in), respect recentCheckin.created_at as well
        const lastBonusMs = Math.max(
            Number.isFinite(profileBonusMs) ? profileBonusMs : 0,
            Number.isFinite(localBonusMs) ? localBonusMs : 0,
            !profileBonusMs && Number.isFinite(checkinMs) ? checkinMs : 0
        );

        const elapsedMs = lastBonusMs > 0 ? nowMs - lastBonusMs : Infinity;
        const cooldownActive = lastBonusMs > 0 && elapsedMs < VENUE_VISIT_COOLDOWN_MS;
        const remainingMs = cooldownActive ? Math.max(0, VENUE_VISIT_COOLDOWN_MS - elapsedMs) : 0;
        const remainingText = formatCooldownRemaining(remainingMs);

        // Check whether we already posted "{Username} visited {VenueName}!" for this specific venue within 4 hours
        const visitPostsMap = { ...(details.venue_visit_posts || {}) };
        const lastSameVenuePostMs = visitPostsMap[venueKey]
            ? new Date(visitPostsMap[venueKey]).getTime()
            : (recentCheckin && String(recentCheckin.venue_name || '').trim().toLowerCase() === venueKey ? checkinMs : 0);
        const alreadyPostedThisVenueRecently =
            Number.isFinite(lastSameVenuePostMs) &&
            lastSameVenuePostMs > 0 &&
            (nowMs - lastSameVenuePostMs) < VENUE_VISIT_COOLDOWN_MS;

        let visitPoints = 0;
        let bonusApplied = false;
        let isFirstDiscovery = false;
        let newTotalLp = Number(prof.lifestyle_points || 0);
        let leveledUp = false;
        let nextLevel = getUserLevelInfo(prof).level;
        let autoPosted = false;

        if (!cooldownActive) {
            // Eligible for Venue Visit L$ Bonus!
            let creditedByRpc = false;
            const { data: linkData, error: linkErr } = await supabase.rpc('link_venue', {
                p_user_id: userId,
                p_username: username,
                p_venue_name: cleanVenue
            });

            if (!linkErr && Number(linkData) > 0) {
                visitPoints = Number(linkData);
                isFirstDiscovery = visitPoints >= 44;
                creditedByRpc = true;
            } else {
                // Fallback so 4-hour Venue Visit bonuses always credit reliably even if link_venue RPC rejects/differs
                const visitedVenues = Array.isArray(details.visited_venues) ? details.visited_venues : [];
                isFirstDiscovery = !visitedVenues.includes(venueKey);
                visitPoints = isFirstDiscovery ? 44 : 22;
            }

            bonusApplied = true;

            // Read latest lifestyle_points after RPC so we never clobber balances
            const { data: postRpcProf } = await supabase
                .from('profiles')
                .select('id, lifestyle_points, details')
                .eq('id', userId)
                .maybeSingle();

            const baseProf = postRpcProf || prof;
            const visitedSet = new Set(Array.isArray(baseProf.details?.visited_venues) ? baseProf.details.visited_venues : []);
            visitedSet.add(venueKey);

            const nextDetailsBase = {
                ...(baseProf.details || details),
                last_venue_visit_bonus_at: nowIso,
                last_venue_visited: cleanVenue,
                last_venue_visited_at: nowIso,
                visited_venues: Array.from(visitedSet),
                venue_visit_posts: {
                    ...(baseProf.details?.venue_visit_posts || visitPostsMap),
                    [venueKey]: nowIso
                }
            };

            const xpBaselineProf = creditedByRpc
                ? {
                    ...baseProf,
                    lifestyle_points: Math.max(0, Number(baseProf.lifestyle_points || 0) - visitPoints)
                }
                : baseProf;

            const xpRes = applyXpProgressToDetails(xpBaselineProf, visitPoints, nextDetailsBase);
            leveledUp = xpRes.leveledUp;
            nextLevel = xpRes.nextLevel;
            newTotalLp = creditedByRpc
                ? Number(baseProf.lifestyle_points || 0)
                : Number(baseProf.lifestyle_points || 0) + visitPoints;

            await supabase
                .from('profiles')
                .update({
                    lifestyle_points: newTotalLp,
                    details: xpRes.details
                })
                .eq('id', userId);

            if (typeof window !== 'undefined') {
                localStorage.setItem(localCooldownKey, String(nowMs));
            }

            // Log check-in for Live Counter
            await supabase
                .from('venue_checkins')
                .insert([{ user_id: userId, venue_name: cleanVenue }])
                .then(() => {})
                .catch(() => {});

            // Auto-post to User's Status & Public Feed: "{Username} visited {VenueName}!" (unless user enabled Hide Live Check-In privacy toggle)
            const hidePublicCheckin = Boolean(nextDetailsBase?.privacy?.hide_checkin_status);
            if (!alreadyPostedThisVenueRecently && !hidePublicCheckin) {
                const { error: postErr } = await supabase
                    .from('posts')
                    .insert([{
                        author_id: userId,
                        content: `${username} visited ${cleanVenue}!`
                    }]);
                if (!postErr) autoPosted = true;
            }

            // In-app notification (+ Level Up if triggered)
            if (!skipNotification) {
                const notifs = [{
                    user_id: userId,
                    title: isFirstDiscovery ? `🎉 New Venue Discovery! (+${visitPoints} L$)` : `📍 Venue Visit! (+${visitPoints} L$)`,
                    content: `You visited ${cleanVenue} and earned +${visitPoints} L$! Your visit was shared to the Public Feed.`
                }];
                if (leveledUp) {
                    notifs.push({
                        user_id: userId,
                        title: `⭐ Level Up! Lvl ${nextLevel}`,
                        content: `You reached Lvl ${nextLevel} (${xpRes.nextLifetimeXp.toLocaleString()} total L$ XP)!`
                    });
                }
                await supabase.from('notifications').insert(notifs).then(() => {}).catch(() => {});
            }

            if (!skipToast && typeof window !== 'undefined') {
                window.dispatchEvent(
                    new CustomEvent('bhnl-reward-earned', {
                        detail: {
                            title: isFirstDiscovery ? `New Discovery: ${cleanVenue}` : `Venue Visit: ${cleanVenue}`,
                            points: `${visitPoints} L$`
                        }
                    })
                );
            }
        } else {
            // Within 4-hour Venue Visit bonus cooldown — do NOT grant another Venue Visit bonus!
            // If visiting a different venue via Flyer or Map (not duplicate same-venue within 4h), still share their visit status once (unless hidden by privacy setting)
            const hidePublicCheckin = Boolean(details?.privacy?.hide_checkin_status);
            if (!alreadyPostedThisVenueRecently && !hidePublicCheckin && source !== 'receipt') {
                const { error: postErr } = await supabase
                    .from('posts')
                    .insert([{
                        author_id: userId,
                        content: `${username} visited ${cleanVenue}!`
                    }]);
                if (!postErr) {
                    autoPosted = true;
                    const updatedDetails = {
                        ...details,
                        last_venue_visited: cleanVenue,
                        last_venue_visited_at: nowIso,
                        venue_visit_posts: {
                            ...visitPostsMap,
                            [venueKey]: nowIso
                        }
                    };
                    await supabase.from('profiles').update({ details: updatedDetails }).eq('id', userId).then(() => {}).catch(() => {});
                }
            }
        }

        return {
            ok: true,
            venueName: cleanVenue,
            username,
            source,
            bonusApplied,
            visitPoints,
            isFirstDiscovery,
            cooldownActive,
            remainingMs,
            remainingText,
            newTotalLp,
            leveledUp,
            nextLevel,
            autoPosted,
            statusPostText: `${username} visited ${cleanVenue}!`
        };
    } finally {
        inFlightRewardGuards.delete(lockId);
    }
}

/**
 * Redeems a single-use Black Hills Nightlife Receipt Hub QR code.
 * Workflow:
 *  1. Confirms the scanner holds a valid authenticated BHNL account (non-guest).
 *  2. Atomically claims the receipt (via reward_receipts table/RPC, with automatic
 *     fallback to system_config.page_visibility.reward_receipts if SQL migration hasn't run yet).
 *  3. Deposits 4 L$ per $1 spent (pre-tax subtotal) immediately into L$ & RPG XP.
 *  4. Applies Venue Visit bonus & auto-post ONLY if the user has not already received a
 *     Venue Visit bonus within the last 4 hours (shared across Flyer, Receipt & Map).
 *  5. Sends an in-app notification (which also triggers the Email notification copy).
 */
export async function redeemReceiptCode(supabase, currentUser, rawCodeInput) {
    const parsed = parseBHNLQrPayload(rawCodeInput);
    const code = (parsed.type === 'receipt' ? parsed.code : String(rawCodeInput || '').trim().toUpperCase());

    if (!code) {
        return { ok: false, reason: 'invalid_code', message: 'Invalid receipt code.' };
    }

    // Step 1: Confirm valid authenticated BHNL session (non-guest) without redundant extra DB round-trips
    let activeUser = currentUser?.id ? currentUser : null;
    if (!activeUser) {
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = sessionData?.session?.user;
        if (authUser?.id) {
            const { data: prof } = await supabase
                .from('profiles')
                .select('id, username, account_type, lifestyle_points, details')
                .eq('id', authUser.id)
                .maybeSingle();
            activeUser = prof || { id: authUser.id, username: authUser.email?.split('@')[0] || 'Member', account_type: 'Regular' };
        }
    }

    if (!activeUser?.id || activeUser.account_type === 'Temp/Guest' || activeUser.account_type === 'Temp_Crawl') {
        return {
            ok: false,
            reason: 'invalid_account',
            message: 'Please sign in with a valid Black Hills Nightlife account to redeem receipt rewards.'
        };
    }

    const verifiedProfile = activeUser;

    const nowIso = new Date().toISOString();
    let claimedReceipt = null;
    let useFallbackStorage = false;

    // Step 2a: Try dedicated atomic RPC redeem_reward_receipt first
    const { data: rpcResult, error: rpcErr } = await supabase.rpc('redeem_reward_receipt', {
        p_code: code
    });

    if (!rpcErr && rpcResult) {
        if (rpcResult.ok === false) {
            if (rpcResult.error === 'already_redeemed') {
                return {
                    ok: false,
                    reason: 'already_redeemed',
                    message: 'This receipt code has already been scanned and redeemed. Each receipt can only be redeemed once.'
                };
            }
            if (rpcResult.error === 'void') {
                return {
                    ok: false,
                    reason: 'void',
                    message: 'This receipt code has been voided by the venue or admin.'
                };
            }
            if (rpcResult.error === 'unauthenticated' || rpcResult.error === 'invalid_account') {
                return {
                    ok: false,
                    reason: 'invalid_account',
                    message: 'Please sign in with a valid Black Hills Nightlife account to redeem receipt rewards.'
                };
            }
            // If RPC reports not_found, also check fallback storage in case receipt was created prior to migration
            useFallbackStorage = true;
        } else {
            claimedReceipt = rpcResult.receipt || rpcResult;
        }
    } else {
        // Step 2b: Try direct reward_receipts table lookup & atomic conditional update
        const { data: tableRow, error: tableErr } = await supabase
            .from('reward_receipts')
            .select('*')
            .eq('code', code)
            .maybeSingle();

        if (tableErr) {
            const errMsg = String(tableErr.message || '').toLowerCase();
            if (
                tableErr.code === '42P01' ||
                tableErr.code === 'PGRST205' ||
                errMsg.includes('does not exist') ||
                errMsg.includes('schema cache')
            ) {
                useFallbackStorage = true;
            } else {
                return { ok: false, reason: 'db_error', message: `Receipt verification error: ${tableErr.message}` };
            }
        } else if (!tableRow) {
            // Table exists, check fallback array just in case Receipt Hub saved there before migration
            useFallbackStorage = true;
        } else {
            if (tableRow.status === 'void') {
                return { ok: false, reason: 'void', message: 'This receipt has been voided.' };
            }
            if (tableRow.status !== 'active' || tableRow.redeemed_by) {
                return {
                    ok: false,
                    reason: 'already_redeemed',
                    message: 'This receipt code has already been scanned and redeemed. Each receipt can only be used once.'
                };
            }

            const { data: updatedRow, error: updErr } = await supabase
                .from('reward_receipts')
                .update({
                    status: 'redeemed',
                    redeemed_by: verifiedProfile.id,
                    redeemed_username: verifiedProfile.username || 'Member',
                    redeemed_at: nowIso
                })
                .eq('id', tableRow.id)
                .eq('status', 'active')
                .is('redeemed_by', null)
                .select('*')
                .maybeSingle();

            if (updErr || !updatedRow) {
                return {
                    ok: false,
                    reason: 'already_redeemed',
                    message: 'This receipt code was already redeemed.'
                };
            }
            claimedReceipt = updatedRow;
        }
    }

    // Step 2c: Zero-migration fallback inside system_config.page_visibility.reward_receipts
    if (!claimedReceipt && useFallbackStorage) {
        const { data: cfgRow, error: cfgErr } = await supabase
            .from('system_config')
            .select('id, page_visibility')
            .eq('id', 1)
            .maybeSingle();

        if (cfgErr || !cfgRow) {
            return { ok: false, reason: 'not_found', message: 'Receipt code not found.' };
        }

        const pv = cfgRow.page_visibility || {};
        const receiptsList = Array.isArray(pv.reward_receipts) ? [...pv.reward_receipts] : [];
        const matchIdx = receiptsList.findIndex(r => String(r?.code || '').toUpperCase() === code);

        if (matchIdx === -1) {
            return {
                ok: false,
                reason: 'not_found',
                message: 'Receipt code not found. Please verify the QR code and try again.'
            };
        }

        const target = receiptsList[matchIdx];
        if (target.status === 'void') {
            return { ok: false, reason: 'void', message: 'This receipt has been voided.' };
        }
        if (target.status !== 'active' || target.redeemed_by) {
            return {
                ok: false,
                reason: 'already_redeemed',
                message: 'This receipt code has already been scanned and redeemed. Each receipt can only be used once.'
            };
        }

        const updatedItem = {
            ...target,
            status: 'redeemed',
            redeemed_by: verifiedProfile.id,
            redeemed_username: verifiedProfile.username || 'Member',
            redeemed_at: nowIso
        };
        receiptsList[matchIdx] = updatedItem;

        const { error: saveCfgErr } = await supabase
            .from('system_config')
            .update({ page_visibility: { ...pv, reward_receipts: receiptsList } })
            .eq('id', 1);

        if (saveCfgErr) {
            return { ok: false, reason: 'db_error', message: 'Could not claim receipt: ' + saveCfgErr.message };
        }
        claimedReceipt = updatedItem;
    }

    if (!claimedReceipt) {
        return { ok: false, reason: 'not_found', message: 'Receipt code could not be verified.' };
    }

    // Step 3: Calculate Bill L$ Points ($1 spent = 4 L$) + Venue Visit (strictly once per 4 hours across Flyer/Receipt/Map)
    const subtotalUsd = Math.max(0, Number(claimedReceipt.bill_total_usd || 0));
    const billPoints = Math.max(0, Number(claimedReceipt.points_awarded || Math.round(subtotalUsd * 4)));
    const venueName = claimedReceipt.venue_name || 'Participating Venue';

    const visitResult = await recordVenueVisit(supabase, verifiedProfile, venueName, {
        source: 'receipt',
        skipNotification: true,
        skipToast: true
    });

    const visitPoints = visitResult?.bonusApplied ? Number(visitResult.visitPoints || 0) : 0;
    const visitCooldownActive = Boolean(visitResult?.cooldownActive);
    const visitCooldownText = visitResult?.remainingText || '';

    // Step 4: Credit Bill L$ Points & advance RPG Level XP (visitPoints already credited by recordVenueVisit when eligible)
    const { data: latestProf } = await supabase
        .from('profiles')
        .select('id, lifestyle_points, details')
        .eq('id', verifiedProfile.id)
        .maybeSingle();

    const baseProf = latestProf || verifiedProfile;
    const totalEarned = billPoints + visitPoints;
    const newTotalLp = Number(baseProf.lifestyle_points || 0) + billPoints;

    const xpProgress = applyXpProgressToDetails(baseProf, billPoints, baseProf.details);
    const leveledUp = Boolean(xpProgress.leveledUp || visitResult?.leveledUp);
    const nextLevel = Math.max(xpProgress.nextLevel, visitResult?.nextLevel || 1);

    await supabase
        .from('profiles')
        .update({
            lifestyle_points: newTotalLp,
            details: xpProgress.details
        })
        .eq('id', verifiedProfile.id);

    // Step 5: Send In-App Notification (also triggers Email Notification via Supabase Resend trigger)
    const billFormatted = subtotalUsd.toFixed(2);
    const visitSummary = visitPoints > 0
        ? ` + +${visitPoints} L$ venue visit bonus`
        : visitCooldownActive
            ? ` (Venue Visit bonus on 4-hour cooldown — next in ${visitCooldownText})`
            : '';
    const notifsToInsert = [
        {
            user_id: verifiedProfile.id,
            title: `🧾 Receipt Rewards Applied! (+${totalEarned} L$)`,
            content: `Your receipt from ${venueName} ($${billFormatted} subtotal) was applied! Earned +${billPoints} L$ receipt points${visitSummary} = +${totalEarned} L$ total deposited to your BHNL account.`
        }
    ];
    if (leveledUp) {
        notifsToInsert.push({
            user_id: verifiedProfile.id,
            title: `⭐ Level Up! Lvl ${nextLevel}`,
            content: `You reached Lvl ${nextLevel} (${xpProgress.nextLifetimeXp.toLocaleString()} total L$ XP)!`
        });
    }

    await supabase
        .from('notifications')
        .insert(notifsToInsert)
        .then(() => {})
        .catch(() => {});

    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent('bhnl-reward-earned', {
                detail: {
                    title: visitPoints > 0 ? `Receipt + Visit: ${venueName}` : `Receipt Applied: ${venueName}`,
                    points: `${totalEarned} L$`
                }
            })
        );
    }

    return {
        ok: true,
        receipt: claimedReceipt,
        venueName,
        subtotalUsd,
        billPoints,
        visitPoints,
        visitCooldownActive,
        visitCooldownText,
        autoPosted: Boolean(visitResult?.autoPosted),
        totalEarned,
        newTotalLp,
        leveledUp,
        nextLevel
    };
}

// ============================================================================
// SAFETY, PRIVACY, BLOCK USERS & CONTENT REPORTING HELPERS (PLAY STORE UGC)
// ============================================================================

export function getUserPrivacySettings(profile) {
    const p = profile?.details?.privacy || {};
    return {
        private_profile: Boolean(p.private_profile),
        hide_full_name: Boolean(p.hide_full_name),
        hide_checkin_status: Boolean(p.hide_checkin_status)
    };
}

export function getBlockedUsersList(profile) {
    const fromProfile = Array.isArray(profile?.details?.blocked_users) ? profile.details.blocked_users : [];
    if (profile?.id && typeof window !== 'undefined') {
        try {
            const raw = localStorage.getItem(`bhnl_blocked_users_${profile.id}`);
            if (raw) {
                const localList = JSON.parse(raw);
                if (Array.isArray(localList)) {
                    // Merge by ID preserving latest snapshot
                    const map = new Map();
                    [...fromProfile, ...localList].forEach(u => {
                        if (u?.id) map.set(String(u.id), u);
                    });
                    return Array.from(map.values());
                }
            }
        } catch {}
    }
    return fromProfile;
}

export function getBlockedUserIdsSet(profile) {
    return new Set(getBlockedUsersList(profile).map(u => String(u.id)));
}

export async function blockUserOnProfile(supabase, currentUser, targetUser) {
    if (!supabase || !currentUser?.id || !targetUser?.id) {
        return { ok: false, message: 'Invalid user.' };
    }
    if (String(currentUser.id) === String(targetUser.id)) {
        return { ok: false, message: 'You cannot block yourself.' };
    }

    const { data: freshProf } = await supabase
        .from('profiles')
        .select('details')
        .eq('id', currentUser.id)
        .maybeSingle();

    const details = { ...(freshProf?.details || currentUser.details || {}) };
    const existing = Array.isArray(details.blocked_users) ? details.blocked_users : [];
    const entry = {
        id: String(targetUser.id),
        username: targetUser.username || 'User',
        blocked_at: new Date().toISOString()
    };
    const nextList = [entry, ...existing.filter(u => String(u?.id) !== String(targetUser.id))];
    const updatedDetails = { ...details, blocked_users: nextList };

    const { error } = await supabase
        .from('profiles')
        .update({ details: updatedDetails })
        .eq('id', currentUser.id);

    if (error) return { ok: false, message: error.message };

    // Also sever any friend/following connection between both users
    await Promise.all([
        supabase.from('connections').delete().eq('follower_id', currentUser.id).eq('target_id', targetUser.id),
        supabase.from('connections').delete().eq('follower_id', targetUser.id).eq('target_id', currentUser.id)
    ]).catch(() => {});

    if (typeof window !== 'undefined') {
        try {
            localStorage.setItem(`bhnl_blocked_users_${currentUser.id}`, JSON.stringify(nextList));
            window.dispatchEvent(new CustomEvent('bhnl-blocked-users-changed', { detail: { blockedUsers: nextList, updatedDetails } }));
        } catch {}
    }

    return { ok: true, blockedUsers: nextList, updatedDetails };
}

export async function unblockUserOnProfile(supabase, currentUser, targetUserId) {
    if (!supabase || !currentUser?.id || !targetUserId) {
        return { ok: false, message: 'Invalid user.' };
    }

    const { data: freshProf } = await supabase
        .from('profiles')
        .select('details')
        .eq('id', currentUser.id)
        .maybeSingle();

    const details = { ...(freshProf?.details || currentUser.details || {}) };
    const existing = Array.isArray(details.blocked_users) ? details.blocked_users : [];
    const nextList = existing.filter(u => String(u?.id) !== String(targetUserId));
    const updatedDetails = { ...details, blocked_users: nextList };

    const { error } = await supabase
        .from('profiles')
        .update({ details: updatedDetails })
        .eq('id', currentUser.id);

    if (error) return { ok: false, message: error.message };

    if (typeof window !== 'undefined') {
        try {
            localStorage.setItem(`bhnl_blocked_users_${currentUser.id}`, JSON.stringify(nextList));
            window.dispatchEvent(new CustomEvent('bhnl-blocked-users-changed', { detail: { blockedUsers: nextList, updatedDetails } }));
        } catch {}
    }

    return { ok: true, blockedUsers: nextList, updatedDetails };
}

export const REPORT_REASONS = [
    'Harassment, Bullying or Hate Speech',
    'Spam or Scam',
    'Inappropriate / Explicit Content',
    'Impersonation or Fake Account',
    'Safety Concern / Misinformation',
    'Other'
];

export async function submitContentReport(supabase, reporter, payload) {
    if (!supabase || !reporter?.id) {
        return { ok: false, message: 'You must be signed in to submit a report.' };
    }

    const reportRecord = {
        id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        reporter_id: reporter.id,
        reporter_username: reporter.username || 'Member',
        target_type: payload.targetType || 'post', // 'post' | 'comment' | 'user'
        target_id: String(payload.targetId || ''),
        target_author_id: payload.targetAuthorId ? String(payload.targetAuthorId) : null,
        target_author_name: payload.targetAuthorName || 'Unknown',
        content_excerpt: String(payload.contentExcerpt || '').slice(0, 280),
        reason: payload.reason || 'Other',
        note: String(payload.note || '').trim().slice(0, 400),
        status: 'open',
        created_at: new Date().toISOString()
    };

    // Persist into system_config.page_visibility.moderation_reports (zero-migration)
    const { data: cfgRow, error: cfgErr } = await supabase
        .from('system_config')
        .select('id, page_visibility')
        .eq('id', 1)
        .maybeSingle();

    if (cfgErr || !cfgRow) {
        return { ok: false, message: 'Could not submit report right now. Please try again.' };
    }

    const pv = cfgRow.page_visibility || {};
    const existingReports = Array.isArray(pv.moderation_reports) ? pv.moderation_reports : [];
    const nextReports = [reportRecord, ...existingReports].slice(0, 300);

    const { error: saveErr } = await supabase
        .from('system_config')
        .update({ page_visibility: { ...pv, moderation_reports: nextReports } })
        .eq('id', 1);

    if (saveErr) {
        return { ok: false, message: 'Failed to submit report: ' + saveErr.message };
    }

    // Notify Admins so they see flagged content right away
    try {
        const { data: admins } = await supabase
            .from('profiles')
            .select('id')
            .eq('account_type', 'Admin');

        if (admins && admins.length > 0) {
            const adminNotifs = admins.map(a => ({
                user_id: a.id,
                title: `🚩 New Content Report (${reportRecord.target_type})`,
                content: `${reportRecord.reporter_username} reported ${reportRecord.target_author_name} for "${reportRecord.reason}". Open Admin Dashboard → Reports to review.`
            }));
            await supabase.from('notifications').insert(adminNotifs);
        }
    } catch {}

    return { ok: true, report: reportRecord };
}




