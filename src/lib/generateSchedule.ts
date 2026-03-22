import { Video, Day, Schedule, ScheduleOptions } from './types';

export function generateSchedule(
  videos: Video[],
  options: ScheduleOptions,
): Schedule {
  const totalMinutes = videos.reduce((sum, v) => sum + v.duration, 0);

  let minutesPerDay: number;

  if (options.mode === 'minutesPerDay') {
    minutesPerDay = options.minutesPerDay!;
  } else {
    // deadline mode: spread total minutes evenly across deadline days
    minutesPerDay = Math.ceil(totalMinutes / options.deadlineDays!);
  }

  const days: Day[] = [];
  let currentDayVideos: Video[] = [];
  let currentDayMinutes = 0;

  for (const video of videos) {
    const duration = video.duration || 1;

    // If a single video exceeds the daily limit, it gets its own day
    if (
      currentDayVideos.length > 0 &&
      currentDayMinutes + duration > minutesPerDay
    ) {
      days.push(buildDay(days.length + 1, currentDayVideos, currentDayMinutes));
      currentDayVideos = [];
      currentDayMinutes = 0;
    }

    currentDayVideos.push(video);
    currentDayMinutes += duration;
  }

  // Push the last day
  if (currentDayVideos.length > 0) {
    days.push(buildDay(days.length + 1, currentDayVideos, currentDayMinutes));
  }

  return {
    days,
    totalVideos: videos.length,
    totalMinutes,
  };
}

function buildDay(
  dayNumber: number,
  videos: Video[],
  totalMinutes: number,
): Day {
  return {
    dayNumber,
    totalMinutes,
    videos: videos.map((video) => ({ video, completed: false })),
  };
}

export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
