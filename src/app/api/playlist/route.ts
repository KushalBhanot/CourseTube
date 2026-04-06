/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextRequest, NextResponse } from 'next/server';

interface VideoItem {
  title: string;
  videoId: string;
  thumbnail: string;
  duration: number;
}

function parseDuration(iso: string): number {
  const match = iso.match(/PT(\d+H)?(\d+M)?(\d+S)?/);
  if (!match) return 0;
  const hours = match[1] ? parseInt(match[1]) : 0;
  const minutes = match[2] ? parseInt(match[2]) : 0;
  const seconds = match[3] ? parseInt(match[3]) : 0;
  return hours * 60 + minutes + seconds / 60;
}

async function fetchDurationsForBatch(
  videoIds: string[],
  apiKey: string,
): Promise<Record<string, number>> {
  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${videoIds.join(',')}&key=${apiKey}`,
  );
  const data = await res.json();
  const map: Record<string, number> = {};
  for (const item of data.items ?? []) {
    map[item.id] = parseDuration(item.contentDetails.duration);
  }
  return map;
}

async function fetchFromYouTube(
  playlistId: string,
  apiKey: string,
): Promise<VideoItem[]> {
  const allVideos: Omit<VideoItem, 'duration'>[] = [];
  let nextPageToken = '';

  do {
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${playlistId}&maxResults=50&pageToken=${nextPageToken}&key=${apiKey}`,
    );
    const data = await res.json();
    for (const item of data.items ?? []) {
      allVideos.push({
        title: item.snippet.title,
        videoId: item.contentDetails.videoId,
        thumbnail: item.snippet.thumbnails?.medium?.url ?? '',
      });
    }
    nextPageToken = data.nextPageToken ?? '';
  } while (nextPageToken);

  // Fetch durations in batches of 50
  const durationMap: Record<string, number> = {};
  for (let i = 0; i < allVideos.length; i += 50) {
    const batch = allVideos.slice(i, i + 50).map((v) => v.videoId);
    const batchMap = await fetchDurationsForBatch(batch, apiKey);
    Object.assign(durationMap, batchMap);
  }

  return allVideos.map((v) => ({
    ...v,
    duration: durationMap[v.videoId] ?? 0,
  }));
}

export async function POST(req: NextRequest) {
  const { playlistId, playlistTitle } = await req.json();
  const API_KEY = process.env.YOUTUBE_API_KEY!;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  try {
    // If user is logged in, check cache first
    if (user) {
      const { data: cached } = await supabase
        .from('playlists')
        .select(
          'id, videos(id, yt_video_id, title, duration, thumbnail, position)',
        )
        .eq('user_id', user.id)
        .eq('yt_playlist_id', playlistId)
        .single();

      if (cached?.videos?.length) {
        const videos = (cached.videos as any[])
          .sort((a, b) => a.position - b.position)
          .map((v) => ({
            videoId: v.yt_video_id,
            title: v.title,
            duration: v.duration,
            thumbnail: v.thumbnail,
          }));
        return NextResponse.json({ videos, playlistDbId: cached.id });
      }
    }

    // Fetch fresh from YouTube
    const videos = await fetchFromYouTube(playlistId, API_KEY);

    // Cache in Supabase if user is logged in
    let playlistDbId: string | null = null;
    if (user) {
      const { data: playlist, error: playlistError } = await supabase
        .from('playlists')
        .upsert(
          {
            user_id: user.id,
            yt_playlist_id: playlistId,
            title: playlistTitle ?? 'Untitled Playlist',
            video_count: videos.length,
          },
          { onConflict: 'user_id,yt_playlist_id' },
        )
        .select('id')
        .single();

      if (!playlistError && playlist) {
        playlistDbId = playlist.id;

        // Insert videos
        const videoRows = videos.map((v, i) => ({
          playlist_id: playlist.id,
          yt_video_id: v.videoId,
          title: v.title,
          duration: v.duration,
          thumbnail: v.thumbnail,
          position: i,
        }));

        await supabase
          .from('videos')
          .upsert(videoRows, { onConflict: 'playlist_id,yt_video_id' } as any);
      }
    }

    return NextResponse.json({ videos, playlistDbId });
  } catch (error) {
    console.error('Playlist fetch error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch playlist' },
      { status: 500 },
    );
  }
}
