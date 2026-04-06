'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { User } from '@supabase/supabase-js';

import { Video, Schedule, ScheduleOptions } from '@/lib/types';
import { generateSchedule, formatMinutes } from '@/lib/generateSchedule';
import AuthModal from '@/components/AuthModal';
import { createClient } from '@/lib/supabase-browser';

// Stable module-level client — never recreated on re-render (#8, #9)
const supabase = createClient();

export default function Home() {
  // Auth
  const [user, setUser] = useState<User | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | undefined>();

  // Playlist
  const [url, setUrl] = useState('');
  const [videos, setVideos] = useState<Video[]>([]);
  const [playlistDbId, setPlaylistDbId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Schedule
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [mode, setMode] = useState<ScheduleOptions['mode']>('minutesPerDay');
  const [minutesPerDay, setMinutesPerDay] = useState(45);
  const [deadlineDays, setDeadlineDays] = useState(14);

  // Progress keyed by yt_video_id
  const [completedVideos, setCompletedVideos] = useState<
    Record<string, boolean>
  >({});
  const [expandedDays, setExpandedDays] = useState<Record<number, boolean>>({});

  // Loading state for saved progress (#10)
  const [progressLoading, setProgressLoading] = useState(false);

  // Stable ref for the yt_video_id -> db uuid map (#5)
  const videoDbIdMapRef = useRef<Record<string, string>>({});

  // Deduplication guard: tracks which playlistDbId we last kicked off a
  // progress load for. Prevents the effect from firing duplicate network
  // requests when both `user` and `playlistDbId` settle in the same cycle,
  // or when React StrictMode double-invokes effects in development.
  const loadedForRef = useRef<string | null>(null);

  // Derived
  const totalCompleted = Object.values(completedVideos).filter(Boolean).length;
  const totalVideos = schedule?.totalVideos ?? 0;
  const progressPct =
    totalVideos > 0 ? Math.round((totalCompleted / totalVideos) * 100) : 0;

  // ─── Auth ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) =>
      setUser(session?.user ?? null),
    );
    return () => subscription.unsubscribe();
  }, []);

  function extractPlaylistId(input: string): string | null {
    const match = input.match(/[?&]list=([^&]+)/);
    return match ? match[1] : null;
  }

  function requireAuth(message: string): boolean {
    if (!user) {
      setAuthMessage(message);
      setShowAuthModal(true);
      return true;
    }
    return false;
  }

  // ─── Fetch playlist ───────────────────────────────────────────────────────
  const handleFetch = async () => {
    const playlistId = extractPlaylistId(url);
    if (!playlistId) {
      setError('Invalid URL — make sure it contains a playlist ID.');
      return;
    }
    setLoading(true);
    setError(null);
    setSchedule(null);
    setCompletedVideos({});
    videoDbIdMapRef.current = {};
    loadedForRef.current = null; // reset so progress reloads for the new playlist

    try {
      const res = await fetch('/api/playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlistId }),
      });
      const data = await res.json();
      if (!res.ok || data.error)
        throw new Error(data.error ?? 'Failed to fetch playlist.');
      setVideos(data.videos);
      setPlaylistDbId(data.playlistDbId ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected error.');
    } finally {
      setLoading(false);
    }
  };

  // ─── Generate schedule ────────────────────────────────────────────────────
  const handleGenerate = () => {
    if (!videos.length) return;
    const options: ScheduleOptions =
      mode === 'minutesPerDay'
        ? { mode, minutesPerDay }
        : { mode, deadlineDays };
    setSchedule(generateSchedule(videos, options));
    setExpandedDays({ 1: true });
  };

  // ─── Load progress ────────────────────────────────────────────────────────
  // Fetches the id map and saved progress in parallel (Promise.all), then
  // remaps db uuids back to yt_video_ids for the UI.
  const loadProgress = useCallback(async (dbId: string) => {
    setProgressLoading(true);
    try {
      const [videosRes, progressRes] = await Promise.all([
        supabase
          .from('videos')
          .select('id, yt_video_id')
          .eq('playlist_id', dbId),
        fetch(`/api/progress?playlistDbId=${dbId}`),
      ]);

      const videoRows = videosRes.data;
      const progressData = await progressRes.json();

      if (!videoRows?.length) return;

      const map: Record<string, string> = {};
      const reverseMap: Record<string, string> = {};
      videoRows.forEach((v) => {
        map[v.yt_video_id] = v.id;
        reverseMap[v.id] = v.yt_video_id;
      });
      videoDbIdMapRef.current = map;

      if (!progressData.progress) return;

      const remapped: Record<string, boolean> = {};
      Object.entries(progressData.progress).forEach(([dbUuid, val]) => {
        const ytId = reverseMap[dbUuid];
        if (ytId) remapped[ytId] = val as boolean;
      });
      setCompletedVideos(remapped);
    } catch {
      // Non-fatal — progress just won't be pre-populated
    } finally {
      setProgressLoading(false);
    }
  }, []); // supabase is module-level; state setters are stable — no deps needed

  useEffect(() => {
    if (!user || !playlistDbId) return;
    // Skip if we already started loading for this exact playlistDbId.
    // This is the key guard that prevents the 3× duplicate requests:
    // the effect can re-run when `user`, `playlistDbId`, or `loadProgress`
    // references change, but we only ever want one fetch per playlist.
    if (loadedForRef.current === playlistDbId) return;
    loadedForRef.current = playlistDbId;
    loadProgress(playlistDbId);
  }, [user, playlistDbId, loadProgress]);

  // ─── Toggle complete ──────────────────────────────────────────────────────
  const toggleVideo = async (ytVideoId: string, current: boolean) => {
    if (requireAuth('Sign in to save your progress across devices.')) return;

    const next = !current;
    setCompletedVideos((prev) => ({ ...prev, [ytVideoId]: next }));

    const videoDbId = videoDbIdMapRef.current[ytVideoId];
    if (!videoDbId) {
      // Map not ready yet — revert and tell the user (#5)
      setCompletedVideos((prev) => ({ ...prev, [ytVideoId]: current }));
      setError('Progress is still loading — please try again in a moment.');
      return;
    }

    try {
      const res = await fetch('/api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoDbId, completed: next }),
      });
      if (!res.ok) throw new Error();
    } catch {
      // Revert and surface the error (#6)
      setCompletedVideos((prev) => ({ ...prev, [ytVideoId]: current }));
      setError('Failed to save progress. Please check your connection.');
    }
  };

  const toggleDay = (n: number) =>
    setExpandedDays((prev) => ({ ...prev, [n]: !prev[n] }));

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setCompletedVideos({});
    videoDbIdMapRef.current = {};
    loadedForRef.current = null;
  };

  const handleReset = () => {
    setSchedule(null);
    setVideos([]);
    setUrl('');
    setCompletedVideos({});
    setPlaylistDbId(null);
    videoDbIdMapRef.current = {};
    loadedForRef.current = null;
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div style={s.page}>
      <div style={s.container}>
        {/* Header */}
        <div style={s.headerWrap}>
          <div>
            <div style={s.logo}>📺</div>
            <h1 style={s.title}>CourseTube</h1>
            <p style={s.subtitle}>
              Turn any YouTube playlist into a study plan
            </p>
          </div>
          <div>
            {user ? (
              <div style={s.userRow}>
                {user.user_metadata?.avatar_url && (
                  <img
                    src={user.user_metadata.avatar_url}
                    alt=''
                    style={s.avatar}
                  />
                )}
                <button style={s.signOutBtn} onClick={handleSignOut}>
                  Sign out
                </button>
              </div>
            ) : (
              <button
                style={s.signInBtn}
                onClick={() => setShowAuthModal(true)}
              >
                Sign in
              </button>
            )}
          </div>
        </div>

        {/* Step 1 */}
        <section style={s.card}>
          <label style={s.label}>① Paste a YouTube Playlist URL</label>
          <div style={s.row}>
            <input
              type='text'
              placeholder='https://www.youtube.com/playlist?list=...'
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleFetch()}
              style={s.input}
            />
            <button
              onClick={handleFetch}
              disabled={loading || !url}
              style={{ ...s.btn, ...(loading || !url ? s.btnDisabled : {}) }}
            >
              {loading ? '...' : 'Fetch'}
            </button>
          </div>
          {error && <p style={s.error}>{error}</p>}
          {videos.length > 0 && (
            <p style={s.metaGreen}>
              ✅ {videos.length} videos ·{' '}
              {formatMinutes(videos.reduce((a, v) => a + v.duration, 0))} total
            </p>
          )}
        </section>

        {/* Step 2 */}
        {videos.length > 0 && !schedule && (
          <section style={s.card}>
            <label style={s.label}>② How do you want to study?</label>
            <div style={s.toggleRow}>
              <button
                onClick={() => setMode('minutesPerDay')}
                style={{
                  ...s.toggleBtn,
                  ...(mode === 'minutesPerDay' ? s.toggleActive : {}),
                }}
              >
                ⏱ Minutes per day
              </button>
              <button
                onClick={() => setMode('deadline')}
                style={{
                  ...s.toggleBtn,
                  ...(mode === 'deadline' ? s.toggleActive : {}),
                }}
              >
                📅 Finish by deadline
              </button>
            </div>
            {mode === 'minutesPerDay' ? (
              <div style={s.inputGroup}>
                <label style={s.inputLabel}>Minutes per day</label>
                <input
                  type='number'
                  min={5}
                  max={480}
                  value={minutesPerDay}
                  onChange={(e) => setMinutesPerDay(Number(e.target.value))}
                  style={{ ...s.input, width: 120 }}
                />
              </div>
            ) : (
              <div style={s.inputGroup}>
                <label style={s.inputLabel}>Number of days to finish</label>
                <input
                  type='number'
                  min={1}
                  max={365}
                  value={deadlineDays}
                  onChange={(e) => setDeadlineDays(Number(e.target.value))}
                  style={{ ...s.input, width: 120 }}
                />
              </div>
            )}
            <button onClick={handleGenerate} style={s.generateBtn}>
              Generate Schedule →
            </button>
          </section>
        )}

        {/* Step 3 — Schedule */}
        {schedule && (
          <section>
            <div style={s.progressCard}>
              <div style={s.progressHeader}>
                <span style={s.progressLabel}>Your Progress</span>
                <span style={s.progressCount}>
                  {progressLoading
                    ? 'Loading…'
                    : `${totalCompleted} / ${totalVideos} videos`}
                </span>
              </div>
              <div style={s.progressTrack}>
                <div style={{ ...s.progressFill, width: `${progressPct}%` }} />
              </div>
              <p style={s.progressMeta}>
                {schedule.days.length} days ·{' '}
                {formatMinutes(schedule.totalMinutes)}
                {!user && (
                  <>
                    {' · '}
                    <button
                      style={s.nudgeBtn}
                      onClick={() => setShowAuthModal(true)}
                    >
                      Sign in to save progress
                    </button>
                  </>
                )}
              </p>
            </div>

            {schedule.days.map((day) => {
              const dayDone = day.videos.every(
                (sv) => completedVideos[sv.video.videoId],
              );
              const isOpen = !!expandedDays[day.dayNumber];
              const dayCompleted = day.videos.filter(
                (sv) => completedVideos[sv.video.videoId],
              ).length;

              return (
                <div key={day.dayNumber} style={s.dayCard}>
                  <button
                    style={s.dayHeader}
                    onClick={() => toggleDay(day.dayNumber)}
                  >
                    <div style={s.dayLeft}>
                      <span
                        style={{
                          ...s.dayBadge,
                          ...(dayDone ? s.dayBadgeDone : {}),
                        }}
                      >
                        {dayDone ? '✓' : `Day ${day.dayNumber}`}
                      </span>
                      <span style={s.dayMeta}>
                        {day.videos.length} videos ·{' '}
                        {formatMinutes(day.totalMinutes)}
                        {dayCompleted > 0 && !dayDone && (
                          <span style={s.dayProgress}>
                            {' '}
                            · {dayCompleted}/{day.videos.length} done
                          </span>
                        )}
                      </span>
                    </div>
                    <span style={s.chevron}>{isOpen ? '▲' : '▼'}</span>
                  </button>

                  {isOpen && (
                    <div style={s.videoList}>
                      {day.videos.map(({ video }) => {
                        const done = !!completedVideos[video.videoId];
                        return (
                          <div
                            key={video.videoId}
                            style={{
                              ...s.videoRow,
                              ...(done ? s.videoRowDone : {}),
                            }}
                          >
                            <input
                              type='checkbox'
                              checked={done}
                              disabled={progressLoading}
                              onChange={() => toggleVideo(video.videoId, done)}
                              style={{
                                ...s.checkbox,
                                ...(progressLoading ? s.checkboxDisabled : {}),
                              }}
                            />
                            <img
                              src={video.thumbnail}
                              alt=''
                              style={s.thumbnail}
                            />
                            <div style={s.videoInfo}>
                              <a
                                href={`https://youtube.com/watch?v=${video.videoId}`}
                                target='_blank'
                                rel='noopener noreferrer'
                                style={{
                                  ...s.videoTitle,
                                  ...(done ? s.videoTitleDone : {}),
                                }}
                              >
                                {video.title}
                              </a>
                              <span style={s.videoDuration}>
                                {formatMinutes(video.duration)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            <button onClick={handleReset} style={s.resetBtn}>
              ← Start over
            </button>
          </section>
        )}
      </div>

      {showAuthModal && (
        <AuthModal
          message={authMessage}
          onClose={() => {
            setShowAuthModal(false);
            setAuthMessage(undefined);
          }}
        />
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    backgroundColor: '#0f0f0f',
    color: '#f0f0f0',
    fontFamily: "'DM Sans', sans-serif",
    padding: '40px 16px',
  },
  container: { maxWidth: 680, margin: '0 auto' },
  headerWrap: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 40,
  },
  logo: { fontSize: 48, marginBottom: 8 },
  title: { fontSize: 36, fontWeight: 700, margin: 0, letterSpacing: '-1px' },
  subtitle: { color: '#888', margin: '8px 0 0', fontSize: 15 },
  userRow: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 },
  avatar: { width: 32, height: 32, borderRadius: '50%' },
  signOutBtn: {
    background: 'none',
    border: '1px solid #333',
    color: '#888',
    borderRadius: 6,
    padding: '6px 12px',
    cursor: 'pointer',
    fontSize: 13,
  },
  signInBtn: {
    backgroundColor: '#ff4444',
    color: '#fff',
    border: 'none',
    borderRadius: 8,
    padding: '8px 16px',
    fontWeight: 600,
    cursor: 'pointer',
    fontSize: 14,
    marginTop: 8,
  },
  card: {
    backgroundColor: '#1a1a1a',
    border: '1px solid #2a2a2a',
    borderRadius: 12,
    padding: 24,
    marginBottom: 16,
  },
  label: { display: 'block', fontWeight: 600, marginBottom: 14, fontSize: 15 },
  row: { display: 'flex', gap: 10 },
  input: {
    flex: 1,
    backgroundColor: '#111',
    border: '1px solid #333',
    borderRadius: 8,
    padding: '10px 14px',
    color: '#f0f0f0',
    fontSize: 14,
    outline: 'none',
  },
  btn: {
    backgroundColor: '#ff4444',
    color: '#fff',
    border: 'none',
    borderRadius: 8,
    padding: '10px 20px',
    fontWeight: 600,
    cursor: 'pointer',
    fontSize: 14,
    whiteSpace: 'nowrap',
  },
  btnDisabled: {
    backgroundColor: '#333',
    color: '#666',
    cursor: 'not-allowed',
  },
  error: { color: '#ff6b6b', fontSize: 13, marginTop: 8 },
  metaGreen: { color: '#4caf50', fontSize: 13, margin: '10px 0 0' },
  toggleRow: { display: 'flex', gap: 10, marginBottom: 18 },
  toggleBtn: {
    flex: 1,
    backgroundColor: '#111',
    border: '1px solid #333',
    borderRadius: 8,
    padding: '10px 16px',
    color: '#888',
    cursor: 'pointer',
    fontSize: 14,
    fontWeight: 500,
  },
  toggleActive: {
    backgroundColor: '#1e1e1e',
    border: '1px solid #ff4444',
    color: '#ff4444',
  },
  inputGroup: { marginBottom: 20 },
  inputLabel: {
    display: 'block',
    fontSize: 13,
    color: '#888',
    marginBottom: 8,
  },
  generateBtn: {
    width: '100%',
    backgroundColor: '#ff4444',
    color: '#fff',
    border: 'none',
    borderRadius: 8,
    padding: '12px 20px',
    fontWeight: 700,
    cursor: 'pointer',
    fontSize: 15,
  },
  progressCard: {
    backgroundColor: '#1a1a1a',
    border: '1px solid #2a2a2a',
    borderRadius: 12,
    padding: 20,
    marginBottom: 16,
  },
  progressHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  progressLabel: { fontWeight: 600, fontSize: 14 },
  progressCount: { fontSize: 13, color: '#888' },
  progressTrack: {
    backgroundColor: '#2a2a2a',
    borderRadius: 999,
    height: 8,
    overflow: 'hidden',
  },
  progressFill: {
    backgroundColor: '#ff4444',
    height: '100%',
    borderRadius: 999,
    transition: 'width 0.4s ease',
  },
  progressMeta: { fontSize: 12, color: '#555', margin: '8px 0 0' },
  nudgeBtn: {
    background: 'none',
    border: 'none',
    color: '#ff4444',
    cursor: 'pointer',
    fontSize: 12,
    padding: 0,
    textDecoration: 'underline',
  },
  dayCard: {
    backgroundColor: '#1a1a1a',
    border: '1px solid #2a2a2a',
    borderRadius: 12,
    marginBottom: 10,
    overflow: 'hidden',
  },
  dayHeader: {
    width: '100%',
    background: 'none',
    border: 'none',
    padding: '14px 18px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    cursor: 'pointer',
    color: '#f0f0f0',
  },
  dayLeft: { display: 'flex', alignItems: 'center', gap: 12 },
  dayBadge: {
    backgroundColor: '#2a2a2a',
    borderRadius: 6,
    padding: '3px 10px',
    fontSize: 12,
    fontWeight: 700,
    color: '#aaa',
  },
  dayBadgeDone: { backgroundColor: '#1a3a1a', color: '#4caf50' },
  dayMeta: { fontSize: 13, color: '#666' },
  dayProgress: { color: '#ff9800' },
  chevron: { fontSize: 10, color: '#555' },
  videoList: { borderTop: '1px solid #2a2a2a', padding: '8px 0' },
  videoRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '8px 18px',
  },
  videoRowDone: { opacity: 0.45 },
  checkbox: {
    width: 16,
    height: 16,
    cursor: 'pointer',
    accentColor: '#ff4444',
    flexShrink: 0,
  },
  checkboxDisabled: { cursor: 'not-allowed', opacity: 0.4 },
  thumbnail: {
    width: 72,
    height: 40,
    borderRadius: 4,
    objectFit: 'cover',
    flexShrink: 0,
  },
  videoInfo: { flex: 1, minWidth: 0 },
  videoTitle: {
    display: 'block',
    fontSize: 13,
    color: '#e0e0e0',
    textDecoration: 'none',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    marginBottom: 2,
  },
  videoTitleDone: { textDecoration: 'line-through', color: '#555' },
  videoDuration: { fontSize: 11, color: '#555' },
  resetBtn: {
    background: 'none',
    border: '1px solid #333',
    color: '#666',
    borderRadius: 8,
    padding: '10px 16px',
    cursor: 'pointer',
    fontSize: 13,
    marginTop: 8,
  },
};
