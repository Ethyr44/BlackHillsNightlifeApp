import { useState } from 'react'
import { supabase } from './supabaseClient'

export const CURRENT_LEGAL_VERSION = '2026.2'

export const LEGAL_DOCUMENTS = [
    {
        id: 'tos',
        icon: '📜',
        title: 'Terms of Service & EULA',
        shortTitle: 'Terms & EULA',
        updated: 'Effective Date: Current Release (v2026.1)',
        sections: [
            {
                heading: '1. Acceptance of Terms & License Grant',
                body: 'By creating an account, accessing, or using the Black Hills Nightlife ("BHNL") application, website, or progressive web app, you enter into a binding legal agreement with Black Hills Nightlife. We grant you a personal, revocable, non-exclusive, non-transferable license to use the app for personal entertainment and community engagement in accordance with these Terms.'
            },
            {
                heading: '2. Account Security & Accuracy',
                body: 'You are responsible for maintaining the confidentiality of your login credentials and for all activities that occur under your account or Stage Name. You agree to provide accurate registration details and never impersonate another person, venue, performer, or host.'
            },
            {
                heading: '3. Independent Venues, Hosts & Performers',
                body: 'Black Hills Nightlife serves as a discovery, social, and interactive entertainment platform. Participating bars, clubs, venues, karaoke hosts (KJs), agencies, and performers are independent third parties and are not employees or agents of Black Hills Nightlife. BHNL does not control venue operations, cover charges, scheduling changes, or on-premise service.'
            },
            {
                heading: '4. Service Modifications & Termination',
                body: 'We reserve the right to modify, suspend, or discontinue any feature of the platform at any time, and to suspend or terminate accounts that violate our Terms, Community Guidelines, or applicable laws.'
            },
            {
                heading: '5. Disclaimer of Warranties & Limitation of Liability',
                body: 'THE PLATFORM IS PROVIDED "AS IS" AND "AS AVAILABLE" WITHOUT WARRANTIES OF ANY KIND. TO THE MAXIMUM EXTENT PERMITTED BY LAW, BLACK HILLS NIGHTLIFE AND ITS CREATORS SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES ARISING OUT OF YOUR USE OF THE APP OR ATTENDANCE AT ANY VENUE OR EVENT.'
            }
        ]
    },
    {
        id: 'privacy',
        icon: '🔒',
        title: 'Privacy Policy & Data Protection',
        shortTitle: 'Privacy Policy',
        updated: 'Effective Date: Current Release (v2026.2)',
        sections: [
            {
                heading: '1. Information We Collect',
                body: 'We collect account information you provide (email address, Stage Name/username, optional real name, profile picture, bio, music preferences, and setlists), social content you post (status updates, comments, journals, event submissions), and optional device permissions you explicitly enable (GPS location, camera access for the in-app QR code scanner, and push/email notification preferences).'
            },
            {
                heading: '2. Location Data & 24-Hour Visibility Controls',
                body: 'Location services are strictly opt-in. When enabled, your GPS coordinates are used to verify 100-foot proximity for Venue Linking and GeoGift claims, and to display your active indicator on the Live Map for up to 24 hours since your last active check-in. You can disable location sharing at any time in Settings, which immediately clears your coordinates.'
            },
            {
                heading: '3. How We Use & Share Information',
                body: 'We use your data to operate the social feed, KSocial karaoke queues, leaderboards, notifications, and map features. We do NOT sell your personal data to third-party data brokers. Public profile details (Stage Name, avatar, public posts, and leaderboard scores) are visible to other community members.'
            },
            {
                heading: '4. Data Retention & Permanent Account Deletion',
                body: 'You have the right to permanently delete your account and all associated profile data, points, and vault records at any time via Settings → Danger Zone → Permanently Delete Account.'
            }
        ]
    },
    {
        id: 'community',
        icon: '🤝',
        title: 'Community Guidelines & UGC Policy',
        shortTitle: 'Community Rules',
        updated: 'Effective Date: Current Release (v2026.1)',
        sections: [
            {
                heading: '1. Respect the Nightlife Community',
                body: 'Black Hills Nightlife is built to celebrate local music, karaoke, events, and nightlife across the Black Hills. Treat fellow patrons, singers, bartenders, hosts, and venues with respect both inside the app and in person.'
            },
            {
                heading: '2. Prohibited Content & Conduct',
                body: 'You may not post or transmit content that is defamatory, harassing, hateful, sexually explicit, non-consensual, threatening, fraudulent, or illegal. Attempting to manipulate KSocial votes, exploit bugs, spoof GPS coordinates, or spam the public feed or notifications is strictly prohibited.'
            },
            {
                heading: '3. User-Generated Content (UGC) License & Moderation',
                body: 'You retain ownership of the photos, posts, and content you share on BHNL, while granting Black Hills Nightlife a non-exclusive license to display and distribute that content within the platform. Administrators and Hosts reserve the right to remove any post, event, or queue entry at their sole discretion.'
            }
        ]
    },
    {
        id: 'safety',
        icon: '📍',
        title: 'Location, GeoGifts & Physical Safety Waiver',
        shortTitle: 'Safety & Map Waiver',
        updated: 'Effective Date: Current Release (v2026.1)',
        sections: [
            {
                heading: '1. Never Use While Driving or Operating Vehicles',
                body: 'You agree NEVER to interact with the Live Map, GeoGift radar, KSocial voting, or social feeds while driving or operating any motor vehicle. Always remain aware of your physical surroundings, traffic, weather, and terrain.'
            },
            {
                heading: '2. GeoGifts & No-Trespassing Rule',
                body: 'GeoGifts and Venue Links are intended to be claimed only from safe, publicly accessible areas or participating businesses during open hours. You agree never to trespass on private property, enter restricted or hazardous areas, or violate any local laws while using location features.'
            },
            {
                heading: '3. Assumption of Risk at Venues & Events',
                body: 'Attendance at any nightlife venue, concert, karaoke show, or bar crawl listed on Black Hills Nightlife is voluntarily undertaken at your own risk. You release Black Hills Nightlife from any claims arising from personal injury, property loss, or third-party actions at physical venues.'
            }
        ]
    },
    {
        id: 'virtual',
        icon: '💎',
        title: 'Virtual Currency (L$), Gems & Rewards Terms',
        shortTitle: 'Virtual Points (L$)',
        updated: 'Effective Date: Current Release (v2026.1)',
        sections: [
            {
                heading: '1. No Real-World Monetary Value',
                body: 'Lifestyle Points ("L$"), KSocial Points ("PTS"), Gems (Quartz, Agate, Opal, Onyx, Jade, Ruby, Emerald, Diamond), Stage Items (Microphones, Megaphones), and Crafting Materials are purely virtual entertainment items with ZERO real-world monetary or cash value.'
            },
            {
                heading: '2. Non-Transferable & Non-Redeemable for Cash',
                body: 'Virtual points and items cannot be exchanged for cash, legal tender, or financial instruments, and may not be sold or bartered outside the platform. They do not constitute property, deposits, or gambling credits.'
            },
            {
                heading: '3. Balance Adjustments & Seasonal Resets',
                body: 'Administrators may rebalance point awards, item multipliers, leaderboard seasons, or virtual inventories at any time to maintain fair play and system integrity.'
            }
        ]
    },
    {
        id: 'age',
        icon: '🔞',
        title: 'Age Verification & Responsible Nightlife Policy',
        shortTitle: 'Age & 21+ Policy',
        updated: 'Effective Date: Current Release (v2026.1)',
        sections: [
            {
                heading: '1. Minimum Age Requirement (18+)',
                body: 'You must be at least eighteen (18) years of age to register for and use the Black Hills Nightlife platform.'
            },
            {
                heading: '2. 21+ Venues & Alcohol Compliance',
                body: 'Many venues and events featured on Black Hills Nightlife are 21+ establishments that serve alcoholic beverages. Having a Black Hills Nightlife account, VibeCode, or KSocial pass does NOT grant entry to age-restricted venues or substitute for a valid government-issued photo ID.'
            },
            {
                heading: '3. Drink Responsibly & Plan a Safe Ride',
                body: 'Black Hills Nightlife does not sell or serve alcohol. If you choose to consume alcohol at a venue and are of legal drinking age (21+ in South Dakota), please do so responsibly and always use a designated driver, taxi, or rideshare.'
            }
        ]
    },
    {
        id: 'camera',
        icon: '📷',
        title: 'Camera Permissions, QR Scanner & Receipt Rewards Policy',
        shortTitle: 'Camera & Scanner',
        updated: 'Effective Date: Current Release (v2026.2)',
        sections: [
            {
                heading: '1. Opt-In Camera Access & Local-Only Scanning',
                body: 'Camera access in Black Hills Nightlife is strictly optional and is used solely for the In-App QR Code Scanner (scanning friend VibeCodes, checking into venues and events, joining KSocial stages, and redeeming official BHNL Receipt Hub codes). Camera video frames are analyzed locally in real time on your device to decode QR codes; Black Hills Nightlife NEVER records, saves, or uploads scanner video feeds to any server.'
            },
            {
                heading: '2. Managing & Revoking Camera Permissions',
                body: 'You will be prompted to grant Camera permission when launching the In-App QR Scanner for the first time. You may enable, disable, or review your Camera permission preference at any time in Settings → Permissions → Camera Access, or through your device or browser privacy settings.'
            },
            {
                heading: '3. BHNL Receipt Hub QR Redemption & Single-Use Rules',
                body: 'Official QR receipt codes generated through Black Hills Nightlife Receipt Hub award virtual Lifestyle Points (4 L$ per $1 of eligible pre-tax, pre-fee subtotal) and log a Venue Visit to a single valid, authenticated BHNL account. Every receipt code is strictly single-use: once redeemed, it is permanently invalidated and will not award additional points if scanned again. Fraudulent, altered, duplicated, or unauthorized receipt codes may result in point reversal or account suspension.'
            }
        ]
    }
]

