'use client';

import { useState } from 'react';
import { Video, Schedule, ScheduleOptions } from '@/lib/types';
import { generateSchedule, formatMinutes } from '@/lib/generateSchedule';

export default function Home() {
  const [url, setUrl] = useState('');
  const [videos, setVideos] = useState<Video[]>([]);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [completedVideos, setCompletedVideos] = useState<
    Record<string, boolean>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedDays, setExpandedDays] = useState<Record<number, boolean>>({});

  // Schedule options state
  const [mode, setMode] = useState<ScheduleOptions['mode']>('minutesPerDay');
  const [minutesPerDay, setMinutesPerDay] = useState(45);
  const [deadlineDays, setDeadlineDays] = useState(14);

  // Derived
  const playlistId = extractPlaylistId(url);
  const totalCompleted = Object.values(completedVideos).filter(Boolean).length;
  const totalVideos = schedule?.totalVideos ?? 0;
  const progressPct =
    totalVideos > 0 ? Math.round((totalCompleted / totalVideos) * 100) : 0;

  function extractPlaylistId(url: string): string | null {
    const match = url.match(/[?&]list=([^&]+)/);
    return match ? match[1] : null;
  }

  const handleFetch = async () => {
    if (!playlistId) {
      setError('Invalid URL — make sure it contains a playlist ID.');
      return;
    }
    setLoading(true);
    setError(null);
    setSchedule(null);
    setCompletedVideos({});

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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected error.');
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = () => {
    if (!videos.length) return;
    const options: ScheduleOptions =
      mode === 'minutesPerDay'
        ? { mode, minutesPerDay }
        : { mode, deadlineDays };
    const generated = generateSchedule(videos, options);
    setSchedule(generated);
    // Expand day 1 by default
    setExpandedDays({ 1: true });
    // Load saved progress
    loadProgress();
  };

  const loadProgress = async () => {
    if (!playlistId) return;
    try {
      const res = await fetch(`/api/progress?playlistId=${playlistId}`);
      const data = await res.json();
      setCompletedVideos(data.progress ?? {});
    } catch {
      // non-critical — silently ignore
    }
  };

  const toggleVideo = async (videoId: string, current: boolean) => {
    const next = !current;
    setCompletedVideos((prev) => ({ ...prev, [videoId]: next }));
    try {
      await fetch('/api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlistId, videoId, completed: next }),
      });
    } catch {
      // rollback on failure
      setCompletedVideos((prev) => ({ ...prev, [videoId]: current }));
    }
  };

  const toggleDay = (dayNumber: number) => {
    setExpandedDays((prev) => ({ ...prev, [dayNumber]: !prev[dayNumber] }));
  };

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        {/* Header */}
        <div style={styles.header}>
          <div style={styles.logo}>📺</div>
          <h1 style={styles.title}>CourseTube</h1>
          <p style={styles.subtitle}>
            Turn any YouTube playlist into a study plan
          </p>
        </div>

        {/* Step 1 — Paste URL */}
        <section style={styles.card}>
          <label style={styles.label}>① Paste a YouTube Playlist URL</label>
          <div style={styles.row}>
            <input
              type='text'
              placeholder='https://www.youtube.com/playlist?list=...'
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              style={styles.input}
            />
            <button
              onClick={handleFetch}
              disabled={loading || !url}
              style={{
                ...styles.button,
                ...(loading || !url ? styles.buttonDisabled : {}),
              }}
            >
              {loading ? '...' : 'Fetch'}
            </button>
          </div>
          {error && <p style={styles.error}>{error}</p>}
          {videos.length > 0 && (
            <p style={styles.meta}>
              ✅ {videos.length} videos ·{' '}
              {formatMinutes(videos.reduce((s, v) => s + v.duration, 0))} total
            </p>
          )}
        </section>

        {/* Step 2 — Schedule options */}
        {videos.length > 0 && !schedule && (
          <section style={styles.card}>
            <label style={styles.label}>② How do you want to study?</label>

            <div style={styles.toggleRow}>
              <button
                onClick={() => setMode('minutesPerDay')}
                style={{
                  ...styles.toggleBtn,
                  ...(mode === 'minutesPerDay' ? styles.toggleBtnActive : {}),
                }}
              >
                ⏱ Minutes per day
              </button>
              <button
                onClick={() => setMode('deadline')}
                style={{
                  ...styles.toggleBtn,
                  ...(mode === 'deadline' ? styles.toggleBtnActive : {}),
                }}
              >
                📅 Finish by deadline
              </button>
            </div>

            {mode === 'minutesPerDay' ? (
              <div style={styles.inputGroup}>
                <label style={styles.inputLabel}>Minutes per day</label>
                <input
                  type='number'
                  min={5}
                  max={480}
                  value={minutesPerDay}
                  onChange={(e) => setMinutesPerDay(Number(e.target.value))}
                  style={{ ...styles.input, width: 120 }}
                />
              </div>
            ) : (
              <div style={styles.inputGroup}>
                <label style={styles.inputLabel}>
                  Number of days to finish
                </label>
                <input
                  type='number'
                  min={1}
                  max={365}
                  value={deadlineDays}
                  onChange={(e) => setDeadlineDays(Number(e.target.value))}
                  style={{ ...styles.input, width: 120 }}
                />
              </div>
            )}

            <button onClick={handleGenerate} style={styles.generateBtn}>
              Generate Schedule →
            </button>
          </section>
        )}

        {/* Step 3 — Schedule */}
        {schedule && (
          <section>
            {/* Progress bar */}
            <div style={styles.progressCard}>
              <div style={styles.progressHeader}>
                <span style={styles.progressLabel}>Your Progress</span>
                <span style={styles.progressCount}>
                  {totalCompleted} / {totalVideos} videos
                </span>
              </div>
              <div style={styles.progressTrack}>
                <div
                  style={{ ...styles.progressFill, width: `${progressPct}%` }}
                />
              </div>
              <p style={styles.progressMeta}>
                {schedule.days.length} days ·{' '}
                {formatMinutes(schedule.totalMinutes)} total
              </p>
            </div>

            {/* Days */}
            {schedule.days.map((day) => {
              const dayCompleted = day.videos.filter(
                (sv) => completedVideos[sv.video.videoId],
              ).length;
              const dayDone = dayCompleted === day.videos.length;
              const isOpen = !!expandedDays[day.dayNumber];

              return (
                <div key={day.dayNumber} style={styles.dayCard}>
                  <button
                    style={styles.dayHeader}
                    onClick={() => toggleDay(day.dayNumber)}
                  >
                    <div style={styles.dayLeft}>
                      <span
                        style={{
                          ...styles.dayBadge,
                          ...(dayDone ? styles.dayBadgeDone : {}),
                        }}
                      >
                        {dayDone ? '✓' : `Day ${day.dayNumber}`}
                      </span>
                      <span style={styles.dayMeta}>
                        {day.videos.length} videos ·{' '}
                        {formatMinutes(day.totalMinutes)}
                      </span>
                    </div>
                    <span style={styles.chevron}>{isOpen ? '▲' : '▼'}</span>
                  </button>

                  {isOpen && (
                    <div style={styles.videoList}>
                      {day.videos.map(({ video }) => {
                        const done = !!completedVideos[video.videoId];
                        return (
                          <div
                            key={video.videoId}
                            style={{
                              ...styles.videoRow,
                              ...(done ? styles.videoRowDone : {}),
                            }}
                          >
                            <input
                              type='checkbox'
                              checked={done}
                              onChange={() => toggleVideo(video.videoId, done)}
                              style={styles.checkbox}
                            />
                            <img
                              src={video.thumbnail}
                              alt=''
                              style={styles.thumbnail}
                            />
                            <div style={styles.videoInfo}>
                              <a
                                href={`https://youtube.com/watch?v=${video.videoId}`}
                                target='_blank'
                                rel='noopener noreferrer'
                                style={{
                                  ...styles.videoTitle,
                                  ...(done ? styles.videoTitleDone : {}),
                                }}
                              >
                                {video.title}
                              </a>
                              <span style={styles.videoDuration}>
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

            {/* Reset */}
            <button
              onClick={() => {
                setSchedule(null);
                setVideos([]);
                setUrl('');
                setCompletedVideos({});
              }}
              style={styles.resetBtn}
            >
              ← Start over
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    backgroundColor: '#0f0f0f',
    color: '#f0f0f0',
    fontFamily: "'DM Sans', sans-serif",
    padding: '40px 16px',
  },
  container: {
    maxWidth: 680,
    margin: '0 auto',
  },
  header: {
    textAlign: 'center',
    marginBottom: 40,
  },
  logo: {
    fontSize: 48,
    marginBottom: 8,
  },
  title: {
    fontSize: 36,
    fontWeight: 700,
    margin: 0,
    letterSpacing: '-1px',
  },
  subtitle: {
    color: '#888',
    margin: '8px 0 0',
    fontSize: 15,
  },
  card: {
    backgroundColor: '#1a1a1a',
    border: '1px solid #2a2a2a',
    borderRadius: 12,
    padding: 24,
    marginBottom: 16,
  },
  label: {
    display: 'block',
    fontWeight: 600,
    marginBottom: 14,
    fontSize: 15,
  },
  row: {
    display: 'flex',
    gap: 10,
  },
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
  button: {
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
  buttonDisabled: {
    backgroundColor: '#333',
    color: '#666',
    cursor: 'not-allowed',
  },
  error: {
    color: '#ff6b6b',
    fontSize: 13,
    marginTop: 8,
  },
  meta: {
    color: '#4caf50',
    fontSize: 13,
    marginTop: 12,
    margin: '10px 0 0',
  },
  toggleRow: {
    display: 'flex',
    gap: 10,
    marginBottom: 18,
  },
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
  toggleBtnActive: {
    backgroundColor: '#1e1e1e',
    border: '1px solid #ff4444',
    color: '#ff4444',
  },
  inputGroup: {
    marginBottom: 20,
  },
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
  progressLabel: {
    fontWeight: 600,
    fontSize: 14,
  },
  progressCount: {
    fontSize: 13,
    color: '#888',
  },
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
  progressMeta: {
    fontSize: 12,
    color: '#555',
    marginTop: 8,
    margin: '8px 0 0',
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
  dayLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  dayBadge: {
    backgroundColor: '#2a2a2a',
    borderRadius: 6,
    padding: '3px 10px',
    fontSize: 12,
    fontWeight: 700,
    color: '#aaa',
  },
  dayBadgeDone: {
    backgroundColor: '#1a3a1a',
    color: '#4caf50',
  },
  dayMeta: {
    fontSize: 13,
    color: '#666',
  },
  chevron: {
    fontSize: 10,
    color: '#555',
  },
  videoList: {
    borderTop: '1px solid #2a2a2a',
    padding: '8px 0',
  },
  videoRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '8px 18px',
    transition: 'background 0.15s',
  },
  videoRowDone: {
    opacity: 0.45,
  },
  checkbox: {
    width: 16,
    height: 16,
    cursor: 'pointer',
    accentColor: '#ff4444',
    flexShrink: 0,
  },
  thumbnail: {
    width: 72,
    height: 40,
    borderRadius: 4,
    objectFit: 'cover',
    flexShrink: 0,
  },
  videoInfo: {
    flex: 1,
    minWidth: 0,
  },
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
  videoTitleDone: {
    textDecoration: 'line-through',
    color: '#555',
  },
  videoDuration: {
    fontSize: 11,
    color: '#555',
  },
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
