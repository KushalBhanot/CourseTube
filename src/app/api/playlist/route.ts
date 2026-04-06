/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextRequest, NextResponse } from 'next/server';

interface VideoItem {
  title: string;
  videoId: string;
  thumbnail: string;
  duration: number;
}

const CACHE_TTL_HOURS = 24;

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

async function fetchPlaylistTitle(
  playlistId: string,
  apiKey: string,
): Promise<string> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/playlists?part=snippet&id=${playlistId}&key=${apiKey}`,
    );
    const data = await res.json();
    return data.items?.[0]?.snippet?.title ?? 'Untitled Playlist';
  } catch {
    return 'Untitled Playlist';
  }
}

async function fetchFromYouTube(
  playlistId: string,
  apiKey: string,
): Promise<{ videos: VideoItem[]; title: string }> {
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

  // Fetch durations + playlist title in parallel
  const [durationMap, title] = await Promise.all([
    (async () => {
      const map: Record<string, number> = {};
      for (let i = 0; i < allVideos.length; i += 50) {
        const batch = allVideos.slice(i, i + 50).map((v) => v.videoId);
        Object.assign(map, await fetchDurationsForBatch(batch, apiKey));
      }
      return map;
    })(),
    fetchPlaylistTitle(playlistId, apiKey),
  ]);

  return {
    videos: allVideos.map((v) => ({
      ...v,
      duration: durationMap[v.videoId] ?? 0,
    })),
    title,
  };
}

export async function POST(req: NextRequest) {
  const { playlistId } = await req.json();
  const API_KEY = process.env.YOUTUBE_API_KEY!;

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  try {
    if (user) {
      const { data: cached } = await supabase
        .from('playlists')
        .select(
          'id, updated_at, created_at, videos(id, yt_video_id, title, duration, thumbnail, position)',
        )
        .eq('user_id', user.id)
        .eq('yt_playlist_id', playlistId)
        .single();

      if (cached?.videos?.length) {
        // Use updated_at if present, fall back to created_at for rows that
        // predate the migration adding that column.
        const timestampStr =
          (cached as any).updated_at ?? (cached as any).created_at;
        const ageHours = timestampStr
          ? (Date.now() - new Date(timestampStr).getTime()) / (1000 * 60 * 60)
          : Infinity; // no timestamp → treat as stale

        if (ageHours < CACHE_TTL_HOURS) {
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
        // Cache is stale — fall through to re-fetch
      }
    }

    const { videos, title: playlistTitle } = await fetchFromYouTube(
      playlistId,
      API_KEY,
    );

    let playlistDbId: string | null = null;
    if (user) {
      const { data: playlist, error: playlistError } = await supabase
        .from('playlists')
        .upsert(
          {
            user_id: user.id,
            yt_playlist_id: playlistId,
            title: playlistTitle,
            video_count: videos.length,
          },
          { onConflict: 'user_id,yt_playlist_id' },
        )
        .select('id')
        .single();

      if (playlistError) {
        console.error('Playlist upsert error:', playlistError);
      }

      if (!playlistError && playlist) {
        playlistDbId = playlist.id;

        const videoRows = videos.map((v, i) => ({
          playlist_id: playlist.id,
          yt_video_id: v.videoId,
          title: v.title,
          duration: v.duration,
          thumbnail: v.thumbnail,
          position: i,
        }));

        // Insert videos in batches of 50 to stay within Supabase limits
        for (let i = 0; i < videoRows.length; i += 50) {
          const batch = videoRows.slice(i, i + 50);
          const { error: videoError } = await supabase
            .from('videos')
            .upsert(batch, { onConflict: 'playlist_id,yt_video_id' } as any);

          if (videoError) {
            // Log but don't fail the whole request — the user still gets their
            // videos, they just won't be cached for next time.
            console.error(`Video upsert error (batch ${i / 50}):`, videoError);
          }
        }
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