export const REQUIRED_CONSENT_ITEMS = [
    {
        key: 'age_verified',
        title: 'Age Verification (18+ Platform / 21+ Venue Compliance)',
        text: 'I confirm that I am at least 18 years of age, and I understand that 21+ venues require a valid government-issued ID for entry and alcohol service.',
        docId: 'age'
    },
    {
        key: 'terms_and_community',
        title: 'Terms of Service, EULA & Community Guidelines',
        text: 'I have read and agree to the Black Hills Nightlife Terms of Service, End-User License Agreement (EULA), and Community & User-Generated Content Guidelines.',
        docId: 'tos'
    },
    {
        key: 'privacy_policy',
        title: 'Privacy Policy & Data Protection',
        text: 'I have read and agree to the Privacy Policy, including how my account profile, notifications, camera scanner preferences, and optional location services are processed.',
        docId: 'privacy'
    },
    {
        key: 'camera_and_scanner',
        title: 'Camera Permissions, QR Scanner & Receipt Rewards',
        text: 'I understand that Camera access is optional for the In-App QR Scanner (processed locally without recording) and that BHNL Receipt QR codes are strictly single-use.',
        docId: 'camera'
    },
    {
        key: 'location_and_safety_waiver',
        title: 'Live Map, GeoGifts & Physical Safety Waiver',
        text: 'I agree to use Map, Venue Link, and GeoGift features safely (never while driving or trespassing) and release Black Hills Nightlife from liability at physical venues and events.',
        docId: 'safety'
    },
    {
        key: 'virtual_currency_disclaimer',
        title: 'Virtual Points (L$) & Digital Items Acknowledgment',
        text: 'I understand that Lifestyle Points (L$), KSocial Points, Gems, and digital inventory items are virtual entertainment rewards with no real-world cash value.',
        docId: 'virtual'
    }
]

