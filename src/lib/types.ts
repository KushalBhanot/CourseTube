export interface Video {
  title: string;
  videoId: string;
  thumbnail: string;
  duration: number; // in minutes
}

export interface ScheduledVideo {
  video: Video;
  completed: boolean;
}

export interface Day {
  dayNumber: number;
  videos: ScheduledVideo[];
  totalMinutes: number;
}

export interface Schedule {
  days: Day[];
  totalVideos: number;
  totalMinutes: number;
}

export type ScheduleMode = 'minutesPerDay' | 'deadline';

export interface ScheduleOptions {
  mode: ScheduleMode;
  minutesPerDay?: number;
  deadlineDays?: number;
}