export function hasUserAcceptedCurrentLegal(userProfile) {
    if (!userProfile) return false
    const acceptance = userProfile?.details?.legal_acceptance
    if (acceptance?.accepted === true && acceptance?.version === CURRENT_LEGAL_VERSION) {
        return true
    }
    if (userProfile?.id && typeof window !== 'undefined') {
        const cached = localStorage.getItem(`bhnl_legal_accepted_${userProfile.id}`)
        if (cached === CURRENT_LEGAL_VERSION) return true
    }
    return false
}

export function buildLegalAcceptancePayload() {
    return {
        accepted: true,
        version: CURRENT_LEGAL_VERSION,
        accepted_at: new Date().toISOString(),
        consents: {
            age_verified: true,
            terms_and_community: true,
            privacy_policy: true,
            camera_and_scanner: true,
            location_and_safety_waiver: true,
            virtual_currency_disclaimer: true
        }
    }
}

/**
 * Interactive reader modal or embedded panel for browsing all 6 legal documents.
 */
export function LegalDocumentsViewer({ initialDocId = 'tos', onClose = null, embedded = false }) {
    const [activeDocId, setActiveDocId] = useState(initialDocId)
    const activeDoc = LEGAL_DOCUMENTS.find(d => d.id === activeDocId) || LEGAL_DOCUMENTS[0]

    const content = (
        <div className={embedded ? 'space-y-4' : 'flex flex-col h-full max-h-[85vh]'}>
            {/* Document Selector Tabs */}
            <div className="flex gap-1.5 overflow-x-auto pb-2 no-scrollbar border-b border-white/10 px-1">
                {LEGAL_DOCUMENTS.map(doc => {
                    const isSelected = doc.id === activeDoc.id
                    return (
                        <button
                            key={doc.id}
                            type="button"
                            onClick={() => setActiveDocId(doc.id)}
                            className={`px-3 py-2 rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 flex-shrink-0 border transition-all ${
                                isSelected
                                    ? 'bg-blue-600 text-white border-blue-400 shadow-[0_0_12px_rgba(37,99,235,0.4)]'
                                    : 'bg-black/60 text-gray-400 border-white/10 hover:text-white'
                            }`}
                        >
                            <span>{doc.icon}</span>
                            <span>{doc.shortTitle}</span>
                        </button>
                    )
                })}
            </div>

            {/* Active Document Text */}
            <div className="overflow-y-auto pr-1 space-y-4 flex-1 max-h-[52vh] text-left">
                <div className="bg-blue-950/20 border border-blue-500/25 rounded-2xl p-4">
                    <div className="flex items-center gap-2">
                        <span className="text-2xl">{activeDoc.icon}</span>
                        <div>
                            <h4 className="text-base font-bold text-white leading-tight">{activeDoc.title}</h4>
                            <p className="text-[10px] text-blue-300 font-semibold uppercase tracking-widest mt-0.5">
                                {activeDoc.updated}
                            </p>
                        </div>
                    </div>
                </div>

                {activeDoc.sections.map((sec, idx) => (
                    <div key={idx} className="bg-black/50 border border-white/[0.07] rounded-2xl p-4">
                        <h5 className="text-xs font-bold text-blue-300 uppercase tracking-wider mb-1.5">
                            {sec.heading}
                        </h5>
                        <p className="text-xs text-gray-300 leading-relaxed no-text-outline">{sec.body}</p>
                    </div>
                ))}
            </div>
        </div>
    )

    if (embedded) return content

    return (
        <div
            onClick={onClose}
            className="fixed inset-0 z-[700] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
        >
            <div
                onClick={e => e.stopPropagation()}
                className="bg-[#090d1c] border border-blue-500/35 rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-[0_24px_64px_rgba(0,0,0,0.85)] flex flex-col max-h-[88vh]"
            >
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10">
                    <div>
                        <h3 className="text-2xl font-['Bebas_Neue'] text-white tracking-widest leading-none">
                            Legal, Privacy &amp; User Agreements
                        </h3>
                        <p className="text-[10px] text-gray-400 uppercase tracking-widest mt-1">
                            Black Hills Nightlife Official Policies • Version {CURRENT_LEGAL_VERSION}
                        </p>
                    </div>
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white flex items-center justify-center"
                        >
                            ✕
                        </button>
                    )}
                </div>

                {content}

                {onClose && (
                    <div className="pt-4 mt-4 border-t border-white/10 flex justify-end">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold uppercase tracking-widest"
                        >
                            Done Reading
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}

/**
 * Reusable Checklist Form used both inside Onboarding (Step 1) and in the App-Launch Gate
 * for existing users who haven't completed the agreements yet.
 */
export function LegalConsentChecklist({
    checkedMap,
    onToggleKey,
    onToggleAll,
    onOpenDoc
}) {
    const allChecked = REQUIRED_CONSENT_ITEMS.every(item => Boolean(checkedMap[item.key]))

    return (
        <div className="space-y-3 text-left">
            <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                    Required User Agreements ({REQUIRED_CONSENT_ITEMS.filter(i => checkedMap[i.key]).length}/{REQUIRED_CONSENT_ITEMS.length})
                </span>
                <button
                    type="button"
                    onClick={() => onToggleAll(!allChecked)}
                    className="text-[10px] font-bold uppercase tracking-widest text-blue-400 hover:text-blue-300 transition-colors"
                >
                    {allChecked ? 'Uncheck All' : '✓ Check All'}
                </button>
            </div>

            {REQUIRED_CONSENT_ITEMS.map(item => {
                const isChecked = Boolean(checkedMap[item.key])
                return (
                    <div
                        key={item.key}
                        onClick={() => onToggleKey(item.key)}
                        className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                            isChecked
                                ? 'bg-blue-950/25 border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.12)]'
                                : 'bg-black/60 border-gray-800 hover:border-gray-700'
                        }`}
                    >
                        <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {}}
                            className="mt-0.5 w-5 h-5 accent-blue-500 flex-shrink-0 cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-0.5">
                                <span className="text-xs font-bold text-white">{item.title}</span>
                                {onOpenDoc && (
                                    <button
                                        type="button"
                                        onClick={e => {
                                            e.stopPropagation()
                                            onOpenDoc(item.docId)
                                        }}
                                        className="text-[10px] font-bold uppercase tracking-wider text-blue-400 hover:text-blue-300 underline"
                                    >
                                        Read Policy
                                    </button>
                                )}
                            </div>
                            <p className="text-[11px] text-gray-300 leading-relaxed">{item.text}</p>
                        </div>
                    </div>
                )
            })}
        </div>
    )
}

/**
 * Full-screen mandatory gate shown on app launch to any existing user who has not yet
 * completed the Legal Agreements form.
 */
export default function LegalAgreementGate({ currentUser, onAccepted }) {
    const [checkedMap, setCheckedMap] = useState({
        age_verified: false,
        terms_and_community: false,
        privacy_policy: false,
        camera_and_scanner: false,
        location_and_safety_waiver: false,
        virtual_currency_disclaimer: false
    })
    const [viewingDocId, setViewingDocId] = useState(null)
    const [saving, setSaving] = useState(false)
    const [errorMsg, setErrorMsg] = useState('')

    const allChecked = REQUIRED_CONSENT_ITEMS.every(item => Boolean(checkedMap[item.key]))

    const handleToggleKey = (key) => {
        setCheckedMap(prev => ({ ...prev, [key]: !prev[key] }))
    }

    const handleToggleAll = (nextVal) => {
        const next = {}
        REQUIRED_CONSENT_ITEMS.forEach(item => {
            next[item.key] = nextVal
        })
        setCheckedMap(next)
    }

    const handleSubmitAcceptance = async () => {
        if (!allChecked || !currentUser?.id) return
        setSaving(true)
        setErrorMsg('')

        const { data: freshProfile } = await supabase
            .from('profiles')
            .select('details')
            .eq('id', currentUser.id)
            .maybeSingle()

        const legalPayload = buildLegalAcceptancePayload()
        const nextDetails = {
            ...(freshProfile?.details || currentUser.details || {}),
            legal_acceptance: legalPayload
        }

        const { error } = await supabase
            .from('profiles')
            .update({ details: nextDetails })
            .eq('id', currentUser.id)

        if (error) {
            setErrorMsg('Could not save your agreement: ' + error.message)
            setSaving(false)
            return
        }

        localStorage.setItem(`bhnl_legal_accepted_${currentUser.id}`, CURRENT_LEGAL_VERSION)
        setSaving(false)
        if (onAccepted) {
            onAccepted({
                ...currentUser,
                details: nextDetails
            })
        }
    }

    return (
        <div className="min-h-screen bg-[#040711] text-white flex items-center justify-center p-4 py-8">
            <div className="w-full max-w-xl bg-[#090d1c] border border-blue-500/30 rounded-3xl p-6 sm:p-8 shadow-[0_24px_64px_rgba(0,0,0,0.85)] animate-fade-in">
                <div className="text-center mb-6">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-400/25 text-blue-300 text-[10px] font-bold uppercase tracking-widest mb-3">
                        <span>⚖️ Required Action • Version {CURRENT_LEGAL_VERSION}</span>
                    </div>
                    <h1 className="text-3xl sm:text-4xl font-['Bebas_Neue'] text-white tracking-widest leading-none">
                        User Agreements &amp; Privacy Policy
                    </h1>
                    <p className="text-xs text-gray-400 mt-2 max-w-md mx-auto leading-relaxed">
                        Before continuing into <span className="text-white font-semibold">Black Hills Nightlife</span>, please review our official Policies and check each box below to confirm your agreement.
                    </p>
                </div>

                {/* Quick Policy Reader Bar */}
                <div className="mb-5 bg-black/50 border border-white/10 rounded-2xl p-3">
                    <div className="flex items-center justify-between mb-2 px-1">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                            📖 Review Full Legal Documents
                        </span>
                        <button
                            type="button"
                            onClick={() => setViewingDocId('tos')}
                            className="text-[10px] font-bold uppercase tracking-widest text-blue-400 hover:text-blue-300"
                        >
                            Open Full Reader →
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {LEGAL_DOCUMENTS.map(doc => (
                            <button
                                key={doc.id}
                                type="button"
                                onClick={() => setViewingDocId(doc.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-blue-600/20 border border-white/10 hover:border-blue-500/40 text-[10px] font-semibold text-gray-300 hover:text-white transition-all flex items-center gap-1"
                            >
                                <span>{doc.icon}</span>
                                <span>{doc.shortTitle}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* 5 Mandatory Checkboxes */}
                <LegalConsentChecklist
                    checkedMap={checkedMap}
                    onToggleKey={handleToggleKey}
                    onToggleAll={handleToggleAll}
                    onOpenDoc={docId => setViewingDocId(docId)}
                />

                {errorMsg && (
                    <p className="text-red-400 text-xs font-bold text-center mt-4">{errorMsg}</p>
                )}

                <div className="mt-6 space-y-3">
                    <button
                        type="button"
                        disabled={!allChecked || saving}
                        onClick={handleSubmitAcceptance}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:from-gray-800 disabled:to-gray-800 disabled:text-gray-500 text-white font-bold uppercase tracking-widest text-xs shadow-[0_0_24px_rgba(37,99,235,0.4)] transition-all"
                    >
                        {saving
                            ? 'Recording Agreement...'
                            : allChecked
                            ? 'Accept All & Enter Black Hills Nightlife'
                            : `Check All ${REQUIRED_CONSENT_ITEMS.length} Boxes Above to Continue`}
                    </button>

                    <div className="flex items-center justify-between text-[10px] text-gray-500 px-1">
                        <span>Your acceptance timestamp will be saved to your profile.</span>
                        <button
                            type="button"
                            onClick={() => supabase.auth.signOut().then(() => { window.location.href = '/' })}
                            className="text-gray-400 hover:text-red-400 font-bold uppercase tracking-wider"
                        >
                            Decline &amp; Sign Out
                        </button>
                    </div>
                </div>
            </div>

            {viewingDocId && (
                <LegalDocumentsViewer
                    initialDocId={viewingDocId}
                    onClose={() => setViewingDocId(null)}
                />
            )}
        </div>
    )
}
